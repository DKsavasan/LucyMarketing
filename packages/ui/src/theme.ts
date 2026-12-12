import { contrast, oklchToRgb, parseHex, rgbToHex, rgbToOklch, type Oklch, type Rgb } from "./lib/color.ts";

/** Lucy petrol, worn until a brand has been read. */
export const DEFAULT_BRAND = "#00606B";

/** Lightness of the fixed surfaces accents sit on. styles.css uses the same numbers. */
export const SURFACES = {
  light: { ground: 0.968, surface: 0.995, sunken: 0.94, soft: 0.93, ink: 0.215 },
  dark: { ground: 0.178, surface: 0.222, sunken: 0.15, soft: 0.3, ink: 0.955 },
} as const;

export type Scheme = keyof typeof SURFACES;

export interface BrandTheme {
  /** Hue in degrees. Colourless brands keep the petrol hue, so the neutrals are never plain grey. */
  hue: number;
  /** Chroma after the cap. Zero for colourless brands. */
  chroma: number;
  light: AccentSet;
  dark: AccentSet;
}
export interface AccentSet {
  /** Fills: buttons, selected marks, progress. */
  accent: string;
  accentHover: string;
  /** Text and icons on top of the accent. */
  onAccent: string;
  /** Accent for thin things on the page: links, focus rings, checked edges. AA as text on every surface. */
  accentInk: string;
}

const CHROMA_CAP = 0.23;
const COLOURLESS = 0.028;
const TEXT_MIN = 4.6;
const WHITE: Rgb = [1, 1, 1];

const surfaceRgb = (l: number, h: number): Rgb => oklchToRgb({ l, c: 0.012, h });

/** Nearest lightness to `color` (searching one way) where `ok` holds. */
function walk(color: Oklch, step: number, ok: (rgb: Rgb) => boolean): Oklch | null {
  for (let l = color.l; l >= 0 && l <= 1; l += step) {
    const next = { ...color, l };
    if (ok(oklchToRgb(next))) return next;
  }
  return null;
}

function accentSet(brand: Oklch, scheme: Scheme): AccentSet {
  const s = SURFACES[scheme];
  const inkRgb = surfaceRgb(SURFACES.light.ink, brand.h);
  const paper = surfaceRgb(0.985, brand.h);
  const softRgb = oklchToRgb({ l: s.soft, c: Math.min(brand.c * 0.4, 0.05), h: brand.h });
  const grounds = [surfaceRgb(s.ground, brand.h), surfaceRgb(s.surface, brand.h), surfaceRgb(s.sunken, brand.h), softRgb];

  if (brand.c === 0) {
    const ink = rgbToHex(surfaceRgb(s.ink, brand.h));
    return scheme === "light"
      ? { accent: ink, accentHover: rgbToHex(surfaceRgb(0.33, brand.h)), onAccent: rgbToHex(paper), accentInk: ink }
      : { accent: ink, accentHover: rgbToHex(surfaceRgb(0.87, brand.h)), onAccent: rgbToHex(inkRgb), accentInk: ink };
  }

  // In dark the fill itself has to lift off the ground, not only carry its text.
  const ground = grounds[0]!;
  const visible = (rgb: Rgb) => scheme === "light" || contrast(rgb, ground) >= 3.1;
  const start = { ...brand, l: Math.min(0.9, Math.max(scheme === "light" ? 0.34 : 0.42, brand.l)) };
  const carriesWhite = (rgb: Rgb) => contrast(rgb, WHITE) >= TEXT_MIN && visible(rgb);
  const carriesInk = (rgb: Rgb) => contrast(rgb, inkRgb) >= 5.4;
  const nearest = (ok: (rgb: Rgb) => boolean) =>
    [walk(start, -0.004, ok), walk(start, 0.004, ok)].filter((v): v is Oklch => v !== null).sort((a, b) => Math.abs(a.l - brand.l) - Math.abs(b.l - brand.l))[0];
  const white = nearest(carriesWhite);
  const ink = nearest(carriesInk);
  const distance = (v: Oklch | undefined) => (v ? Math.abs(v.l - brand.l) : Infinity);
  const useWhite = distance(white) <= distance(ink) + 0.045;
  const fill = (useWhite ? white : ink) ?? start;
  const textMin = useWhite ? (rgb: Rgb) => contrast(rgb, WHITE) >= 4.5 : (rgb: Rgb) => contrast(rgb, inkRgb) >= 4.5;
  const hover = { ...fill, l: fill.l + (useWhite ? -0.045 : fill.l > 0.8 ? -0.04 : 0.035) };
  const hoverRgb = oklchToRgb(hover);

  const readable = (rgb: Rgb) => grounds.every((g) => contrast(rgb, g) >= TEXT_MIN);
  const textStart = { ...brand, l: scheme === "light" ? Math.min(brand.l, 0.6) : Math.max(brand.l, 0.6) };
  const accentInk = walk(textStart, scheme === "light" ? -0.004 : 0.004, readable) ?? { l: s.ink, c: 0.012, h: brand.h };

  return {
    accent: rgbToHex(oklchToRgb(fill)),
    accentHover: rgbToHex(textMin(hoverRgb) ? hoverRgb : oklchToRgb(fill)),
    onAccent: useWhite ? "#ffffff" : rgbToHex(inkRgb),
    accentInk: rgbToHex(oklchToRgb(accentInk)),
  };
}

/** Works out the whole theme from one colour. Anything that isn't a hex colour falls back to Lucy petrol. */
export function brandTheme(hex: string | null | undefined): BrandTheme {
  const fallback = rgbToOklch(parseHex(DEFAULT_BRAND)!);
  const read = hex ? parseHex(hex) : null;
  const raw = read ? rgbToOklch(read) : fallback;
  // Very dark and very light colours read as black or white however much chroma the maths finds.
  const colourless = raw.c < COLOURLESS || raw.l < 0.2 || (raw.l > 0.95 && raw.c < 0.06);
  const brand: Oklch = colourless ? { l: raw.l, c: 0, h: fallback.h } : { l: raw.l, c: Math.min(raw.c, CHROMA_CAP), h: raw.h };
  return { hue: brand.h, chroma: brand.c, light: accentSet(brand, "light"), dark: accentSet(brand, "dark") };
}

export type BrandThemeVars = Record<`--${string}`, string>;

/**
 * CSS variables for a brand, to put inline on <html> (or on any element that also has data-theme).
 * Safe on the server. styles.css derives every other colour from them.
 */
export function brandThemeVars(hex: string | null | undefined): BrandThemeVars {
  const t = brandTheme(hex);
  return {
    "--h": t.hue.toFixed(2),
    "--c": t.chroma.toFixed(4),
    "--accent-light": t.light.accent,
    "--accent-hover-light": t.light.accentHover,
    "--on-accent-light": t.light.onAccent,
    "--accent-ink-light": t.light.accentInk,
    "--accent-dark": t.dark.accent,
    "--accent-hover-dark": t.dark.accentHover,
    "--on-accent-dark": t.dark.onAccent,
    "--accent-ink-dark": t.dark.accentInk,
  };
}

/** Re-tints a page that is already open with one 900 ms cross-fade. Call it once, when a brand has just been read. */
export function retint(hex: string | null | undefined, root: HTMLElement = document.documentElement): void {
  const vars = brandThemeVars(hex);
  const from = Number.parseFloat(getComputedStyle(root).getPropertyValue("--h"));
  const to = Number.parseFloat(vars["--h"]!);
  if (Number.isFinite(from)) vars["--h"] = (from + ((((to - from) % 360) + 540) % 360) - 180).toFixed(2);
  root.setAttribute("data-retint", "");
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  setTimeout(() => root.removeAttribute("data-retint"), 1000);
}
