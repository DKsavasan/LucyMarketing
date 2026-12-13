import "server-only";
import type { AspectRatio } from "@marketone/core";
import { must, ok, type Json, type Row } from "@marketone/core/db";
import { assetPlan } from "./aspects.ts";
import { metaOf, type AssetMeta } from "./asset-meta.ts";
import type { GenContext, GenDeps } from "./context.ts";
import { checkPicture } from "./critic.ts";
import { seedFrom, stableId } from "./ids.ts";
import { adConcept, pictureCount, writeImagePrompt } from "./look.ts";
import { ADD_PHOTO, subjectPhotos, unseenProduct } from "./photos.ts";
import { saveOwnPhoto } from "./render.ts";
import { usePrompts, type Line } from "./run.ts";
import { outOfService, type Failure } from "./steps.ts";

/** What the picture part of an ad needs to know, read once and then fixed for the whole run. */
export interface PictureSetup { version: number; masters: AspectRatio[]; positions: number; hasPhotos: boolean; /** One product is on sale and none of our photos shows it, so the pictures leave it out. */ unseen: string | null; ownOnly: boolean; retries: number; waitSeconds: number }
export async function pictureSetup(deps: GenDeps, ctx: GenContext, adId: string): Promise<PictureSetup> {
  const { ad, concept } = await adConcept(deps, adId);
  return {
    version: ad.version, masters: assetPlan(ctx, concept.format).masters, positions: pictureCount(ctx, concept.format), hasPhotos: photosFor(ctx, concept).length > 0, unseen: unseenProduct(ctx), ownOnly: ctx.brand.settings.ownPhotosOnly, retries: ctx.settings.criticRetries, waitSeconds: ctx.settings.imageWaitSeconds,
  };
}
const photosFor = (ctx: GenContext, c: { visualIdea: string; offer: string }) => subjectPhotos(ctx, `${c.visualIdea} ${c.offer}`);

export interface PictureResult {
  ok: boolean; /** Whether a new picture came out of it. */ made: boolean;
  /** Set when a new picture could not be made and something else stands in for it. Plain text for the owner. */
  notice: string | null; plain: string | null;
}
const good: PictureResult = { ok: true, made: true, notice: null, plain: null };
const same: PictureResult = { ...good, made: false };

const ownNotice = (f: Failure): string => (f.kind === "budget" ? `${f.plain} This ad uses your own photo instead.` : `${outOfService(f.kind) ? "New pictures cannot be made right now" : "A new picture could not be made"}, so this ad uses your own photo. You can retry images later.`);
export const OWN_ONLY = "own photos only";

/** First pictures on the quick model, one per card, each looked at before it is shown. */
export async function drawDrafts(l: Line, s: PictureSetup, o: { note?: string | null } = {}): Promise<PictureResult> {
  const first = s.masters[0];
  if (!first) return same;
  const have = await l.go("draft:have", async () => haveDrafts(l.deps, l.adId, s));
  if (have.ok && have.value) return good;
  if (s.ownOnly) return ownPhotos(l, s, null, "only");
  const results = await l.steps.parallel(Array.from({ length: s.positions }, (_, position) => () => drawOne(l, s, first, position, o.note ?? null)));
  const failed = results.find((r) => !r.ok) as Extract<Awaited<ReturnType<typeof drawOne>>, { ok: false }> | undefined;
  if (!failed) return good;
  // One card from another world would look odd, so the whole set falls back together
  return ownPhotos(l, s, failed, failed.kind);
}

async function haveDrafts(deps: GenDeps, adId: string, s: PictureSetup): Promise<boolean> {
  const rows = ok(await deps.db.from("assets").select("position, params, aspect").eq("ad_id", adId).eq("kind", "raw_image").eq("status", "ready")) ?? [];
  const fresh = rows.filter((r) => { const m = metaOf(r); return !m.rejected && (m.stage === "own_photo" ? s.ownOnly : Number(m.attempt ?? 0) >= s.version * 10); });
  return Array.from({ length: s.positions }, (_, p) => p).every((p) => fresh.some((r) => r.position === p));
}

async function drawOne(l: Line, s: PictureSetup, aspect: AspectRatio, position: number, note: string | null): Promise<{ ok: true } | Failure> {
  let hint = note, last: Failure | null = null;
  // One more try on the quick model is enough; anything still off is put right when the good version is made
  for (let n = 0; n <= Math.min(1, s.retries); n++) {
    const key = `draft:${position}:${n}`;
    const assetId = stableId(l.adId, "draft", s.version, position, n);
    const made = await l.make(key, async (ctx) => {
      const { concept } = await adConcept(l.deps, l.adId);
      const photos = photosFor(ctx, concept);
      const p = await writeImagePrompt(l.deps, ctx, l.adId, { aspect, position, photos, note: hint });
      await usePrompts(l.deps, l.adId, [p.version]);
      return {
        assetId, kind: "raw_image", aspect, position, task: photos.length ? "image_draft" : "image_scene", prompt: p.prompt, seed: seedFrom(assetId), extra: { negativePrompt: p.negatives.join(", ") }, inputPaths: photos.map((x) => x.storage_path as string), sourceAssetIds: photos.map((x) => x.id),
        meta: { stage: "draft", attempt: s.version * 10 + n, altText: p.altText },
      };
    }, s.waitSeconds);
    if (!made.ok) { last = made; if (outOfService(made.kind)) return made; hint = made.kind === "refused" ? "The last try was turned down by the picture service. Keep the scene simple and neutral." : hint; continue; }
    const seen = await l.go(`${key}:look`, async (ctx) => {
      const file = must(await l.deps.db.from("assets").select("storage_path, params").eq("id", assetId).single());
      const check = await checkPicture(l.deps, ctx, l.adId, file.storage_path as string, aspect);
      await usePrompts(l.deps, l.adId, [check.version]);
      if (!check.ok) await mark(l.deps, [assetId], { note: check.note, ...(n < Math.min(1, s.retries) ? { rejected: true } : {}) });
      return { ok: check.ok, note: check.note };
    });
    if (!seen.ok || seen.value.ok) return { ok: true };
    hint = seen.value.note;
    last = null;
  }
  return last ?? { ok: true };
}

/** The finished picture on the best model, from the real product photos and the approved draft, then any extra shapes it cannot be cropped to. */
export async function drawFinals(l: Line, s: PictureSetup, o: { round: number; note?: string | null; /** Change the current picture as asked and leave the rest of it alone. */ change?: boolean }): Promise<PictureResult> {
  const first = s.masters[0];
  if (!first || s.ownOnly) return same;
  const own = o.change ? null : await l.go(`final:${o.round}:own`, async () => onOwnPhotos(l.deps, l.adId));
  if (own?.ok && own.value) return same;
  const assetId = stableId(l.adId, "final", s.version, 0, o.round);
  const made = await l.make(`final:${o.round}`, async (ctx) => {
    const { concept } = await adConcept(l.deps, l.adId);
    const photos = photosFor(ctx, concept);
    const base = await newest(l.deps, l.adId, 0, first);
    const draftNote = metaOf(base ?? { params: {} }).note;
    const p = o.note || !base?.prompt ? await writeImagePrompt(l.deps, ctx, l.adId, { aspect: first, position: 0, photos, note: o.note ?? null }) : null;
    if (p) await usePrompts(l.deps, l.adId, [p.version]);
    // A picture that was turned down is not sent along again when the product photos can lead instead
    const withBase = base && (o.change || !o.note || !photos.length);
    const steer = withBase && o.change ? `\n\nThe last attached image is the picture as it is now. Change only this: ${o.note}. Everything else in it stays the same: the composition, place, light and camera.${photos.length ? " The product must match the first image exactly." : ""}` : withBase ? `\n\nThe last attached image is the approved layout. Keep its composition, place, light and camera, and make it look like a finished photograph.${photos.length ? " The product must match the first image exactly." : ""}${draftNote ? ` Put this right: ${draftNote}` : ""}` : "";
    return {
      assetId, kind: "raw_image", aspect: first, position: 0, task: "image_final", prompt: `${p?.prompt ?? base?.prompt ?? ""}${steer}`, seed: seedFrom(assetId), extra: p ? { negativePrompt: p.negatives.join(", ") } : undefined,
      inputPaths: [...photos.map((x) => x.storage_path as string), ...(withBase ? [base.storage_path as string] : [])], sourceAssetIds: [...photos.map((x) => x.id), ...(withBase ? [base.id] : [])],
      meta: { stage: "final", attempt: s.version * 10 + 2 + o.round, altText: p?.altText ?? (metaOf(base ?? { params: {} }).altText as string | undefined) ?? "" },
    };
  }, s.waitSeconds);
  // The draft is already a usable picture, so a failed finish costs sharpness, not the ad
  if (!made.ok) return { ok: true, made: false, plain: made.plain, notice: o.round > 0 ? null : made.kind === "budget" ? `${made.plain} This ad keeps its first, quicker picture.` : "This ad keeps its first, quicker picture, because the finished one could not be made. You can retry images later." };
  if (o.round > 0) await l.go(`final:${o.round}:retire`, async () => { await retire(l.deps, l.adId, s.version, o.round); return null; });
  await l.steps.parallel(s.masters.slice(1).map((aspect) => async () => {
    const wideId = stableId(l.adId, "final", s.version, 0, o.round, aspect);
    return l.make(`final:${o.round}:${aspect}`, async (ctx) => {
      const { concept } = await adConcept(l.deps, l.adId);
      const photos = photosFor(ctx, concept).slice(0, 1);
      const source = must(await l.deps.db.from("assets").select("*").eq("id", assetId).single());
      return {
        assetId: wideId, kind: "raw_image" as const, aspect, position: 0, task: "image_draft" as const, seed: seedFrom(wideId), inputPaths: [source.storage_path as string, ...photos.map((x) => x.storage_path as string)], sourceAssetIds: [assetId, ...photos.map((x) => x.id)],
        prompt: `Show the photograph in image 1 in a ${aspect} frame. Keep the same product, place, light, camera and people, and continue the real surroundings to fill the new shape. The product stays exactly as it is${photos.length ? " in image 2" : ""}. Leave the calm area just as calm, with nothing written anywhere.`,
        meta: { stage: "final", attempt: s.version * 10 + 2 + o.round },
      };
    }, s.waitSeconds);
  }));
  return good;
}

/** Puts the brand's own photo under the words, or a plain ground in their colours when there is none. Used when the owner asked for it, or when nothing new can be made. */
export async function ownPhotos(l: Line, s: PictureSetup, failed: Failure | null, why: string): Promise<PictureResult> {
  const saved = await l.go(`own:${why}`, async (ctx) => {
    const { concept } = await adConcept(l.deps, l.adId);
    const photos = photosFor(ctx, concept);
    for (const aspect of s.masters) for (let position = 0; position < s.positions; position++) await saveOwnPhoto(l.deps, ctx, l.adId, { aspect, position, photo: photos[position % Math.max(1, photos.length)] ?? null, why: s.ownOnly ? OWN_ONLY : why, attempt: s.version * 10 + 9 });
    return null;
  });
  if (!saved.ok) return { ok: false, made: false, notice: null, plain: failed?.plain ?? saved.plain };
  const changed = why !== "changed" ? null : s.hasPhotos ? "New scenes kept changing how your product looks, so this ad uses your own photo." : `We have no photo of your product and a made-up one would mislead people, so this ad has a plain background in your colours. ${ADD_PHOTO}`;
  return { ok: true, made: false, plain: null, notice: s.ownOnly ? null : changed ?? (failed ? (s.hasPhotos ? ownNotice(failed) : `${ownNotice(failed).replace("uses your own photo instead", "uses a plain background").replace("uses your own photo", "uses a plain background in your colours")}`) : null) };
}

async function onOwnPhotos(deps: GenDeps, adId: string): Promise<boolean> {
  const a = await newest(deps, adId, 0, null);
  return a !== null && metaOf(a).stage === "own_photo";
}

/** The latest usable picture behind one card. */
export async function newest(deps: GenDeps, adId: string, position: number, aspect: AspectRatio | null): Promise<Row<"assets"> | null> {
  const rows = (ok(await deps.db.from("assets").select("*").eq("ad_id", adId).eq("kind", "raw_image").eq("status", "ready").eq("position", position).order("created_at", { ascending: false })) ?? []).filter((r) => !metaOf(r).rejected);
  const rank = (r: Row<"assets">) => Number(metaOf(r).attempt ?? 0);
  const sorted = [...rows].sort((a, b) => rank(b) - rank(a));
  return sorted.find((r) => r.aspect === aspect) ?? sorted[0] ?? null;
}

export async function mark(deps: GenDeps, assetIds: string[], meta: Partial<AssetMeta>): Promise<void> {
  for (const id of assetIds) {
    const row = must(await deps.db.from("assets").select("params").eq("id", id).single());
    ok(await deps.db.from("assets").update({ params: { ...(row.params as object), meta: { ...metaOf(row), ...meta } } as NonNullable<Json> }).eq("id", id));
  }
}
/** Finished pictures from earlier tries of this version step aside, so a shape that fails now never falls back to one that was turned down. */
async function retire(deps: GenDeps, adId: string, version: number, round: number): Promise<void> {
  const rows = ok(await deps.db.from("assets").select("id, params").eq("ad_id", adId).eq("kind", "raw_image").lt("position", 100)) ?? [];
  await mark(deps, rows.filter((r) => { const { stage, attempt = 0, rejected } = metaOf(r); return stage === "final" && !rejected && attempt >= version * 10 && attempt < version * 10 + 2 + round; }).map((r) => r.id), { rejected: true });
}
