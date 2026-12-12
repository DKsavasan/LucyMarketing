import "server-only";
import sharp, { type Sharp } from "sharp";
import type { AdCopy, AspectRatio, VideoScript, VisualSpec } from "@marketone/core";
import { ASPECT_PIXELS } from "@marketone/core";
import { must, ok, type Db, type Json, type Row } from "@marketone/core/db";
import type { BrandKit, FontFile, OverlayText, RenderedImage } from "@marketone/renderer";
import { getMedia, putMedia } from "@/server/media.ts";
import { memo } from "@/server/memo.ts";
import { nearestMaster, type AssetPlan } from "./aspects.ts";
import { metaOf } from "./asset-meta.ts";
import type { GenContext, GenDeps } from "./context.ts";
import { stableId } from "./ids.ts";

const kits = memo<BrandKit>(5 * 60_000, 50);
/** The brand's colours, fonts and logo as the renderer needs them. A missing logo or font never stops an ad. */
export function brandKit(deps: GenDeps, ctx: GenContext): Promise<BrandKit> {
  return kits.get(`${ctx.brand.brand.id}:${ctx.brand.brand.updated_at}`, async () => {
    const { card } = ctx.brand;
    const family = (role: "display" | "body") => card.fonts.find((f) => f.role === role) ?? card.fonts[0];
    const [displayFont, bodyFont, assets] = await Promise.all([
      loadFont(deps, ctx, family("display")?.family, [600, 700, 800]),
      loadFont(deps, ctx, family("body")?.family ?? family("display")?.family, [400, 500, 600]),
      deps.db.from("brand_assets").select("*").eq("brand_id", ctx.brand.brand.id).in("kind", ["logo", "logo_light"]).eq("usable", true).order("created_at", { ascending: false }).then(ok),
    ]);
    const logo = assets?.find((a) => a.id === card.logoAssetId) ?? assets?.find((a) => a.kind === "logo");
    const light = assets?.find((a) => a.kind === "logo_light" && (a.meta as { of?: string } | null)?.of === logo?.id) ?? assets?.find((a) => a.kind === "logo_light");
    const bytes = (a?: Row<"brand_assets">) => (a?.storage_path ? getMedia(a.storage_path).catch(() => null) : null);
    const [logoFile, lightFile] = await Promise.all([bytes(logo), bytes(light)]);
    return { name: card.name, colors: card.colors, displayFont, bodyFont, logo: logoFile, logoLight: lightFile };
  });
}

async function loadFont(deps: GenDeps, ctx: GenContext, family: string | undefined, weights: number[]): Promise<FontFile[]> {
  return (await deps.fonts.load(family ?? "Archivo", weights)).files;
}

const overlayText = (copy: AdCopy): OverlayText => ({ headline: copy.overlay.headline, sub: copy.overlay.sub ?? null, price: copy.overlay.price ?? null, button: copy.overlay.button ?? null });

export interface AdFiles { ad: Row<"ads">; copy: AdCopy; spec: VisualSpec; raw: Row<"assets">[] }
/** `words` stands in while the real text is still being written. */
export async function adFiles(db: Db, adId: string, words?: AdCopy): Promise<AdFiles> {
  const [ad, raw] = await Promise.all([
    db.from("ads").select("*").eq("id", adId).single().then(must),
    db.from("assets").select("*").eq("ad_id", adId).eq("kind", "raw_image").eq("status", "ready").order("created_at", { ascending: false }).then(ok),
  ]);
  const copy = (ad.copy as unknown as AdCopy | null) ?? words;
  if (!copy || !ad.visual_spec) throw new Error("This ad has no text or look yet");
  return { ad, copy, spec: ad.visual_spec as unknown as VisualSpec, raw: raw ?? [] };
}

/** The newest usable picture for each shape and frame. Drafts give way to finished pictures, and an older version never fills in for a newer one. */
export function masters(raw: Row<"assets">[], position = 0): Row<"assets">[] {
  const rank = (a: Row<"assets">) => (metaOf(a).stage === "draft" ? 0 : 1_000) + (metaOf(a).attempt ?? 0);
  const version = (a: Row<"assets">) => Math.floor((metaOf(a).attempt ?? 0) / 10);
  const usable = raw.filter((r) => r.position === position && r.storage_path && r.status === "ready" && !metaOf(r).rejected);
  const newest = Math.max(0, ...usable.map(version));
  const byAspect = new Map<string, Row<"assets">>();
  for (const a of usable.filter((r) => version(r) === newest)) {
    const had = byAspect.get(a.aspect ?? "1:1");
    if (!had || rank(a) > rank(had)) byAspect.set(a.aspect ?? "1:1", a);
  }
  const finished = [...byAspect.values()].filter((a) => metaOf(a).stage !== "draft");
  return finished.length ? finished : [...byAspect.values()];
}

/** Draws the text, logo and panel on the pictures, once per shape the platforms need, and replaces what was there before. */
export async function composeImages(deps: GenDeps, ctx: GenContext, adId: string, plan: AssetPlan, o: { only?: AspectRatio[]; draft?: boolean; words?: AdCopy } = {}): Promise<string[]> {
  const files = await adFiles(deps.db, adId, o.words);
  const kit = await brandKit(deps, ctx);
  const wanted = plan.images.filter((n) => !o.only || o.only.includes(n.aspect));
  const photos = new Map<string, Uint8Array>();
  const read = async (a: Row<"assets">) => photos.get(a.id) ?? (photos.set(a.id, (await getMedia(a.storage_path as string)).bytes), photos.get(a.id) as Uint8Array);
  const out: string[] = [];
  for (const need of wanted) {
    if (files.ad.format === "carousel") {
      const positions = [...new Set(files.raw.map((r) => r.position).filter((p) => p < 100))].sort((a, b) => a - b);
      const frames = carouselFrames(files.copy, files.ad, positions.length);
      const sources = positions.map((p) => nearestMaster(masters(files.raw, p), need.aspect)).filter((a): a is Row<"assets"> => a !== null);
      if (!sources.length) throw new Error("No picture to draw on");
      const rendered = await deps.image.carousel({ photos: await Promise.all(sources.map(read)), aspect: need.aspect, overlay: files.spec.overlay, frames, closing: overlayText(files.copy), brand: kit });
      const kept = await Promise.all(rendered.map((r, i) => saveImage(deps, ctx, adId, "carousel_frame", need.aspect, i, r, sources[Math.min(i, sources.length - 1)] as Row<"assets">, o.draft)));
      out.push(...kept);
      continue;
    }
    const source = nearestMaster(masters(files.raw), need.aspect);
    if (!source) throw new Error("No picture to draw on");
    const r = await deps.image.ad({ photo: await read(source), aspect: need.aspect, overlay: files.spec.overlay, text: overlayText(files.copy), brand: kit, safeZones: need.aspect === "9:16" });
    out.push(await saveImage(deps, ctx, adId, "image", need.aspect, 0, r, source, o.draft));
  }
  return out;
}

/** One line per picture. The closing card is drawn by the renderer from the overlay text. A short list is filled from the overlay. */
export function carouselFrames(copy: AdCopy, ad: Pick<Row<"ads">, "copy">, count: number): { headline: string; sub: string | null }[] {
  const saved = ((ad.copy as { frames?: { headline: string; sub?: string | null }[] } | null)?.frames ?? []).filter((f) => f.headline.trim());
  return Array.from({ length: Math.max(1, count) }, (_, i) => ({ headline: saved[i]?.headline ?? (i === 0 ? copy.overlay.headline : copy.overlay.sub ?? copy.overlay.headline), sub: saved[i]?.sub ?? null }));
}

async function saveImage(deps: GenDeps, ctx: GenContext, adId: string, kind: "image" | "carousel_frame" | "poster", aspect: AspectRatio, position: number, r: RenderedImage, source: Row<"assets"> | null, draft = false): Promise<string> {
  const { path } = await putMedia({ workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id, folder: `ads/${adId}`, bytes: r.bytes, mime: r.mime });
  const id = stableId(adId, kind, aspect, position);
  ok(await deps.db.from("assets").upsert({
    id, workspace_id: ctx.workspace.id, brand_id: ctx.brand.brand.id, campaign_id: ctx.campaign.id, ad_id: adId, kind, aspect, position, status: "ready", storage_path: path, mime: r.mime, width: r.width, height: r.height,
    source_asset_ids: source ? [source.id] : [], params: { contrast: r.contrast, textZone: r.textZone, bytes: r.bytes.byteLength, meta: { stage: draft ? "draft" : "final" } } as unknown as NonNullable<Json>,
  }, { onConflict: "id" }));
  return id;
}

/** Shops often save ordinary photos with an alpha channel that is full everywhere; only a picture with real see-through areas is a cut-out. */
export const isCutout = async (photo: Sharp): Promise<boolean> => { const { channels } = await photo.clone().stats(); return (channels.length === 2 || channels.length === 4) && (channels.at(-1)?.mean ?? 255) < 245; };

/** A picture stored as a source for the renderer without any image model: the brand's own photo, or a plain brand colour. */
export async function saveOwnPhoto(deps: GenDeps, ctx: GenContext, adId: string, o: { aspect: AspectRatio; position: number; photo: Row<"brand_assets"> | null; why: string; attempt?: number }): Promise<string> {
  const { width, height } = ASPECT_PIXELS[o.aspect];
  const colour = (role: string) => ctx.brand.card.colors.find((c) => c.role === role)?.hex;
  const ground = colour("secondary") ?? colour("accent") ?? colour("primary") ?? "#E9E6DF";
  const canvas = () => sharp({ create: { width, height, channels: 3, background: ground } });
  let bytes: Buffer;
  if (o.photo?.storage_path) {
    const photo = sharp((await getMedia(o.photo.storage_path)).bytes).rotate();
    const info = await photo.metadata();
    const shape = (info.width ?? 1) / (info.height ?? 1), target = width / height;
    const keeps = Math.min(shape, target) / Math.max(shape, target);
    if (info.hasAlpha && (await isCutout(photo))) {
      const cut = await photo.resize({ width: Math.round(width * 0.78), height: Math.round(height * 0.6), fit: "inside" }).png().toBuffer();
      bytes = await canvas().composite([{ input: cut, gravity: "centre" }]).jpeg({ quality: 93 }).toBuffer();
    } else if (keeps >= 0.75) bytes = await photo.resize({ width, height, fit: "cover", position: "centre" }).jpeg({ quality: 93 }).toBuffer();
    else {
      // Too different in shape to crop without losing the product: the photo stays whole and fades into a softened copy of itself.
      // On tall placements it sits at the top, clear of the panel with the words.
      const back = await photo.clone().resize({ width, height, fit: "cover" }).blur(38).modulate({ brightness: 0.92 }).toBuffer();
      const front = await photo.clone().resize({ width, height, fit: "inside" }).removeAlpha().png().toBuffer({ resolveWithObject: true });
      const tall = shape > target, fade = tall ? `<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset=".86" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` : "";
      const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${front.info.width}" height="${front.info.height}"><defs>${fade}</defs><rect width="100%" height="100%" fill="${tall ? "url(#f)" : "#fff"}"/></svg>`);
      const soft = await sharp(front.data).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
      bytes = await sharp(back).composite([{ input: soft, gravity: tall ? "north" : "centre" }]).jpeg({ quality: 93 }).toBuffer();
    }
  } else bytes = await canvas().jpeg({ quality: 93 }).toBuffer();
  const { path } = await putMedia({ workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id, folder: `ads/${adId}`, bytes: new Uint8Array(bytes), mime: "image/jpeg" });
  const id = stableId(adId, "own", o.aspect, o.position);
  ok(await deps.db.from("assets").upsert({
    id, workspace_id: ctx.workspace.id, brand_id: ctx.brand.brand.id, campaign_id: ctx.campaign.id, ad_id: adId, kind: "raw_image", aspect: o.aspect, position: o.position, status: "ready", storage_path: path, mime: "image/jpeg", width, height,
    params: { meta: { stage: "own_photo", why: o.why, attempt: o.attempt ?? 19, brandAssetId: o.photo?.id ?? null } },
  }, { onConflict: "id" }));
  return id;
}

export interface VideoParts { script: VideoScript; shots: { path: string; seconds: number }[]; voice: { path: string; words: { text: string; start: number; end: number }[] } | null; musicPath: string | null }
/** Joins the shots with captions, sound and an end card for each shape, and keeps frames for the checks and the second audience test. */
export async function composeVideo(deps: GenDeps, ctx: GenContext, adId: string, aspects: AspectRatio[], parts: VideoParts): Promise<string[]> {
  const { copy, ad } = await adFiles(deps.db, adId);
  const kit = await brandKit(deps, ctx);
  const read = async (path: string) => (await getMedia(path)).bytes;
  const [shots, voice, music] = await Promise.all([Promise.all(parts.shots.map(async (s) => ({ video: await read(s.path), seconds: s.seconds }))), parts.voice ? read(parts.voice.path) : null, parts.musicPath ? read(parts.musicPath) : null]);
  const ids: string[] = [];
  for (const [i, aspect] of aspects.entries()) {
    const v = await deps.video.assemble({ shots, aspect, script: parts.script, voice: voice && parts.voice ? { bytes: voice, words: parts.voice.words } : null, music, endCard: overlayText(copy), brand: kit });
    const [file, poster] = await Promise.all([
      putMedia({ workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id, folder: `ads/${adId}`, bytes: v.bytes, mime: v.mime }),
      putMedia({ workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id, folder: `ads/${adId}`, bytes: v.poster, mime: await mimeOf(v.poster) }),
    ]);
    const base = { workspace_id: ctx.workspace.id, brand_id: ctx.brand.brand.id, campaign_id: ctx.campaign.id, ad_id: adId, aspect, status: "ready", width: v.width, height: v.height };
    const id = stableId(adId, "video", aspect, 0);
    ok(await deps.db.from("assets").upsert([
      { ...base, id, kind: "video", position: 0, storage_path: file.path, mime: v.mime, duration_seconds: v.durationSeconds, params: { bytes: v.bytes.byteLength, meta: { stage: "final", version: ad.version } } },
      { ...base, id: stableId(adId, "poster", aspect, 0), kind: "poster", position: 0, storage_path: poster.path, mime: await mimeOf(v.poster), duration_seconds: null, params: { meta: { stage: "final" } } },
    ], { onConflict: "id" }));
    ids.push(id);
    if (i === 0) {
      const frames = await deps.video.keyFrames(v.bytes, 4);
      await Promise.all(frames.map(async (bytes, n) => {
        const mime = await mimeOf(bytes);
        const { path } = await putMedia({ workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id, folder: `ads/${adId}`, bytes, mime });
        ok(await deps.db.from("assets").upsert({ ...base, id: stableId(adId, "frame", aspect, n), kind: "poster", position: n + 1, storage_path: path, mime, params: { meta: { stage: "frame" } } }, { onConflict: "id" }));
      }));
    }
  }
  return ids;
}
const mimeOf = async (bytes: Uint8Array) => ((await sharp(bytes).metadata()).format === "png" ? "image/png" : "image/jpeg");
