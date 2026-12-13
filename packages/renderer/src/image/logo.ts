import sharp from "sharp";
import type { BrandKit } from "../types.ts";
import { percentile } from "./analyse.ts";
import { luminance, ratio, toHex, toRgb, type Rgb } from "./color.ts";

interface Mark {
  /** Straight-alpha RGBA, trimmed to the ink. */
  data: Buffer;
  width: number;
  height: number;
  aspect: number;
  /** One colour all over, so a knocked-out version is faithful to it. */
  mono: boolean;
  /** Luminance of its opaque pixels, thinned out. */
  tones: number[];
  /** Drawn on its own solid tile that could not be removed. */
  tile: string | null;
}

export interface LogoSet {
  marks: { normal: Mark | null; light: Mark | null };
  aspect: number;
}

const WORK_SIZE = 900;

async function readMark(file: { bytes: Uint8Array; mime: string } | null): Promise<Mark | null> {
  if (!file) return null;
  try {
    const vector = file.mime.includes("svg");
    let input = sharp(file.bytes, vector ? { density: 300 } : {});
    const meta = await input.metadata();
    if (vector && meta.width) input = sharp(file.bytes, { density: Math.min(2400, Math.max(72, (300 * WORK_SIZE) / meta.width)) });
    const { data, info } = await input.toColourspace("srgb").ensureAlpha().resize({ width: WORK_SIZE, height: WORK_SIZE, fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
    return describe(data, info.width, info.height);
  } catch {
    return null;
  }
}

function describe(data: Buffer, width: number, height: number): Mark | null {
  const n = width * height;
  const at = (i: number): [number, number, number, number] => [data[i * 4] ?? 0, data[i * 4 + 1] ?? 0, data[i * 4 + 2] ?? 0, data[i * 4 + 3] ?? 0];
  let opaque = true;
  for (let i = 0; i < n && opaque; i++) if ((data[i * 4 + 3] ?? 0) < 250) opaque = false;
  let tile: string | null = null;
  if (opaque) {
    const corners = [0, width - 1, (height - 1) * width, n - 1].map(at);
    const [r, g, b] = corners[0] ?? [255, 255, 255, 255];
    const flat = corners.every((c) => Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b) < 24);
    // White or black around a mark is the paper it was saved on. Any other colour belongs to the logo, and cutting it away would leave half of it
    const tone = (r + g + b) / 3;
    const isPaper = Math.max(r, g, b) - Math.min(r, g, b) <= 16 && (tone >= 236 || tone <= 24);
    if (flat && !isPaper) return finish(data, width, { x0: 0, y0: 0, x1: width, y1: height }, toHex({ r, g, b }));
    if (!flat) return finish(data, width, { x0: 0, y0: 0, x1: width, y1: height }, toHex({ r, g, b }));
    tile = removeBackground(data, n, { r, g, b }) ? null : toHex({ r, g, b });
  }
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < 16) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
    }
  }
  if (x1 <= x0 || y1 <= y0) return null;
  return finish(data, width, { x0, y0, x1, y1 }, tile);
}

/** Turns a flat background into transparency when the mark on it is a single colour. Returns false when it is not. */
function removeBackground(data: Buffer, n: number, bg: { r: number; g: number; b: number }): boolean {
  let far = { d: 0, r: 0, g: 0, b: 0 };
  const gap = (i: number) => Math.hypot((data[i * 4] ?? 0) - bg.r, (data[i * 4 + 1] ?? 0) - bg.g, (data[i * 4 + 2] ?? 0) - bg.b);
  for (let i = 0; i < n; i++) {
    const d = gap(i);
    if (d > far.d) far = { d, r: data[i * 4] ?? 0, g: data[i * 4 + 1] ?? 0, b: data[i * 4 + 2] ?? 0 };
  }
  if (far.d < 40) return false;
  const axis = [far.r - bg.r, far.g - bg.g, far.b - bg.b] as const;
  const length = far.d;
  let marks = 0;
  let strays = 0;
  for (let i = 0; i < n; i++) {
    const v = [(data[i * 4] ?? 0) - bg.r, (data[i * 4 + 1] ?? 0) - bg.g, (data[i * 4 + 2] ?? 0) - bg.b] as const;
    const along = (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) / length;
    const total = Math.hypot(...v);
    if (total < 30) continue;
    marks++;
    if (Math.sqrt(Math.max(0, total * total - along * along)) > 36) strays++;
  }
  if (marks === 0 || strays / marks > 0.04) return false;
  for (let i = 0; i < n; i++) {
    const v = [(data[i * 4] ?? 0) - bg.r, (data[i * 4 + 1] ?? 0) - bg.g, (data[i * 4 + 2] ?? 0) - bg.b] as const;
    const a = Math.min(1, Math.max(0, (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) / (length * length) / 0.94 - 0.03));
    data[i * 4] = far.r;
    data[i * 4 + 1] = far.g;
    data[i * 4 + 2] = far.b;
    data[i * 4 + 3] = Math.round(a * 255);
  }
  return true;
}

function finish(data: Buffer, width: number, box: { x0: number; y0: number; x1: number; y1: number }, tile: string | null): Mark {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) data.copy(out, y * w * 4, ((y + box.y0) * width + box.x0) * 4, ((y + box.y0) * width + box.x1) * 4);
  const tones: number[] = [];
  const solid: [number, number, number][] = [];
  const step = Math.max(1, Math.floor((w * h) / 20000));
  for (let i = 0; i < w * h; i += step) {
    if ((out[i * 4 + 3] ?? 0) < 200) continue;
    const c: [number, number, number] = [out[i * 4] ?? 0, out[i * 4 + 1] ?? 0, out[i * 4 + 2] ?? 0];
    solid.push(c);
    tones.push(luminance(...c));
  }
  const mean = solid.reduce<[number, number, number]>((m, c) => [m[0] + c[0] / solid.length, m[1] + c[1] / solid.length, m[2] + c[2] / solid.length], [0, 0, 0]);
  const strays = solid.filter((c) => Math.hypot(c[0] - mean[0], c[1] - mean[1], c[2] - mean[2]) > 36).length;
  return { data: out, width: w, height: h, aspect: w / h, mono: tile === null && solid.length > 0 && strays / solid.length < 0.06, tones, tile };
}

export async function readLogos(brand: BrandKit): Promise<LogoSet | null> {
  const [normal, light] = await Promise.all([readMark(brand.logo), readMark(brand.logoLight)]);
  const first = normal ?? light;
  return first ? { marks: { normal, light }, aspect: first.aspect } : null;
}

/** Logos of every shape get about the same area, so a square mark does not look tiny beside a long wordmark. */
export function logoSize(aspect: number, height: number, maxWidth: number): { width: number; height: number } {
  const h = height * Math.min(1.45, Math.max(0.62, Math.sqrt(2.6 / aspect)));
  return aspect * h > maxWidth ? { width: maxWidth, height: maxWidth / aspect } : { width: aspect * h, height: h };
}

export interface LogoImage {
  png: Buffer;
  width: number;
  height: number;
  /** Colour of a plate to put behind it, when no version reads on the background. */
  plate: string | null;
}

export interface LogoChoice {
  mark: Mark;
  treatment: "as_is" | "one_colour" | "plate";
  /** Shading the photo needs behind the logo. */
  shade: { alpha: number; dark: boolean } | null;
}

const LOGO_CONTRAST = 2.3;
const MOST_SHADE = 0.55;

/** Share of the mark that stands out from everything behind it. */
function legibility(mark: Mark, behind: Rgb[], shade: { alpha: number; dark: boolean }): number {
  if (mark.tile) return 1;
  if (mark.tones.length === 0) return 0;
  const goal = shade.dark ? 12 : 245;
  const tones = behind.map((c) => luminance(c.r + (goal - c.r) * shade.alpha, c.g + (goal - c.g) * shade.alpha, c.b + (goal - c.b) * shade.alpha));
  const range = [percentile(tones, 0.06), percentile(tones, 0.5), percentile(tones, 0.94)];
  return mark.tones.filter((tone) => range.every((b) => ratio(tone, b) >= LOGO_CONTRAST)).length / mark.tones.length;
}

/**
 * Picks the version that reads on what is behind it: the light one on dark areas and the normal one on light areas.
 * When neither does, a one-colour mark is knocked out to the colour of the type around it, any other gets a soft
 * shade in the photo, and as a last resort a plate.
 */
export function chooseLogo(set: LogoSet, behind: Rgb[]): LogoChoice {
  const mean = behind.reduce((s, c) => s + luminance(c.r, c.g, c.b), 0) / Math.max(1, behind.length);
  const order = (mean < 0.25 ? [set.marks.light, set.marks.normal] : [set.marks.normal, set.marks.light]).filter((m) => m !== null);
  const flat = behind.length <= 1;
  const mono = order.find((m) => m.mono);
  const most = flat ? 0 : mono ? 0.1 : MOST_SHADE;
  for (let alpha = 0; alpha <= most; alpha += 0.05) {
    for (const mark of order) {
      for (const dark of [mean < 0.45, mean >= 0.45]) {
        if (legibility(mark, behind, { alpha, dark }) >= 0.75) return { mark, treatment: "as_is", shade: alpha > 0 ? { alpha, dark } : null };
      }
    }
  }
  if (mono) return { mark: mono, treatment: "one_colour", shade: null };
  const first = set.marks.normal ?? order[0];
  if (!first) throw new Error("There is no logo to draw");
  return { mark: first, treatment: "plate", shade: null };
}

export async function drawLogo({ mark, treatment }: LogoChoice, size: { width: number; height: number }, colors: { ink: string; plates: string[] }): Promise<LogoImage> {
  const image = await scale(treatment === "one_colour" ? tint(mark, colors.ink) : mark, size);
  const reads = (plate: string) => legibility(mark, [toRgb(plate)], { alpha: 0, dark: true });
  const plate = treatment === "plate" ? colors.plates.reduce((a, b) => (reads(b) > reads(a) ? b : a), colors.plates[0] ?? "#ffffff") : null;
  return { ...image, plate };
}

function tint(mark: Mark, hex: string): Mark {
  const { r, g, b } = toRgb(hex);
  const data = Buffer.from(mark.data);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  return { ...mark, data };
}

async function scale(mark: Mark, size: { width: number; height: number }): Promise<{ png: Buffer; width: number; height: number }> {
  const fit = Math.min(size.width / mark.width, size.height / mark.height);
  const width = Math.max(1, Math.round(mark.width * fit));
  const height = Math.max(1, Math.round(mark.height * fit));
  const png = await sharp(mark.data, { raw: { width: mark.width, height: mark.height, channels: 4 } }).resize(width, height, { fit: "fill", kernel: "lanczos3" }).png().toBuffer();
  return { png, width, height };
}
