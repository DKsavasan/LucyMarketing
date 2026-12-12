import type { FontClass } from "../font-match.ts";
import { isRtl, tokenize, type Token } from "./scripts.ts";
import type { Typeface } from "./typeface.ts";

export interface TextLine {
  text: string;
  /** Ink edges from the line's origin, in pixels. Aligning on ink rather than advance keeps big and small type on one edge. */
  inkLeft: number;
  inkRight: number;
  ascent: number;
  descent: number;
}

/** Lines ready to draw. The block is measured from the top of the first line's capitals to the last baseline. */
export interface SetText {
  typeface: Typeface;
  weight: number;
  size: number;
  /** Letter spacing in ems. */
  tracking: number;
  lineHeight: number;
  capHeight: number;
  lines: TextLine[];
  width: number;
  height: number;
  /** Ink below the last baseline. */
  descent: number;
  rtl: boolean;
}

export interface FitOptions {
  typeface: Typeface;
  weight: number;
  width: number;
  height?: number;
  maxSize: number;
  minSize: number;
  maxLines: number;
  tracking?: number;
  leading?: number;
}

const DISPLAY_TRACKING: Record<FontClass, number> = { grotesk: -0.016, geometric: -0.018, rounded: -0.012, serif: -0.012, slab: -0.01, mono: -0.035, display: 0.002 };
const DISPLAY_LEADING: Record<FontClass, number> = { grotesk: 1, geometric: 1.02, rounded: 1.04, serif: 1.04, slab: 1.06, mono: 1.08, display: 1.02 };

/** Joined scripts break apart when letters are spaced, so only alphabets with separate letters are tracked. */
const trackable = (text: string) => !/[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Thai}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);

export const displayTracking = (typeface: Typeface, text: string) => (trackable(text) ? DISPLAY_TRACKING[typeface.fontClass] : 0);
export const displayLeading = (typeface: Typeface) => DISPLAY_LEADING[typeface.fontClass];

const PAUSE = /[,.;:!?،。、]$/u;

const join = (tokens: Token[]) => tokens.map((t, i) => (i > 0 && t.space ? " " : "") + t.text).join("");

interface Split {
  lines: string[];
  /** Widest line in ems. */
  width: number;
  cost: number;
}

/** Splits into exactly `count` lines of similar width, avoiding a lonely last word and lines that end on a tiny word. */
function splitInto(tokens: Token[], count: number, typeface: Typeface, weight: number, tracking: number): Split | null {
  const n = tokens.length;
  if (count > n) return null;
  const widths = new Map<number, number>();
  const widthOf = (from: number, to: number) => {
    const id = from * 1000 + to;
    const known = widths.get(id);
    if (known !== undefined) return known;
    const m = typeface.measure(join(tokens.slice(from, to)), weight);
    const width = m.inkRight - m.inkLeft + tracking * Math.max(0, m.graphemes - 1);
    widths.set(id, width);
    return width;
  };
  const ideal = widthOf(0, n) / count;
  const cost = (from: number, to: number) => {
    const width = widthOf(from, to);
    const ratio = width / ideal;
    let value = ratio > 1 ? (ratio - 1) ** 2 * 9 : (1 - ratio) ** 2 * 2.5;
    const last = tokens[to - 1];
    const bare = (last?.text ?? "").replace(/[\p{P}]/gu, "");
    if (to < n && tokens[to]?.space && /^\p{L}{1,3}$/u.test(bare)) value += bare.length <= 2 ? 0.12 : 0.05;
    if (to < n && /^[\p{Sc}]?[\d.,]+$/u.test(bare)) value += 0.35;
    // Lines that end where the sentence pauses read better than lines that run over a comma.
    if (to < n && PAUSE.test(last?.text ?? "")) value -= 0.08;
    if (count > 1) value += 0.07 * tokens.slice(from, to - 1).filter((t) => PAUSE.test(t.text)).length;
    if (to === n && count > 1 && to - from === 1 && ratio < 0.62) value += 0.8;
    return value;
  };
  const best: ({ cost: number; from: number } | undefined)[][] = Array.from({ length: count + 1 }, () => new Array(n + 1).fill(undefined));
  const start = best[0];
  if (start) start[0] = { cost: 0, from: 0 };
  for (let line = 1; line <= count; line++) {
    for (let to = line; to <= n - (count - line); to++) {
      for (let from = line - 1; from < to; from++) {
        const before = best[line - 1]?.[from];
        if (!before) continue;
        const total = before.cost + cost(from, to);
        const row = best[line];
        const current = row?.[to];
        if (row && (!current || total < current.cost)) row[to] = { cost: total, from };
      }
    }
  }
  const end = best[count]?.[n];
  if (!end) return null;
  const lines: string[] = [];
  let width = 0;
  for (let line = count, to = n; line > 0; line--) {
    const from = best[line]?.[to]?.from ?? 0;
    lines.unshift(join(tokens.slice(from, to)));
    width = Math.max(width, widthOf(from, to));
    to = from;
  }
  return { lines, width, cost: end.cost };
}

function build(text: string, lines: string[], size: number, o: FitOptions, tracking: number): SetText {
  const measured = lines.map((line): TextLine => {
    const m = o.typeface.measure(line, o.weight);
    return {
      text: line,
      inkLeft: m.inkLeft * size,
      inkRight: (m.inkRight + tracking * Math.max(0, m.graphemes - 1)) * size,
      ascent: m.ascent * size,
      descent: m.descent * size,
    };
  });
  // Accented capitals and scripts with deep descenders get the extra leading they need, plain lines stay tight.
  const clearance = measured.slice(1).reduce((most, line, i) => Math.max(most, (measured[i]?.descent ?? 0) + line.ascent), 0);
  const lineHeight = Math.max((o.leading ?? 1.3) * size, clearance + size * 0.05);
  const capHeight = o.typeface.capHeight(text, o.weight) * size;
  return {
    typeface: o.typeface,
    weight: o.weight,
    size,
    tracking,
    lineHeight,
    capHeight,
    lines: measured,
    width: Math.max(...measured.map((l) => l.inkRight - l.inkLeft)),
    height: capHeight + (lines.length - 1) * lineHeight,
    descent: measured[measured.length - 1]?.descent ?? 0,
    rtl: isRtl(text),
  };
}

/**
 * Sets text as large as it will go inside a box, trying every line count and keeping the one that reads biggest
 * without ragged lines. It never cuts text: when nothing fits at `minSize` it adds lines and then shrinks.
 */
export function fitText(text: string, o: FitOptions): SetText {
  const tracking = o.tracking ?? 0;
  const tokens = tokenize(text);
  if (tokens.length === 0) tokens.push({ text: " ", space: false });
  let chosen: { set: SetText; score: number } | null = null;
  for (let count = 1; count <= Math.min(tokens.length, o.maxLines + 4); count++) {
    if (count > o.maxLines && chosen && chosen.set.size >= o.minSize) break;
    const split = splitInto(tokens, count, o.typeface, o.weight, tracking);
    if (!split) break;
    let size = Math.min(o.maxSize, (o.width / split.width) * 0.999);
    let set = build(text, split.lines, size, o, tracking);
    if (o.height !== undefined && set.height > o.height) {
      size *= o.height / set.height;
      set = build(text, split.lines, size, o, tracking);
    }
    const overflow = Math.max(0, count - o.maxLines);
    const score = size * (1 - Math.min(0.3, split.cost * 0.16)) * (1 - 0.018 * (count - 1)) * 0.94 ** overflow;
    if (!chosen || score > chosen.score) chosen = { set, score };
  }
  if (!chosen) throw new Error("There is no text to set");
  return chosen.set;
}

/** Sets text at one size, wrapping to the fewest balanced lines that fit the width. */
export function setText(text: string, o: Omit<FitOptions, "maxSize" | "minSize" | "maxLines" | "height"> & { size: number; maxLines?: number; balance?: boolean }): SetText {
  const tracking = o.tracking ?? 0;
  const tokens = tokenize(text);
  if (tokens.length === 0) tokens.push({ text: " ", space: false });
  const fit: FitOptions = { ...o, maxSize: o.size, minSize: o.size, maxLines: o.maxLines ?? 99 };
  for (let count = 1; count <= tokens.length; count++) {
    const split = splitInto(tokens, count, o.typeface, o.weight, tracking);
    if (split && split.width * o.size <= o.width) return build(text, split.lines, o.size, fit, tracking);
  }
  return fitText(text, fit);
}
