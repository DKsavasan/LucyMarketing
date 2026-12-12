import type { AspectRatio, BrandColor, VideoScript, VisualSpec } from "@marketone/core";

export interface BrandKit { name: string; colors: BrandColor[]; displayFont: FontFile[]; bodyFont: FontFile[]; logo: { bytes: Uint8Array; mime: string } | null; logoLight: { bytes: Uint8Array; mime: string } | null }
export interface FontFile { family: string; weight: number; style: "normal" | "italic"; data: Uint8Array }
export interface OverlayText { headline: string; sub: string | null; price: string | null; button: string | null }
export interface RenderedImage { bytes: Uint8Array; mime: "image/png" | "image/jpeg"; width: number; height: number; textZone: { x: number; y: number; width: number; height: number } | null; contrast: number | null }

export interface ImageRenderer {
  /** Photo from the image model plus text, logo and panel drawn in the brand's own fonts, sized per placement with safe zones respected. */
  ad(i: { photo: Uint8Array; aspect: AspectRatio; overlay: VisualSpec["overlay"]; text: OverlayText; brand: BrandKit; safeZones?: boolean }): Promise<RenderedImage>;
  carousel(i: { photos: Uint8Array[]; aspect: AspectRatio; overlay: VisualSpec["overlay"]; frames: { headline: string; sub: string | null }[]; closing: OverlayText; brand: BrandKit }): Promise<RenderedImage[]>;
  crop(i: { image: Uint8Array; aspect: AspectRatio; focus?: { x: number; y: number } }): Promise<RenderedImage>;
}
export interface VideoRenderer {
  /** Joins the shots, burns in captions in the brand font, mixes voice over ducked music and adds an end card. */
  assemble(i: { shots: { video: Uint8Array; seconds: number }[]; aspect: AspectRatio; script: VideoScript; voice: { bytes: Uint8Array; words: { text: string; start: number; end: number }[] } | null; music: Uint8Array | null; endCard: OverlayText; brand: BrandKit }): Promise<{ bytes: Uint8Array; mime: "video/mp4"; width: number; height: number; durationSeconds: number; poster: Uint8Array }>;
  /** Frames for the critic and the judge. */
  keyFrames(video: Uint8Array, count: number): Promise<Uint8Array[]>;
}
/** Loads a family as static TTF/OTF files. Google families are fetched; anything else falls back to the closest free match. */
export interface FontLoader { load(family: string, weights: number[]): Promise<{ files: FontFile[]; resolvedFamily: string; exact: boolean }> }
