import type { ImageRenderer, RenderedImage, VideoRenderer } from "./types.ts";

/** Shares of a vertical frame that an app draws over: its own bars, the caption and link at the foot, and the button column at the lower right. */
export interface SafeArea { top: number; bottom: number; left: number; right: number; buttons: { width: number; height: number } }

export const USUAL_SAFE_AREA: SafeArea = { top: 0.14625, bottom: 0.2, left: 0, right: 0, buttons: { width: 0.12, height: 0.5 } };

/** The renderers, told where the picture will run. Only vertical frames use it; on every other shape the app's own parts sit outside the picture. */
export interface PlacedImageRenderer extends ImageRenderer {
  ad(i: Parameters<ImageRenderer["ad"]>[0] & { safeArea?: SafeArea | null }): Promise<RenderedImage>;
  carousel(i: Parameters<ImageRenderer["carousel"]>[0] & { safeArea?: SafeArea | null }): Promise<RenderedImage[]>;
}
export interface PlacedVideoRenderer extends VideoRenderer {
  assemble(i: Parameters<VideoRenderer["assemble"]>[0] & { safeArea?: SafeArea | null }): ReturnType<VideoRenderer["assemble"]>;
}
