import "server-only";
import { must, ok, type Db, type Json, type Row } from "@marketone/core/db";
import { metaOf } from "./asset-meta.ts";
import { asJson } from "./record.ts";
import { masters } from "./render.ts";

/** An ad as people see it: its words, its script, and the files its pictures and film are made from. */
export interface Shown { copy: Json | null; script: Json | null; pictures: string[]; clips: string[] }
/** What the test audience saw, with the score they gave. Kept only while the ad is no longer that ad. */
interface Tested extends Shown { score: number | null; /** When the ad last changed. A score given after this is about the ad as it is now. */ at: string }

export async function shownNow(db: Db, adId: string): Promise<Shown> {
  const [ad, files] = await Promise.all([
    db.from("ads").select("copy, video_script").eq("id", adId).single().then(must),
    db.from("assets").select("*").eq("ad_id", adId).in("kind", ["raw_image", "raw_video"]).eq("status", "ready").then(ok),
  ]);
  const images = (files ?? []).filter((f) => f.kind === "raw_image" && f.position < 100), clips = (files ?? []).filter((f) => f.kind === "raw_video" && !metaOf(f).rejected);
  const places = (list: Row<"assets">[]) => [...new Set(list.map((f) => f.position))];
  const newest = (position: number) => clips.filter((c) => c.position === position).sort((a, b) => (metaOf(b).attempt ?? 0) - (metaOf(a).attempt ?? 0))[0]!.id;
  return { copy: ad.copy, script: ad.video_script, pictures: places(images).flatMap((p) => masters(images, p).map((f) => f.id)).sort(), clips: places(clips).map(newest).sort() };
}

/** The same whatever the order of its keys. An empty field and a missing one read alike. */
const flat = (v: unknown): unknown => (Array.isArray(v) ? v.map(flat) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== "").sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, flat(x)])) : v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(flat(a)) === JSON.stringify(flat(b));
/** A film that only arrived after the test is the one they read the script of, so it does not count as a change. */
export const sameAd = (was: Shown, is: Shown): boolean => same(was.copy, is.copy) && same(was.script, is.script) && same(was.pictures, is.pictures) && (!was.clips.length || same(was.clips, is.clips));

/** Called after every change in place, with the ad as it was before. A score steps aside when the ad is no longer the one people were shown, and comes back when the change is taken back. */
export async function settleScore(db: Db, adId: string, before: Shown): Promise<void> {
  const [ad, now] = await Promise.all([db.from("ads").select("tested, judge_score, based_on_ad_id, concept_id").eq("id", adId).single().then(must), shownNow(db, adId)]);
  const tested = ad.tested as unknown as Tested | null, at = new Date().toISOString();
  if (tested) ok(await db.from("ads").update(sameAd(tested, now) ? { tested: null, judge_score: tested.score } : { tested: asJson({ ...tested, at }) }).eq("id", adId));
  else if (!sameAd(before, now) && (ad.judge_score !== null || (await ideaScored(db, ad)))) ok(await db.from("ads").update({ tested: asJson({ ...before, score: ad.judge_score === null ? null : Number(ad.judge_score), at } satisfies Tested), judge_score: null }).eq("id", adId));
}
/** An ad that was not tested itself shows what people said about its idea. */
const ideaScored = async (db: Db, ad: Pick<Row<"ads">, "based_on_ad_id" | "concept_id">): Promise<boolean> =>
  !ad.based_on_ad_id && !!ad.concept_id && (ok(await db.from("judge_scores").select("id").eq("concept_id", ad.concept_id).limit(1)) ?? []).length > 0;

/** Whether a score is about the ad as it is now. */
export const countsFor = (ad: Pick<Row<"ads">, "tested">, scoredAt: string): boolean => ad.tested === null || Date.parse(scoredAt) > Date.parse((ad.tested as unknown as Tested).at);
