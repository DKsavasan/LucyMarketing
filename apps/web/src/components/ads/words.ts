import type { AdFormat, AspectRatio, Platform } from "@marketone/core";
import type { AdCard, MediaView } from "@/server/generation/views.ts";

export const FORMAT_WORDS: Record<AdFormat, string> = { image: "Picture", carousel: "Carousel", video: "Video", text: "Text post" };
export const FORMAT_SHAPE: Record<AdFormat, AspectRatio> = { image: "4:5", carousel: "1:1", video: "9:16", text: "1.91:1" };
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** How wide an ad stands in a row, so every shape keeps about the same area. Full-screen ads are narrow and tall. */
export const POST_WIDTH: Record<Platform, number> = { meta: 288, tiktok: 244, snapchat: 244, reddit: 316, x: 324 };
export const OFFLINE = "That did not go through. Check your connection and try again.";

/** Best shape first, for the place people meet the ad on each platform. */
const SHAPES: Record<Platform, AspectRatio[]> = {
  meta: ["4:5", "1:1", "9:16", "1.91:1", "16:9"], tiktok: ["9:16", "4:5", "1:1", "16:9", "1.91:1"], snapchat: ["9:16", "4:5", "1:1", "16:9", "1.91:1"],
  reddit: ["1:1", "4:5", "1.91:1", "16:9", "9:16"], x: ["1.91:1", "16:9", "1:1", "4:5", "9:16"],
};
const closest = (list: MediaView[], order: AspectRatio[]) => [...list].sort((a, b) => order.indexOf(a.aspect) - order.indexOf(b.aspect))[0] ?? null;

/** The file this ad shows on a platform: the film or the carousel when there is one, in the shape that suits the place. */
export function mediaFor(ad: AdCard, platform: Platform): MediaView | null {
  for (const kind of ["video", "carousel", "image"] as const) {
    const found = closest(ad.media.filter((m) => m.kind === kind), SHAPES[platform]);
    if (found) return found;
  }
  return null;
}
/** A still of the ad in its own shape, for small frames. */
export function stillOf(ad: AdCard): { src: string; aspect: AspectRatio } | null {
  const own = FORMAT_SHAPE[ad.format];
  const list = ad.media.flatMap((m) => (m.kind === "video" ? (m.posterUrl ? [{ src: m.posterUrl, aspect: m.aspect }] : []) : [{ src: m.url, aspect: m.aspect }]));
  return list.find((m) => m.aspect === own) ?? list[0] ?? null;
}
/** Where an ad is shown first: the chosen platform when it runs there, otherwise its own first one. */
export const platformOf = (ad: AdCard, wanted: Platform): Platform => (!ad.platforms.length || ad.platforms.includes(wanted) ? wanted : ad.platforms[0]!);
