import type { AspectRatio, Platform } from "@marketone/core";
import { mediaFor } from "@/components/ads/words.ts";
import type { GalleryView } from "@/server/generation/loaders.ts";

export interface AdPicture { still: string | null; film: string | null; aspect: AspectRatio; /** What stands in the frame when there is no picture. */ words: string }
/** The same ad can look different on every platform, so a picture is kept per ad and platform. */
export interface LaunchPictures { byAd: Record<string, Partial<Record<Platform, AdPicture>>>; /** The ads that should run, per platform, before that platform has any of them. */ planned: Partial<Record<Platform, string[]>> }
export const NO_PICTURES: LaunchPictures = { byAd: {}, planned: {} };

/** `formats` is what the plan allows per platform, empty for every format. */
export function picturesOf(gallery: Pick<GalleryView, "groups" | "platforms">, formats: Partial<Record<Platform, readonly string[]>>): LaunchPictures {
  const out: LaunchPictures = { byAd: {}, planned: {} };
  for (const group of gallery.groups) {
    for (const ad of [...group.picked, ...group.runnerUps, ...group.setAside]) {
      const mine: Partial<Record<Platform, AdPicture>> = {};
      for (const platform of gallery.platforms) {
        if (!ad.platforms.includes(platform)) continue;
        const m = mediaFor(ad, platform), words = ad.copy?.platforms[platform]?.headline || ad.headline || ad.name;
        mine[platform] = { still: m ? (m.kind === "video" ? m.posterUrl : m.url) : null, film: m?.kind === "video" ? m.url : null, aspect: m?.aspect ?? "1:1", words };
      }
      out.byAd[ad.id] = mine;
    }
    for (const ad of group.picked) {
      for (const platform of gallery.platforms) {
        if (ad.status !== "approved" || !ad.platforms.includes(platform) || (formats[platform]?.length && !formats[platform].includes(ad.format))) continue;
        (out.planned[platform] ??= []).push(ad.id);
      }
    }
  }
  return out;
}
export const pictureOf = (pictures: LaunchPictures, adId: string, platform: Platform, name = ""): AdPicture => pictures.byAd[adId]?.[platform] ?? { still: null, film: null, aspect: "1:1", words: name };
