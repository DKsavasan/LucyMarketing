import type { VisualSpec } from "@marketone/core";
import type { BrandKit } from "../types.ts";
import { BLACK, WHITE, contrast, distance, fromOklch, hexLuminance, nudgeToContrast, parseHex, toHex, toOklch } from "./color.ts";

/** WCAG AA for text, with a little room so rounding and compression never push a pixel under it. */
export const TEXT_TARGET = 4.5 + 0.3;
const SHAPE_CONTRAST = 3;

export interface Palette {
  /** The brand's main field colour. */
  panel: string;
  /** A second field colour for layouts built on one loud block. */
  field: string;
  paper: string;
  ink: string;
  accents: string[];
}

export interface Paint {
  ink: string;
  price: string;
  /** Decoration such as a large quotation mark. */
  mark: string;
  buttonFill: string;
  buttonInk: string;
}

/** Colours in a visual spec come from a language model, so each is pulled back to the nearest brand colour. */
function snap(hex: string | null | undefined, brand: string[]): string | null {
  const parsed = hex ? parseHex(hex) : null;
  if (!parsed) return null;
  const clean = toHex(parsed);
  const nearest = brand.map((b) => ({ b, d: distance(b, clean) })).sort((x, y) => x.d - y.d)[0];
  if (!nearest) return clean;
  return nearest.d <= 0.12 ? nearest.b : null;
}

export function buildPalette(brand: BrandKit, overlay: VisualSpec["overlay"]): Palette {
  const colors = brand.colors.flatMap((c) => {
    const rgb = parseHex(c.hex);
    return rgb ? [{ hex: toHex(rgb), role: c.role }] : [];
  });
  const byRole = (role: string) => colors.filter((c) => c.role === role).map((c) => c.hex);
  const chroma = (hex: string) => toOklch(hex).c;
  const vivid = [...colors].map((c) => c.hex).sort((a, b) => chroma(b) - chroma(a));

  const primary = byRole("primary")[0] ?? vivid[0] ?? "#16181d";
  const seed = toOklch(chroma(primary) > 0.03 ? primary : (vivid[0] ?? primary));
  const softTint = Math.min(seed.c, 0.012);

  const lights = [...byRole("background"), ...colors.map((c) => c.hex)].filter((c) => hexLuminance(c) > 0.78 && chroma(c) < 0.06);
  const paper = lights[0] ?? WHITE;
  const darks = [...byRole("text"), ...byRole("background"), ...colors.map((c) => c.hex)].filter((c) => hexLuminance(c) < 0.035 && contrast(c, paper) >= 10);
  const ink = darks[0] ?? fromOklch({ l: 0.2, c: softTint, h: seed.h });

  const asked = snap(overlay.panelColor, colors.map((c) => c.hex));
  const tooPlain = (hex: string) => distance(hex, WHITE) < 0.04;
  const panel = asked && !tooPlain(asked) ? asked : tooPlain(primary) ? ink : primary;
  const accents = [...new Set([...byRole("accent"), ...byRole("primary"), ...byRole("secondary"), ...vivid.filter((c) => chroma(c) > 0.08)])];
  const field = accents.find((c) => chroma(c) > 0.07 && distance(c, panel) > 0.1) ?? panel;
  return { panel, field, paper, ink, accents };
}

/** The first candidate that passes; white or black always does, because one of them reads on any colour. */
export function inkOn(background: string, palette: Palette, preferred?: string | null): string {
  const dark = hexLuminance(background) < 0.2;
  const order = dark ? [palette.paper, WHITE, palette.ink, BLACK] : [palette.ink, palette.paper, WHITE, BLACK];
  const asked = preferred && parseHex(preferred) ? toHex(parseHex(preferred)!) : null;
  const candidates = asked && [palette.paper, palette.ink, WHITE, BLACK, ...palette.accents].some((c) => distance(c, asked) < 0.06) ? [asked, ...order] : order;
  return candidates.find((c) => contrast(c, background) >= TEXT_TARGET) ?? (contrast(WHITE, background) >= contrast(BLACK, background) ? WHITE : BLACK);
}

/** Colours for everything that sits on one flat background. */
export function paintOn(background: string, palette: Palette, preferredInk?: string | null): Paint {
  const ink = inkOn(background, palette, preferredInk);
  const loud = palette.accents.filter((c) => distance(c, background) > 0.14 && toOklch(c).c > 0.06);
  const buttonFill =
    loud.find((c) => contrast(c, background) >= SHAPE_CONTRAST) ??
    [palette.paper, palette.ink, WHITE, BLACK].find((c) => c === ink || contrast(c, background) >= SHAPE_CONTRAST) ??
    ink;
  const price = loud.map((c) => nudgeToContrast(c, background, TEXT_TARGET, 0.06)).find((c) => c !== null && distance(c, ink) > 0.12) ?? ink;
  return { ink, price, mark: loud.find((c) => contrast(c, background) >= 2) ?? ink, buttonFill, buttonInk: labelOn(buttonFill, palette) };
}

export function labelOn(fill: string, palette: Palette): string {
  const options = [palette.paper, WHITE, palette.ink, BLACK].filter((c) => contrast(c, fill) >= TEXT_TARGET);
  // Light type on a saturated button reads as a button; dark type is used when light type would not pass.
  return options[0] ?? (contrast(WHITE, fill) >= contrast(BLACK, fill) ? WHITE : BLACK);
}
