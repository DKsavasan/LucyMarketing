import "server-only";
import { must, ok, type Json, type Row } from "@marketone/core/db";
import { assetPlan } from "./aspects.ts";
import { metaOf } from "./asset-meta.ts";
import type { GenContext, GenDeps } from "./context.ts";
import { rejoinFilm } from "./film.ts";
import { stableId } from "./ids.ts";
import { adConcept } from "./look.ts";
import { mark } from "./pictures.ts";
import { asJson } from "./record.ts";
import { composeImages } from "./render.ts";

const KEPT = ["copy", "visual_spec", "video_script", "traits", "critic", "critic_attempts", "error", "name", "fact_ids", "prompt_versions", "why", "status"] as const;
/** How an ad was before a change, so a change that does not work out can be taken back whole. */
export type Before = Pick<Row<"ads">, (typeof KEPT)[number]>;
export const beforeOf = (ad: Row<"ads">): Before => Object.fromEntries(KEPT.map((k) => [k, ad[k]])) as Before;

export async function familyVersion(deps: GenDeps, ad: Row<"ads">): Promise<number> {
  const root = ad.based_on_ad_id ?? ad.id;
  const rows = ok(await deps.db.from("ads").select("version").or(`id.eq.${root},based_on_ad_id.eq.${root}`)) ?? [];
  return Math.max(ad.version, ...rows.map((r) => r.version));
}

/** A copy of an ad to change, with its own files, so one that is running keeps running as it is. */
export async function newVersion(deps: GenDeps, source: Row<"ads">, o: { key: string; version: number; why: string }): Promise<string> {
  const id = stableId("version", source.id, o.key);
  const { created_at: _c, updated_at: _u, approved_at: _a, approved_by: _b, judge_score: _j, judge_rank: _r, ...rest } = source;
  ok(await deps.db.from("ads").upsert({
    ...rest, id, based_on_ad_id: source.based_on_ad_id ?? source.id, version: o.version, status: "generating", why: asJson([o.why]), copy: rest.copy ?? undefined, visual_spec: rest.visual_spec ?? undefined, video_script: rest.video_script ?? undefined, traits: rest.traits ?? undefined, critic: rest.critic ?? undefined,
  }, { onConflict: "id", ignoreDuplicates: true }));
  const files = ok(await deps.db.from("assets").select("*").eq("ad_id", source.id).eq("status", "ready").in("kind", ["raw_image", "raw_video", "audio", "music"])) ?? [];
  if (files.length) ok(await deps.db.from("assets").upsert(files.map(({ created_at: _made, ...f }) => ({ ...f, id: stableId(id, f.id), ad_id: id, cost_usd: 0, request_id: null, cache_key: null, source_asset_ids: [f.id], params: f.params ?? {} })), { onConflict: "id", ignoreDuplicates: true }));
  return id;
}

/** Puts an ad back the way it was, words and pictures, and redraws it. */
export async function putBack(deps: GenDeps, ctx: GenContext, adId: string, before: Before, version: number): Promise<void> {
  const { copy, visual_spec, video_script, traits, critic, why, prompt_versions, ...plain } = before;
  ok(await deps.db.from("ads").update({ ...plain, copy, visual_spec, video_script, traits, critic, why: why as NonNullable<Json>, prompt_versions: prompt_versions as NonNullable<Json> }).eq("id", adId));
  const made = ok(await deps.db.from("assets").select("id, params").eq("ad_id", adId).in("kind", ["raw_image", "raw_video", "audio", "music"])) ?? [];
  const mine = made.filter((r) => (metaOf(r).attempt ?? 0) >= version * 10 && !metaOf(r).rejected).map((r) => r.id);
  await mark(deps, mine, { rejected: true });
  const { concept, ad } = await adConcept(deps, adId);
  if (!ad.visual_spec || !ad.copy || ad.format === "text") return;
  await composeImages(deps, ctx, adId, assetPlan(ctx, concept.format));
  if (ad.format === "video") await rejoinFilm(deps, ctx, adId);
}

/** Ads a platform already knows about cannot be changed in place. */
export async function isOnPlatform(deps: Pick<GenDeps, "db">, adId: string): Promise<boolean> {
  return (ok(await deps.db.from("platform_entities").select("id").eq("ad_id", adId).limit(1)) ?? []).length > 0;
}

/** True when the ad was finished another way, so "try the pictures again" has something to do. */
export async function hasStandIn(deps: GenDeps, ctx: GenContext, ad: Row<"ads">): Promise<{ pictures: boolean; film: boolean }> {
  const files = ok(await deps.db.from("assets").select("kind, status, position, params").eq("ad_id", ad.id).in("kind", ["raw_image", "video"])) ?? [];
  const own = files.some((f) => f.kind === "raw_image" && f.status === "ready" && f.position < 100 && !metaOf(f).rejected && metaOf(f).stage === "own_photo");
  const finished = files.some((f) => f.kind === "raw_image" && f.status === "ready" && f.position < 100 && !metaOf(f).rejected && metaOf(f).stage === "final");
  return { pictures: ad.format !== "text" && !ctx.brand.settings.ownPhotosOnly && (own || !finished), film: ad.format === "video" && !files.some((f) => f.kind === "video" && f.status === "ready") };
}

/** The change itself broke. A new version that never finished is put away, and the original stays as it was. */
export async function markRedoFailed(deps: Pick<GenDeps, "db">, i: { workspaceId: string; adId: string }, message: string): Promise<void> {
  ok(await deps.db.from("ads").update({ status: "archived" }).eq("workspace_id", i.workspaceId).eq("based_on_ad_id", i.adId).eq("status", "generating"));
  ok(await deps.db.from("ads").update({ status: "failed", error: message }).eq("workspace_id", i.workspaceId).eq("id", i.adId).eq("status", "generating"));
}
