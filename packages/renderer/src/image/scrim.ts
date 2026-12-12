import { luminance, ratio, type Rgb } from "./color.ts";
import { meanColor, percentile, type Box, type Sample } from "./analyse.ts";

/** A soft shade that is strongest behind text and fades out before the subject. */
export interface Scrim {
  color: Rgb;
  alpha: number;
  core: { x0: number; y0: number; x1: number; y1: number };
  reach: number;
}

/** Text near an edge is shaded all the way to that edge, the way light falls off in a photo, so no box shows. */
export function scrimCore(box: Box, width: number, height: number): Scrim["core"] {
  const pad = Math.min(width, height) * 0.03;
  const [x0, y0, x1, y1] = [box.x - pad, box.y - pad, box.x + box.width + pad, box.y + box.height + pad];
  return {
    x0: x0 < width * 0.12 ? -Infinity : x0,
    y0: y0 < height * 0.2 ? -Infinity : y0,
    x1: x1 > width * 0.86 ? Infinity : x1,
    y1: y1 > height * 0.76 ? Infinity : y1,
  };
}

export function strengthAt(core: Scrim["core"], reach: number, x: number, y: number): number {
  const dx = Math.max(core.x0 - x, 0, x - core.x1) / reach;
  const dy = Math.max(core.y0 - y, 0, y - core.y1) / reach;
  const t = Math.max(0, 1 - Math.hypot(dx, dy));
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** A shade in the photo's own hue looks like light, a black or white one looks like a sticker. */
function shadeColor(samples: Sample[], darker: boolean): Rgb {
  const mean = meanColor(samples);
  const mix = (v: number) => (darker ? v * 0.1 : 255 - (255 - v) * 0.12);
  return { r: mix(mean.r), g: mix(mean.g), b: mix(mean.b) };
}

const STRONGEST = 0.94;

/** The weakest shade that brings nearly every spot behind the text up to a contrast target. */
export function solveScrim(lines: Sample[][], ink: Rgb, box: Box, width: number, height: number, target: number): Scrim {
  const inkLight = luminance(ink.r, ink.g, ink.b);
  const color = shadeColor(lines.flat(), inkLight > 0.3);
  const core = scrimCore(box, width, height);
  const reach = Math.min(width, height) * 0.42;
  const passes = (alpha: number) =>
    lines.every((samples) => {
      const values = samples.map((s) => {
        const a = alpha * strengthAt(core, reach, s.x, s.y);
        return ratio(inkLight, luminance(s.r + (color.r - s.r) * a, s.g + (color.g - s.g) * a, s.b + (color.b - s.b) * a));
      });
      return percentile(values, 0.01) >= target;
    });
  let alpha = 0;
  while (alpha < STRONGEST && !passes(alpha)) alpha += 0.02;
  return { color, alpha, core, reach };
}

/** A small shade for a logo that would otherwise get lost in the photo. */
export function logoShade(samples: Sample[], shade: { alpha: number; dark: boolean }, box: Box, width: number, height: number): Scrim {
  return { color: shadeColor(samples, shade.dark), alpha: Math.min(STRONGEST, shade.alpha * 1.12), core: scrimCore(box, width, height), reach: Math.min(width, height) * 0.3 };
}

/** Blends scrims into raw pixels. A little fixed noise hides banding in smooth skies and walls. */
export function applyScrims(raw: Buffer, width: number, height: number, channels: number, scrims: Scrim[]): void {
  let seed = 1;
  for (const { color, alpha, core, reach } of scrims) {
    if (alpha <= 0) continue;
    const dx2 = Float64Array.from({ length: width }, (_, x) => (Math.max(core.x0 - x, 0, x - core.x1) / reach) ** 2);
    for (let y = 0; y < height; y++) {
      const dy2 = (Math.max(core.y0 - y, 0, y - core.y1) / reach) ** 2;
      if (dy2 >= 1) continue;
      for (let x = 0; x < width; x++) {
        const d2 = (dx2[x] ?? 1) + dy2;
        if (d2 >= 1) continue;
        const t = 1 - Math.sqrt(d2);
        const a = alpha * t * t * t * (t * (6 * t - 15) + 10);
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const noise = (seed / 0x7fffffff - 0.5) * 1.2;
        const i = (y * width + x) * channels;
        const r = raw[i] ?? 0;
        const g = raw[i + 1] ?? 0;
        const b = raw[i + 2] ?? 0;
        raw[i] = Math.min(255, Math.max(0, Math.round(r + (color.r - r) * a + noise)));
        raw[i + 1] = Math.min(255, Math.max(0, Math.round(g + (color.g - g) * a + noise)));
        raw[i + 2] = Math.min(255, Math.max(0, Math.round(b + (color.b - b) * a + noise)));
      }
    }
  }
}
