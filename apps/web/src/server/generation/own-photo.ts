import sharp, { type Sharp } from "sharp";
import { ASPECT_PIXELS, type AspectRatio, type VisualSpec } from "@marketone/core";

export interface OwnPhoto { bytes: Buffer; width: number; height: number }
type Layout = VisualSpec["overlay"]["template"];

/** Shops often save ordinary photos with an alpha channel that is full everywhere; only a picture with real see-through areas is a cut-out. */
export const isCutout = async (photo: Sharp): Promise<boolean> => { const { channels } = await photo.clone().stats(); return (channels.length === 2 || channels.length === 4) && (channels.at(-1)?.mean ?? 255) < 245; };

/** Longer than any picture we draw, so nothing is lost and a phone photo of 12 megapixels does not go through every step. */
const LONGEST = 2_400;
/** A panorama or a phone screenshot loses its point when a layout cuts it, so it goes whole on a plain ground, like a cut-out. */
const ORDINARY = { narrow: 0.52, wide: 2.1 };

/**
 * The brand's own photo, ready for the renderer, with nothing made up. An ordinary photo keeps its own shape, and the layout cuts it once, to the
 * room it has. Forcing it into the shape of the ad first left bands beside it. Without a photo it is a plain ground.
 */
export async function drawOwnPhoto(file: Uint8Array | null, aspect: AspectRatio, ground: string): Promise<OwnPhoto> {
  const { width, height } = ASPECT_PIXELS[aspect];
  const canvas = sharp({ create: { width, height, channels: 3, background: ground } });
  const jpeg = async (picture: Sharp): Promise<OwnPhoto> => { const { data, info } = await picture.jpeg({ quality: 93 }).toBuffer({ resolveWithObject: true }); return { bytes: data, width: info.width, height: info.height }; };
  if (!file) return jpeg(canvas);
  // Phones save a photo lying down with a note to turn it
  const upright = await sharp(file).rotate().toBuffer({ resolveWithObject: true }), photo = sharp(upright.data);
  const shape = upright.info.width / upright.info.height;
  if (shape >= ORDINARY.narrow && shape <= ORDINARY.wide && !(upright.info.channels % 2 === 0 && (await isCutout(photo)))) return jpeg(photo.flatten({ background: "#ffffff" }).resize({ width: LONGEST, height: LONGEST, fit: "inside", withoutEnlargement: true }));
  return jpeg(canvas.composite([{ input: await photo.resize({ width: Math.round(width * 0.78), height: Math.round(height * 0.6), fit: "inside" }).png().toBuffer(), gravity: "centre" }]));
}

/** An owner's photo has no calm area planned for words, so they go beside it, never on it, in the layout that leaves most of the photo in sight. */
export function ownPhotoLayout(asked: Layout, aspect: AspectRatio, photo: { width: number; height: number }): Layout {
  const shape = photo.width / photo.height;
  if (aspect === "16:9" || aspect === "1.91:1") return asked === "big_number" ? asked : "side_split";
  if (aspect === "1:1") return shape < 0.85 ? (asked === "big_number" ? asked : "side_split") : "bottom_panel";
  if (asked === "big_number") return asked;
  return aspect === "4:5" && (asked === "side_split" || asked === "top_headline") ? "side_split" : "bottom_panel";
}
