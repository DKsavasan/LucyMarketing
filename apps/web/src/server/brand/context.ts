import "server-only";
import { CreativeSettings, OnboardingAnswers, type BrandCard } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, serviceDb } from "@/server/db.ts";
import { positioningOf, designOf, wholeCard } from "./corrections.ts";
import { describedOf } from "./described.ts";
import { productMeta } from "./offers.ts";
import { loadBrand } from "./store.ts";

export interface BrandContext {
  text: string; brand: Row<"brands">; card: BrandCard; facts: Row<"facts">[]; phrases: Row<"phrases">[]; products: Row<"products">[]; competitors: Row<"competitors">[]; settings: CreativeSettings;
}

const LIMITS = { facts: 70, products: 40, phrases: 40 } as const;
export const settingsOf = (brand: Pick<Row<"brands">, "creative_settings">): CreativeSettings => CreativeSettings.safeParse(brand.creative_settings ?? {}).data ?? CreativeSettings.parse({});
export const answersOf = (brand: Pick<Row<"brands">, "answers">): OnboardingAnswers => OnboardingAnswers.safeParse(brand.answers ?? {}).data ?? {};

/** Oldest first, then by id, so adding a row never reorders the ones before it and the cached text stays valid. */
const byAge = (a: { created_at: string; id: string }, b: { created_at: string; id: string }) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
const oneLine = (s: string) => s.replace(/\s+/g, " ").replace(/</g, "(").replace(/>/g, ")").trim();

/**
 * Everything the app knows about one brand, plus `text`: the long description every prompt starts with.
 * The same brand data always gives the same bytes, so the model provider can cache it.
 */
export async function brandContext(workspaceId: string, brandId: string): Promise<BrandContext> {
  const db = serviceDb();
  const mine = { brand_id: brandId, workspace_id: workspaceId };
  const [brand, facts, phrases, products, competitors] = await Promise.all([
    loadBrand(workspaceId, brandId),
    db.from("facts").select("*").match({ ...mine, active: true }).order("created_at").order("id").limit(400).then(must),
    db.from("phrases").select("*").match({ ...mine, active: true }).order("created_at").order("id").limit(400).then(must),
    db.from("products").select("*").match({ ...mine, active: true }).order("created_at").order("id").limit(400).then(must),
    db.from("competitors").select("*").match(mine).neq("status", "removed").order("created_at").order("id").then(must),
  ]);
  const rows = { facts, phrases, products, competitors };
  const card = wholeCard(brand);
  const settings = settingsOf(brand);
  return { text: describeBrand(brand, card, settings, rows), brand, card, settings, ...rows };
}

const money = (p: Row<"products">) => p.price_text ?? (p.price !== null ? `${p.price}${p.currency ? ` ${p.currency}` : ""}` : "price not shown");

export function describeBrand(brand: Row<"brands">, card: BrandCard, settings: CreativeSettings, rows: { facts: Row<"facts">[]; phrases: Row<"phrases">[]; products: Row<"products">[]; competitors: Row<"competitors">[] }): string {
  const positioning = positioningOf(brand), design = designOf(brand), answers = answersOf(brand);
  const out: string[] = [];
  const part = (title: string, body: (string | null | undefined | false)[]) => { const kept = body.filter((l): l is string => !!l && l.trim().length > 0); if (kept.length) out.push(`## ${title}\n${kept.join("\n")}`); };
  const row = (label: string, value: string | null | undefined) => (value && value.trim() ? `${label}: ${oneLine(value)}` : null);
  const join = (items: string[]) => items.map(oneLine).join("; ");
  const places = answers.locations;

  part("The business", [
    row("Name", card.name), row(describedOf(brand) ? "No website. Link people go to" : "Website", brand.url), row("In one sentence", card.oneLiner), row("What they sell", card.whatTheySell), row("Who it is for", join(card.whoItsFor)),
    row("Industry", card.industry.replaceAll("_", " ")), row("Serves", [...(places?.cities ?? []), ...(places?.countries?.length ? places.countries : card.countries)].join(", ")), row("Site languages", card.languages.join(", ")),
  ]);
  if (positioning) part("Where it stands", [
    row("Promise", positioning.promise), row("What sets it apart", join(positioning.differentiators)), row("Price level", positioning.priceTier), row("Business model", positioning.businessModel.replaceAll("_", " ")),
    row("Busy moments", positioning.seasonality.map((s) => `${s.when} (${s.why})`).map(oneLine).join("; ")),
  ]);
  part("How it talks", [
    row("Voice", card.voice.summary), row("In a few words", card.voice.summary ? card.voice.adjectives.join(", ") : null), row("Does", join(card.voice.do)), row("Never does", join(card.voice.dont)),
    card.voice.examples.length ? `Lines from its own site:\n${card.voice.examples.map((e) => `- "${oneLine(e)}"`).join("\n")}` : null,
  ]);
  part("How it looks", [
    row("Colours", card.colors.map((c) => `${c.hex}${c.name ? ` ${c.name}` : ""} (${c.role})`).join(", ")), row("Fonts", card.fonts.map((f) => `${f.family} (${f.role})`).join(", ")), row("Look", design?.summary), row("Photos", design?.photography),
  ]);

  const products = [...rows.products].sort((a, b) => Number(b.best_seller) - Number(a.best_seller) || byAge(a, b)).slice(0, LIMITS.products);
  const line = (p: Row<"products">) => {
    const m = productMeta(p);
    return `- [${p.id}] ${oneLine(p.name)} (${p.kind}, ${money(p)}${p.best_seller ? ", best seller" : ""})${p.url ? ` ${p.url}` : ""}${p.description ? `: ${oneLine(p.description).slice(0, 280)}` : ""}${m.features?.length ? ` Features: ${join(m.features.slice(0, 6))}.` : ""}${m.code ? ` Code ${m.code}.` : ""}${m.endsOn ? ` Ends ${m.endsOn}.` : ""}${m.conditions ? ` ${oneLine(m.conditions)}` : ""}`;
  };
  part("Products and services, as [id] name", products.filter((p) => p.kind !== "offer").map(line));
  part("Offers running now, as [id] name", products.filter((p) => p.kind === "offer").map(line));
  part("Facts that are proven and may be claimed, as [id] fact", [...rows.facts].sort(byAge).slice(0, LIMITS.facts).map((f) =>
    `- [${f.id}] (${f.kind}) ${oneLine(f.text)}${f.quote && oneLine(f.quote) !== oneLine(f.text) ? ` Exact words: "${oneLine(f.quote).slice(0, 320)}"${f.attribution ? ` (${oneLine(f.attribution)})` : ""}` : ""}`));
  part("Buyers' own words", [...rows.phrases].filter((p) => !p.simulated).sort(byAge).slice(0, LIMITS.phrases).map((p) => `- (${p.kind}) "${oneLine(p.text)}"`));
  part("What the owner asked for", [
    row("Words to use", settings.wordsToUse.join(", ")), row("Words never to use", settings.wordsToAvoid.join(", ")), row("Every ad must mention", join(settings.mustMention)),
    settings.tonePlayful !== 50 ? `Tone: ${settings.tonePlayful > 50 ? "more playful than serious" : "more serious than playful"} (${settings.tonePlayful} of 100)` : null,
    settings.toneBold !== 50 ? `Energy: ${settings.toneBold > 50 ? "more bold than calm" : "more calm than bold"} (${settings.toneBold} of 100)` : null,
    !settings.realPeople && "No real people in pictures.", settings.ownPhotosOnly && "Only use the business's own photos.",
    ...settings.voicePreferences.map((v) => `- ${oneLine(v.rule)}`),
  ]);
  return `# About ${oneLine(card.name) || "this business"}\n\n${out.join("\n\n")}\n`;
}
