import { ASPECT_PIXELS, type AspectRatio, type VisualSpec } from "@marketone/core";
import { displayLeading, displayTracking, fitText, setText, type SetText } from "../text/typeset.ts";
import type { BrandType, Typeface } from "../text/typeface.ts";
import { USUAL_SAFE_AREA, type SafeArea } from "../safe-area.ts";
import type { OverlayText } from "../types.ts";
import type { Box } from "./analyse.ts";
import { logoSize } from "./logo.ts";

export type Fill = "panel" | "field" | "paper";
export type Backdrop = Fill | "photo";
export type Align = "start" | "center" | "end";
export type Role = "headline" | "sub" | "price" | "number" | "label" | "wordmark" | "mark";

export interface Placed {
  role: Role;
  set: SetText;
  /** Column the lines align in. `y` is the top of the capitals. */
  x: number;
  y: number;
  width: number;
  align: Align;
}

export interface ButtonShape {
  box: Box;
  radius: number;
}

/** Text that shares one background and therefore one set of colours. */
export interface Group {
  backdrop: Backdrop;
  placed: Placed[];
  buttons: ButtonShape[];
}

export interface Shape {
  box: Box;
  fill: Fill;
  radius: number;
  lift: boolean;
}

export interface Geometry {
  photo: Box;
  shapes: Shape[];
  groups: Group[];
  logo: { box: Box; backdrop: Backdrop } | null;
}

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

/** What a carousel holds still from frame to frame. */
export interface Held {
  headlineSize?: number;
  panel?: number;
  corner?: Corner;
}

interface Scale {
  margin: number;
  headline: number;
  sub: number;
  label: number;
  logo: number;
}

/** Type sizes are tuned per placement, for the width each one is seen at on a phone. */
const SCALES: Record<AspectRatio, Scale> = {
  "9:16": { margin: 76, headline: 122, sub: 44, label: 42, logo: 56 },
  "4:5": { margin: 72, headline: 112, sub: 41, label: 38, logo: 48 },
  "1:1": { margin: 68, headline: 104, sub: 39, label: 36, logo: 46 },
  "1.91:1": { margin: 54, headline: 84, sub: 34, label: 31, logo: 40 },
  "16:9": { margin: 100, headline: 150, sub: 54, label: 48, logo: 64 },
};

const HEADLINE_SCALE = { s: 0.8, m: 0.9, l: 1, xl: 1.14 } as const;

export const isCompact = (typeface: Typeface) => ["serif", "slab", "mono", "display"].includes(typeface.fontClass);

export interface StackOptions {
  width: number;
  /** Most height the whole stack may take. */
  height?: number;
  headline: number;
  lines: number;
  sub?: number;
  label?: number;
  actions?: boolean;
}

export interface Stack {
  width: number;
  height: number;
  headline: SetText;
  place(x: number, y: number, align?: Align): Pick<Group, "placed" | "buttons">;
}

export class Stage {
  readonly aspect: AspectRatio;
  readonly W: number;
  readonly H: number;
  readonly scale: Scale;
  readonly type: BrandType;
  readonly text: OverlayText;
  readonly overlay: VisualSpec["overlay"];
  readonly held: Held;
  /** Where type may go. Below `buttons`, a line has to end at `lowerRight`, left of the app's button column. */
  readonly safe: { top: number; bottom: number; left: number; right: number; lowerRight: number; buttons: number };
  /** The parts of the frame the app draws over. Only on vertical. */
  readonly hidden: Box[];
  /** The app covers so much of the foot that a panel down there would push the picture out of sight. */
  readonly deepFoot: boolean;
  /** Attention inside a box of a region of the canvas, once the photo is cropped to that region. */
  readonly busy: (region: Box, box: Box) => number;
  readonly #logoAspect: number | null;
  readonly #name: string;

  constructor(i: {
    aspect: AspectRatio;
    type: BrandType;
    text: OverlayText;
    overlay: VisualSpec["overlay"];
    logoAspect: number | null;
    name: string;
    safeZones: boolean;
    safeArea?: SafeArea | null;
    held?: Held;
    busy: (region: Box, box: Box) => number;
  }) {
    this.aspect = i.aspect;
    this.W = ASPECT_PIXELS[i.aspect].width;
    this.H = ASPECT_PIXELS[i.aspect].height;
    this.scale = SCALES[i.aspect];
    this.type = i.type;
    this.text = i.text;
    this.overlay = i.overlay;
    this.held = i.held ?? {};
    this.busy = i.busy;
    this.#logoAspect = i.logoAspect;
    this.#name = i.name;
    const m = this.scale.margin;
    const area = i.aspect === "9:16" && i.safeZones ? (i.safeArea ?? USUAL_SAFE_AREA) : null;
    const { W, H } = this;
    const right = area ? Math.min(W - m, Math.floor(W * (1 - area.right))) : W - m;
    this.safe = {
      top: area ? Math.ceil(H * area.top) : m,
      bottom: area ? Math.floor(H * (1 - area.bottom)) : H - m,
      left: area ? Math.max(m, Math.ceil(W * area.left)) : m,
      right,
      lowerRight: area ? Math.min(right, Math.floor(W * (1 - area.buttons.width))) : right,
      buttons: area ? Math.floor(H * (1 - area.buttons.height)) : H,
    };
    this.hidden = area ? [{ x: 0, y: 0, width: W, height: H * area.top }, { x: 0, y: this.safe.bottom, width: W, height: H - this.safe.bottom }, { x: this.safe.lowerRight, y: this.safe.buttons, width: W - this.safe.lowerRight, height: this.safe.bottom - this.safe.buttons }] : [];
    this.deepFoot = area !== null && area.bottom > 0.28;
  }

  get full(): Box {
    return { x: 0, y: 0, width: this.W, height: this.H };
  }

  headlineMax(factor = 1): number {
    // Two or three short words can carry far more size than a sentence.
    const length = [...this.text.headline].length;
    const boost = factor >= 0.74 ? Math.min(1.9, Math.max(1, Math.sqrt(19 / Math.max(1, length)))) : 1;
    const size = this.scale.headline * factor * boost * HEADLINE_SCALE[this.overlay.headlineScale];
    return this.held.headlineSize ? Math.min(size, this.held.headlineSize) : size;
  }

  headline(text: string, width: number, max: number, lines: number, height?: number): SetText {
    const typeface = this.type.display;
    const heavy = ["serif", "slab"].includes(typeface.fontClass) ? [600, 700, 500] : typeface.fontClass === "display" ? [400, 700] : [800, 700, 600];
    return fitText(text, {
      typeface,
      weight: typeface.weight(...heavy),
      width,
      ...(height === undefined ? {} : { height }),
      maxSize: max,
      minSize: Math.min(max, this.scale.sub * 1.35),
      maxLines: lines,
      tracking: displayTracking(typeface, text),
      leading: displayLeading(typeface),
    });
  }

  sub(text: string, width: number, size = this.scale.sub): SetText {
    const typeface = this.type.body;
    return setText(text, { typeface, weight: typeface.weight(500, 400, 600), width: Math.min(width, size * 24), size, leading: 1.3 });
  }

  display(text: string, size: number): SetText {
    const typeface = this.type.display;
    return setText(text, { typeface, weight: typeface.weight(700, 800, 600), width: Infinity, size, tracking: displayTracking(typeface, text), maxLines: 1 });
  }

  button(text: string, size: number, maxWidth: number) {
    const typeface = this.type.body;
    const weight = typeface.weight(700, 600, 500);
    const pad = size * 1.05;
    let label = setText(text, { typeface, weight, width: Infinity, size, maxLines: 1 });
    const room = maxWidth - pad * 2;
    if (label.width > room) {
      const oneLine = (size * room) / label.width;
      label = oneLine >= size * 0.82 ? setText(text, { typeface, weight, width: Infinity, size: oneLine, maxLines: 1 }) : fitText(text, { typeface, weight, width: room, maxSize: size * 0.9, minSize: size * 0.5, maxLines: 2, leading: 1.2 });
    }
    const height = Math.round(size * 1.6 + label.height);
    return { label, width: Math.ceil(label.width + pad * 2), height, radius: isCompact(this.type.display) ? Math.round(size * 0.14) : Math.min(height / 2, size * 1.3) };
  }

  /** Logo, or the brand's name set in its own type when there is no logo file. */
  signature(height = this.scale.logo, maxWidth = this.W * 0.3): { width: number; height: number; at(x: number, y: number, backdrop: Backdrop): { logo: Geometry["logo"]; placed: Placed[] } } {
    if (this.#logoAspect !== null) {
      const size = logoSize(this.#logoAspect, height, maxWidth);
      return { ...size, at: (x, y, backdrop) => ({ logo: { box: { x, y, ...size }, backdrop }, placed: [] }) };
    }
    let set = this.display(this.#name, height * 0.86);
    if (set.width > maxWidth) set = this.display(this.#name, (height * 0.86 * maxWidth) / set.width);
    return { width: set.width, height: set.capHeight, at: (x, y) => ({ logo: null, placed: [{ role: "wordmark", set, x, y, width: set.width, align: "start" }] }) };
  }

  /** Price and button side by side, or one above the other when the column is narrow. */
  actions(width: number, labelSize = this.scale.label) {
    const { price, button } = this.text;
    const key = button ? this.button(button, labelSize, width) : null;
    let tag = price ? this.display(price, labelSize * 1.55) : null;
    if (tag && tag.width > width) tag = this.display(price ?? "", (labelSize * 1.55 * width) / tag.width);
    const gap = labelSize * 0.95;
    const inline = !tag || !key || tag.width + gap + key.width <= width;
    const height = key ? (inline || !tag ? key.height : tag.capHeight + gap + key.height) : (tag?.capHeight ?? 0);
    const total = inline ? (tag?.width ?? 0) + (key?.width ?? 0) + (tag && key ? gap : 0) : Math.max(tag?.width ?? 0, key?.width ?? 0);
    return {
      width: total,
      height,
      empty: !tag && !key,
      place: (x: number, y: number, align: Align = "start"): Pick<Group, "placed" | "buttons"> => {
        const placed: Placed[] = [];
        const buttons: ButtonShape[] = [];
        const shift = (w: number) => (align === "center" ? (width - w) / 2 : align === "end" ? width - w : 0);
        let bx = x + shift(inline ? total : (key?.width ?? 0));
        let by = y;
        if (tag) {
          const tx = x + shift(inline ? total : tag.width);
          placed.push({ role: "price", set: tag, x: tx, y: inline && key ? y + (key.height - tag.capHeight) / 2 : y, width: tag.width, align: "start" });
          if (inline) bx += tag.width + gap;
          else by += tag.capHeight + gap;
        }
        if (key) {
          buttons.push({ box: { x: bx, y: by, width: key.width, height: key.height }, radius: key.radius });
          placed.push({ role: "label", set: key.label, x: bx, y: by + (key.height - key.label.capHeight) / 2, width: key.width, align: "center" });
        }
        return { placed, buttons };
      },
    };
  }

  /** Headline, supporting line and actions in one column, with gaps that follow the size of the type around them. */
  stack(o: StackOptions, text: { headline: string; sub: string | null } = this.text): Stack {
    let subSize = o.sub ?? this.scale.sub;
    let labelSize = o.label ?? this.scale.label;
    let result = this.#stackOnce(o, text, subSize, labelSize);
    for (let i = 0; i < 4 && o.height !== undefined && (result.height > o.height + 1 || result.headline.size < subSize * 1.3); i++) {
      subSize *= 0.93;
      labelSize *= 0.95;
      result = this.#stackOnce(o, text, subSize, labelSize);
    }
    return result;
  }

  #stackOnce(o: StackOptions, text: { headline: string; sub: string | null }, subSize: number, labelSize: number): Stack {
    const actions = o.actions === false ? null : this.actions(o.width, labelSize);
    const row = actions && !actions.empty ? actions : null;
    const afterSub = subSize * 1.15;
    // The supporting line keeps to the headline's width, so the two read as one block.
    const measure = (head: SetText) => Math.min(o.width, Math.max(head.width * 1.04, o.width * 0.62, subSize * 13));
    const gapOver = (head: SetText) => Math.max(head.descent, head.size * 0.16) + subSize * 0.78;
    const settle = (head: SetText) => {
      const line = text.sub ? this.sub(text.sub, measure(head), subSize) : null;
      const below = (line ? gapOver(head) + line.height : 0) + (row ? afterSub + (line ? 0 : head.size * 0.12) + row.height : 0);
      return { line, below };
    };
    let headline = this.headline(text.headline, o.width, o.headline, o.lines, o.height);
    for (let i = 0; i < 3 && o.height !== undefined && headline.height + settle(headline).below > o.height + 1; i++) {
      headline = this.headline(text.headline, o.width, o.headline, o.lines, Math.max(subSize, o.height - settle(headline).below));
    }
    const { line: sub, below } = settle(headline);
    const height = headline.height + below;
    return {
      width: Math.max(headline.width, sub?.width ?? 0, row?.width ?? 0),
      height,
      headline,
      place: (x, y, align = "start") => {
        const placed: Placed[] = [{ role: "headline", set: headline, x, y, width: o.width, align }];
        const buttons: ButtonShape[] = [];
        let cursor = y + headline.height;
        if (sub) {
          cursor += gapOver(headline);
          placed.push({ role: "sub", set: sub, x, y: cursor, width: o.width, align });
          cursor += sub.height;
        }
        if (row) {
          cursor += afterSub + (sub ? 0 : headline.size * 0.12);
          const drawn = row.place(x, cursor, align);
          placed.push(...drawn.placed);
          buttons.push(...drawn.buttons);
        }
        return { placed, buttons };
      },
    };
  }
}
