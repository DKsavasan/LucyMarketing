import sharp from "sharp";
import type { VisualSpec } from "@marketone/core";
import { meanColor, percentile, pixelGrid, samplesIn, type Box, type Sample } from "./analyse.ts";
import { BLACK, WHITE, contrast, distance, hexLuminance, luminance, parseHex, ratio, toHex, toRgb } from "./color.ts";
import { drawShapes, drawTexts, lineOrigin, type PaintedShape, type PaintedText } from "./draw.tsx";
import { chooseLogo, drawLogo, type LogoSet } from "./logo.ts";
import { TEXT_TARGET, inkOn, labelOn, paintOn, type Paint, type Palette } from "./palette.ts";
import { applyScrims, logoShade, solveScrim, type Scrim } from "./scrim.ts";
import type { Fill, Geometry, Group, Placed } from "./stage.ts";

export interface Painted {
  bytes: Uint8Array;
  width: number;
  height: number;
  textZone: Box;
  contrast: number;
}

export function boundsOf(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

export const lineBoxes = (placed: Placed): Box[] => placed.set.lines.map((_, i) => lineOrigin(placed, i).box);
const groupBoxes = (group: Group): Box[] => [...group.placed.flatMap(lineBoxes), ...group.buttons.map((b) => b.box)];

/** Joins boxes that sit close together, so the narrow gaps between lines of one block do not count as free space. */
export function cluster(boxes: Box[], gap: number): Box[] {
  const left = [...boxes];
  for (let i = 0; i < left.length; i++) {
    for (let j = i + 1; j < left.length; j++) {
      const [a, b] = [left[i], left[j]];
      if (!a || !b) continue;
      const apart = Math.max(a.x - b.x - b.width, b.x - a.x - a.width) > gap || Math.max(a.y - b.y - b.height, b.y - a.y - a.height) > gap;
      if (apart) continue;
      left[i] = boundsOf([a, b]);
      left.splice(j, 1);
      i = -1;
      break;
    }
  }
  return left;
}

/** Right-to-left text gets the mirrored composition, so its apps' buttons, which are mirrored too, stay clear as well. */
export function mirror(geometry: Geometry, width: number): Geometry {
  const flip = <T extends { x: number; width: number }>(b: T): T => ({ ...b, x: width - b.x - b.width });
  return {
    photo: flip(geometry.photo),
    shapes: geometry.shapes.map((s) => ({ ...s, box: flip(s.box) })),
    groups: geometry.groups.map((g) => ({
      ...g,
      placed: g.placed.map((p) => ({ ...flip(p), align: p.align === "start" ? "end" : p.align === "end" ? "start" : "center" })),
      buttons: g.buttons.map((b) => ({ ...b, box: flip(b.box) })),
    })),
    logo: geometry.logo ? { ...geometry.logo, box: flip(geometry.logo.box) } : null,
  };
}

export async function paint(i: {
  geometry: Geometry;
  width: number;
  height: number;
  /** Opaque RGB pixels exactly the size of the geometry's photo box. Null leaves the canvas in the first shape's colour. */
  photo: Buffer | null;
  palette: Palette;
  overlay: VisualSpec["overlay"];
  logo: LogoSet | null;
  /** PNG keeps flat colour exact, for frames that go into a video. */
  lossless?: boolean;
}): Promise<Painted> {
  const { geometry, width, height, palette, overlay } = i;
  const fills: Record<Fill, string> = { panel: palette.panel, field: palette.field, paper: palette.paper };
  const base = fills[geometry.shapes[0]?.fill ?? "panel"];
  const canvas = sharp({ create: { width, height, channels: 3, background: base } });
  const box = geometry.photo;
  if (i.photo) canvas.composite([{ input: i.photo, raw: { width: box.width, height: box.height, channels: 3 }, left: box.x, top: box.y }]);
  const { data: raw, info } = await canvas.removeAlpha().raw().toBuffer({ resolveWithObject: true });

  const onPhoto = geometry.groups.filter((g) => g.backdrop === "photo" && groupBoxes(g).length > 0);
  const photoInk = await shadePhoto(raw, width, height, info.channels, onPhoto, palette, overlay);

  let grid = await pixelGrid(raw, width, height, info.channels as 3);
  const spot = geometry.logo;
  const version = spot && i.logo ? chooseLogo(i.logo, spot.backdrop === "photo" ? samplesIn(grid, spot.box) : [toRgb(fills[spot.backdrop])]) : null;
  if (spot && version?.shade && spot.backdrop === "photo") {
    applyScrims(raw, width, height, info.channels, [logoShade(samplesIn(grid, spot.box), version.shade, spot.box, width, height)]);
    grid = await pixelGrid(raw, width, height, info.channels as 3);
  }
  const shapes: PaintedShape[] = geometry.shapes.map((s) => ({ box: s.box, color: fills[s.fill], radius: s.radius, lift: s.lift }));
  const texts: PaintedText[] = [];
  for (const group of geometry.groups) {
    const local = group.buttons.length > 0 ? group.buttons.flatMap((b) => samplesIn(grid, b.box)) : [];
    const colors: Paint = group.backdrop === "photo" ? photoPaint(photoInk, palette, local) : paintOn(fills[group.backdrop], palette, group.backdrop === "panel" ? overlay.textColor : null);
    for (const b of group.buttons) shapes.push({ box: b.box, color: colors.buttonFill, radius: b.radius });
    for (const placed of group.placed) {
      const color = placed.role === "label" ? colors.buttonInk : placed.role === "price" ? colors.price : placed.role === "mark" ? colors.mark : colors.ink;
      texts.push({ placed, color });
    }
  }

  let logoLayer: { input: Buffer; left: number; top: number } | null = null;
  if (spot && version) {
    const ink = spot.backdrop === "photo" ? photoInk : inkOn(fills[spot.backdrop], palette);
    const drawn = await drawLogo(version, spot.box, { ink, plates: [palette.paper, palette.ink] });
    const left = Math.round(spot.box.x + (spot.box.width - drawn.width) / 2);
    const top = Math.round(spot.box.y + (spot.box.height - drawn.height) / 2);
    if (drawn.plate) {
      const pad = Math.round(spot.box.height * 0.42);
      shapes.push({ box: { x: left - pad, y: top - pad, width: drawn.width + pad * 2, height: drawn.height + pad * 2 }, color: drawn.plate, radius: Math.round(pad * 0.35) });
    }
    logoLayer = { input: drawn.png, left, top };
  }

  const rgb = { raw: { width, height, channels: info.channels as 3 } };
  const { data: backed } = await sharp(raw, rgb).composite([{ input: await drawShapes(shapes, width, height, texts), left: 0, top: 0 }]).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const finalGrid = await pixelGrid(backed, width, height, 3);
  const measured = texts.filter((t) => t.placed.role !== "mark").map(({ placed, color }) => {
    const l = hexLuminance(color);
    return Math.min(...lineBoxes(placed).map((b) => percentile(samplesIn(finalGrid, b).map((s) => ratio(l, s.l)), 0.01)));
  });

  const finished = sharp(backed, { raw: { width, height, channels: 3 } })
    .composite([...(logoLayer ? [logoLayer] : []), { input: await drawTexts(texts, width, height), left: 0, top: 0 }])
    .removeAlpha();
  const data = await (i.lossless ? finished.png() : finished.jpeg({ quality: 93, chromaSubsampling: "4:4:4" })).toBuffer();

  const main = geometry.groups.find((g) => g.placed.some((p) => p.role === "headline")) ?? geometry.groups[0];
  const zone = boundsOf(main ? groupBoxes(main) : [{ x: 0, y: 0, width, height }]);
  return {
    bytes: new Uint8Array(data),
    width,
    height,
    textZone: { x: Math.max(0, Math.floor(zone.x)), y: Math.max(0, Math.floor(zone.y)), width: Math.ceil(zone.width), height: Math.ceil(zone.height) },
    contrast: Math.round(Math.min(...measured, 21) * 100) / 100,
  };
}

/** Picks light or dark type for the whole picture, whichever needs less shading, and shades only where text sits. */
async function shadePhoto(raw: Buffer, width: number, height: number, channels: number, groups: Group[], palette: Palette, overlay: VisualSpec["overlay"]): Promise<string> {
  const light = contrast(palette.paper, WHITE) < 1.12 ? palette.paper : WHITE;
  const dark = palette.ink;
  if (groups.length === 0) return light;
  const grid = await pixelGrid(raw, width, height, channels as 3);
  const spots = groups.map((g) => {
    const placed = g.placed.filter((p) => p.role !== "label");
    const boxes = placed.flatMap(lineBoxes);
    return { box: boxes.length > 0 ? boundsOf(boxes) : null, lines: boxes.map((b) => samplesIn(grid, b)) };
  });
  const solve = (ink: string): Scrim[] => spots.flatMap((s) => (s.box ? [solveScrim(s.lines, toRgb(ink), s.box, width, height, TEXT_TARGET)] : []));
  // A pale wash over a photo looks like haze, a dark one like shadow, so the pale one has to earn its place.
  const cost = (scrims: Scrim[], weight: number) => scrims.reduce((sum, s) => sum + s.alpha ** 1.5, 0) * weight;
  const asked = parseHex(overlay.textColor);
  const wantsLight = asked ? luminance(asked.r, asked.g, asked.b) > 0.4 : true;
  const options = [
    { ink: light, scrims: solve(light), weight: 1, bias: wantsLight ? -0.06 : 0 },
    { ink: dark, scrims: solve(dark), weight: 1.8, bias: wantsLight ? 0 : -0.06 },
  ].sort((a, b) => cost(a.scrims, a.weight) + a.bias - (cost(b.scrims, b.weight) + b.bias));
  const chosen = options[0];
  if (!chosen) return light;
  applyScrims(raw, width, height, channels, chosen.scrims);
  return chosen.ink;
}

/** Colours for text on the photo. The button is a solid shape, chosen to stand out from the spot it covers. */
function photoPaint(ink: string, palette: Palette, behind: Sample[]): Paint {
  const spot = behind.length > 0 ? toHex(meanColor(behind)) : ink === palette.ink ? WHITE : BLACK;
  const fill = palette.accents.find((c) => distance(c, spot) >= 0.2) ?? (contrast(palette.paper, spot) >= 2 ? palette.paper : palette.ink);
  return { ink, price: ink, mark: ink, buttonFill: fill, buttonInk: labelOn(fill, palette) };
}
