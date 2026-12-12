export interface Oklch { l: number; c: number; h: number }
type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) return null;
  const full = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const toHex = (rgb: Rgb) => "#" + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function toOklab([r, g, b]: Rgb): Rgb {
  const R = linear(r), G = linear(g), B = linear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklch({ l, c, h }: Oklch): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
}
const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);

/** Null when the text is not a hex colour. */
export function hexToOklch(hex: string): Oklch | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const [l, a, b] = toOklab(rgb);
  const c = Math.hypot(a, b);
  return { l, c, h: c < 0.0005 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}
/** Lowers chroma until a screen can show the colour; lightness and hue stay put. */
export function oklchToHex(colour: Oklch): string {
  const l = Math.min(1, Math.max(0, colour.l));
  let c = Math.max(0, colour.c);
  if (!inGamut(fromOklch({ l, c, h: colour.h }))) {
    let low = 0, high = c;
    for (let i = 0; i < 24; i++) { const mid = (low + high) / 2; if (inGamut(fromOklch({ l, c: mid, h: colour.h }))) low = mid; else high = mid; }
    c = low;
  }
  return toHex(fromOklch({ l, c, h: colour.h }).map((v) => gamma(Math.max(0, v))) as Rgb);
}

export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) throw new RangeError(`Not a hex colour: ${hex}`);
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}
/** WCAG contrast, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** AA for normal text, with a little room so rounding to 8-bit colour never drops below it. */
const AA = 4.6;
const CHROMA_CAP = 0.19;
/** Below this a colour reads as grey, black or white, and the theme falls back to ink. */
const GREY = 0.025;
const GROUND_LIGHT = 0.965;
const GROUND_DARK = 0.22;

export interface BrandTheme {
  /** 0 to 360, and chroma capped so neon brands stay readable. Both drive the tinted neutrals. */
  hue: number; chroma: number;
  accentLight: string; accentDark: string; onAccentLight: string; onAccentDark: string;
}
/**
 * The brand colour, moved in lightness only as far as needed: accent text on the page and text on the accent both pass 4.5:1,
 * in light and dark. Null or unreadable input gives the neutral theme.
 */
export function brandTheme(hex: string | null | undefined): BrandTheme {
  const brand = (hex && hexToOklch(hex)) || { l: 0.3, c: 0, h: 0 };
  const grey = brand.c < GREY;
  const hue = Math.round(brand.h * 10) / 10;
  const chroma = Math.round(Math.min(brand.c, CHROMA_CAP) * 1000) / 1000;
  const tint = Math.min(chroma, 0.02);
  const groundLight = oklchToHex({ l: GROUND_LIGHT, c: Math.min(tint, 0.01), h: hue });
  const groundDark = oklchToHex({ l: GROUND_DARK, c: Math.min(tint, 0.01), h: hue });
  const white = "#ffffff";
  const ink = oklchToHex({ l: 0.18, c: tint, h: hue });
  const c = grey ? chroma : Math.min(brand.c, 0.26);

  let lightL = grey ? Math.min(brand.l, 0.32) : brand.l;
  while (lightL > 0.05 && Math.min(contrastRatio(oklchToHex({ l: lightL, c, h: hue }), groundLight), contrastRatio(oklchToHex({ l: lightL, c, h: hue }), white)) < AA) lightL -= 0.005;
  let darkL = grey ? Math.max(brand.l, 0.9) : Math.max(brand.l, 0.6);
  while (darkL < 0.98 && Math.min(contrastRatio(oklchToHex({ l: darkL, c, h: hue }), groundDark), contrastRatio(oklchToHex({ l: darkL, c, h: hue }), ink)) < AA) darkL += 0.005;

  return { hue, chroma, accentLight: oklchToHex({ l: lightL, c, h: hue }), accentDark: oklchToHex({ l: darkL, c, h: hue }), onAccentLight: white, onAccentDark: ink };
}

const NAMES: [string, string][] = [
  ["black", "#000000"], ["charcoal", "#36454f"], ["dark grey", "#555555"], ["grey", "#808080"], ["light grey", "#c8c8c8"], ["off-white", "#f7f3ea"], ["white", "#ffffff"],
  ["cream", "#fdf0d0"], ["beige", "#dcc9a3"], ["tan", "#c19a6b"], ["brown", "#7b4a21"], ["dark brown", "#4a2c17"], ["rust", "#b7410e"], ["terracotta", "#d2694b"],
  ["maroon", "#6e0f1a"], ["burgundy", "#8c1c3c"], ["red", "#e01e1e"], ["coral", "#ff6f55"], ["salmon", "#fa9a85"], ["orange", "#ff8000"], ["amber", "#ffb300"], ["gold", "#d4a017"], ["mustard", "#c9a227"],
  ["yellow", "#ffe600"], ["pale yellow", "#fff4a3"], ["lime", "#a6e000"], ["neon green", "#39ff14"], ["green", "#1f9d3a"], ["forest green", "#1c5b2e"], ["olive", "#7a7a1f"], ["sage", "#a3b18a"], ["mint", "#a8e6cf"],
  ["teal", "#0f8080"], ["dark teal", "#00515a"], ["turquoise", "#30d5c8"], ["cyan", "#00d5ff"], ["sky blue", "#7cc4f5"], ["blue", "#1f6feb"], ["royal blue", "#2f48d6"], ["navy", "#14213d"], ["slate blue", "#5b6e8c"], ["pale blue", "#cfe4f7"],
  ["indigo", "#4330a8"], ["violet", "#7c3aed"], ["purple", "#8e2fb5"], ["plum", "#6b2a5b"], ["lavender", "#c9b8f0"], ["magenta", "#e0119d"], ["hot pink", "#ff3d94"], ["pink", "#f7a1c4"], ["pale pink", "#fbdbe6"], ["mauve", "#b083a2"],
];
const NAMED = NAMES.map(([name, hex]) => ({ name, lab: toOklab(parseHex(hex) as Rgb) }));

/** Plain English name of the closest common colour. Null when the text is not a hex colour. */
export function nearestColourName(hex: string): string | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const lab = toOklab(rgb);
  let best = NAMED[0] as (typeof NAMED)[number], distance = Infinity;
  for (const item of NAMED) {
    const d = (lab[0] - item.lab[0]) ** 2 + 4 * ((lab[1] - item.lab[1]) ** 2 + (lab[2] - item.lab[2]) ** 2);
    if (d < distance) { best = item; distance = d; }
  }
  return best.name;
}
