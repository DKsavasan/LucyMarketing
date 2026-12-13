import "server-only";
import type { AdCopy, ConceptDraft, Goal, Platform, RecallResponse } from "@marketone/core";
import { sourceFor } from "@/server/clock.ts";
import { must, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { cached } from "@/server/reference.ts";
import { reportError } from "@/server/report.ts";
import { branchOf } from "./branch.ts";
import { learningRules, type LearningRules } from "./rules.ts";
import { learningDb, type KnownLesson, type LessonRow } from "./tables.ts";
import { capital, traitWords } from "./traits.ts";

export interface SimilarAd { adId: string; hook: string; index: number }
export interface Recalled { recall: RecallResponse | null; lessons: KnownLesson[]; similar: SimilarAd[]; text: string }
export interface RecallAsk { workspaceId: string; brandId: string; audience: string; platforms: Platform[]; goal: Goal }

const EMPTY: Recalled = { recall: null, lessons: [], similar: [], text: "" };

/**
 * What is known before anything new is made: the memory graph's winning and losing traits, the lessons that are switched on, and past ads like this one that won.
 * Never throws and never waits longer than the rule says, so planning goes on without it.
 */
export async function recallFor(i: RecallAsk): Promise<Recalled> {
  try {
    const db = serviceDb(), rules = await learningRules();
    const source = await sourceFor(i.workspaceId), branch = branchOf(source);
    const late = timer(rules.recall.timeoutMs), { memory } = await integrationsFor(i.workspaceId);
    const quiet = (what: string) => (e: unknown) => { reportError(e, `recall ${what}`, { workspaceId: i.workspaceId }); return null; };
    const [all, recall, similar, names] = await Promise.all([
      late.race(lessonsOf(i, branch)).catch(quiet("lessons")),
      late.race(memory.recall({ workspaceId: i.workspaceId, brandId: i.brandId, audience: i.audience.slice(0, 200) || null, platforms: i.platforms, goal: i.goal })).catch(quiet("graph")),
      late.race(similarWinners(i, source, rules, (texts) => memory.embed(texts))).catch(quiet("similar ads")),
      late.race(frameworkNames()).catch(() => null),
    ]);
    late.stop();
    const own = all ?? [], lessons = pickLessons(own.filter((l) => l.enabled), i, rules.recall.lessons), known = recall && recall.branch === branch ? withoutSwitchedOff(recall, own) : null;
    const answer = { recall: known && known.adsSeen > 0 ? known : null, lessons, similar: similar ?? [] };
    return { ...answer, text: recallText(answer, rules, names ?? new Map()) };
  } catch (e) {
    reportError(e, "recall", { workspaceId: i.workspaceId });
    return EMPTY;
  }
}

function timer(ms: number) {
  let stop = () => undefined as void;
  const limit = new Promise<never>((_, reject) => { const t = setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms); stop = () => clearTimeout(t); });
  limit.catch(() => undefined);
  return { race: <T>(job: PromiseLike<T>): Promise<T> => Promise.race([job, limit]), stop };
}

export const frameworkNames = () => cached("learning:frameworks", async (): Promise<Map<string, string>> => new Map(must(await serviceDb().from("frameworks").select("key, name")).map((f) => [f.key, f.name])));

async function lessonsOf(i: RecallAsk, branch: string): Promise<KnownLesson[]> {
  const db = serviceDb();
  const [rows, examples] = await Promise.all([
    learningDb(db).from("lessons").select("*").eq("workspace_id", i.workspaceId).eq("brand_id", i.brandId).eq("branch", branch).order("updated_at", { ascending: false }).limit(200).then(must),
    db.from("campaigns").select("id").eq("workspace_id", i.workspaceId).eq("brand_id", i.brandId).eq("is_history", true).limit(200).then(must),
  ]);
  const made = new Set(examples.map((c) => c.id));
  return rows.map((l) => (l.campaign_id && made.has(l.campaign_id) ? { ...l, example: true } : l));
}

/** The brand's own lessons before the ones from example campaigns, then those for these platforms, then the ones that make the most difference. */
export function pickLessons(lessons: KnownLesson[], i: { audience: string; platforms: string[] }, max: number): KnownLesson[] {
  const audience = i.audience.toLowerCase();
  const fit = (l: KnownLesson) => (l.example ? -10 : 0) + (l.platform ? 1 : 0) + (l.audience && audience.includes(l.audience.toLowerCase()) ? 2 : 0) + (l.confidence === "clear" ? 1 : 0) + Math.min(1, Math.abs(Number(l.effect ?? 0)));
  return lessons.filter((l) => !l.platform || i.platforms.length === 0 || i.platforms.includes(l.platform)).sort((a, b) => fit(b) - fit(a)).slice(0, max);
}

/** The graph hears about a switched-off lesson a little later than the screen, so it is taken out here as well. */
export function withoutSwitchedOff(recall: RecallResponse, lessons: Pick<LessonRow, "id" | "trait" | "value" | "enabled">[]): RecallResponse {
  const pair = (trait: string | null, value: string | null) => `${trait}|${value}`;
  const on = new Set(lessons.filter((l) => l.enabled && l.trait).map((l) => pair(l.trait, l.value))), off = new Set(lessons.filter((l) => !l.enabled && l.trait).map((l) => pair(l.trait, l.value)).filter((p) => !on.has(p)));
  const ids = new Set(lessons.filter((l) => !l.enabled).map((l) => l.id)), keep = (t: { trait: string; value: string }) => !off.has(pair(t.trait, t.value));
  return { ...recall, winning: recall.winning.filter(keep), losing: recall.losing.filter(keep), insights: recall.insights.filter((x) => !ids.has(x.id)) };
}

/** Ads of this brand that were about the same thing and beat its average. */
async function similarWinners(i: RecallAsk, source: string, rules: LearningRules, embed: (texts: string[]) => Promise<number[][]>): Promise<SimilarAd[]> {
  const { similarAds, minSimilarity } = rules.recall;
  if (similarAds === 0 || !i.audience.trim()) return [];
  const db = serviceDb();
  // Nothing to compare with yet, so the embedding is not asked for
  const some = must(await db.from("ads").select("id").eq("brand_id", i.brandId).eq("workspace_id", i.workspaceId).not("embedding", "is", null).limit(1));
  if (some.length === 0) return [];
  const [vector] = await embed([i.audience.slice(0, 1000)]);
  if (!vector) return [];
  const found = must(await db.rpc("match_ads", { p_brand: i.brandId, p_embedding: `[${vector.join(",")}]`, p_limit: similarAds * 3, p_source: source }));
  const best = found.filter((f) => Number(f.quality_index) > 1 && Number(f.similarity) >= minSimilarity).slice(0, similarAds);
  if (best.length === 0) return [];
  const ads = must(await db.from("ads").select("id, name, copy, concepts (draft)").eq("workspace_id", i.workspaceId).in("id", best.map((b) => b.ad_id)));
  return best.flatMap((b) => { const ad = ads.find((a) => a.id === b.ad_id); return ad ? [{ adId: ad.id, hook: hookOf(ad), index: round(Number(b.quality_index)) }] : []; });
}

type AdWords = { name: string; copy: unknown; concepts: { draft: unknown } | null };
export const hookOf = (ad: AdWords): string => ((ad.concepts?.draft as ConceptDraft | null)?.hook ?? (ad.copy as AdCopy | null)?.overlay?.headline ?? ad.name).trim();
const round = (n: number) => Math.round(n * 100) / 100;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** Short and only what results support: every line carries how many ads it rests on. */
export function recallText(i: Omit<Recalled, "text"> & { lessons: Pick<KnownLesson, "text" | "next_time" | "confidence" | "example">[] }, rules: LearningRules, names: ReadonlyMap<string, string>): string {
  const out: string[] = [], r = i.recall, max = rules.recall.traits;
  const told = (title: string, lessons: typeof i.lessons) => { if (lessons.length) out.push(`${title}:\n${lessons.map((l) => `- ${oneLine(l.text)}${l.next_time ? ` Next time: ${oneLine(l.next_time)}` : ""}${l.confidence === "early" ? " (An early sign, not proven yet.)" : ""}`).join("\n")}`); };
  told("Lessons from this brand's own finished campaigns", i.lessons.filter((l) => !l.example));
  told("Lessons from made-up example campaigns, not from ads this brand ran", i.lessons.filter((l) => l.example));
  if (r) {
    const line = (t: RecallResponse["winning"][number]) => `- ${capital(traitWords(t.trait, t.value, names))}: ${t.index.toFixed(2)} times this brand's average, and ${t.wins} of ${t.ads} beat it${t.platforms.length ? ` (${t.platforms.join(", ")})` : ""}`;
    if (r.winning.length) out.push(`Did better in ${r.adsSeen} past ads:\n${r.winning.slice(0, max).map(line).join("\n")}`);
    if (r.losing.length) out.push(`Did worse in ${r.adsSeen} past ads:\n${r.losing.slice(0, max).map(line).join("\n")}`);
    if (r.untried.length) out.push(`Never tried by this brand: ${r.untried.filter((u) => u.value !== "false").slice(0, max * 2).map((u) => traitWords(u.trait, u.value, names)).join("; ")}`);
    if (r.objections.length) out.push(`What test buyers said held them back:\n${r.objections.slice(0, max).map((o) => `- "${oneLine(o)}"`).join("\n")}`);
  }
  if (i.similar.length) out.push(`Past ads on the same subject that won:\n${i.similar.map((s) => `- "${oneLine(s.hook)}" (${s.index.toFixed(2)} times this brand's average)`).join("\n")}`);
  return out.join("\n\n");
}
