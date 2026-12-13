import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { downloadPublicFile } from "@marketone/integrations";

const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;
const TYPES = new Set(["jpeg", "png", "webp", "avif", "heif", "gif", "svg"]);
const open = (bytes: Uint8Array, density?: number) => sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "error", ...(density ? { density } : {}) });

export interface CleanImage { bytes: Uint8Array; mime: "image/png" | "image/webp" | "image/jpeg"; width: number; height: number; look: string; key: string }
export class ImageRefused extends Error { constructor(readonly plain: string) { super(plain); this.name = "ImageRefused"; } }

/** Opens an image address found on a website, with the shared checks on every redirect. */
export const downloadImage = async (url: string, timeoutMs = 12_000): Promise<Uint8Array> => (await downloadPublicFile(url, { maxBytes: MAX_BYTES, timeoutMs })).bytes;

/** Image services put the size in the address. Ask for the full-size original first. */
export function largestImageUrl(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return url; }
  const inner = u.searchParams.get("url");
  if (inner && /\/_next\/image|\/image-proxy|\/_vercel\/image/.test(u.pathname)) { try { return largestImageUrl(new URL(inner, u.origin).href); } catch { return url; } }
  for (const key of ["width", "height", "w", "h", "crop", "dpr", "q", "quality", "imwidth"]) u.searchParams.delete(key);
  // Some shops write the size as a letter code, such as f=xxs
  if (/^(x{0,4}[sl]|xu|m)$/.test(u.searchParams.get("f") ?? "")) u.searchParams.delete("f");
  return u.href;
}

/** The colours that stand out in a photo, strongest first. Greys, near-white and near-black say little about a brand, so they are left out. */
export async function mainColors(bytes: Uint8Array): Promise<{ hex: string; weight: number }[]> {
  const { data } = await open(bytes).flatten({ background: "#ffffff" }).toColourspace("srgb").resize(64, 64, { fit: "cover" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const groups = new Map<string, { r: number; g: number; b: number; n: number; score: number }>();
  for (let i = 0; i + 2 < data.length; i += 3) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!], max = Math.max(r, g, b), min = Math.min(r, g, b), light = (max + min) / 510, span = max - min;
    const strength = span === 0 ? 0 : span / (255 * (1 - Math.abs(2 * light - 1)) || 1);
    if (strength < 0.2 || light < 0.12 || light > 0.92) continue;
    const hue = ((max === r ? ((g - b) / span + 6) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4) * 60) % 360;
    const key = `${Math.floor(hue / 20)}-${Math.floor(light * 4)}`, at = groups.get(key) ?? { r: 0, g: 0, b: 0, n: 0, score: 0 };
    at.r += r; at.g += g; at.b += b; at.n++; at.score += 0.2 + strength;
    groups.set(key, at);
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  return [...groups.values()].filter((c) => c.n >= 64 * 64 * 0.02).sort((x, y) => y.score - x.score).slice(0, 3).map((c) => ({ hex: `#${hex(c.r / c.n)}${hex(c.g / c.n)}${hex(c.b / c.n)}`, weight: c.score }));
}

/** A small fingerprint of how a picture looks, its outlines and then its 64 greys: the same photo at another size gives nearly the same one. */
async function lookOf(bytes: Uint8Array): Promise<string> {
  const sized = (width: number) => open(bytes).flatten({ background: "#ffffff" }).greyscale().resize(width, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const [{ data }, { data: greys }] = await Promise.all([sized(9), sized(8)]);
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += data[y * 9 + x]! > data[y * 9 + x + 1]! ? "1" : "0";
  return BigInt(`0b${bits}`).toString(16).padStart(16, "0") + [...greys].slice(0, 64).map((v) => (v >> 4).toString(16)).join("");
}
export function looksSame(a: string, b: string, distance = 5): boolean {
  let diff = BigInt(`0x${a.slice(0, 16) || "0"}`) ^ BigInt(`0x${b.slice(0, 16) || "0"}`), count = 0;
  while (diff) { count += Number(diff & 1n); diff >>= 1n; }
  // On a plain ground the front and the back of a product have nearly the same outline, so the greys inside it have to match too
  const x = a.slice(16), y = b.slice(16);
  return count <= distance && (x.length !== y.length || [...x].every((v, i) => Math.abs(parseInt(v, 16) - parseInt(y[i]!, 16)) <= 2));
}

const keyOf = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex").slice(0, 24);

/** A photo good enough to build an ad from. Re-encoding drops location data and anything hidden in the file. */
export async function cleanPhoto(bytes: Uint8Array, o: { minSide?: number } = {}): Promise<CleanImage> {
  const meta = await open(bytes).metadata().catch(() => null);
  if (!meta?.format || !TYPES.has(meta.format) || meta.format === "svg") throw new ImageRefused("Use a JPG, PNG or WebP photo.");
  const min = o.minSide ?? 500;
  if (Math.min(meta.width, meta.height) < min) throw new ImageRefused(`That photo is too small. Each side needs at least ${min} pixels.`);
  if (Math.max(meta.width, meta.height) / Math.min(meta.width, meta.height) > 3.2) throw new ImageRefused("That picture is too long and thin to use in an ad.");
  const { data, info } = await open(bytes).rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
  return { bytes: data, mime: "image/webp", width: info.width, height: info.height, look: await lookOf(data), key: keyOf(data) };
}

/** A flat coloured box around a logo is cut away by working inwards from the edges. Anything with a real picture behind it is left alone. */
function clearFlatBackground(px: Buffer, width: number, height: number): boolean {
  const at = (x: number, y: number) => (y * width + x) * 4;
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)];
  const [r, g, b] = [px[corners[0]!]!, px[corners[0]! + 1]!, px[corners[0]! + 2]!];
  const near = (i: number, t: number) => Math.abs(px[i]! - r) + Math.abs(px[i + 1]! - g) + Math.abs(px[i + 2]! - b) <= t;
  if (!corners.every((c) => px[c + 3]! > 250 && near(c, 18))) return false;
  const seen = new Uint8Array(width * height);
  const queue: number[] = [];
  const push = (x: number, y: number) => { const n = y * width + x; if (!seen[n] && near(n * 4, 48)) { seen[n] = 1; queue.push(n); } };
  for (let x = 0; x < width; x++) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y++) { push(0, y); push(width - 1, y); }
  let cleared = 0;
  while (queue.length) {
    const n = queue.pop()!; const x = n % width, y = (n - x) / width;
    px[n * 4 + 3] = 0; cleared++;
    if (x > 0) push(x - 1, y); if (x < width - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < height - 1) push(x, y + 1);
  }
  return cleared > 0 && cleared < width * height * 0.985;
}

/** Whether the ink covers nearly all of the area it spans, so nothing of its shape is left once it has one colour. */
function fillsItsBox(px: Buffer, width: number, height: number): boolean {
  let left = width, right = -1, top = height, bottom = -1, ink = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (px[(y * width + x) * 4 + 3]! < 128) continue;
    ink++; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = y;
  }
  return ink > 0.9 * Math.max(1, (right - left + 1) * (bottom - top + 1));
}

export interface CleanLogo extends CleanImage { tone: "dark" | "light" | "mixed"; transparent: boolean; small: boolean; light: CleanImage | null }

/** Logo on a clear background, plus a white version for dark photos when the logo itself is dark. */
export async function cleanLogo(bytes: Uint8Array): Promise<CleanLogo> {
  const meta = await open(bytes).metadata().catch(() => null);
  if (!meta?.format || !TYPES.has(meta.format)) throw new ImageRefused("Use a PNG, JPG, WebP or SVG logo.");
  const vector = meta.format === "svg";
  const density = vector ? Math.min(2400, Math.max(72, Math.round((72 * 1024) / Math.max(meta.width || 100, 1)))) : undefined;
  const { data: raw, info } = await open(bytes, density).rotate().resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const before = Buffer.from(raw);
  let px = raw;
  let transparent = false;
  for (let i = 3; i < px.length; i += 4) if (px[i]! < 200) { transparent = true; break; }
  if (!transparent) { if (clearFlatBackground(px, info.width, info.height)) transparent = true; else px = before; }

  let light = 0, dark = 0, ink = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3]! < 128) continue;
    const l = 0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!;
    ink++; if (l > 190) light++; else if (l < 120) dark++;
  }
  if (ink < 12) throw new ImageRefused("That logo looks empty.");
  const tone = light / ink > 0.85 ? "light" as const : dark / ink > 0.6 ? "dark" as const : "mixed" as const;
  const encode = async (pixels: Buffer): Promise<CleanImage> => {
    const image = sharp(pixels, { raw: { width: info.width, height: info.height, channels: 4 } }).png();
    const full = await image.toBuffer();
    const trimmed = transparent ? await sharp(full).trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true }).catch(() => null) : null;
    const out = trimmed ?? { data: full, info: { width: info.width, height: info.height } };
    return { bytes: out.data, mime: "image/png", width: out.info.width, height: out.info.height, look: await lookOf(out.data), key: keyOf(out.data) };
  };
  const main = await encode(px);
  let white: CleanImage | null = null;
  // A logo that fills its own box, such as a badge with a name cut out in another colour, would turn into one white block
  if (transparent && tone !== "light" && !fillsItsBox(px, info.width, info.height)) {
    const w = Buffer.from(px);
    for (let i = 0; i < w.length; i += 4) { w[i] = 255; w[i + 1] = 255; w[i + 2] = 255; }
    white = await encode(w);
  }
  return { ...main, tone, transparent, small: Math.max(main.width, main.height) < 96, light: white };
}

/** Page screenshot, small enough for a vision model and tall enough to show the first few sections. */
export async function cleanScreenshot(bytes: Uint8Array): Promise<CleanImage> {
  const meta = await open(bytes).metadata();
  const cropped = open(bytes).extract({ left: 0, top: 0, width: meta.width, height: Math.min(meta.height, Math.round(meta.width * 2.2)) });
  const { data, info } = await cropped.resize({ width: 1280, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
  return { bytes: data, mime: "image/webp", width: info.width, height: info.height, look: await lookOf(data), key: keyOf(data) };
}
