import "server-only";
import { conceptsFromLlm, ConceptsLlm, cosineSimilarity, phraseSheet, trigramSimilarity, type AdFormat, type ConceptDraft, type RecallResponse } from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import { recallFor } from "@/server/learning/recall.ts";
import { memo } from "@/server/memo.ts";
import { platformsFor } from "./aspects.ts";
import { groupOf, type GenContext, type GenDeps, type Group } from "./context.ts";
import { stableId } from "./ids.ts";
import * as m from "./material.ts";
import { adText, asJson, fromVector, toVector } from "./record.ts";

/** What earlier campaigns taught us, as recallFor returns it. */
export interface Recall { recall: RecallResponse | null; similar: { adId: string; hook: string; index: number }[]; text: string }
const recalls = memo<Recall>(60_000, 100);
export const recallOf = (ctx: GenContext, g: Group): Promise<Recall> =>
  recalls.get(`${ctx.campaign.id}:${g.row.id}`, () => recallFor({ workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id, audience: g.row.name, platforms: ctx.platforms, goal: ctx.plan.goal }));

export type SavedDraft = ConceptDraft & { reason?: string; promptVersion?: number };
export const draftOf = (row: Pick<Row<"concepts">, "draft">): SavedDraft => row.draft as unknown as SavedDraft;

/** How many ideas of each kind to ask for, so every platform has enough to choose from. Video is capped because it costs the most. */
export function formatMix(ctx: Pick<GenContext, "platforms" | "platformFormats" | "plan">, count: number): { format: AdFormat; count: number }[] {
  const all = [...new Set(ctx.platforms.flatMap((p) => ctx.platformFormats[p] ?? []))];
  const formats = all.length ? all : ctx.plan.formats;
  const still = formats.filter((f) => f !== "video");
  if (!formats.includes("video")) return spread(still, count);
  if (!still.length) return [{ format: "video", count }];
  const onlyVideo = ctx.platforms.some((p) => (ctx.platformFormats[p] ?? []).length > 0 && (ctx.platformFormats[p] ?? []).every((f) => f === "video"));
  const videos = Math.min(count - 1, Math.max(onlyVideo ? 3 : 2, Math.ceil(count * 0.3)));
  return [{ format: "video" as const, count: videos }, ...spread(still, count - videos)].filter((f) => f.count > 0);
}
const ORDER: AdFormat[] = ["image", "carousel", "text", "video"];
const spread = (formats: AdFormat[], count: number) => [...formats].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  .map((format, i) => ({ format, count: Math.floor(count / formats.length) + (i < count % formats.length ? 1 : 0) })).filter((f) => f.count > 0);

export interface IdeaCall { call: number; count: number; explores: number; formats: AdFormat[] }
/** Splits the work so the calls do not overlap. The mix of formats is planned for the whole group and then dealt out, so small calls do not all ask for a video. */
export function planCalls(ctx: Pick<GenContext, "settings" | "platforms" | "platformFormats" | "plan">): IdeaCall[] {
  const total = ctx.settings.conceptsPerGroup, calls = Math.min(ctx.settings.conceptCalls, Math.max(1, Math.floor(total / 3)));
  const explores = Math.max(1, Math.ceil(total * ctx.settings.exploreShare));
  const deck = formatMix(ctx, total).flatMap((f) => Array.from({ length: f.count }, () => f.format));
  return Array.from({ length: calls }, (_, call) => { const formats = deck.filter((_f, i) => i % calls === call); return { call, count: formats.length, formats, explores: Math.floor(explores / calls) + (call < explores % calls ? 1 : 0) }; });
}

const SLOTS = 20;
/** One call for ideas. What it saves is found again on a replay, so nothing is written or paid for twice. */
export async function writeConcepts(deps: GenDeps, ctx: GenContext, groupId: string, o: { call: number; calls: number; count: number; explores: number; formats?: AdFormat[] }): Promise<{ saved: number; dropped: number }> {
  const g = groupOf(ctx, groupId);
  const rowsSoFar = ok(await deps.db.from("concepts").select("id, draft, position, status").eq("group_id", groupId)) ?? [];
  const mine = rowsSoFar.filter((r) => Math.floor(r.position / SLOTS) === o.call);
  if (mine.length) return { saved: mine.length, dropped: 0 };

  const recall = await recallOf(ctx, g);
  const { cacheable, facts, vars } = m.shared(ctx);
  // Calls that run side by side cannot see each other, so each gets its own share of the buyers' words and of the frameworks
  const said = m.phraseRows(ctx, g), share = <T>(list: T[]) => (o.calls > 1 ? list.filter((_, i) => i % o.calls === o.call % o.calls) : list);
  const phrases = phraseSheet(share(said).length ? share(said) : said);
  const ranked = m.rankFrameworks(ctx);
  const frameworks = share(ranked);
  const mix = o.formats ? [...new Set(o.formats)].map((format) => ({ format, count: o.formats?.filter((f) => f === format).length ?? 0 })) : formatMix(ctx, o.count);
  const elsewhere = o.calls > 1 ? said.filter((_, i) => i % o.calls !== o.call % o.calls).slice(0, 4).map((p) => p.text) : [];
  const taken = [...rowsSoFar.map((r) => draftOf(r).hook), ...recall.similar.slice(0, 5).map((s) => s.hook), ...elsewhere];
  const r = await deps.ai.llm.object({
    task: "concepts", promptKey: "concepts", schema: ConceptsLlm, schemaName: "ConceptsLlm", cacheable, ctx: { workspaceId: ctx.workspace.id, campaignId: ctx.campaign.id },
    vars: {
      ...vars, count: String(o.count), exploreCount: String(o.explores), today: ctx.plan.startsOn, language: m.languageOf(ctx, g), campaign: m.campaignText(ctx), audience: m.audienceText(g), phrases: phrases.text,
      frameworks: m.frameworkText(frameworks), playbook: m.playbookText(ctx), formats: mix.map((f) => `${f.count} ${f.format} (${platformsFor(ctx, f.format).join(", ")})`).join("; "), market: m.marketText(ctx), recall: m.memoryText(recall.recall, recall.text),
      banned: m.bannedText(ctx), taken: taken.length ? [...new Set(taken)].map((h) => `- ${h}`).join("\n") : "None.",
    },
  });
  const { concepts, dropped } = conceptsFromLlm(r.object, { facts, phrases, frameworks: ctx.frameworks }, { count: o.count, exploreShare: ctx.settings.exploreShare });
  const vectors = await embed(deps, concepts.map((c) => adText(c, null)));
  const allowed = mix.map((f) => f.format);
  if (concepts.length) ok(await deps.db.from("concepts").upsert(concepts.slice(0, SLOTS).map((concept, i) => ({
    id: stableId("concept", groupId, o.call, i), workspace_id: ctx.workspace.id, campaign_id: ctx.campaign.id, group_id: groupId, framework_key: concept.frameworkKey, explores: concept.explores, position: o.call * SLOTS + i,
    draft: asJson({ ...concept, format: allowed.includes(concept.format) ? concept.format : allowed[0], promptVersion: r.promptVersion.version }), embedding: vectors?.[i] ? toVector(vectors[i]) : null,
  })), { onConflict: "id" }));
  return { saved: concepts.length, dropped: dropped.length };
}

/** Sets aside ideas that repeat another one or an ad this brand already ran, and says what is still missing. */
export async function settleConcepts(deps: GenDeps, ctx: GenContext, groupId: string): Promise<{ kept: number; repeats: number; missing: number; missingNew: number }> {
  const started = new Set((ok(await deps.db.from("ads").select("concept_id").eq("group_id", groupId)) ?? []).map((a) => a.concept_id));
  // An idea whose picture is already being made stays, and the one that repeats it goes
  const rows = must(await deps.db.from("concepts").select("*").eq("group_id", groupId).order("position")).sort((a, b) => Number(started.has(b.id)) - Number(started.has(a.id)) || a.position - b.position);
  const past = await pastAds(deps, ctx);
  const kept: { row: Row<"concepts">; draft: SavedDraft; vector: number[] | null }[] = [];
  const repeats: { row: Row<"concepts">; reason: string }[] = [];
  for (const row of rows.filter((r) => r.status !== "rejected")) {
    const draft = draftOf(row), vector = fromVector(row.embedding);
    const twin = kept.find((k) => tooClose(draft, vector, k.draft, k.vector, ctx.settings.sameIdea));
    const old = twin ? null : past.find((p) => vector && p.vector && cosineSimilarity(vector, p.vector) >= ctx.settings.sameAsPastAd);
    if (twin) repeats.push({ row, reason: `Nearly the same idea as "${twin.draft.hook}".` });
    else if (old) repeats.push({ row, reason: `Nearly the same as an ad you already made: "${old.name}".` });
    else kept.push({ row, draft, vector });
  }
  await Promise.all(repeats.map(({ row, reason }) => deps.db.from("concepts").update({ status: "rejected", draft: asJson({ ...draftOf(row), reason }) }).eq("id", row.id).then(ok)));
  const explores = kept.filter((k) => k.row.explores).length;
  return { kept: kept.length, repeats: repeats.length + rows.filter((r) => r.status === "rejected").length, missing: kept.length < Math.min(ctx.settings.fewestConcepts, ctx.settings.conceptsPerGroup) ? ctx.settings.conceptsPerGroup - kept.length : 0, missingNew: Math.max(0, Math.ceil(kept.length * ctx.settings.exploreShare) - explores) };
}

/** Two ideas repeat each other when their meaning is nearly the same, or when the hooks share most of their letters. */
export function tooClose(a: ConceptDraft, av: number[] | null, b: ConceptDraft, bv: number[] | null, limit: number): boolean {
  if (trigramSimilarity(a.hook, b.hook) >= 0.7) return true;
  return av !== null && bv !== null ? cosineSimilarity(av, bv) >= limit : trigramSimilarity(adText(a, null), adText(b, null)) >= 0.6;
}

/** Null when the memory service is away: the sameness check then compares letters instead of meaning. */
export async function embed(deps: GenDeps, texts: string[]): Promise<number[][] | null> {
  if (!texts.length) return [];
  return deps.ai.memory.embed(texts).catch(() => null);
}

async function pastAds(deps: GenDeps, ctx: GenContext): Promise<{ id: string; name: string; vector: number[] | null }[]> {
  const rows = ok(await deps.db.from("ads").select("id, name, embedding").eq("brand_id", ctx.brand.brand.id).neq("campaign_id", ctx.campaign.id).in("status", ["ready", "approved"]).not("embedding", "is", null).order("created_at", { ascending: false }).limit(200));
  return (rows ?? []).map((r) => ({ id: r.id, name: r.name, vector: fromVector(r.embedding) }));
}

/** The traits an idea already has before it is made, in the words the learning loop uses. */
export function traitsOfIdea(ctx: Pick<GenContext, "frameworks">, c: ConceptDraft): Record<string, string | boolean> {
  const hook = ctx.frameworks.find((f) => f.key === c.frameworkKey)?.hook_types[0];
  return { framework: c.frameworkKey, format: c.format, angle: c.angle, ...(hook ? { hookType: hook } : {}), concreteOffer: /\d/.test(c.offer), hasPrice: /\p{Sc}\s?\d|\d\s?\p{Sc}/u.test(c.offer) };
}
