import "server-only";
import { isVerbatim, toPersonaDrafts, unknownNumbers, type MarketMap } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { progress } from "@/server/progress.ts";
import type { BrandRef } from "./assets.ts";
import { clearRemoved, findCompetitors } from "./competitors.ts";
import { answersOf, brandContext } from "./context.ts";
import { embedMissing } from "./embeddings.ts";
import { ask } from "./prompts.ts";
import { answersText, searchesOf } from "./read-brand.ts";
import { attempt, createProblems, type CompetitorRead, type Steps } from "./steps.ts";
import { asJson, loadBrand, patchBrand } from "./store.ts";
import { many } from "./text.ts";
import { gatherVoices, saveVoices } from "./voice.ts";

export interface SavedGap { title: string; evidence: string; angle: string; edited?: boolean }
/** brands.market_map: the model's table and gaps, plus what the person changed. */
export interface SavedMarket extends Omit<MarketMap, "gaps"> { gaps: SavedGap[]; removedGaps: string[]; madeAt: string }
/** Openings are found again by their title, so two can never share one. The first is kept. */
function oncePerTitle<T extends { title: string }>(gaps: T[]): T[] {
  const seen = new Set<string>();
  return gaps.filter((g) => { const t = g.title.trim().toLowerCase(); return !seen.has(t) && seen.add(t); });
}
export function marketOf(brand: Pick<Row<"brands">, "market_map">): SavedMarket | null {
  const m = brand.market_map;
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const v = m as unknown as Partial<SavedMarket>;
  return { grid: v.grid ?? [], sameness: [...new Set(v.sameness ?? [])], gaps: oncePerTitle(v.gaps ?? []), summary: v.summary ?? "", removedGaps: v.removedGaps ?? [], madeAt: v.madeAt ?? "" };
}

export interface MarketResult { competitors: number; phrases: number; gaps: number; personas: number; reason: string | null }

/** The market behind the card: rivals, what buyers say, the openings, and who to aim at. Each part is saved as soon as it is ready. */
export async function mapMarket(b: BrandRef, s: Steps): Promise<MarketResult> {
  const problems = createProblems();
  const subject = { type: "brand" as const, id: b.brandId };
  await s.run("begin", () => progress({ workspaceId: b.workspaceId, subject, step: "market", label: "Mapping your market" }));
  const searches = await s.run("searches", async () => searchesOf(await loadBrand(b.workspaceId, b.brandId)));

  const { competitors, voices } = await s.sideBySide(async () => {
    const finding = attempt(s, b, { id: "find-competitors", label: "Looking for your competitors", done: (r) => (r.length ? `Found ${r.map((c) => c.name).join(", ")}` : "No clear competitors found"), problems, instead: "We could not search for competitors. You can add the ones you know." }, () => findCompetitors(b, searches));
    const reading = finding.then((found) => Promise.all((found ?? []).map((c) => s.readCompetitor(`read-${c.id}`, { ...b, competitorId: c.id }).catch((): CompetitorRead => ({ competitorId: c.id, ok: false, name: c.name, reason: null })))));
    const listening = finding.then((found) => attempt(s, b, { id: "voices", label: "Listening to what buyers say", done: (r) => (r.phrases ? `Saved ${many(r.phrases, "thing")} buyers said, word for word` : "No new buyer comments found"), problems, instead: "We could not collect buyer comments this time." },
      async () => saveVoices(b, await gatherVoices(b, searches, (found ?? []).map((c) => c.name)))));
    const [read, heard] = await Promise.all([reading, listening]);
    return { competitors: read, voices: heard };
  });

  const ready = competitors.filter((c) => c.ok).length;
  const map = ready > 0 ? await attempt(s, b, { id: "market-map", label: "Comparing you with them", done: (g) => (g.gaps ? `Found ${many(g.gaps, "opening")} for your ads` : "Comparison ready"), problems, instead: "We could not compare you with your competitors this time." }, () => writeMarketMap(b)) : null;
  if (ready === 0) problems.add("We did not find competitors we could read. Add one or two and we will compare them.");
  const personas = await attempt(s, b, { id: "personas", label: "Describing your buyers", done: (r) => (r.made ? `Described ${r.total} ${r.total === 1 ? "group" : "groups"} of buyers` : "Your buyer groups are up to date"), problems, instead: "We could not describe your buyers this time. You can add a group yourself." }, () => writePersonas(b));
  await attempt(s, b, { id: "phrase-meaning", label: "Sorting buyer comments by meaning", quiet: true }, () => embedMissing(b, "phrases"));

  const reason = problems.list().slice(0, 2).join(" ") || null;
  await s.run("finish", async () => {
    await clearRemoved(b);
    await progress({ workspaceId: b.workspaceId, subject, step: "market", label: reason ?? "Your market and buyers are ready", status: "done", detail: { competitors: ready, partial: reason !== null } });
  });
  return { competitors: ready, phrases: voices?.phrases ?? 0, gaps: map?.gaps ?? 0, personas: personas?.total ?? 0, reason };
}

/** A number that is on neither side's pages is a mistake: that cell is left blank, and an opening built on one is dropped. */
export function withKnownNumbers(map: MarketMap, material: string): MarketMap {
  const known = (s: string | null) => s !== null && unknownNumbers(material, s).length === 0;
  const cell = (s: string | null) => (known(s) ? s : null);
  return {
    ...map, grid: map.grid.map((r) => ({ ...r, price: cell(r.price), promise: cell(r.promise), proof: cell(r.proof), style: cell(r.style) })),
    gaps: map.gaps.filter((g) => known(`${g.title} ${g.evidence} ${g.angle}`)),
  };
}

export async function writeMarketMap(b: BrandRef): Promise<{ gaps: number }> {
  const { text, competitors } = await brandContext(b.workspaceId, b.brandId);
  const read = competitors.filter((c) => c.card);
  if (read.length === 0) return { gaps: 0 };
  const competitorCards = read.map((c) => JSON.stringify(c.card)).join("\n\n");
  const map = withKnownNumbers(await ask.marketMap(b, { brandContext: text, competitorCards }), `${text}\n${competitorCards}`);
  const brand = await patchBrand(b.workspaceId, b.brandId, (now) => {
    const before = marketOf(now);
    const own = before?.gaps.filter((g) => g.edited) ?? [];
    const gone = new Set((before?.removedGaps ?? []).map((t) => t.toLowerCase()));
    const fresh = oncePerTitle(map.gaps).filter((g) => !gone.has(g.title.toLowerCase()) && !own.some((o) => o.title.toLowerCase() === g.title.toLowerCase())).slice(0, 5);
    return { market_map: asJson({ ...map, gaps: [...own, ...fresh], removedGaps: before?.removedGaps ?? [], madeAt: new Date().toISOString() }) };
  });
  return { gaps: marketOf(brand)?.gaps.length ?? 0 };
}

/** Writes the first set of buyer groups. Once there are any, they belong to the person and are never written over. */
export async function writePersonas(b: BrandRef): Promise<{ made: number; total: number }> {
  const db = serviceDb();
  const count = async () => { const r = await db.from("personas").select("id", { count: "exact", head: true }).eq("brand_id", b.brandId).eq("active", true); ok(r); return r.count ?? 0; };
  const had = await count();
  if (had > 0) return { made: 0, total: had };
  const { text, brand, card, phrases } = await brandContext(b.workspaceId, b.brandId);
  const market = marketOf(brand);
  const set = await ask.personas(b, {
    brandContext: text, answers: answersText(brand), marketMap: market ? JSON.stringify({ summary: market.summary, gaps: market.gaps.map(({ title, evidence, angle }) => ({ title, evidence, angle })), sameness: market.sameness }) : "",
    buyerPhrases: phrases.filter((p) => !p.simulated).slice(0, 60).map((p) => `- (${p.kind}) "${p.text}"`).join("\n"),
  });
  const places = answersOf(brand).locations;
  const drafts = toPersonaDrafts(set).map((p) => {
    const real = p.brief.phrases.flatMap((said) => phrases.find((x) => x.text === said || isVerbatim(said, x.text)) ?? []);
    const countries = places?.countries.length ? places.countries : p.targeting.countries.length ? p.targeting.countries : card.countries;
    return { real, row: {
      workspace_id: b.workspaceId, brand_id: b.brandId, name: p.name.slice(0, 160), description: p.description, why: p.why, source: "ai",
      brief: asJson({ ...p.brief, phrases: [...new Set(real.map((x) => x.text))] }), targeting: asJson({ ...p.targeting, countries, cities: places?.cities.length ? places.cities : p.targeting.cities }),
    } };
  });
  if (drafts.length === 0) return { made: 0, total: 0 };
  if ((await count()) > 0) return { made: 0, total: await count() };
  const saved = must(await db.from("personas").insert(drafts.map((d) => d.row)).select("id, name"));
  for (const d of drafts) {
    const id = saved.find((p) => p.name === d.row.name)?.id;
    if (id && d.real.length) ok(await db.from("phrases").update({ persona_id: id }).in("id", d.real.map((x) => x.id)).is("persona_id", null));
  }
  return { made: saved.length, total: saved.length };
}
