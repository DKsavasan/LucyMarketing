import * as fontkit from "fontkit";
import { BUNDLED_FAMILY, bundledFonts } from "../fonts/bundled.ts";
import { classifyFamily, pickWideFamily, type FontClass } from "../font-match.ts";
import type { SubsetFontLoader } from "../font-loader.ts";
import type { BrandKit, FontFile } from "../types.ts";
import { fallbackFontsFor, isAlphabetic } from "./scripts.ts";

/** Weights worth loading for each role. Headlines want heavy cuts, body text wants calm ones. */
export const DISPLAY_WEIGHTS = [500, 600, 700, 800];
export const BODY_WEIGHTS = [400, 500, 600, 700];

type ParsedFont = fontkit.Font;

export interface Face {
  /** Unique name the face is registered under when drawing. */
  id: string;
  weight: number;
  data: Uint8Array;
  font: ParsedFont;
}

/** Everything is in ems, before tracking. */
export interface Measured {
  advance: number;
  inkLeft: number;
  inkRight: number;
  ascent: number;
  /** Ink below the baseline. Negative when the ink floats above it, as a quotation mark does. */
  descent: number;
  graphemes: number;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const parsed = new WeakMap<Uint8Array, Face | null>();
let nextId = 0;

function toFace(file: FontFile): Face | null {
  const known = parsed.get(file.data);
  if (known !== undefined) return known;
  let face: Face | null = null;
  try {
    // The drawing engine reads TTF, OTF and WOFF; a WOFF2 from a website is left out and a fallback is used.
    const signature = String.fromCharCode(...file.data.subarray(0, 4));
    if (signature !== "wOF2") {
      const font = fontkit.create(Buffer.from(file.data));
      if ("layout" in font && font.unitsPerEm > 0) face = { id: `f${nextId++}`, weight: file.weight, data: file.data, font };
    }
  } catch {
    face = null;
  }
  parsed.set(file.data, face);
  return face;
}

const covers = (face: Face, character: string) => /\s|\p{Cf}|\p{M}/u.test(character) || face.font.hasGlyphForCodePoint(character.codePointAt(0) ?? 0);

/** One role of the brand's type, with the extra fonts its text needs. */
export class Typeface {
  readonly fontClass: FontClass;
  readonly #faces: Face[];
  readonly #extras: Face[][];
  readonly #cache = new Map<string, Measured>();

  constructor(family: string, faces: Face[], extras: Face[][]) {
    this.fontClass = classifyFamily(family);
    this.#faces = faces;
    this.#extras = extras;
  }

  all(): Face[] {
    return [...this.#faces, ...this.#extras.flat()];
  }

  /** The closest available cut to each wish, first wish that is within 50 units, else the closest to the first. */
  weight(...wishes: number[]): number {
    for (const wish of wishes) {
      const hit = this.#faces.find((f) => Math.abs(f.weight - wish) <= 50);
      if (hit) return hit.weight;
    }
    return closest(this.#faces, wishes[0] ?? 400).weight;
  }

  /** Faces to draw some text with. The one that covers most of it comes first because it sets the baseline. */
  facesFor(text: string, weight: number): [Face, ...Face[]] {
    const own = closest(this.#faces, weight);
    const extras = this.#extras.map((group) => closest(group, weight));
    const letters = [...text].filter((c) => /[\p{L}\p{N}]/u.test(c));
    const count = (face: Face) => letters.filter((c) => covers(face, c)).length;
    const lead = extras.reduce((best, face) => (count(face) > count(best) * 1.6 ? face : best), own);
    return [lead, ...[own, ...extras].filter((f) => f !== lead)];
  }

  measure(text: string, weight: number): Measured {
    const id = `${weight}|${text}`;
    const cached = this.#cache.get(id);
    if (cached) return cached;
    const faces = this.facesFor(text, weight);
    const runs: { face: Face; text: string }[] = [];
    for (const c of text) {
      const last = runs[runs.length - 1];
      if (last && covers(last.face, c) && (last.face === faces[0] || /\s|\p{M}/u.test(c) || !covers(faces[0], c))) last.text += c;
      else runs.push({ face: faces.find((f) => covers(f, c)) ?? faces[0], text: c });
    }
    const out: Measured = { advance: 0, inkLeft: Infinity, inkRight: 0, ascent: 0, descent: -Infinity, graphemes: [...graphemes.segment(text)].length };
    for (const run of runs) {
      const em = run.face.font.unitsPerEm;
      const glyphs = run.face.font.layout(run.text);
      const box = glyphs.bbox;
      if (Number.isFinite(box.minX) && box.maxX > box.minX) {
        out.inkLeft = Math.min(out.inkLeft, out.advance + box.minX / em);
        out.inkRight = Math.max(out.inkRight, out.advance + box.maxX / em);
        out.ascent = Math.max(out.ascent, box.maxY / em);
        out.descent = Math.max(out.descent, -box.minY / em);
      }
      out.advance += glyphs.advanceWidth / em;
    }
    if (!Number.isFinite(out.inkLeft)) out.inkLeft = 0;
    if (!Number.isFinite(out.descent)) out.descent = 0;
    this.#cache.set(id, out);
    return out;
  }

  /** Height of the letters that a line of this text is judged by: capitals, or the script's own height. */
  capHeight(text: string, weight: number): number {
    const face = this.facesFor(text, weight)[0];
    const cap = face.font.capHeight / face.font.unitsPerEm;
    return /\p{Script=Latin}|\p{N}/u.test(text) && cap > 0.4 ? cap : Math.max(cap > 0.4 ? cap : 0.7, 0.7);
  }

  /** Distance from the top of a line box to the baseline, the way the drawing engine places it. */
  baseline(text: string, weight: number, size: number, lineHeight: number): number {
    const { font } = this.facesFor(text, weight)[0];
    const ascent = (font.ascent / font.unitsPerEm) * size;
    const descent = (-font.descent / font.unitsPerEm) * size;
    return (lineHeight - ascent - descent) / 2 + ascent;
  }
}

function closest<T extends { weight: number }>(list: T[], weight: number): T {
  const first = list[0];
  if (!first) throw new Error("A typeface needs at least one font file");
  return list.reduce((best, f) => (Math.abs(f.weight - weight) < Math.abs(best.weight - weight) ? f : best), first);
}

export interface BrandType {
  display: Typeface;
  body: Typeface;
}

async function resolveRole(files: FontFile[], text: string, weights: number[], loader: SubsetFontLoader): Promise<Typeface> {
  const upright = files.filter((f) => f.style === "normal");
  let faces = (upright.length > 0 ? upright : files).map(toFace).filter((f) => f !== null);
  let family = files[0]?.family ?? BUNDLED_FAMILY;
  const letters = [...new Set(text)].filter((c) => !/\s/u.test(c));
  const misses = (c: string) => !faces.some((f) => covers(f, c));
  // A word set half in the brand font and half in another looks broken, so the whole role moves to a close relative.
  const alphabet = letters.filter(isAlphabetic);
  const gaps = (candidates: Face[]) => alphabet.filter((c) => !candidates.some((f) => covers(f, c))).length;
  if (faces.length === 0 || gaps(faces) > 0) {
    const name = files[0]?.family;
    // Google's copy of the same family is often complete where the website's file was cut down to basic Latin.
    for (const relative of name ? [name, pickWideFamily(name)] : []) {
      const { files: found, resolvedFamily } = await loader.load(relative, weights);
      const relatives = found.map(toFace).filter((f) => f !== null);
      if (relatives.length === 0 || (faces.length > 0 && gaps(relatives) >= gaps(faces))) continue;
      faces = relatives;
      family = resolvedFamily;
      if (gaps(faces) === 0) break;
    }
  }
  if (faces.length === 0) {
    faces = (await bundledFonts()).map(toFace).filter((f) => f !== null);
    family = BUNDLED_FAMILY;
  }
  const missing = letters.filter(misses).join("");
  const serif = ["serif", "slab"].includes(classifyFamily(family));
  const extras = await Promise.all(
    (missing ? fallbackFontsFor(missing, text) : []).map(async (font) => {
      const name = serif ? font.serif : font.sans;
      try {
        const loaded = font.subset ? await loader.loadSubset(name, weights, [...new Set(text)].join("")) : (await loader.load(name, weights)).files;
        return loaded.map(toFace).filter((f) => f !== null);
      } catch {
        return [];
      }
    }),
  );
  return new Typeface(family, faces, extras.filter((group) => group.length > 0));
}

/** Parses the brand's fonts and adds what they lack for the characters that will be drawn. */
export async function resolveBrandType(brand: BrandKit, texts: (string | null | undefined)[], loader: SubsetFontLoader): Promise<BrandType> {
  const text = [...texts, brand.name, "0123456789"].filter(Boolean).join(" ");
  const displayFiles = brand.displayFont.length > 0 ? brand.displayFont : brand.bodyFont;
  const bodyFiles = brand.bodyFont.length > 0 ? brand.bodyFont : brand.displayFont;
  const [display, body] = await Promise.all([resolveRole(displayFiles, text, DISPLAY_WEIGHTS, loader), resolveRole(bodyFiles, text, BODY_WEIGHTS, loader)]);
  return { display, body };
}
