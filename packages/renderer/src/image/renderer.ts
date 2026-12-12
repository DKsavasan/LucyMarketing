import { ASPECT_PIXELS, type AspectRatio, type VisualSpec } from "@marketone/core";
import { createFontLoader, type SubsetFontLoader } from "../font-loader.ts";
import { isRtl } from "../text/scripts.ts";
import { resolveBrandType, type BrandType } from "../text/typeface.ts";
import type { BrandKit, ImageRenderer, OverlayText, RenderedImage } from "../types.ts";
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

function compose(setting: Setting, shot: Shot, text: OverlayText, held?: Held): { geometry: Geometry; stage: Stage } {
  const stage = new Stage({
    aspect: setting.aspect,
    type: setting.type,
    text,
    overlay: setting.overlay,
    logoAspect: setting.logo?.aspect ?? null,
    name: setting.name,
    safeZones: setting.safeZones,
    busy: busyIn(shot),
    ...(held ? { held } : {}),
  });
  const drawn = wholePixels(TEMPLATES[setting.overlay.template](stage), stage.W, stage.H);
  return { geometry: isRtl(text.headline) ? mirror(drawn, stage.W) : drawn, stage };
}

async function render(setting: Setting, shot: Shot, geometry: Geometry): Promise<RenderedImage> {
  const { width, height } = ASPECT_PIXELS[setting.aspect];
  const region = geometry.photo;
  const over: Box[] = [...geometry.shapes.map((s) => s.box), ...cluster(geometry.groups.filter((g) => g.backdrop === "photo").flatMap((g) => [...g.placed.map((p) => boundsOf(lineBoxes(p))), ...g.buttons.map((b) => b.box)]), 70)];
  const covered = over
    .map((b) => ({ x: (b.x - region.x) / region.width, y: (b.y - region.y) / region.height, width: b.width / region.width, height: b.height / region.height }))
    .filter((b) => b.x < 1 && b.y < 1 && b.x + b.width > 0 && b.y + b.height > 0);
  const window = cropWindow(shot.picture, region.width / region.height, shot.map, { covered, extend: true });
  const photo = await cropTo(shot.picture, window, region.width, region.height);
  const painted = await paint({ geometry, width, height, photo, palette: setting.palette, overlay: setting.overlay, logo: setting.logo });
  return { ...painted, mime: "image/jpeg" };
}

export function createImageRenderer(options: ImageRendererOptions = {}): ImageRenderer {
  const fonts = options.fonts ?? createFontLoader();

  async function prepare(i: { aspect: AspectRatio; overlay: VisualSpec["overlay"]; brand: BrandKit; safeZones?: boolean }, texts: OverlayText[]): Promise<Setting> {
    if (texts.some((t) => !t.headline)) throw new Error("Every ad needs a headline");
    const [type, logo] = await Promise.all([resolveBrandType(i.brand, [...texts.flatMap((t) => [t.headline, t.sub, t.price, t.button]), "“"], fonts), readLogos(i.brand)]);
    return { aspect: i.aspect, overlay: i.overlay, type, logo, palette: buildPalette(i.brand, i.overlay), name: i.brand.name, safeZones: i.safeZones ?? true };
  }

  return {
    async ad(i) {
      const text = tidyText(i.text);
      const [setting, shot] = await Promise.all([prepare(i, [text]), openShot(i.photo)]);
      return render(setting, shot, compose(setting, shot, text).geometry);
    },

    async carousel(i) {
      if (i.photos.length === 0 || i.frames.length === 0) throw new Error("A carousel needs at least one photo and one frame");
      const frames = i.frames.map((f): OverlayText => ({ ...tidyText({ ...f, price: null, button: null }) }));
      const closing = tidyText(i.closing);
      const setting = await prepare(i, [...frames, closing]);
      const shots: Shot[] = [];
      for (const photo of i.photos) shots.push(await openShot(photo));
      const shotFor = (index: number) => shots[index % shots.length] as Shot;

      // First pass finds what every frame can share, second pass draws with type size, panel and corner held still.
      const drafts = frames.map((text, n) => compose(setting, shotFor(n), text));
      const headlines = drafts.flatMap((d) => d.geometry.groups.flatMap((g) => g.placed.filter((p) => p.role === "headline")));
      const held: Held = { headlineSize: Math.min(...headlines.map((h) => h.set.size)) };
      const settled = frames.map((text, n) => compose(setting, shotFor(n), text, held));
      const sizes = settled.map((d) => d.geometry.shapes[0]?.box).filter((b) => b !== undefined);
      if (sizes.length > 0) held.panel = Math.max(...sizes.map((b) => b.height));
      if (setting.overlay.template === "quiet_corner") held.corner = "bottom-left";

      const images: RenderedImage[] = [];
      for (const [n, text] of frames.entries()) images.push(await render(setting, shotFor(n), compose(setting, shotFor(n), text, held).geometry));
      const own = i.photos.length > frames.length ? shotFor(frames.length) : null;
      const geometry = closingGeometry(setting, closing, own !== null);
      images.push(
        own
          ? await render(setting, own, geometry)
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
