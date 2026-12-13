import "server-only";
import { conceptsFromLlm, ConceptsLlm, cosineSimilarity, phraseSheet, trigramSimilarity, type AdFormat, type ConceptDraft, type RecallResponse } from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import { recallFor } from "@/server/learning/recall.ts";
import { memo } from "@/server/memo.ts";
import { platformsFor } from "./aspects.ts";
import { groupOf, type GenContext, type GenDeps, type Group } from "./context.ts";
import { stableId } from "./ids.ts";
import { withoutLabels } from "./labels.ts";
import * as m from "./material.ts";
import { unseenProduct } from "./photos.ts";
import { adText, asJson, fromVector, toVector } from "./record.ts";

/** What earlier campaigns taught us, as recallFor returns it. */
export interface Recall { recall: RecallResponse | null; similar: { adId: string; hook: string; index: number }[]; text: string }
const recalls = memo<Recall>(60_000, 100);
export const recallOf = (ctx: GenContext, g: Group): Promise<Recall> =>
  recalls.get(`${ctx.campaign.id}:${g.row.id}`, () => recallFor({ workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id, audience: g.row.name, platforms: ctx.platforms, goal: ctx.plan.goal }));

export type SavedDraft = ConceptDraft & { reason?: string; promptVersion?: number; /** Close to another idea, and kept because there would be too few without it. */ close?: boolean };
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
/** The first number no earlier call has used, so a later try writes new ideas instead of finding the old ones again. */
export async function nextCall(deps: GenDeps, groupId: string, atLeast: number): Promise<number> {
  const last = ok(await deps.db.from("concepts").select("position").eq("group_id", groupId).order("position", { ascending: false }).limit(1))?.[0];
  return Math.max(atLeast, last ? Math.floor(last.position / SLOTS) + 1 : 0);
}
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
      ...vars, count: String(o.count), exploreCount: String(o.explores), today: ctx.plan.startsOn, language: m.languageOf(ctx, g), campaign: [m.campaignText(ctx), unseenProduct(ctx) ? "There is no photo of the product." : ""].filter(Boolean).join("\n"), audience: m.audienceText(g), phrases: phrases.text,
      frameworks: m.frameworkText(frameworks), playbook: m.playbookText(ctx), formats: mix.map((f) => `${f.count} ${f.format} (${platformsFor(ctx, f.format).join(", ")})`).join("; "), market: m.marketText(ctx), recall: m.memoryText(recall.recall, recall.text),
      banned: m.bannedText(ctx), taken: taken.length ? [...new Set(taken)].map((h) => `- ${h}`).join("\n") : "None.",
    },
  });
  const { concepts: made, dropped } = conceptsFromLlm(r.object, { facts, phrases, frameworks: ctx.frameworks }, { count: o.count, exploreShare: ctx.settings.exploreShare });
  const concepts = made.map((c) => ({ ...c, hook: withoutLabels(c.hook), offer: withoutLabels(c.offer) }));
  const vectors = await embed(deps, concepts.map((c) => adText(c, null)));
  const allowed = mix.map((f) => f.format);
  if (concepts.length) ok(await deps.db.from("concepts").upsert(concepts.slice(0, SLOTS).map((concept, i) => ({
    id: stableId("concept", groupId, o.call, i), workspace_id: ctx.workspace.id, campaign_id: ctx.campaign.id, group_id: groupId, framework_key: concept.frameworkKey, explores: concept.explores, position: o.call * SLOTS + i,
    draft: asJson({ ...concept, format: allowed.includes(concept.format) ? concept.format : allowed[0], promptVersion: r.promptVersion.version }), embedding: vectors?.[i] ? toVector(vectors[i]) : null,
  })), { onConflict: "id" }));
  return { saved: concepts.length, dropped: dropped.length };
}

export interface Settled { kept: number; repeats: number; /** How many more to write. */ missing: number; missingNew: number; /** How many ads would stay unmade with the ideas there are. */ short: number }
const DONE = ["ready", "approved", "runner_up"];
/** Sets aside ideas that repeat another one or an ad this brand already ran, and says what is still missing. */
export async function settleConcepts(deps: GenDeps, ctx: GenContext, groupId: string): Promise<Settled> {
  const [{ rows, ads, started }, past] = await Promise.all([ideasOf(deps, groupId), pastAds(deps, ctx)]), finished = new Set(ads.filter((a) => a.status !== "generating").map((a) => a.concept_id));
  const kept: Idea[] = [], repeats: { row: Row<"concepts">; reason: string }[] = [];
  for (const idea of rows.filter((r) => r.row.status !== "rejected")) {
    const { row, draft, vector } = idea;
    if (draft.close || finished.has(row.id)) { kept.push(idea); continue; }
    const twin = kept.find((k) => tooClose(draft, vector, k.draft, k.vector, ctx.settings.sameIdea));
    const old = twin ? null : past.find((p) => vector && p.vector && cosineSimilarity(vector, p.vector) >= ctx.settings.sameAsPastAd);
    if (twin) repeats.push({ row, reason: `Nearly the same idea as "${twin.draft.hook}".` });
    else if (old) repeats.push({ row, reason: `Nearly the same as an ad you already made: "${old.name}".` });
    else kept.push(idea);
  }
  await Promise.all(repeats.map(({ row, reason }) => deps.db.from("concepts").update({ status: "rejected", draft: asJson({ ...draftOf(row), reason }) }).eq("id", row.id).then(ok)));
  const explores = kept.filter((k) => k.row.explores).length, short = shortOf(ctx, ads, kept, started), rejected = repeats.length + rows.filter((r) => r.row.status === "rejected").length;
  // On a later try only the ads that are missing count, so a finished campaign never pays for ideas it has no use for
  if (finished.size) return { kept: kept.length, repeats: rejected, missing: short ? short + ctx.settings.sparePerGroup : 0, missingNew: 0, short };
  return { kept: kept.length, repeats: rejected, missing: kept.length < Math.min(ctx.settings.fewestConcepts, ctx.settings.conceptsPerGroup) ? ctx.settings.conceptsPerGroup - kept.length : 0, missingNew: Math.max(0, Math.ceil(kept.length * ctx.settings.exploreShare) - explores), short };
}

/**
 * A brand with one or two facts can only say so much, and the same fact told another way still makes another ad. When too few ideas are left for the ads
 * that were asked for, the repeats that open differently and argue differently come back, the least alike first.
 */
export async function bringBack(deps: GenDeps, ctx: GenContext, groupId: string): Promise<Settled> {
  const { rows, ads, started } = await ideasOf(deps, groupId);
  const kept = rows.filter((r) => r.row.status !== "rejected"), out = rows.filter((r) => r.row.status === "rejected");
  for (let left = shortOf(ctx, ads, kept, started); left > 0; left--) {
    const next = out.filter((r) => !kept.some((k) => sameTelling(r.draft, k.draft))).map((r) => ({ r, near: Math.max(0, ...kept.map((k) => likeness(r, k))) })).sort((a, b) => a.near - b.near || a.r.row.position - b.r.row.position)[0]?.r;
    if (!next) break;
    const { reason: _, ...draft } = next.draft;
    ok(await deps.db.from("concepts").update({ status: "candidate", draft: asJson({ ...draft, close: true }) }).eq("id", next.row.id));
    out.splice(out.indexOf(next), 1);
    kept.push(next);
  }
  return { kept: kept.length, repeats: out.length, missing: 0, missingNew: 0, short: shortOf(ctx, ads, kept, started) };
}

interface Idea { row: Row<"concepts">; draft: SavedDraft; vector: number[] | null }
async function ideasOf(deps: GenDeps, groupId: string) {
  const ads = ok(await deps.db.from("ads").select("concept_id, status, based_on_ad_id").eq("group_id", groupId).neq("status", "archived")) ?? [], started = new Set(ads.map((a) => a.concept_id));
  // An idea whose picture is already being made stays, and the one that repeats it goes
  const rows = must(await deps.db.from("concepts").select("*").eq("group_id", groupId).order("position")).sort((a, b) => Number(started.has(b.id)) - Number(started.has(a.id)) || a.position - b.position).map((row): Idea => ({ row, draft: draftOf(row), vector: fromVector(row.embedding) }));
  return { rows, ads, started };
}
/** The ads this group still needs, with the spare ones, against the ideas nobody has made an ad of yet. One that failed is tried again, so it counts as open. */
function shortOf(ctx: GenContext, ads: { concept_id: string | null; status: string; based_on_ad_id: string | null }[], kept: Idea[], started: Set<string | null>): number {
  const have = ads.filter((a) => DONE.includes(a.status) && a.based_on_ad_id === null).length, need = ctx.plan.adsPerGroup - have;
  const again = new Set(ads.filter((a) => a.status === "failed" || a.status === "generating").map((a) => a.concept_id));
  return need <= 0 ? 0 : Math.max(0, need + ctx.settings.sparePerGroup - kept.filter((k) => !started.has(k.row.id) || again.has(k.row.id)).length);
}

const likeness = (a: Idea, b: Idea): number => Math.max(trigramSimilarity(a.draft.hook, b.draft.hook), a.vector && b.vector ? cosineSimilarity(a.vector, b.vector) : 0);
const plainHook = (d: ConceptDraft): string => (d.hook.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
/** The same opening, or the same argument built the same way. */
export const sameTelling = (a: ConceptDraft, b: ConceptDraft): boolean => plainHook(a) === plainHook(b) || (a.frameworkKey === b.frameworkKey && a.angle === b.angle);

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
