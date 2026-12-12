import "server-only";
import { Platform, type AdFormat, type BroxItem, type BroxItemResult, type VisualSpec } from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import { signedUrls } from "@/server/media.ts";
import { assetPlan } from "./aspects.ts";
import { draftOf, recallOf, traitsOfIdea } from "./concepts.ts";
import { groupOf, type GenContext, type GenDeps } from "./context.ts";
import { copyOf, nameFor } from "./copy.ts";
import { scriptOf } from "./critic.ts";
import { stableId } from "./ids.ts";
import { describeLook, pictureCount } from "./look.ts";
import { subjectPhotos } from "./photos.ts";
import { judgeWeight, keptBackReason, pastResult, pick, score, type Candidate, type GradeRow, type Scored } from "./rank.ts";
import { asJson } from "./record.ts";
import { adPrice, budgetOf, capNotice } from "./spend.ts";

export interface IdeaCandidate extends Candidate { row: Row<"concepts"> }

async function weightOf(deps: GenDeps, ctx: GenContext, round: 1 | 2): Promise<number> {
  const grades = ok(await deps.db.from("judge_grades").select("sector, platform, round, comparisons, weight, created_at").eq("workspace_id", ctx.workspace.id).order("created_at", { ascending: false }).limit(200)) ?? [];
  const sector = ctx.sector?.key;
  return judgeWeight({ sectorPrior: ctx.sector ? Number(ctx.sector.brox_prior) : null, grades: grades.filter((g) => !sector || g.sector === sector).map((g) => ({ ...g, weight: Number(g.weight) })) as GradeRow[], platforms: ctx.platforms, round });
}

/** Every idea that is still in play, with what the test audience and this brand's own past say about it. */
export async function rankIdeas(deps: GenDeps, ctx: GenContext, groupId: string): Promise<Scored<IdeaCandidate>[]> {
  const g = groupOf(ctx, groupId);
  const [rows, scores, recall, weight] = await Promise.all([
    deps.db.from("concepts").select("*").eq("group_id", groupId).neq("status", "rejected").order("position").then(must),
    deps.db.from("judge_scores").select("concept_id, result").eq("group_id", groupId).eq("round", 1).then(ok),
    recallOf(ctx, g), weightOf(deps, ctx, 1),
  ]);
  const candidates = rows.map((row): IdeaCandidate => {
    const d = draftOf(row);
    return { id: row.id, row, angle: d.angle, framework: d.frameworkKey, format: d.format, explores: row.explores, hook: d.hook, judge: (scores?.find((s) => s.concept_id === row.id)?.result ?? null) as unknown as BroxItemResult | null, past: pastResult(traitsOfIdea(ctx, d), recall.recall) };
  });
  return score(candidates, { weight, understoodFloor: ctx.settings.understoodFloor });
}

/** Round 1 reads ideas as text: the hook, the offer and a description of the picture, placed on the platform the idea suits first. */
export async function ideaItems(deps: GenDeps, ctx: GenContext, groupId: string): Promise<BroxItem[]> {
  const rows = must(await deps.db.from("concepts").select("*").eq("group_id", groupId).neq("status", "rejected").order("position").limit(12));
  return rows.map((row, i) => {
    const d = draftOf(row);
    const fits = ctx.platforms.filter((p) => ctx.platformFormats[p]?.includes(d.format));
    const on = fits.length ? fits : ctx.platforms;
    return { itemId: row.id, platform: on[i % on.length] as Platform, headline: d.hook, body: d.offer, offer: d.offer, button: d.button, visualDescription: d.visualIdea, imageUrls: [], script: null, intendedMessage: `${d.hook} ${d.offer}` };
  });
}

/** How many ads this group gets: what the plan asks for, a little spare, and never more than the budget allows. */
export async function adCounts(deps: GenDeps, ctx: GenContext): Promise<{ wanted: number; build: number; videos: number; stopped: string | null }> {
  const wanted = ctx.plan.adsPerGroup;
  const formats = new Set(ctx.platforms.flatMap((p) => ctx.platformFormats[p] ?? []));
  const onlyVideo = formats.size > 0 && [...formats].every((f) => f === "video");
  const videos = onlyVideo ? wanted : formats.has("video") ? Math.min(ctx.settings.videosPerGroup, wanted) : 0;
  const spare = onlyVideo ? 0 : ctx.settings.sparePerGroup;
  const still = assetPlan(ctx, "image").masters.length || 1;
  const withPhotos = subjectPhotos(ctx, "").length > 0, ownOnly = ctx.brand.settings.ownPhotosOnly;
  const size = (format: AdFormat) => ({ masters: format === "text" ? 0 : Math.max(1, still), positions: pictureCount(ctx, format), withPhotos, ownOnly, shots: ctx.settings.maxShots, videoSeconds: format === "video" ? ctx.settings.maxVideoSeconds : 0 });
  const [stillPrice, videoPrice, budget] = await Promise.all([adPrice(deps, size("image")), adPrice(deps, size("video")), budgetOf(ctx)]);
  const share = budget.left / Math.max(1, ctx.groups.length);
  let build = 0, spent = 0;
  for (; build < wanted + spare; build++) {
    const next = build < videos ? videoPrice : stillPrice;
    if (spent + next > share) break;
    spent += next;
  }
  return { wanted, build, videos: Math.min(videos, build), stopped: build < wanted ? capNotice(budget.cap) : null };
}

/** Chooses what gets made. At most the planned number of films, something for every platform, and something new to learn from. */
export function chooseIdeas(ctx: Pick<GenContext, "platforms" | "platformFormats" | "settings">, scored: Scored<IdeaCandidate>[], o: { build: number; videos: number }): Scored<IdeaCandidate>[] {
  const films = scored.filter((s) => s.candidate.format === "video"), rest = scored.filter((s) => s.candidate.format !== "video");
  const formats = ctx.platforms.map((p) => ctx.platformFormats[p] ?? []);
  const stillCount = o.build - o.videos;
  const chosenFilms = pick(films, { count: o.videos, exploreShare: 0, mustCover: [] });
  const coveredByFilm = chosenFilms.length > 0;
  const mustCover = formats.filter((f) => f.length > 0 && !(coveredByFilm && f.includes("video"))).map((f) => f.filter((x) => x !== "video")).filter((f) => f.length > 0);
  const chosen = [...chosenFilms, ...pick(rest, { count: stillCount, exploreShare: ctx.settings.exploreShare, mustCover })];
  // Too few of one kind: the best of what is left fills the places, films only when nothing else can run
  const left = scored.filter((s) => !s.misread && !chosen.includes(s) && s.candidate.format !== "video");
  while (chosen.length < o.build && left.length) chosen.push(left.shift() as Scored<IdeaCandidate>);
  return chosen;
}

export interface Chosen { /** Ads to make now. */ adIds: string[]; /** Ads that were finished earlier and still compete. */ keep: string[]; wanted: number; stopped: string | null }
/** Picks the ideas to make, writes down why the others wait, and opens a row for every ad. */
export async function openAds(deps: GenDeps, ctx: GenContext, groupId: string): Promise<Chosen> {
  const counts = await adCounts(deps, ctx);
  const existing = ok(await deps.db.from("ads").select("id, status, concept_id").eq("group_id", groupId).is("based_on_ad_id", null).neq("status", "archived")) ?? [];
  const approved = existing.filter((a) => a.status === "approved"), keep = existing.filter((a) => a.status === "ready" || a.status === "runner_up");
  const wanted = Math.max(0, counts.wanted - approved.length);
  if (wanted === 0) return { adIds: [], keep: [], wanted: 0, stopped: null };
  if (keep.length >= wanted) return { adIds: [], keep: keep.map((a) => a.id), wanted, stopped: null };
  const used = new Set(existing.filter((a) => a.status !== "generating" && a.status !== "failed").map((a) => a.concept_id));
  const scored = (await rankIdeas(deps, ctx, groupId)).filter((s) => !used.has(s.candidate.id));
  const left = used.size ? Math.min(counts.build, wanted - keep.length + ctx.settings.sparePerGroup) : counts.build;
  const chosen = chooseIdeas(ctx, scored, { build: left, videos: Math.min(left, used.size ? 0 : counts.videos) });
  const last = chosen.at(-1);
  await Promise.all(scored.map((s, i) => {
    const on = chosen.includes(s);
    return deps.db.from("concepts").update({ status: on ? "selected" : "runner_up", score: Math.round(s.total * 1000) / 1000, rank: i + 1, draft: asJson({ ...draftOf(s.candidate.row), reason: on ? undefined : keptBackReason(s, last) }) }).eq("id", s.candidate.id).then(ok);
  }));
  const adIds = await createAds(deps, ctx, chosen.map((c) => c.candidate.row));
  // A picture started early for an idea that was not picked steps aside; its files are used again if the idea is swapped in
  const stray = existing.filter((a) => a.status === "generating" && !adIds.includes(a.id)).map((a) => a.id);
  if (stray.length) ok(await deps.db.from("ads").update({ status: "archived" }).in("id", stray));
  return { adIds, keep: keep.map((a) => a.id), wanted, stopped: counts.stopped };
}

export const adIdOf = (conceptId: string): string => stableId("ad", conceptId);
export async function createAds(deps: GenDeps, ctx: GenContext, concepts: Row<"concepts">[]): Promise<string[]> {
  if (!concepts.length) return [];
  ok(await deps.db.from("ads").upsert(concepts.map((c) => {
    const d = draftOf(c);
    return { id: adIdOf(c.id), workspace_id: ctx.workspace.id, brand_id: ctx.brand.brand.id, campaign_id: ctx.campaign.id, group_id: c.group_id, concept_id: c.id, name: nameFor(d.hook), format: d.format, explores: c.explores, fact_ids: d.factIds, prompt_versions: asJson(d.promptVersion ? { concepts: d.promptVersion } : {}) };
  }), { onConflict: "id", ignoreDuplicates: true }));
  const ids = concepts.map((c) => adIdOf(c.id));
  ok(await deps.db.from("ads").update({ status: "generating", error: null }).in("id", ids).in("status", ["archived", "failed"]));
  return ids;
}

/** The ideas worth starting on before the audience test is back: the ones this brand's own record likes best. */
export async function openEarly(deps: GenDeps, ctx: GenContext, groupId: string): Promise<string[]> {
  if (ctx.settings.earlyPerGroup === 0) return [];
  const had = ok(await deps.db.from("ads").select("id").eq("group_id", groupId).limit(1)) ?? [];
  if (had.length) return [];
  const counts = await adCounts(deps, ctx);
  if (counts.build < counts.wanted) return [];
  const ideas = (await rankIdeas(deps, ctx, groupId)).filter((s) => s.candidate.format !== "video" && s.candidate.format !== "text");
  return createAds(deps, ctx, ideas.slice(0, ctx.settings.earlyPerGroup).map((s) => s.candidate.row));
}

/** The next best idea that has not been made yet, when one that was chosen did not work out. */
export async function openReplacements(deps: GenDeps, ctx: GenContext, groupId: string, count: number): Promise<string[]> {
  if (count <= 0) return [];
  const { left, cap } = await budgetOf(ctx);
  if (left <= 0) throw new Error(capNotice(cap));
  const rows = ok(await deps.db.from("concepts").select("*").eq("group_id", groupId).eq("status", "runner_up").order("rank")) ?? [];
  const next = rows.filter((r) => draftOf(r).format !== "video").slice(0, count);
  if (next.length) ok(await deps.db.from("concepts").update({ status: "selected" }).in("id", next.map((r) => r.id)));
  return createAds(deps, ctx, next);
}

/** Round 2 sees the finished ad: the platform's own words, the picture, and for a film its key frames or script. */
export async function adItems(deps: GenDeps, ctx: GenContext, adIds: string[]): Promise<BroxItem[]> {
  const [ads, files] = await Promise.all([
    deps.db.from("ads").select("*").in("id", adIds).order("id").then(must),
    deps.db.from("assets").select("ad_id, kind, position, storage_path, aspect").in("ad_id", adIds).in("kind", ["image", "carousel_frame"]).eq("status", "ready").order("position").then(ok),
  ]);
  const shown = (files ?? []).filter((f) => f.position < 4 && f.storage_path);
  const urls = await signedUrls(shown.map((f) => f.storage_path));
  return ads.map((ad, i) => {
    const copy = copyOf(ad), script = scriptOf(ad), spec = ad.visual_spec as unknown as VisualSpec | null;
    const on = Object.keys(copy.platforms) as Platform[];
    const platform = on[i % Math.max(1, on.length)] ?? (ctx.platforms[0] as Platform);
    const text = copy.platforms[platform] ?? Object.values(copy.platforms)[0];
    const mine = shown.filter((f) => f.ad_id === ad.id), aspect = mine[0]?.aspect;
    const overlay = [copy.overlay.headline, copy.overlay.sub, copy.overlay.price].filter(Boolean).join(", ");
    return {
      itemId: ad.id, platform, headline: text?.headline || copy.overlay.headline, body: text?.body ?? "", offer: copy.overlay.price ?? null, button: text?.button ?? null, imageUrls: mine.filter((f) => f.aspect === aspect).map((f) => urls[f.storage_path as string]).filter((u): u is string => !!u),
      visualDescription: spec ? `${describeLook(spec)} On it: "${overlay}".` : overlay, script: script ? script.shots.map((s) => `${s.visual} Voice: "${s.voiceover}"`).join(" ") : null, intendedMessage: `${copy.overlay.headline} ${text?.body ?? ""}`.trim(),
    };
  });
}
export { weightOf };
