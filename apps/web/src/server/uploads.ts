import "server-only";
import sharp from "sharp";
import { UserError } from "./errors.ts";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;
const MAX_SIDE = 4096;
const MIN_SIDE = 32;
const READABLE = new Set(["jpeg", "png", "webp", "gif", "heif", "avif", "tiff", "svg"]);

export interface CleanImage { bytes: Uint8Array; mime: "image/png" | "image/jpeg"; width: number; height: number }

/**
 * Draws an uploaded picture again as a plain PNG or JPEG. What is stored is never the sender's own bytes, so hidden data such as
 * location, scripts in an SVG or a file pretending to be a picture are gone.
 */
export async function cleanImage(input: Uint8Array): Promise<CleanImage> {
  if (input.byteLength === 0) throw new UserError("That file is empty. Choose another one.", "file");
  if (input.byteLength > MAX_UPLOAD_BYTES) throw new UserError(`That picture is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Choose a smaller one.`, "file");
  try {
    const image = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error" });
    const meta = await image.metadata();
    if (!meta.format || !READABLE.has(meta.format)) throw new Error(`format ${meta.format}`);
    const resized = image.rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true }).toColourspace("srgb");
    const keepAlpha = meta.hasAlpha === true && !(await sharp(input, { limitInputPixels: MAX_PIXELS }).stats()).isOpaque;
    const { data, info } = await (keepAlpha ? resized.png({ compressionLevel: 9 }) : resized.jpeg({ quality: 92, mozjpeg: true })).toBuffer({ resolveWithObject: true });
    if (Math.min(info.width, info.height) < MIN_SIDE) throw new UserError(`That picture is only ${info.width} by ${info.height} pixels. Choose one at least ${MIN_SIDE} pixels on each side.`, "file");
    return { bytes: new Uint8Array(data), mime: keepAlpha ? "image/png" : "image/jpeg", width: info.width, height: info.height };
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("That file could not be read as a picture. Use a JPG, PNG, WebP or SVG file.", "file");
  }
}
