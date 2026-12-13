import { ASPECT_PIXELS, type AspectRatio, type VisualSpec } from "@marketone/core";
import { createFontLoader, type SubsetFontLoader } from "../font-loader.ts";
import { isRtl } from "../text/scripts.ts";
import { resolveBrandType, type BrandType } from "../text/typeface.ts";
import type { PlacedImageRenderer, SafeArea } from "../safe-area.ts";
import type { BrandKit, OverlayText, RenderedImage } from "../types.ts";
import { analyse, type Analysis, type AttentionMap, type Box } from "./analyse.ts";
import sharp from "sharp";
import { cropTo, cropWindow, openPicture, type Picture } from "./crop.ts";
import { readLogos, type LogoSet } from "./logo.ts";
import { boundsOf, cluster, lineBoxes, mirror, paint } from "./paint.ts";
import { buildPalette, type Palette } from "./palette.ts";
import { Stage, type Geometry, type Held } from "./stage.ts";
import { TEMPLATES } from "./templates.ts";
import { closingGeometry } from "./closing.ts";

export interface ImageRendererOptions {
  /** Used only for characters the brand's own fonts lack. */
  fonts?: SubsetFontLoader;
}

interface Setting {
  aspect: AspectRatio;
  overlay: VisualSpec["overlay"];
  type: BrandType;
  palette: Palette;
  logo: LogoSet | null;
  name: string;
  safeZones: boolean;
  safeArea: SafeArea | null;
}

interface Shot {
  picture: Picture;
  map: Analysis;
}

const openShot = async (photo: Uint8Array): Promise<Shot> => {
  const picture = await openPicture(photo);
  return { picture, map: await analyse(picture.bytes) };
};

const tidy = (text: string | null | undefined) => text?.replace(/\s+/g, " ").trim() || null;
const tidyText = (t: OverlayText): OverlayText => ({ headline: tidy(t.headline) ?? "", sub: tidy(t.sub), price: tidy(t.price), button: tidy(t.button) });

function wholePixels(g: Geometry, width: number, height: number): Geometry {
  const x = Math.max(0, Math.round(g.photo.x));
  const y = Math.max(0, Math.round(g.photo.y));
  const photo = { x, y, width: Math.min(width - x, Math.round(g.photo.x + g.photo.width) - x), height: Math.min(height - y, Math.round(g.photo.y + g.photo.height) - y) };
  const shapes = g.shapes.map((s) => {
    const left = Math.round(s.box.x);
    const top = Math.round(s.box.y);
    return { ...s, box: { x: left, y: top, width: Math.round(s.box.x + s.box.width) - left, height: Math.round(s.box.y + s.box.height) - top } };
  });
  return { ...g, photo, shapes };
}

/** Attention under a box on the canvas once a photo has been cropped into a region of it. */
function busyIn(shot: Shot) {
  return (region: Box, box: Box) => {
    const window = cropWindow(shot.picture, region.width / region.height, shot.map);
    const { width: pw, height: ph } = shot.picture;
    const local = { x: (box.x - region.x) / region.width, y: (box.y - region.y) / region.height, width: box.width / region.width, height: box.height / region.height };
    const frame: Box = { x: window.x / pw, y: window.y / ph, width: window.width / pw, height: window.height / ph };
    const under: Box = { x: frame.x + local.x * frame.width, y: frame.y + local.y * frame.height, width: local.width * frame.width, height: local.height * frame.height };
    const share = (m: AttentionMap) => m.share(under) / Math.max(1e-6, m.share(frame));
    // Detail is judged by how dense it is, the subject by how much of it would be hidden.
    return share(shot.map.attention) + 0.14 * (share(shot.map.texture) / Math.max(1e-3, local.width * local.height));
  };
}

interface Composed { geometry: Geometry; stage: Pick<Stage, "hidden" | "deepFoot"> }
function compose(setting: Setting, shot: Shot, text: OverlayText, held?: Held): Composed {
  const stage = new Stage({
    aspect: setting.aspect,
    type: setting.type,
    text,
    overlay: setting.overlay,
    logoAspect: setting.logo?.aspect ?? null,
    name: setting.name,
    safeZones: setting.safeZones,
    safeArea: setting.safeArea,
    busy: busyIn(shot),
    ...(held ? { held } : {}),
  });
  const drawn = wholePixels(TEMPLATES[setting.overlay.template](stage), stage.W, stage.H);
  return { geometry: isRtl(text.headline) ? mirror(drawn, stage.W) : drawn, stage };
}

/** A small line is judged in pieces about a word long, so one end of it on the product is noticed too. */
const PIECES = 5;

/** Where the photo is cut, with the subject kept out from under type, logo and the app's own buttons, and how much of it still ends up hidden. */
function frameOf(shot: Shot, { geometry, stage }: Composed): { window: Box; hidden: number; small: number } {
  const region = geometry.photo;
  const within = (boxes: Box[]): Box[] =>
    boxes.flatMap((b) => {
      const [x0, y0] = [Math.max(0, (b.x - region.x) / region.width), Math.max(0, (b.y - region.y) / region.height)];
      const [x1, y1] = [Math.min(1, (b.x + b.width - region.x) / region.width), Math.min(1, (b.y + b.height - region.y) / region.height)];
      return x1 > x0 && y1 > y0 ? [{ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }] : [];
    });
  const shapes = within(geometry.shapes.map((s) => s.box));
  const onPhoto = geometry.groups.filter((g) => g.backdrop === "photo").flatMap((g) => [...g.placed.map((p) => boundsOf(lineBoxes(p))), ...g.buttons.map((b) => b.box)]);
  const covered = [...shapes, ...within(cluster([...onPhoto, ...(geometry.logo?.backdrop === "photo" ? [geometry.logo.box] : [])], 70))];
  const window = cropWindow(shot.picture, region.width / region.height, shot.map, { covered, dimmed: within(stage.hidden), extend: true });
  const { width: pw, height: ph } = shot.picture;
  const under = (b: Box): Box => ({ x: (window.x + b.x * window.width) / pw, y: (window.y + b.y * window.height) / ph, width: (b.width * window.width) / pw, height: (b.height * window.height) / ph });
  const seen = shot.map.attention.share(under({ x: 0, y: 0, width: 1, height: 1 }));
  // How much more there is to see right under a small line than in the picture on average, at the worst word-long piece of it
  const small = within(geometry.groups.filter((g) => g.backdrop === "photo").flatMap((g) => g.placed.filter((p) => p.role === "sub").flatMap(lineBoxes)))
    .flatMap((b) => Array.from({ length: PIECES }, (_, i): Box => ({ ...b, x: b.x + (b.width * i) / PIECES, width: b.width / PIECES })))
    .map((b) => shot.map.attention.share(under(b)) / Math.max(1e-6, seen * b.width * b.height));
  return { window, hidden: covered.reduce((sum, b) => sum + shot.map.attention.share(under(b)), 0) / Math.max(1e-6, seen), small: Math.max(0, ...small) };
}

/** Most of the subject that words and panels may lie over before the layout gives way to one that keeps them apart. Less where the app itself hides a third of the frame. */
const MOST_HIDDEN = { usual: 0.24, deepFoot: 0.16 };
/** A large headline can cross the edge of a product and stay readable. A small line cannot, so it may not lie where there is this much more to see than on average. */
const MOST_UNDER_SMALL = 1.9;
const OVER_PHOTO: VisualSpec["overlay"]["template"][] = ["quote_card", "top_headline", "quiet_corner"];

/** The layout that was asked for, unless it would cover what the ad is about. */
function settle(setting: Setting, shots: { shot: Shot; text: OverlayText }[]): Setting {
  const { template } = setting.overlay;
  if (!OVER_PHOTO.includes(template)) return setting;
  const covers = shots.some(({ shot, text }) => {
    const drawn = compose(setting, shot, text);
    const { hidden, small } = frameOf(shot, drawn);
    return small > MOST_UNDER_SMALL || hidden > (drawn.stage.deepFoot ? MOST_HIDDEN.deepFoot : MOST_HIDDEN.usual);
  });
  return !covers ? setting : { ...setting, overlay: { ...setting.overlay, template: "bottom_panel" } };
}

async function render(setting: Setting, shot: Shot, composed: Composed): Promise<RenderedImage> {
  const { width, height } = ASPECT_PIXELS[setting.aspect];
  const { geometry } = composed;
  const photo = await cropTo(shot.picture, frameOf(shot, composed).window, geometry.photo.width, geometry.photo.height);
  const painted = await paint({ geometry, width, height, photo, palette: setting.palette, overlay: setting.overlay, logo: setting.logo });
  return { ...painted, mime: "image/jpeg" };
}

export function createImageRenderer(options: ImageRendererOptions = {}): PlacedImageRenderer {
  const fonts = options.fonts ?? createFontLoader();

  async function prepare(i: { aspect: AspectRatio; overlay: VisualSpec["overlay"]; brand: BrandKit; safeZones?: boolean; safeArea?: SafeArea | null }, texts: OverlayText[]): Promise<Setting> {
    if (texts.some((t) => !t.headline)) throw new Error("Every ad needs a headline");
    const [type, logo] = await Promise.all([resolveBrandType(i.brand, [...texts.flatMap((t) => [t.headline, t.sub, t.price, t.button]), "“"], fonts), readLogos(i.brand)]);
    return { aspect: i.aspect, overlay: i.overlay, type, logo, palette: buildPalette(i.brand, i.overlay), name: i.brand.name, safeZones: i.safeZones ?? true, safeArea: i.safeArea ?? null };
  }

  return {
    async ad(i) {
      const text = tidyText(i.text);
      const [asked, shot] = await Promise.all([prepare(i, [text]), openShot(i.photo)]);
      const setting = settle(asked, [{ shot, text }]);
      return render(setting, shot, compose(setting, shot, text));
    },

    async carousel(i) {
      if (i.photos.length === 0 || i.frames.length === 0) throw new Error("A carousel needs at least one photo and one frame");
      const frames = i.frames.map((f): OverlayText => ({ ...tidyText({ ...f, price: null, button: null }) }));
      const closing = tidyText(i.closing);
      const asked = await prepare(i, [...frames, closing]);
      const shots: Shot[] = [];
      for (const photo of i.photos) shots.push(await openShot(photo));
      const shotFor = (index: number) => shots[index % shots.length] as Shot;
      const setting = settle(asked, frames.map((text, n) => ({ shot: shotFor(n), text })));

      // First pass finds what every frame can share, second pass draws with type size, panel and corner held still.
      const drafts = frames.map((text, n) => compose(setting, shotFor(n), text));
      const headlines = drafts.flatMap((d) => d.geometry.groups.flatMap((g) => g.placed.filter((p) => p.role === "headline")));
      const held: Held = { headlineSize: Math.min(...headlines.map((h) => h.set.size)) };
      const settled = frames.map((text, n) => compose(setting, shotFor(n), text, held));
      const sizes = settled.map((d) => d.geometry.shapes[0]?.box).filter((b) => b !== undefined);
      if (sizes.length > 0) held.panel = Math.max(...sizes.map((b) => b.height));
      if (setting.overlay.template === "quiet_corner") held.corner = "bottom-left";

      const images: RenderedImage[] = [];
      for (const [n, text] of frames.entries()) images.push(await render(setting, shotFor(n), compose(setting, shotFor(n), text, held)));
      const own = i.photos.length > frames.length ? shotFor(frames.length) : null;
      const geometry = closingGeometry(setting, closing, own !== null);
      images.push(
        own
          ? await render(setting, own, { geometry, stage: { hidden: [], deepFoot: false } })
          : { ...(await paint({ geometry, ...ASPECT_PIXELS[setting.aspect], photo: null, palette: setting.palette, overlay: setting.overlay, logo: setting.logo })), mime: "image/jpeg" },
      );
      return images;
    },

    async crop(i) {
      const { width, height } = ASPECT_PIXELS[i.aspect];
      const picture = await openPicture(i.image);
      const map = await analyse(picture.bytes);
      const pixels = await cropTo(picture, cropWindow(picture, width / height, map, i.focus ? { focus: i.focus } : {}), width, height);
      const bytes = await sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({ quality: 94, chromaSubsampling: "4:4:4" }).toBuffer();
      return { bytes: new Uint8Array(bytes), mime: "image/jpeg", width, height, textZone: null, contrast: null };
    },
  };
}
