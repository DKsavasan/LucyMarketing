export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export const WHITE = "#ffffff";
export const BLACK = "#000000";

export function parseHex(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  const full = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
  const value = parseInt(full, 16);
  return { r: value >> 16, g: (value >> 8) & 255, b: value & 255 };
}

export function toRgb(hex: string): Rgb {
  return parseHex(hex) ?? { r: 0, g: 0, b: 0 };
}

export function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const linear = (v: number) => LINEAR[Math.round(Math.min(255, Math.max(0, v)))] ?? 0;

/** Relative luminance as WCAG 2 defines it. */
export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export const hexLuminance = (hex: string) => {
  const { r, g, b } = toRgb(hex);
  return luminance(r, g, b);
};

export const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
export const contrast = (a: string, b: string) => ratio(hexLuminance(a), hexLuminance(b));

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

export function toOklch(hex: string): Oklch {
  const { r, g, b } = toRgb(hex);
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, bb), h: Math.atan2(bb, a) };
}

/** Out-of-gamut colours lose chroma until they fit, so lightness stays what was asked for. */
export function fromOklch({ l, c, h }: Oklch): string {
  for (let chroma = c; ; chroma *= 0.9) {
    const a = chroma * Math.cos(h);
    const b = chroma * Math.sin(h);
    const l1 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m1 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s1 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const channels = [
      4.0767416621 * l1 - 3.3077115913 * m1 + 0.2309699292 * s1,
      -1.2684380046 * l1 + 2.6097574011 * m1 - 0.3413193965 * s1,
      -0.0041960863 * l1 - 0.7034186147 * m1 + 1.707614701 * s1,
    ];
    if (chroma < 0.001 || channels.every((v) => v >= -0.0005 && v <= 1.0005)) {
      const [r = 0, g = 0, bl = 0] = channels.map((v) => {
        const x = Math.min(1, Math.max(0, v));
        return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
      });
      return toHex({ r, g, b: bl });
    }
  }
}

/** Perceptual distance. About 0.02 is just visible, 0.15 is clearly another colour. */
export function distance(a: string, b: string): number {
  const x = toOklch(a);
  const y = toOklch(b);
  return Math.hypot(x.l - y.l, x.c * Math.cos(x.h) - y.c * Math.cos(y.h), x.c * Math.sin(x.h) - y.c * Math.sin(y.h));
}

/** Moves a colour's lightness the shortest way until it reads on a background, keeping its hue. Null when it would stop being itself. */
export function nudgeToContrast(hex: string, background: string, target: number, maxShift = 0.16): string | null {
  if (contrast(hex, background) >= target) return hex;
  const base = toOklch(hex);
  for (let shift = 0.01; shift <= maxShift; shift += 0.01) {
    for (const direction of [-1, 1]) {
      const l = base.l + direction * shift;
      if (l < 0 || l > 1) continue;
      const moved = fromOklch({ ...base, l });
      if (contrast(moved, background) >= target) return moved;
    }
  }
  return null;
}
