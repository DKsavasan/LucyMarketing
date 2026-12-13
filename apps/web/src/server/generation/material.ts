import {
  audienceSheet, brandSheet, DesignProfile, factSheet, frameworkSheet, phraseSheet, platformSheet, Positioning, type AdFormat, type BroxItemResult, type Platform, type PlatformCopyRules, type RecallResponse, type RefSheet,
} from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { platformsFor } from "./aspects.ts";
import type { GenContext, Group } from "./context.ts";
import { namesAnAd, shortName } from "./labels.ts";
import { buttonsFor } from "./limits.ts";

/** The written material each prompt gets. Built in one place so every step argues from the same facts, in the same order. */
const MAX_FACTS = 70, MAX_PHRASES = 30;
const KIND_ORDER = ["offer", "price", "guarantee", "review", "rating", "number", "delivery", "returns", "spec", "benefit", "ingredient", "press", "award", "customer", "other"];

/**
 * What may be said when one product is advertised: facts about it and about the business. What is true of another product would be a false
 * claim here. An offer can cover several products, so it keeps them all.
 */
export const factsAbout = <F extends { product_id: string | null }>(facts: F[], product: { id: string; kind: string } | null): F[] =>
  product && product.kind !== "offer" ? facts.filter((f) => f.product_id === null || f.product_id === product.id) : facts;

/** Facts about the promoted product come first, then the kinds an ad can stand on. The order never depends on time, so prompts stay cacheable. */
export function chosenFacts(ctx: Pick<GenContext, "brand" | "product">): Row<"facts">[] {
  const rank = (f: Row<"facts">) => (ctx.product && f.product_id === ctx.product.id ? -1 : f.product_id ? 1 : 0);
  return [...ctx.brand.facts].sort((a, b) => rank(a) - rank(b) || kindRank(a.kind) - kindRank(b.kind) || a.id.localeCompare(b.id)).slice(0, MAX_FACTS);
}
const kindRank = (k: string) => { const i = KIND_ORDER.indexOf(k); return i < 0 ? KIND_ORDER.length : i; };
/** A young facts bank is topped up with the products themselves: what is for sale and at what price is a fact too. */
export function factsFor(ctx: Pick<GenContext, "brand" | "product">): RefSheet {
  // Each fact about one of several products says which, so it is never told of another
  const about = (f: Row<"facts">) => { const name = f.product_id && f.product_id !== ctx.product?.id ? ctx.brand.products.find((p) => p.id === f.product_id)?.name : null; return name && !f.text.toLowerCase().includes(name.toLowerCase()) ? ` Only true of: ${name}.` : ""; };
  const facts = chosenFacts(ctx).map((f) => ({ ...f, text: `${f.text}${about(f)}`, rating: f.rating === null ? null : Number(f.rating) }));
  const products = facts.length >= 6 ? [] : [...ctx.brand.products].sort((a, b) => Number(b.id === ctx.product?.id) - Number(a.id === ctx.product?.id)).slice(0, 8)
    .map((p) => ({ id: p.id, kind: p.kind, text: [`${p.name}${p.price_text ? `, ${p.price_text}` : ""}.`, p.description?.slice(0, 300) ?? ""].filter(Boolean).join(" ") }));
  return factSheet([...facts, ...products]);
}

export function phraseRows(ctx: GenContext, group: Group): { text: string; kind: string }[] {
  const brief = [...group.brief.phrases.map((text) => ({ text, kind: "phrase" })), ...group.brief.objections.map((text) => ({ text, kind: "objection" })), ...group.brief.pains.map((text) => ({ text, kind: "pain" }))];
  const bank = ctx.brand.phrases.filter((p) => p.persona_id === null || p.persona_id === group.row.persona_id).sort((a, b) => Number(b.persona_id !== null) - Number(a.persona_id !== null) || Number(a.simulated) - Number(b.simulated) || a.id.localeCompare(b.id)).map((p) => ({ text: p.text, kind: p.kind }));
  const seen = new Set<string>();
  return [...brief, ...bank].filter((p) => { const k = p.text.trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, MAX_PHRASES);
}
export const phrasesFor = (ctx: GenContext, group: Group): RefSheet => phraseSheet(phraseRows(ctx, group));

export const audienceText = (g: Group): string => audienceSheet({ name: g.row.name, description: g.row.description, brief: g.brief });
export const brandText = (ctx: GenContext): string => brandSheet({ card: ctx.brand.card, positioning: Positioning.safeParse(ctx.brand.brand.positioning).data ?? null, settings: ctx.brand.settings });

/**
 * The brand and its facts are the same for every call in a campaign, so they travel once as cached context and the prompt points at them.
 * Anything that differs between calls must stay out of this text, or the cache is never hit.
 */
export function shared(ctx: GenContext): { cacheable: string; facts: RefSheet; vars: { brandContext: string; facts: string } } {
  const facts = factsFor(ctx);
  return {
    facts, cacheable: `<brand>\n${brandText(ctx)}\n</brand>\n\n<facts>\n${facts.text}\n</facts>`,
    vars: { brandContext: "Given in the context above.", facts: "Listed in the context above, each with its ref, such as F1. Cite those refs." },
  };
}

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
/** The language people in this group read, as a name a model understands. */
export function languageOf(ctx: GenContext, g: Group): string {
  const code = g.targeting.languages[0] ?? ctx.brand.card.languages[0] ?? "en";
  try { return languageNames.of(code) ?? code; } catch { return code; }
}

/** The campaign in plain lines. What the owner typed counts as a source: an offer stated here may be repeated in an ad. */
export function campaignText(ctx: GenContext): string {
  const { plan, campaign, goal, product } = ctx;
  return [
    campaign.request_text ? `What the owner asked for: "${campaign.request_text}"` : "", `Goal: ${goal.label}. The next step we want is to ${goal.action_verb}.`,
    `Promoting: ${plan.promoted.title}${plan.promoted.detail ? `. ${plan.promoted.detail}` : ""}`, product ? `Product: ${product.name}${shortName(product.name) !== product.name ? ` (in an ad, call it "${shortName(product.name)}")` : ""}${product.description ? `. ${product.description.slice(0, 400)}` : ""}${product.price_text ? `. Price: ${product.price_text}` : ""}` : "",
    `Runs from ${plan.startsOn} to ${plan.endsOn}.`, plan.landingUrl ? `People land on ${plan.landingUrl}` : "",
  ].filter(Boolean).join("\n");
}

export function playbookText(ctx: GenContext): string {
  const p = ctx.playbook as unknown as { label: string; angles: { key: string; label: string; goals: string[]; idea: string; needs: string }[]; proof_to_find: string[]; pitfalls: string[] } | null;
  if (!p) return "None.";
  const fitting = p.angles.filter((a) => !a.goals?.length || a.goals.includes(ctx.plan.goal));
  return [`${p.label}`, "Angles:", ...(fitting.length ? fitting : p.angles).map((a) => `- ${a.key} (${a.label}): ${a.idea} Needs: ${a.needs}`), `Proof to look for: ${p.proof_to_find.join("; ")}`, `Avoid: ${p.pitfalls.join("; ")}`].join("\n");
}
export const angleLines = (ctx: GenContext): string => ((ctx.playbook?.angles ?? []) as unknown as { key: string; label: string }[]).map((a) => `${a.key}: ${a.label}`).join("\n") || "None.";

/** Frameworks that suit the goal and the platforms first; the rest stay available for ideas that explore. */
export function rankFrameworks(ctx: Pick<GenContext, "frameworks" | "plan" | "platforms">): Row<"frameworks">[] {
  const fit = (f: Row<"frameworks">) => (f.best_goals.includes(ctx.plan.goal) ? 2 : 0) + (f.best_platforms.some((p) => ctx.platforms.includes(p as Platform)) ? 1 : 0);
  return [...ctx.frameworks].sort((a, b) => fit(b) - fit(a) || a.key.localeCompare(b.key));
}
export const frameworkText = (rows: readonly Row<"frameworks">[]): string => frameworkSheet(rows);

export function memoryText(recall: RecallResponse | null, text: string): string {
  if (text.trim()) return text;
  if (!recall || recall.adsSeen === 0) return "This brand has no earlier results yet.";
  const line = (t: RecallResponse["winning"][number]) => `- ${t.trait}: ${t.value}, ${t.index.toFixed(2)} times the brand's average over ${t.ads} ads`;
  return [`${recall.adsSeen} earlier ads.`, recall.winning.length ? `Did better:\n${recall.winning.map(line).join("\n")}` : "", recall.losing.length ? `Did worse:\n${recall.losing.map(line).join("\n")}` : "", recall.untried.length ? `Not tried yet: ${recall.untried.map((u) => `${u.trait} ${u.value}`).join("; ")}` : ""].filter(Boolean).join("\n");
}

/** What each chosen platform allows, read from its rules. */
export function copyRules(ctx: GenContext, platforms: Platform[]): PlatformCopyRules[] {
  return platforms.map((platform) => {
    const row = ctx.platformRows.find((p) => p.key === platform);
    const rules = (ctx.rules[platform] ?? []).filter((r) => r.field.startsWith("copy.") && (r.goal === null || r.goal === ctx.plan.goal));
    const limits = new Map<string, number>();
    for (const r of rules) if (r.kind === "max_length" && typeof r.params.max === "number") { const f = r.field.slice(5); limits.set(f, Math.min(limits.get(f) ?? ctx.settings.longestBody, r.params.max)); }
    return {
      platform, name: row?.name ?? platform, feedStyle: [row?.feed_style.replace(/_/g, " "), row?.character].filter(Boolean).join(". "), limits: [...limits].map(([field, max]) => ({ field, max })), buttons: buttonsFor(ctx.rules[platform] ?? [], ctx.plan.goal).values,
      notes: rules.filter((r) => r.kind === "forbid_pattern").map((r) => `Not allowed in ${r.field.slice(5)}: ${String(r.params.what ?? r.message)}`),
    };
  });
}
export const copyRulesText = (ctx: GenContext, platforms: Platform[]): string => platformSheet(copyRules(ctx, platforms));
export const platformText = (ctx: GenContext, format: AdFormat): string => copyRulesText(ctx, targetPlatforms(ctx, format));
/** Which platforms an ad of this format is written for. */
export const targetPlatforms = (ctx: GenContext, format: AdFormat): Platform[] => { const p = platformsFor(ctx, format); return p.length ? p : ctx.platforms; };

export const bannedText = (ctx: GenContext): string => {
  const rows = ctx.banned.filter((b) => b.scope !== "visual" && b.kind === "phrase").sort((a, b) => Number(a.workspace_id === null) - Number(b.workspace_id === null) || a.phrase.localeCompare(b.phrase));
  return [...new Set([...ctx.brand.settings.wordsToAvoid, ...rows.map((r) => r.phrase)])].slice(0, 160).join("; ") || "None.";
};
export const rivalsText = (ctx: GenContext): string => ctx.brand.competitors.slice(0, 6).map((c) => `- ${c.name}${cardLine(c)}`).join("\n") || "None known. Think of a likely one in the same business.";
const cardLine = (c: Row<"competitors">) => { const card = c.card as { oneLiner?: string; whatTheySell?: string; promise?: string } | null; const line = card?.promise ?? card?.oneLiner ?? card?.whatTheySell; return line ? `: ${line.slice(0, 200)}` : ""; };
/** Rivals plus the openings found when the market was read. The map is written by the brand scan, so it is read loosely here. */
export function marketText(ctx: GenContext): string {
  const map = ctx.brand.brand.market_map as Record<string, unknown> | null;
  const same = Array.isArray(map?.sameness) ? (map.sameness as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const gaps = Array.isArray(map?.gaps) ? (map.gaps as unknown[]).map((g) => (typeof g === "string" ? g : g && typeof g === "object" ? Object.values(g as object).filter((v) => typeof v === "string").join(". ") : "")).filter(Boolean).slice(0, 6) : [];
  return [ctx.brand.competitors.length ? `Rivals:\n${rivalsText(ctx)}` : "", same.length ? `What nearly everyone here says, so do not lead with it: ${same.join("; ")}` : "", gaps.length ? `Openings nobody uses:\n${gaps.map((g) => `- ${g.slice(0, 300)}`).join("\n")}` : ""].filter(Boolean).join("\n") || "Nothing known yet.";
}

const list = (v: readonly string[] | undefined) => v?.join(", ") || "none";
export function designText(ctx: GenContext): string {
  const d = DesignProfile.safeParse(ctx.brand.brand.design_profile).data;
  return d ? `${d.summary}\nStyles: ${list(d.styles)}. Moods: ${list(d.moods)}. Typography: ${list(d.typography)}. Photography: ${d.photography}` : `Colours: ${ctx.brand.card.colors.map((c) => `${c.hex} (${c.role})`).join(", ") || "unknown"}. Fonts: ${ctx.brand.card.fonts.map((f) => f.family).join(", ") || "unknown"}.`;
}
export const photoText = (photos: readonly Row<"brand_assets">[]): string => photos.map((p, i) => `Image ${i + 1}: ${p.description ?? p.kind.replace(/_/g, " ")}`).join("\n") || "None. The picture must not show the product, not even from far away or in part, nor a box or label that stands for it, because any guess would be wrong. Show the place, the person or the moment it is for.";
export const peopleText = (ctx: GenContext): string => (ctx.brand.settings.realPeople ? "allowed" : "not allowed, not even hands");

/** Restricted kinds of business have rules of their own, which the checker has to know. */
export function specialRules(ctx: GenContext): string {
  const strict = ctx.brand.settings.claimStrictness === "strict" ? "The owner asked for strict claims: a detail of the product that stretches a fact counts as unsupported. Ordinary wording and opinions do not." : "";
  const must = ctx.brand.settings.mustMention.length ? `Every ad must mention: ${ctx.brand.settings.mustMention.join("; ")}. Say so in the note when it is missing.` : "";
  return [...ctx.special.map((s) => `${s.label}: ${s.description}`), strict, must].filter(Boolean).join("\n") || "None.";
}

/** What the audience test said about one idea, in the words the next writer can use. */
export function testText(result: BroxItemResult | null): string {
  if (!result) return "Not tested yet.";
  const part = (label: string, all: string[]) => { const items = all.filter((t) => !namesAnAd(t)); return items.length ? `${label}: ${items.map((t) => `"${t}"`).join("; ")}` : ""; };
  return [part("What made them stop", result.topReasons), part("What held them back", result.objections), part("Their own words", result.phrases)].filter(Boolean).join("\n") || "Nothing useful was said.";
}

export const visualBans = (ctx: GenContext): string => ctx.banned.filter((b) => b.scope === "visual").map((b) => b.phrase).join("; ") || "None.";
export const brandColours = (ctx: GenContext): string[] => ctx.brand.card.colors.map((c) => c.hex);

/** Everything an ad may state as true: the facts bank, the product itself, and what the owner wrote in the brief. */
export function allowedSources(ctx: GenContext): string[] {
  return [...ctx.brand.facts.flatMap((f) => [f.text, f.value ?? "", f.quote ?? "", f.rating === null ? "" : String(f.rating)]), ...ctx.brand.products.flatMap((p) => [p.name, p.description ?? "", p.price_text ?? "", p.price === null ? "" : String(p.price)]), ctx.campaign.request_text ?? "", ctx.plan.promoted.title, ctx.plan.promoted.detail ?? "", ...ctx.brand.settings.mustMention].filter(Boolean);
}
