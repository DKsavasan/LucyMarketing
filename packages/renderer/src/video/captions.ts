import { USUAL_SAFE_AREA, type SafeArea } from "../safe-area.ts";
import sharp from "sharp";
import type { AspectRatio } from "@marketone/core";
import { boundsOf, lineBoxes } from "../image/paint.ts";
import { drawShapes, drawTexts, type PaintedShape, type PaintedText } from "../image/draw.tsx";
import { paintOn, type Palette } from "../image/palette.ts";
import { isCompact } from "../image/stage.ts";
import { isRtl } from "../text/scripts.ts";
import type { BrandType } from "../text/typeface.ts";
import { displayTracking, fitText, setText, type SetText } from "../text/typeset.ts";

export interface Word {
  text: string;
  start: number;
  end: number;
}

export interface Phrase {
  words: Word[];
  start: number;
  end: number;
}

const MOST_WORDS = 5;
const MOST_LETTERS = 24;
const PAUSE = 0.35;
const LINGER = 0.28;

const letters = (words: Word[]) => [...words.map((w) => w.text).join(" ")].length;

/** Short phrases that follow the voice: they end where the speaker pauses, and never leave one small word alone. */
export function toPhrases(words: Word[], until: number): Phrase[] {
  const clean = words.filter((w) => w.text.trim() && Number.isFinite(w.start) && w.start < until).map((w) => ({ ...w, text: w.text.trim(), end: Math.max(w.end, w.start + 0.05) }));
  const groups: Word[][] = [];
  for (const word of clean) {
    const current = groups[groups.length - 1];
    const last = current?.[current.length - 1];
    const full = current && (current.length >= MOST_WORDS || letters([...current, word]) > MOST_LETTERS);
    const paused = last && (word.start - last.end > PAUSE || /[.!?…。！？؟]["'”’)]*$/u.test(last.text));
    const comma = last && current && current.length >= 3 && /[,;:،、]$/u.test(last.text);
    // A figure stays with the word after it, or the screen says "340" and then "grams"
    const figure = full && !paused && !comma && last && current.length > 1 && /\d$/u.test(last.text);
    if (figure) groups.push([...current.splice(-1), word]);
    else if (!current || full || paused || comma) groups.push([word]);
    else current.push(word);
  }
  for (let i = 1; i < groups.length; i++) {
    const [before, group] = [groups[i - 1], groups[i]];
    const tail = before?.[before.length - 1];
    if (!before || !group || group.length > 1 || !tail || before.length < 3) continue;
    const first = group[0];
    if (first && first.start - tail.end <= PAUSE && !/[.!?…。！？؟]$/u.test(tail.text)) group.unshift(...before.splice(-1));
  }
  return groups.flatMap((group, i) => {
    const [first, last] = [group[0], group[group.length - 1]];
    if (!first || !last) return [];
    const next = groups[i + 1]?.[0]?.start ?? Infinity;
    const end = next - last.end < 0.45 ? next : last.end + LINGER;
    return [{ words: group, start: Math.max(0, first.start - 0.03), end: Math.min(until, Math.max(end - 0.03, first.start + 0.2)) }];
  });
}

/** Spreads a written caption over a shot when there is no voice to follow. */
export function spreadCaption(caption: string, start: number, seconds: number): Word[] {
  const words = caption.trim().split(/\s+/).filter(Boolean);
  const weights = words.map((w) => [...w].length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  const speaking = Math.min(seconds - 0.15, Math.max(seconds * 0.6, total * 0.075));
  let cursor = start + 0.05;
  return words.map((text, i) => {
    const length = (speaking * (weights[i] ?? 1)) / total;
    const word = { text, start: cursor, end: cursor + length };
    cursor += length;
    return word;
  });
}

export interface CaptionTrack {
  /** Where the strip of caption images sits on the frame. */
  top: number;
  height: number;
  /** What is on screen, in order, with no gaps. Null means nothing. */
  steps: { image: Buffer | null; seconds: number }[];
}

interface Layout {
  width: number;
  height: number;
  left: number;
  right: number;
  /** Last baseline never goes below this. */
  bottom: number;
  size: number;
}

function layoutFor(aspect: AspectRatio, width: number, height: number, area: SafeArea): Layout {
  const size = { "9:16": 78, "4:5": 72, "1:1": 66, "1.91:1": 50, "16:9": 74 }[aspect];
  const margin = width * 0.07;
  if (aspect === "9:16") {
    const side = Math.max(0.12, area.left, area.right, area.buttons.width);
    return { width, height, left: width * side, right: width * (1 - side), bottom: height * Math.min(0.735, 1 - area.bottom - 0.02), size };
  }
  return { width, height, left: margin, right: width - margin, bottom: height * 0.88, size };
}

/** A caption that ends on a comma or full stop looks cut off from a longer line, so those go. */
const tidyEnd = (words: string[]) => words.map((w, n) => (n === words.length - 1 ? w.replace(/[,.;:،。、]+$/u, "") || w : w));

export async function drawCaptions(i: { phrases: Phrase[]; seconds: number; aspect: AspectRatio; width: number; height: number; type: BrandType; palette: Palette; safeArea?: SafeArea | null }): Promise<CaptionTrack | null> {
  const { phrases, type, palette } = i;
  if (phrases.length === 0) return null;
  const layout = layoutFor(i.aspect, i.width, i.height, i.safeArea ?? USUAL_SAFE_AREA);
  const typeface = type.display;
  const weight = typeface.weight(800, 700, 600);
  const room = layout.right - layout.left;
  const padX = Math.round(layout.size * 0.42);
  const padY = Math.round(layout.size * 0.34);
  const fill = palette.panel;
  const { ink, price } = paintOn(fill, palette);
  const spoken = price === ink ? null : price;
  const top = Math.floor(Math.max(0, layout.bottom - layout.size * 3.4));
  const height = Math.ceil(layout.bottom + layout.size * 0.9) - top;

  const draw = async (phrase: Phrase): Promise<(active: number) => Promise<Buffer>> => {
    const text = tidyEnd(phrase.words.map((w) => w.text)).join(" ");
    const tracking = displayTracking(typeface, text);
    const set = fitText(text, { typeface, weight, width: room - padX * 2, height: layout.size * 2.4, maxSize: layout.size, minSize: layout.size * 0.7, maxLines: 2, tracking, leading: 1.24 });
    const y = layout.bottom - top - set.height;
    const placed = { role: "headline" as const, set, x: layout.left + padX, y, width: room - padX * 2, align: "center" as const };
    const boxes = lineBoxes(placed);
    const shapes: PaintedShape[] = boxes.map((box, n) => {
      const baseline = y + set.capHeight + n * set.lineHeight;
      const boxTop = baseline - set.capHeight - padY;
      return { box: { x: box.x - padX, y: boxTop, width: box.width + padX * 2, height: set.capHeight + padY * 2 }, color: fill, radius: isCompact(typeface) ? 4 : Math.round(layout.size * 0.22) };
    });
    // Neighbouring lines share one block of colour, as if the label were cut from one piece.
    shapes.slice(1).forEach((shape, n) => {
      const above = shapes[n];
      if (!above) return;
      const narrow = boundsOf([{ ...shape.box }]).width < above.box.width ? shape.box : above.box;
      const r = shape.radius;
      shapes.push({ box: { x: narrow.x, y: above.box.y + above.box.height - r, width: narrow.width, height: shape.box.y - above.box.y - above.box.height + r * 2 }, color: fill, radius: 0 });
    });
    const backing = await drawShapes(shapes, i.width, height, []);
    const pieces = spoken && !set.rtl ? splitWords(set, phrase.words.length, boxes.map((b) => b.x), y, weight) : null;
    return async (active) => {
      const texts: PaintedText[] = pieces ? pieces.map((p, n) => ({ placed: p, color: n === active && spoken ? spoken : ink })) : [{ placed, color: ink }];
      return sharp(backing).composite([{ input: await drawTexts(texts, i.width, height), left: 0, top: 0 }]).png({ compressionLevel: 4 }).toBuffer();
    };
  };

  const steps: CaptionTrack["steps"] = [];
  let clock = 0;
  const add = (image: Buffer | null, until: number) => {
    const seconds = until - clock;
    if (seconds <= 0.001) return;
    steps.push({ image, seconds });
    clock = until;
  };
  for (const phrase of phrases) {
    add(null, phrase.start);
    const render = await draw(phrase);
    if (!spoken || isRtl(phrase.words[0]?.text ?? "")) {
      add(await render(-1), phrase.end);
      continue;
    }
    for (const [n] of phrase.words.entries()) {
      const next = phrase.words[n + 1];
      add(await render(n), next ? Math.min(next.start, phrase.end) : phrase.end);
    }
  }
  add(null, i.seconds);
  return { top, height, steps };
}

/** One placed piece per word at the spot it has inside its line, so a single word can change colour. */
function splitWords(set: SetText, count: number, lineLefts: number[], y: number, weight: number) {
  const pieces = set.lines.flatMap((line, n) => {
    const words = line.text.split(" ");
    return words.map((text, w) => {
      const before = w === 0 ? "" : `${words.slice(0, w).join(" ")} `;
      const m = before ? set.typeface.measure(before, weight) : null;
      const word = setText(text, { typeface: set.typeface, weight, width: Infinity, size: set.size, tracking: set.tracking, maxLines: 1 });
      const inkLeft = word.lines[0]?.inkLeft ?? 0;
      const x = (lineLefts[n] ?? 0) - line.inkLeft + (m ? (m.advance + m.graphemes * set.tracking) * set.size : 0) + inkLeft;
      return { role: "headline" as const, set: word, x, y: y + n * set.lineHeight + set.capHeight - word.capHeight, width: word.width, align: "start" as const };
    });
  });
  // Scripts without spaces, or words that carry their own, do not map one to one, so the line stays whole.
  return pieces.length === count ? pieces : null;
}
