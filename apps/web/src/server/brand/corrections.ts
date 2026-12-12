import { z } from "zod";
import { BrandCard, BrandColor, BrandFont, BrandVoice, DesignProfile, Positioning } from "@marketone/core";
import type { Json, Row, Update } from "@marketone/core/db";
import { UserError } from "@/server/errors.ts";

const line = (max: number) => z.string().trim().min(1, "This cannot be empty.").max(max, `Keep this under ${max} characters.`);
const lines = (max: number, each = 300) => z.array(line(each)).max(max, `Keep this to ${max} at most.`);

/** Every line of the brand card a person can change, with what counts as a valid answer. */
export const EDITABLE = {
  "card.name": line(120),
  "card.oneLiner": line(400),
  "card.whatTheySell": line(1000),
  "card.whoItsFor": lines(8),
  "card.voice.adjectives": z.array(line(40)).min(1, "Keep at least one word.").max(5, "Keep this to 5 at most."),
  "card.voice.summary": line(800),
  "card.voice.do": lines(12),
  "card.voice.dont": lines(12),
  "card.voice.examples": lines(12),
  "card.colors": z.array(BrandColor).min(1, "Pick at least one colour.").max(12, "Keep this to 12 at most."),
  "card.fonts": z.array(BrandFont).max(6),
  "card.logoAssetId": z.uuid(),
  "card.languages": z.array(z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "Use language codes such as en or fr-CA.")).min(1).max(20),
  "card.countries": z.array(z.string().regex(/^[A-Z]{2}$/, "Use two-letter country codes.")).max(60),
  "card.industry": line(80),
  "card.sector": line(80),
  "card.people": BrandCard.shape.people.max(20),
  "positioning.promise": line(400),
  "positioning.priceTier": Positioning.shape.priceTier,
  "positioning.differentiators": lines(10),
  "positioning.businessModel": Positioning.shape.businessModel,
  "positioning.likelyGoals": Positioning.shape.likelyGoals,
  "positioning.seasonality": Positioning.shape.seasonality.max(8),
  "design.styles": lines(8, 60),
  "design.colors": lines(8, 60),
  "design.typography": lines(8, 60),
  "design.moods": lines(8, 60),
  "design.summary": line(800),
  "design.photography": line(800),
} as const;
export type EditableField = keyof typeof EDITABLE;
export const EditableField = z.enum(Object.keys(EDITABLE) as [EditableField, ...EditableField[]]);

/** `was` is what the website said the last time we read it, so the person can go back to it. */
export interface Correction { value: Json; was: Json; at: string; by: string | null }
export type Corrections = Partial<Record<EditableField, Correction>>;

const SECTIONS = { card: "card", positioning: "positioning", design: "design_profile" } as const;
export type Section = keyof typeof SECTIONS;
type Tree = { [k: string]: Json | undefined };
const isTree = (v: unknown): v is Tree => typeof v === "object" && v !== null && !Array.isArray(v);

function read(tree: Json | undefined, path: string[]): Json | undefined {
  let at: Json | undefined = tree;
  for (const key of path) { if (!isTree(at)) return undefined; at = at[key]; }
  return at;
}
function write(tree: Json | undefined, path: string[], value: Json): Tree {
  const [head, ...rest] = path as [string, ...string[]];
  const base = isTree(tree) ? tree : {};
  return { ...base, [head]: rest.length ? write(base[head], rest, value) : value };
}

export const correctionsOf = (brand: Pick<Row<"brands">, "corrections">): Corrections => (isTree(brand.corrections) ? (brand.corrections as unknown as Corrections) : {});

/**
 * Puts fresh website data into one section of the brand, with the person's own edits on top.
 * Each correction remembers the new website value underneath it.
 */
export function withScraped(brand: Row<"brands">, section: Section, scraped: object): Update<"brands"> {
  let data = { ...(isTree(brand[SECTIONS[section]]) ? (brand[SECTIONS[section]] as Tree) : {}), ...(scraped as Tree) };
  const corrections: Corrections = { ...correctionsOf(brand) };
  for (const [field, c] of Object.entries(corrections) as [EditableField, Correction][]) {
    const [head, ...path] = field.split(".");
    if (head !== section) continue;
    const fresh = read(scraped as Tree, path);
    if (fresh !== undefined) corrections[field] = { ...c, was: fresh };
    data = write(data, path, c.value) as typeof data;
  }
  const patch: Update<"brands"> = { [SECTIONS[section]]: data, corrections: corrections as unknown as NonNullable<Json> };
  if (section === "card" && typeof data.name === "string") patch.name = data.name;
  return patch;
}

/** One edit from a person: checked, shown straight away, and kept through every later website read. */
export function withCorrection(brand: Row<"brands">, field: EditableField, value: unknown, by: string | null, at = new Date().toISOString()): Update<"brands"> {
  const parsed = EDITABLE[field].safeParse(value);
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Check what you entered.", field);
  const [head, ...path] = field.split(".") as [Section, ...string[]];
  const column = SECTIONS[head];
  const corrections = correctionsOf(brand);
  const was = corrections[field] ? corrections[field].was : (read(brand[column], path) ?? null);
  const next = parsed.data as Json;
  const patch: Update<"brands"> = {
    [column]: write(brand[column] ?? undefined, path, next),
    corrections: { ...corrections, [field]: { value: next, was, at, by } } as unknown as NonNullable<Json>,
  };
  if (field === "card.name") patch.name = String(next);
  return patch;
}

/** Drops an edit and goes back to what the website said. */
export function withoutCorrection(brand: Row<"brands">, field: EditableField): Update<"brands"> | null {
  const corrections = { ...correctionsOf(brand) };
  const c = corrections[field];
  if (!c) return null;
  delete corrections[field];
  const [head, ...path] = field.split(".") as [Section, ...string[]];
  const patch: Update<"brands"> = { [SECTIONS[head]]: write(brand[SECTIONS[head]] ?? undefined, path, c.was), corrections: corrections as unknown as NonNullable<Json> };
  if (field === "card.name") patch.name = String(c.was ?? "");
  return patch;
}

const EMPTY_VOICE: BrandVoice = { adjectives: ["plain"], summary: "", do: [], dont: [], examples: [] };
/** The card fills in piece by piece. This gives screens and prompts a whole one, with blanks where nothing is known yet. */
export function wholeCard(brand: Pick<Row<"brands">, "card" | "name">): BrandCard {
  const c = (isTree(brand.card) ? brand.card : {}) as Partial<BrandCard>;
  const parsed = BrandCard.safeParse({ ...c, voice: { ...EMPTY_VOICE, ...c.voice } });
  if (parsed.success) return parsed.data;
  const list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
  return {
    name: c.name || brand.name || "", oneLiner: c.oneLiner ?? "", whatTheySell: c.whatTheySell ?? "", whoItsFor: list(c.whoItsFor), voice: { ...EMPTY_VOICE, ...c.voice },
    colors: list(c.colors), fonts: list(c.fonts), logoAssetId: c.logoAssetId ?? null, languages: list(c.languages), countries: list(c.countries),
    industry: c.industry ?? "", sector: c.sector ?? "", keyPages: list(c.keyPages), people: list(c.people),
  };
}
export const positioningOf = (brand: Pick<Row<"brands">, "positioning">): Positioning | null => Positioning.safeParse(brand.positioning).data ?? null;
export const designOf = (brand: Pick<Row<"brands">, "design_profile">): DesignProfile | null => DesignProfile.safeParse(brand.design_profile).data ?? null;
