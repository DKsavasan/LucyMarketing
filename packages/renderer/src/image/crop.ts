import sharp from "sharp";
import type { Analysis, Box } from "./analyse.ts";

export interface Picture {
  bytes: Buffer;
  width: number;
  height: number;
}

/** Upright, sRGB and opaque, so every later step can trust the pixels. */
export async function openPicture(input: Uint8Array): Promise<Picture> {
  try {
    const { data, info } = await sharp(input, { failOn: "error" })
      .rotate()
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .removeAlpha()
      .jpeg({ quality: 98, chromaSubsampling: "4:4:4" })
      .toBuffer({ resolveWithObject: true });
    return { bytes: data, width: info.width, height: info.height };
  } catch (cause) {
    throw new Error("This photo could not be read. Use a JPEG, PNG or WebP file.", { cause });
  }
}

export interface CropWishes {
  /** Where the viewer should look, 0..1 in the source picture. */
  focus?: { x: number; y: number };
  /** Parts of the finished frame, 0..1, that text or panels will cover. The subject is kept out of them. */
  covered?: Box[];
  /** Parts the app draws its own things over. Less bad than type, so they only tip the balance. */
  dimmed?: Box[];
  /** Allow the frame to run past a side of the picture that is one even tone, which is then continued. */
  extend?: boolean;
}

const ZOOMS = [1, 1.12, 1.26, 1.42, 1.6];
const MOST_OVERRUN = 0.42;
const STEPS = 16;

/** Middle of the part of the frame that nothing covers. */
function openCentre(covered: Box[]): { x: number; y: number } {
  const n = 12;
  let [count, sx, sy] = [0, 0, 0];
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const x = (ix + 0.5) / n;
      const y = (iy + 0.5) / n;
      if (covered.some((c) => x >= c.x && x <= c.x + c.width && y >= c.y && y <= c.y + c.height)) continue;
      count++;
      sx += x;
      sy += y;
    }
  }
  return count > 0 ? { x: sx / count, y: sy / count } : { x: 0.5, y: 0.5 };
}

/**
 * The window of the target shape that shows most of the subject. Returned in source pixels. It only reaches outside
 * the picture when `extend` is on and the side it crosses is calm.
 */
export function cropWindow(picture: { width: number; height: number }, aspect: number, analysis: Analysis, wishes: CropWishes = {}): Box {
  const { width: pw, height: ph } = picture;
  const { attention, calm } = analysis;
  const covered = wishes.covered ?? [];
  const extend = wishes.extend === true;
  const wide = pw / ph > aspect;
  const baseWidth = wide ? ph * aspect : pw;
  const baseHeight = wide ? ph : pw / aspect;
  const anchor = wishes.focus ?? attention.center;
  const dimmed = wishes.dimmed ?? [];
  const aim = openCentre([...covered, ...dimmed]);
  // A product on a plain ground can be shown smaller with nothing lost, so that beats cutting a piece off it
  const past = calm.top && calm.bottom && calm.left && calm.right ? { outside: 0.06, smaller: 0.04 } : { outside: 0.3, smaller: 0.12 };
  let best = { box: { x: (pw - baseWidth) / 2, y: (ph - baseHeight) / 2, width: baseWidth, height: baseHeight }, score: -Infinity };

  const range = (size: number, frame: number, before: boolean, after: boolean): number[] => {
    const low = extend && before ? -frame * MOST_OVERRUN : 0;
    const high = size - frame + (extend && after ? frame * MOST_OVERRUN : 0);
    if (high < low - 0.5) return [];
    const positions = Array.from({ length: STEPS + 1 }, (_, i) => low + ((high - low) * i) / STEPS);
    const natural = [0, size - frame].filter((v) => v > low && v < high);
    return high - low < 1 ? [low] : [...positions, ...natural];
  };

  for (const zoom of extend ? ZOOMS : [1]) {
    const width = baseWidth * zoom;
    const height = baseHeight * zoom;
    for (const x of range(pw, width, calm.left, calm.right)) {
      for (const y of range(ph, height, calm.top, calm.bottom)) {
        const frame: Box = { x: x / pw, y: y / ph, width: width / pw, height: height / ph };
        const seen = attention.share(frame);
        const under = (boxes: Box[]) => boxes.reduce((sum, c) => sum + attention.share({ x: frame.x + c.x * frame.width, y: frame.y + c.y * frame.height, width: c.width * frame.width, height: c.height * frame.height }), 0);
        const hidden = under(covered) + under(dimmed) * 0.5;
        const inside = (Math.max(0, Math.min(pw, x + width) - Math.max(0, x)) * Math.max(0, Math.min(ph, y + height) - Math.max(0, y))) / (width * height);
        const localX = (anchor.x - frame.x) / frame.width;
        const localY = (anchor.y - frame.y) / frame.height;
        const off = Math.max(0, Math.abs(localX - 0.5) - 0.42, Math.abs(localY - 0.5) - 0.42);
        const centring = Math.hypot(localX - aim.x, localY - aim.y);
        const score = (wishes.focus ? -centring * 3 : seen - hidden * 1.1 - centring * 0.28) - off * 4 - (1 - inside) * past.outside - (zoom - 1) * past.smaller;
        if (score > best.score) best = { box: { x, y, width, height }, score };
      }
    }
  }
  return best.box;
}

/** Cuts a window out at the size it will be used, continuing the picture's calm sides where the window runs past them. */
export async function cropTo(picture: Picture, window: Box, width: number, height: number): Promise<Buffer> {
  const left = Math.min(picture.width - 1, Math.max(0, Math.round(window.x)));
  const top = Math.min(picture.height - 1, Math.max(0, Math.round(window.y)));
  const right = Math.max(left + 1, Math.min(picture.width, Math.round(window.x + window.width)));
  const bottom = Math.max(top + 1, Math.min(picture.height, Math.round(window.y + window.height)));
  const scale = width / window.width;
  const near = (v: number, target: number) => (Math.abs(v - target) < 2 ? target : v);
  const x0 = near(Math.round((left - window.x) * scale), 0);
  const y0 = near(Math.round((top - window.y) * scale), 0);
  const w = near(Math.round((right - window.x) * scale), width) - x0;
  const h = near(Math.round((bottom - window.y) * scale), height) - y0;
  let image = sharp(picture.bytes).extract({ left, top, width: right - left, height: bottom - top }).resize(w, h, { fit: "fill", kernel: scale > 1 ? "cubic" : "lanczos3" });
  if (scale > 1.15) image = image.sharpen({ sigma: Math.min(1.6, 0.6 + scale * 0.3), m1: 0.4, m2: 1.2 });
  const inner = await image.removeAlpha().raw().toBuffer();
  return w === width && h === height ? inner : continueEdges(inner, w, h, x0, y0, width, height);
}

const FEATHER = 64;

/** Repeats a smoothed copy of each edge outwards, blended in over a short distance so no seam shows. */
function continueEdges(inner: Buffer, w: number, h: number, x0: number, y0: number, width: number, height: number): Buffer {
  const out = Buffer.alloc(width * height * 3);
  for (let y = 0; y < h; y++) inner.copy(out, ((y + y0) * width + x0) * 3, y * w * 3, (y + 1) * w * 3);
  let seed = 7;
  const grain = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed / 0x7fffffff - 0.5) * 2.4;
  };
  const side = (length: number, gap: number, at: (along: number, deep: number) => number) => {
    if (gap <= 0) return;
    const line = [0, 1, 2].map((c) => {
      const raw = Array.from({ length }, (_, i) => {
        let sum = 0;
        for (let d = 0; d < 6; d++) sum += out[at(i, d) * 3 + c] ?? 0;
        return sum / 6;
      });
      const radius = Math.max(8, Math.round(length * 0.035));
      return smooth(smooth(raw, radius), radius);
    });
    for (let i = 0; i < length; i++) {
      for (let d = -gap; d < FEATHER; d++) {
        const p = at(i, d) * 3;
        const t = d <= 0 ? 0 : d / FEATHER;
        const keep = t * t * (3 - 2 * t);
        const noise = grain() * (1 - keep);
        for (let c = 0; c < 3; c++) {
          const edge = (line[c]?.[i] ?? 0) + noise;
          out[p + c] = Math.min(255, Math.max(0, Math.round(edge + ((out[p + c] ?? 0) - edge) * keep)));
        }
      }
    }
  };
  side(w, y0, (i, d) => (y0 + d) * width + x0 + i);
  side(w, height - y0 - h, (i, d) => (y0 + h - 1 - d) * width + x0 + i);
  side(height, x0, (i, d) => i * width + x0 + d);
  side(height, width - x0 - w, (i, d) => i * width + x0 + w - 1 - d);
  return out;
}

function smooth(line: number[], radius: number): number[] {
  const n = line.length;
  const at = (i: number) => line[Math.min(n - 1, Math.max(0, i))] ?? 0;
  let sum = 0;
  for (let i = -radius; i <= radius; i++) sum += at(i);
  return line.map((_, i) => {
    const value = sum / (radius * 2 + 1);
    sum += at(i + radius + 1) - at(i - radius);
    return value;
  });
}
