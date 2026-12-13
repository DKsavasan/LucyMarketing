import type { VisualSpec } from "@marketone/core";
import { displayTracking, fitText } from "../text/typeset.ts";
import type { Box } from "./analyse.ts";
import { isCompact, type Backdrop, type Corner, type Fill, type Geometry, type Group, type Placed, type Shape, type Stack, type Stage } from "./stage.ts";

type Layout = (s: Stage) => Geometry;

const solid = (box: Box, fill: Fill, radius = 0, lift = false): Shape => ({ box, fill, radius, lift });
const group = (backdrop: Backdrop, ...parts: Partial<Pick<Group, "placed" | "buttons">>[]): Group => ({
  backdrop,
  placed: parts.flatMap((p) => p.placed ?? []),
  buttons: parts.flatMap((p) => p.buttons ?? []),
});

/** A column that keeps left of the app's buttons once it reaches down to them. */
function columnAt(s: Stage, left: number, top: number, build: (width: number) => Stack): Stack {
  const free = build(s.safe.right - left);
  return top + free.height > s.safe.buttons ? build(s.safe.lowerRight - left) : free;
}

/** Logo in the quieter top corner of the picture, or wherever the caller says. */
function signOnPhoto(s: Stage, photo: Box, corners: Corner[] = ["top-left", "top-right"], height = s.scale.logo) {
  const mark = s.signature(height);
  const inset = s.scale.margin;
  const top = Math.max(photo.y + inset, s.safe.top);
  const bottom = Math.min(photo.y + photo.height - inset, s.safe.bottom);
  const spots = corners.map((corner) => {
    const y = corner.startsWith("top") ? top : bottom - mark.height;
    const right = corner.startsWith("top") ? s.safe.right : s.safe.lowerRight;
    const x = corner.endsWith("left") ? Math.max(photo.x + inset, s.safe.left) : Math.min(photo.x + photo.width - inset, right) - mark.width;
    return { x, y, busy: s.busy(photo, { x: x - 20, y: y - 20, width: mark.width + 40, height: mark.height + 40 }) };
  });
  const spot = spots.reduce((a, b) => (b.busy < a.busy - 0.012 ? b : a));
  const drawn = mark.at(spot.x, spot.y, "photo");
  return { logo: drawn.logo, group: group("photo", drawn) };
}

/**
 * A solid field along the bottom, photo above it, so the words never lie on the product. On vertical the field runs on under the app's own
 * caption and buttons. Where those take a third of the frame the field moves to the top instead.
 */
const bottomPanel: Layout = (s) => {
  const { W, H, scale } = s;
  const m = scale.margin;
  const stacked = () => {
    const vertical = s.aspect === "9:16";
    const pad = vertical ? 60 : 64;
    const left = vertical ? s.safe.left : m;
    const width = (vertical ? s.safe.lowerRight : W - m) - left;
    const mark = s.signature(vertical ? 44 : 42, 230);
    const actions = s.actions(width - mark.width - 48);
    const row = Math.max(actions.height, mark.height);
    // Half of a vertical frame stays with the picture
    const foot = vertical ? H - s.safe.bottom : pad * 0.92;
    const stack = s.stack({ width, height: H * 0.5 - pad - foot - row - 54 + (vertical ? 0 : pad * -0.08), headline: s.headlineMax(vertical ? 0.9 : 0.95), lines: vertical ? 4 : 3, actions: false });
    const height = Math.max(Math.round(pad + stack.height + 54 + row + foot), s.held.panel ?? 0);
    const top = H - height;
    const rowY = H - foot - row;
    const signed = mark.at(left + width - mark.width, rowY + (row - mark.height) / 2, "panel");
    return {
      photo: { x: 0, y: 0, width: W, height: top },
      shapes: [solid({ x: 0, y: top, width: W, height }, "panel")],
      groups: [group("panel", stack.place(left, top + pad), actions.place(left, rowY + (row - actions.height) / 2), signed)],
      logo: signed.logo,
    };
  };
  if (s.deepFoot) return sideSplit(s);
  if (s.aspect === "9:16" || s.aspect === "4:5") return stacked();
  const wide = s.aspect === "16:9";
  const square = s.aspect === "1:1";
  const pad = square ? 58 : wide ? 72 : 42;
  const actions = s.actions(square ? 380 : 330);
  const gutter = square ? 56 : wide ? 90 : 52;
  const room = W - m * 2 - (actions.empty ? 0 : actions.width + gutter);
  if (wide && s.text.sub) {
    const headlineWidth = room * 0.6;
    const headline = s.stack({ width: headlineWidth, height: H * 0.25, headline: s.headlineMax(0.66), lines: 3, actions: false }, { headline: s.text.headline, sub: null });
    const sub = s.sub(s.text.sub, room - headline.width - gutter, 44);
    const inner = Math.max(headline.height, sub.height, actions.height);
    const height = Math.max(Math.round(inner + pad * 2), s.held.panel ?? 0);
    const top = H - height;
    const center = top + height / 2;
    const photo = { x: 0, y: 0, width: W, height: top };
    const sign = signOnPhoto(s, photo);
    const line: Placed = { role: "sub", set: sub, x: m + headline.width + gutter, y: center - sub.height / 2, width: room - headline.width - gutter, align: "start" };
    return {
      photo,
      shapes: [solid({ x: 0, y: top, width: W, height }, "panel")],
      groups: [group("panel", headline.place(m, center - headline.height / 2), { placed: [line] }, actions.place(W - m - actions.width, center - actions.height / 2)), sign.group],
      logo: sign.logo,
    };
  }
  const stack = s.stack({ width: room, height: H * (square ? 0.4 : 0.42) - pad * 2 + 10, headline: s.headlineMax(square ? 0.86 : 0.78), lines: square ? 3 : 2, actions: false, sub: square ? 36 : scale.sub * 0.94 });
  // Long words need the full width more than they need the button beside them.
  if (square && stack.headline.size < scale.headline * 0.5 && !actions.empty) return stacked();
  const height = Math.max(Math.round(Math.max(stack.height, actions.height) + pad * 2), s.held.panel ?? 0);
  const top = H - height;
  const photo = { x: 0, y: 0, width: W, height: top };
  const sign = signOnPhoto(s, photo);
  return {
    photo,
    shapes: [solid({ x: 0, y: top, width: W, height }, "panel")],
    groups: [group("panel", stack.place(m, s.held.panel ? top + pad : top + (height - stack.height) / 2), actions.place(W - m - actions.width, top + (height - actions.height) / 2)), sign.group],
    logo: sign.logo,
  };
};

/** A large headline set straight on the top of a full photo, with the actions at the foot. */
const topHeadline: Layout = (s) => {
  const { W, scale } = s;
  const m = scale.margin;
  const photo = s.full;
  if (s.aspect === "9:16") {
    const { left, top } = s.safe;
    const mark = s.signature();
    const under = top + mark.height + 62;
    const stack = columnAt(s, left, under, (width) => s.stack({ width, height: Math.min(560, (s.safe.bottom - top) * 0.46), headline: s.headlineMax(1.08), lines: 4, actions: false }));
    const signed = mark.at(left, top, "photo");
    const actions = s.actions(s.safe.lowerRight - left);
    return {
      photo,
      shapes: [],
      groups: [group("photo", signed, stack.place(left, under)), group("photo", actions.place(left, s.safe.bottom - actions.height))],
      logo: signed.logo,
    };
  }
  if (s.aspect === "4:5") {
    const mark = s.signature(46);
    const stack = s.stack({ width: W - m * 2, height: 430, headline: s.headlineMax(1.02), lines: 3, actions: false });
    const actions = s.actions(W - m * 2);
    const signed = mark.at((W - mark.width) / 2, m, "photo");
    return {
      photo,
      shapes: [],
      groups: [group("photo", signed, stack.place(m, m + mark.height + 54, "center")), group("photo", actions.place(m, s.safe.bottom - actions.height, "center"))],
      logo: signed.logo,
    };
  }
  const mark = s.signature();
  const actions = s.actions(W * 0.6);
  const foot = s.safe.bottom;
  const signed = mark.at(W - m - mark.width, foot - Math.max(actions.height, mark.height) / 2 - mark.height / 2, "photo");
  if (s.aspect === "16:9" && s.text.sub) {
    const width = W * 0.56;
    const headline = s.stack({ width, height: 440, headline: s.headlineMax(0.96), lines: 3, actions: false }, { headline: s.text.headline, sub: null });
    const sub = s.sub(s.text.sub, W - m * 2 - width - 120, 46);
    const line: Placed = { role: "sub", set: sub, x: W - m - sub.width, y: m, width: sub.width, align: "start" };
    return {
      photo,
      shapes: [],
      groups: [group("photo", headline.place(m, m), { placed: [line] }), group("photo", actions.place(m, foot - actions.height), { placed: signed.placed })],
      logo: signed.logo,
    };
  }
  const square = s.aspect === "1:1";
  const stack = s.stack({ width: square ? W - m * 2 : W * 0.64, height: square ? 380 : 300, headline: s.headlineMax(square ? 1.04 : 0.92), lines: 3, actions: false });
  return {
    photo,
    shapes: [],
    groups: [group("photo", stack.place(m, m)), group("photo", actions.place(m, foot - actions.height), { placed: signed.placed })],
    logo: signed.logo,
  };
};

/** Half colour, half picture. Stacked on tall shapes, side by side on wide ones. */
const sideSplit: Layout = (s) => {
  const { W, H, scale } = s;
  const m = scale.margin;
  if (s.aspect === "9:16" || s.aspect === "4:5") {
    const vertical = s.aspect === "9:16";
    const mark = s.signature();
    const left = vertical ? s.safe.left : m;
    const top = vertical ? s.safe.top : 64;
    const under = top + mark.height + (vertical ? 66 : 54);
    // At least a fifth of a vertical frame between the words and the app's caption is left for the product
    const room = vertical ? Math.min(620, s.safe.bottom - H * 0.2 - under - 64) : 500;
    const build = (width: number) => s.stack({ width, height: room, headline: s.headlineMax(vertical ? (s.deepFoot ? 0.86 : 1) : 0.98), lines: 4 });
    const stack = vertical ? columnAt(s, left, under, build) : build(W - m * 2);
    const height = Math.max(Math.round(under + stack.height + 64), s.held.panel ?? 0);
    const signed = mark.at(left, top, "panel");
    return {
      photo: { x: 0, y: height, width: W, height: H - height },
      shapes: [solid({ x: 0, y: 0, width: W, height }, "panel")],
      groups: [group("panel", signed, stack.place(left, under))],
      logo: signed.logo,
    };
  }
  const share = s.aspect === "1:1" ? 0.5 : s.aspect === "16:9" ? 0.44 : 0.48;
  const pad = s.aspect === "1:1" ? 54 : s.aspect === "16:9" ? 88 : 48;
  const panelWidth = Math.round(W * share);
  const right = s.overlay.textZone === "right";
  const x = right ? W - panelWidth : 0;
  const width = panelWidth - pad * 2;
  const mark = s.signature(s.scale.logo, width * 0.7);
  const actions = s.actions(width);
  const bottom = H - pad;
  const headTop = pad + mark.height;
  const headBottom = actions.empty ? bottom : bottom - actions.height;
  const room = headBottom - headTop - { "1.91:1": 76, "16:9": 190, "1:1": 110 }[s.aspect as "1:1"];
  const stack = s.stack({ width, height: room, headline: s.headlineMax(s.aspect === "1:1" ? 0.82 : s.aspect === "16:9" ? 0.74 : 0.84), lines: s.aspect === "1:1" ? 5 : 4, actions: false, sub: s.aspect === "16:9" ? 46 : s.aspect === "1:1" ? 36 : 31 });
  const signed = mark.at(x + pad, pad, "panel");
  // Sits a little above the middle of the free space, where a centred block looks centred.
  const free = headBottom - headTop - stack.height;
  const y = headTop + (s.held.panel ? Math.min(free * 0.5, (headBottom - headTop) * 0.2) : free * 0.5);
  return {
    photo: { x: right ? 0 : panelWidth, y: 0, width: W - panelWidth, height: H },
    shapes: [solid({ x, y: 0, width: panelWidth, height: H }, "panel")],
    groups: [group("panel", signed, stack.place(x + pad, y), actions.place(x + pad, bottom - actions.height))],
    logo: signed.logo,
  };
};

/** The photo does the talking. Small type goes in whichever corner is calmest. */
const quietCorner: Layout = (s) => {
  const { W, scale } = s;
  const photo = s.full;
  const share = { "9:16": 0.66, "4:5": 0.58, "1:1": 0.54, "1.91:1": 0.44, "16:9": 0.36 }[s.aspect];
  const factor = { "9:16": 0.66, "4:5": 0.64, "1:1": 0.62, "1.91:1": 0.66, "16:9": 0.54 }[s.aspect];
  const stack = s.stack({ width: W * share, headline: s.headlineMax(factor), lines: 3, sub: scale.sub * 0.86, label: scale.label * 0.84, ...(s.aspect === "1.91:1" ? { height: 330 } : {}) });
  const spot = (corner: Corner): Box => {
    const top = corner.startsWith("top");
    const y = top ? s.safe.top : s.safe.bottom - stack.height;
    const right = y + stack.height > s.safe.buttons || s.aspect === "9:16" && !top ? s.safe.lowerRight : s.safe.right;
    return { x: corner.endsWith("left") ? s.safe.left : right - stack.width, y, width: stack.width, height: stack.height };
  };
  const zone = s.overlay.textZone;
  const corners: Corner[] = ["bottom-left", "top-left", "top-right", "bottom-right"];
  const ranked = corners
    .map((corner) => ({ corner, score: s.busy(photo, spot(corner)) - (zone !== "center" && corner.includes(zone) ? 0.025 : 0) }))
    .sort((a, b) => a.score - b.score);
  const corner = s.held.corner ?? ranked[0]?.corner ?? "bottom-left";
  const box = spot(corner);
  const across = (c: Corner): Corner => (c.endsWith("left") ? (c.replace("left", "right") as Corner) : (c.replace("right", "left") as Corner));
  const over = (c: Corner): Corner => (c.startsWith("top") ? (c.replace("top", "bottom") as Corner) : (c.replace("bottom", "top") as Corner));
  const mark = s.signature(scale.logo * 0.9);
  const clear = s.safe.right - s.safe.left - stack.width >= mark.width + 60;
  const sign = signOnPhoto(s, photo, [over(corner), over(across(corner)), ...(clear ? [across(corner)] : [])], scale.logo * 0.9);
  return { photo, shapes: [], groups: [group("photo", stack.place(box.x, box.y)), sign.group], logo: sign.logo };
};

interface NumberParts {
  before: string | null;
  number: string;
  after: string | null;
  headline: string;
}

const SIGN = "[\\p{Sc}%٪]";
/** A number with its separators ("1,299.00", "12 990"). */
const DIGITS = "(?:\\p{Nd}{1,3}(?:\\s\\p{Nd}{3})+(?!\\p{Nd})(?:[.,]\\p{Nd}+)?|\\p{Nd}+(?:[.,٫٬'’]\\p{Nd}+)*)";
const SIGNED = new RegExp(`[^\\s\\p{Nd}]*${SIGN}\\s?${DIGITS}\\S*|\\S*?${DIGITS}\\s?${SIGN}\\S*`, "u");
const PLAIN = new RegExp(`\\S*?${DIGITS}\\S*`, "u");

/** The figure as a whole word, so "24/7" or "$19-$29" is never cut in half. Money and percentages win over counts. */
function figureIn(text: string): { index: number; length: number; figure: string } | null {
  const match = SIGNED.exec(text) ?? PLAIN.exec(text);
  if (!match) return null;
  const lead = /^[\s"'“”„«»‘’([]*/u.exec(match[0])?.[0].length ?? 0;
  const figure = match[0].slice(lead).replace(/[\s"'“”„«»‘’)\].,;:!?]+$/u, "");
  return { index: match.index + lead, length: match[0].length - lead, figure };
}

/** Finds the figure to blow up: the price when there is one, else the first number in the headline. */
export function findNumber(text: { headline: string; price: string | null }): NumberParts | null {
  const price = text.price ? figureIn(text.price) : null;
  if (text.price && price) {
    return {
      before: text.price.slice(0, price.index).trim() || null,
      number: price.figure,
      after: text.price.slice(price.index + price.length).trim() || null,
      headline: text.headline,
    };
  }
  const found = figureIn(text.headline);
  if (!found) return null;
  const rest = text.headline.slice(found.index + found.length).trim();
  // "4.9 stars from runners" reads on from the figure, so the figure is not said twice.
  const leads = found.index === 0 && rest.length > 2;
  return { before: null, number: found.figure, after: null, headline: leads ? rest : text.headline };
}

/** One huge figure on a loud field, photo in the rest. */
const bigNumber: Layout = (s) => {
  const parts = findNumber(s.text);
  if (!parts) return sideSplit(s);
  const { W, H, scale } = s;
  const m = scale.margin;
  const typeface = s.type.display;
  const figure = (width: number, height: number) =>
    fitText(parts.number.replace(/\s/g, " "), { typeface, weight: typeface.weight(800, 700, 900), width, height, maxSize: 2000, minSize: 10, maxLines: 1, tracking: displayTracking(typeface, parts.number) * 1.8 });
  const note = (text: string | null, width: number) => (text ? s.sub(text, width, scale.sub) : null);

  /** Small words before the figure, the figure, then the words after it, as one column. */
  const numberBlock = (width: number, height: number) => {
    const before = note(parts.before, width);
    const after = note(parts.after, width);
    const gap = scale.sub * 0.75;
    const big = figure(width, height - (before ? before.height + gap : 0) - (after ? after.height + gap : 0));
    // Currency signs and commas reach past the digits, above and below.
    const rise = before ? Math.max(0, (big.lines[0]?.ascent ?? 0) - big.capHeight) : 0;
    const drop = after ? Math.max(0, big.descent) : 0;
    return {
      height: big.height + (before ? before.height + gap + rise : 0) + (after ? after.height + gap + drop : 0),
      width: big.width,
      /** How far a currency sign rises over the digits when nothing stands above them. */
      over: before ? 0 : Math.max(0, (big.lines[0]?.ascent ?? 0) - big.capHeight),
      gap: Math.max(after ? 0 : big.descent, 0) + scale.sub * 1.15,
      place: (x: number, y: number): { placed: Placed[] } => {
        const placed: Placed[] = [];
        let cursor = y;
        if (before) {
          placed.push({ role: "sub", set: before, x, y: cursor, width, align: "start" });
          cursor += before.height + gap + rise;
        }
        placed.push({ role: "number", set: big, x, y: cursor, width, align: "start" });
        cursor += big.height;
        if (after) placed.push({ role: "sub", set: after, x, y: cursor + drop + gap, width, align: "start" });
        return { placed };
      },
    };
  };
  const rest = { headline: parts.headline, sub: s.text.sub };
  const wide = s.aspect === "16:9";
  const pad = { "9:16": 72, "4:5": 64, "1:1": 60, "1.91:1": 48, "16:9": 88 }[s.aspect];
  const fieldWidth = { "9:16": s.safe.lowerRight - s.safe.left + pad * 2, "4:5": W, "1:1": W / 2, "1.91:1": Math.round(W * 0.54), "16:9": W / 2 }[s.aspect];
  const button = s.text.button ? s.button(s.text.button, scale.label, fieldWidth - pad * 2) : null;
  const buttonAt = (x: number, y: number): Pick<Group, "placed" | "buttons"> =>
    button
      ? {
          buttons: [{ box: { x, y, width: button.width, height: button.height }, radius: button.radius }],
          placed: [{ role: "label", set: button.label, x, y: y + (button.height - button.label.capHeight) / 2, width: button.width, align: "center" }],
        }
      : { placed: [], buttons: [] };

  if (s.aspect === "9:16") {
    const { left, lowerRight: right } = s.safe;
    const width = right - left;
    const mark = s.signature();
    // The logo shares the last line with the button, on the field, so it never lands on the product
    const row = Math.max(button?.height ?? 0, mark.height);
    const fits = !button || button.width + 40 + mark.width <= width;
    const footer = fits ? row : (button?.height ?? 0) + 40 + mark.height;
    const most = (s.deepFoot ? s.safe.bottom - s.safe.top - H * 0.2 - pad : H * 0.5 - (H - s.safe.bottom) - pad) - footer - 56;
    const block = numberBlock(width, most * 0.52);
    const stack = s.stack({ width, height: most - block.height - block.gap, headline: s.headlineMax(0.62), lines: 3, actions: false }, rest);
    const inner = block.height + block.gap + stack.height + 56 + footer;
    const y = s.deepFoot ? s.safe.top + block.over : s.safe.bottom - inner;
    const end = y + inner;
    const signed = fits ? mark.at(button ? right - mark.width : left, end - row / 2 - mark.height / 2, "field") : mark.at(left, end - mark.height, "field");
    const buttonY = fits ? end - row / 2 - (button?.height ?? 0) / 2 : end - footer;
    const field = s.deepFoot ? { x: 0, y: 0, width: W, height: Math.round(end + pad) } : { x: 0, y: y - pad, width: W, height: H - y + pad };
    return {
      photo: s.deepFoot ? { x: 0, y: field.height, width: W, height: H - field.height } : { x: 0, y: 0, width: W, height: field.y },
      shapes: [solid(field, "field")],
      groups: [group("field", block.place(left, y), stack.place(left, y + block.height + block.gap), buttonAt(left, buttonY), signed)],
      logo: signed.logo,
    };
  }
  if (s.aspect === "4:5") {
    const width = W - m * 2;
    const block = numberBlock(width, 300);
    const mark = s.signature();
    const stack = s.stack({ width, height: 210, headline: s.headlineMax(0.6), lines: 2, actions: false }, rest);
    const rowY = pad + block.height + block.gap + stack.height + 52;
    const height = Math.round(button ? rowY + button.height + pad * 0.92 : rowY - 52 + pad);
    const photo = { x: 0, y: height, width: W, height: H - height };
    const beside = width - block.width >= mark.width + 60;
    const signed = beside ? mark.at(W - m - mark.width, pad, "field") : mark.at(W - m - mark.width, H - m - mark.height, "photo");
    return {
      photo,
      shapes: [solid({ x: 0, y: 0, width: W, height }, "field")],
      groups: [group("field", ...(beside ? [signed] : []), block.place(m, pad), stack.place(m, pad + block.height + block.gap), buttonAt(m, rowY)), group("photo", beside ? {} : { placed: signed.placed })],
      logo: signed.logo,
    };
  }
  if (s.aspect === "1:1") {
    const block = numberBlock(W - m * 2, 390);
    const band = Math.round(pad + block.height + block.gap + 8);
    const half = W / 2;
    const column = half - m - 40;
    const mark = s.signature(scale.logo * 0.9, column * 0.6);
    const beside = W - m * 2 - block.width >= mark.width + 60;
    const room = H - pad - (button ? button.height + 40 : beside ? 0 : mark.height + 40) - band;
    const stack = s.stack({ width: column, height: room, headline: s.headlineMax(rest.sub ? 0.58 : 0.72), lines: 5, actions: false, sub: 34 }, rest);
    const photo = { x: half, y: band, width: half, height: H - band };
    const signed = beside ? mark.at(W - m - mark.width, pad, "field") : button ? null : mark.at(m, H - pad - mark.height, "field");
    const corner = signed ? null : signOnPhotoAt(s, photo, 44);
    return {
      photo,
      shapes: [solid({ x: 0, y: 0, width: W, height: band }, "field"), solid({ x: 0, y: band, width: half, height: H - band }, "field")],
      groups: [group("field", block.place(m, pad), stack.place(m, band), buttonAt(m, H - pad - (button?.height ?? 0)), signed ?? {}), ...(corner ? [corner.group] : [])],
      logo: signed?.logo ?? corner?.logo ?? null,
    };
  }
  const width = fieldWidth - pad * 2;
  const block = numberBlock(width, H * 0.4);
  const { gap } = block;
  const room = H - pad * 2 - block.height - gap - (button ? button.height + (wide ? 56 : 32) : 0);
  const stack = s.stack({ width, height: room, headline: s.headlineMax(wide ? 0.54 : 0.56), lines: 3, actions: false, sub: wide ? 44 : 29 }, rest);
  const photo = { x: fieldWidth, y: 0, width: W - fieldWidth, height: H };
  const corner = signOnPhotoAt(s, photo, pad);
  return {
    photo,
    shapes: [solid({ x: 0, y: 0, width: fieldWidth, height: H }, "field")],
    groups: [group("field", block.place(pad, pad), stack.place(pad, pad + block.height + gap), buttonAt(pad, H - pad - (button?.height ?? 0))), corner.group],
    logo: corner.logo,
  };
};

/** Logo at the bottom right of a picture that does not start at the canvas edge. */
function signOnPhotoAt(s: Stage, photo: Box, inset: number) {
  const mark = s.signature(s.scale.logo, photo.width * 0.45);
  const drawn = mark.at(photo.x + photo.width - inset - mark.width, photo.y + photo.height - inset - mark.height, "photo");
  return { logo: drawn.logo, group: group("photo", drawn) };
}

/** Someone's words on a paper card laid over the photo. */
const quoteCard: Layout = (s) => {
  const { W, H, scale } = s;
  const photo = s.full;
  const typeface = s.type.display;
  const words = { headline: s.text.headline.replace(/^[\s"'“”„«»‘’]+|[\s"'“”„«»‘’]+$/gu, "") || s.text.headline, sub: s.text.sub };
  const start = Math.max(56, s.safe.left - 20);
  const width = { "9:16": s.safe.lowerRight - start, "4:5": W - 104, "1:1": 720, "1.91:1": 640, "16:9": 900 }[s.aspect];
  const pad = { "9:16": 66, "4:5": 64, "1:1": 56, "1.91:1": 44, "16:9": 76 }[s.aspect];
  const limit = { "9:16": Math.min(900, (s.safe.bottom - s.safe.top) * 0.62), "4:5": 820, "1:1": 900, "1.91:1": H - 72, "16:9": H - 160 }[s.aspect];
  const inner = width - pad * 2;
  const mark = s.signature(scale.logo * 0.86, inner * 0.4);
  const actions = s.actions(inner - mark.width - 40, scale.label * 0.9);
  const foot = Math.max(actions.height, mark.height);
  const quote = fitText("“", { typeface, weight: typeface.weight(800, 700), width: 400, maxSize: scale.headline * 1.9, minSize: 10, maxLines: 1 });
  const line = quote.lines[0];
  // The mark's own ink is far shorter than a capital, so it is measured by what is drawn.
  const markHeight = line ? line.ascent + line.descent : 0;
  const gap = s.aspect === "1.91:1" ? 28 : 44;
  const footGap = s.aspect === "1.91:1" ? 34 : 56;
  const stack = s.stack({ width: inner, height: limit - pad * 2 - markHeight - gap - footGap - foot, headline: s.headlineMax(s.aspect === "16:9" ? 0.52 : 0.62), lines: 6, actions: false, sub: scale.sub * 0.88 }, words);
  const height = Math.max(Math.round(pad * 2 + markHeight + gap + stack.height + footGap + foot), s.held.panel ?? 0);
  const wide = s.aspect === "1.91:1" || s.aspect === "16:9" || s.aspect === "1:1";
  const edge = s.aspect === "1.91:1" ? 36 : s.aspect === "16:9" ? 80 : 52;
  const top = s.aspect === "9:16" ? s.safe.top : edge;
  const bottom = s.aspect === "9:16" ? s.safe.bottom : H - edge;
  const options: Box[] = wide
    ? [
        { x: edge, y: s.aspect === "1:1" ? bottom - height : (H - height) / 2, width, height },
        { x: W - edge - width, y: s.aspect === "1:1" ? bottom - height : (H - height) / 2, width, height },
        ...(s.aspect === "1:1" ? [{ x: edge, y: top, width, height }, { x: W - edge - width, y: top, width, height }] : []),
      ]
    : [
        { x: s.aspect === "9:16" ? start : edge, y: bottom - height, width, height },
        { x: s.aspect === "9:16" ? Math.min((W - width) / 2, s.safe.right - width + 20) : edge, y: top, width, height },
      ];
  const zone = s.overlay.textZone;
  const hint = (b: Box) => (zone === "left" && b.x < W / 4 ? 0.03 : zone === "right" && b.x + b.width > W * 0.75 ? 0.03 : zone === "top" && b.y < H / 4 ? 0.03 : zone === "bottom" && b.y + b.height > H * 0.75 ? 0.03 : 0);
  const card = options.map((b) => ({ b, score: s.busy(photo, b) - hint(b) })).reduce((a, b) => (b.score < a.score ? b : a)).b;
  const x = card.x + pad;
  const y = card.y + pad;
  const footY = card.y + card.height - pad - foot;
  const signed = mark.at(x, footY + (foot - mark.height) / 2, "paper");
  const opening: Placed = { role: "mark", set: quote, x, y: y + (line ? line.ascent : 0) - quote.capHeight, width: inner, align: "start" };
  return {
    photo,
    shapes: [solid(card, "paper", isCompact(typeface) ? 0 : 28, true)],
    groups: [group("paper", { placed: [opening] }, stack.place(x, y + markHeight + gap), signed, actions.place(card.x + card.width - pad - actions.width, footY + (foot - actions.height) / 2))],
    logo: signed.logo,
  };
};

export const TEMPLATES: Record<VisualSpec["overlay"]["template"], Layout> = {
  bottom_panel: bottomPanel,
  top_headline: topHeadline,
  side_split: sideSplit,
  quiet_corner: quietCorner,
  big_number: bigNumber,
  quote_card: quoteCard,
};
