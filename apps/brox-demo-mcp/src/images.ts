import sharp from "sharp";
import type { BroxItem } from "@marketone/core";
import type { ImageInput } from "@marketone/integrations";

const MAX_SIDE = 768;
const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
/** Pictures per twin, shared out over the ads, so a test with many videos stays quick to read. */
const MAX_PICTURES = 24;
const MAX_FRAMES = 4;
const DATA_URL = /^data:image\/(?:png|jpe?g|webp|gif|avif)(?:;[\w=.-]+)*;base64,/i;
const FORMATS = new Set(["png", "jpeg", "webp", "gif", "avif", "heif"]);

export interface StudyImages { byItem: Map<string, ImageInput[]>; failed: string[] }
export type ImageLoader = (items: BroxItem[]) => Promise<StudyImages>;

/** Pictures come from the app's own storage or arrive inside the request. No other address is ever fetched. */
export function createImageLoader(o: { storageUrl: string; fetch?: typeof fetch }): ImageLoader {
  const origin = new URL(o.storageUrl).origin;

  async function bytesOf(url: string): Promise<Uint8Array> {
    if (DATA_URL.test(url)) return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    const target = new URL(url);
    if (target.origin !== origin || !target.pathname.startsWith("/storage/v1/")) throw new Error(`Refused to fetch a picture from ${target.protocol === "data:" ? "an unsupported data URL" : target.host}`);
    const response = await (o.fetch ?? fetch)(target, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok || !response.body) throw new Error(`Storage answered ${response.status}`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.byteLength;
      if (size > MAX_BYTES) throw new Error("The picture is too large");
      parts.push(part);
    }
    return Buffer.concat(parts);
  }

  async function small(url: string): Promise<ImageInput> {
    const image = sharp(await bytesOf(url), { limitInputPixels: 60_000_000 });
    const { format } = await image.metadata();
    if (!format || !FORMATS.has(format)) throw new Error(`Cannot read a ${format ?? "file of this kind"} as a picture`);
    const data = await image.rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 78 }).toBuffer();
    return { data: new Uint8Array(data), mediaType: "image/jpeg" };
  }

  return async (items) => {
    const withPictures = items.filter((i) => i.imageUrls.length > 0);
    const each = Math.max(1, Math.min(MAX_FRAMES, Math.floor(MAX_PICTURES / Math.max(1, withPictures.length))));
    const byItem = new Map<string, ImageInput[]>();
    const failed: string[] = [];
    await Promise.all(withPictures.map(async (item) => {
      const loaded = await Promise.allSettled(spread(item.imageUrls, each).map(small));
      const good = loaded.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (good.length) byItem.set(item.itemId, good); else failed.push(item.itemId);
    }));
    return { byItem, failed };
  };
}

/** First, last and evenly spaced frames in between. */
function spread<T>(list: T[], keep: number): T[] {
  if (list.length <= keep) return list;
  if (keep === 1) return list.slice(0, 1);
  return Array.from({ length: keep }, (_, i) => list[Math.round((i * (list.length - 1)) / (keep - 1))]!);
}
