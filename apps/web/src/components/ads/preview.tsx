import type { ReactNode } from "react";
import type { AspectRatio, Platform } from "@marketone/core";
import { FrameWords, PlatformFrame } from "@marketone/ui";
import type { AdCard } from "@/server/generation/views.ts";
import type { AdBrand } from "./load.ts";
import { Cards, Film, type CardNews } from "./media.tsx";
import { mediaFor } from "./words.ts";

export interface AdPreviewProps { ad: AdCard; platform: Platform; brand: AdBrand; width?: number | string; className?: string; /** "post" shows the ad alone in its true shape, without the phone around it. */ frame?: "phone" | "post"; /** Over the picture, while it is being changed or to point at what is new. */ overlay?: ReactNode; /** What changed on the cards of a carousel. */ news?: CardNews }

/** One ad on one platform, with that platform's own text, button and shape. Videos play and cards turn inside it. */
export function AdPreview({ ad, platform, brand, width, className, frame, overlay, news }: AdPreviewProps) {
  const text = ad.copy?.platforms[platform], media = mediaFor(ad, platform), alt = `Ad: ${ad.headline}`, aspect: AspectRatio | undefined = media?.aspect;
  return (
    <PlatformFrame
      platform={platform} width={width} className={className} frame={frame} overlay={overlay}
      brandName={text?.brandName || brand.name} avatarUrl={brand.avatarUrl} brandColor={brand.color ?? undefined}
      headline={text?.headline} body={text?.body} button={ad.buttons[platform] || undefined} displayUrl={text?.displayUrl || brand.host || undefined}
      aspect={aspect ?? (ad.format === "video" ? "9:16" : "4:5")}
      media={!media ? null : media.kind === "carousel" ? media.frames.map((f) => ({ src: f.url, alt })) : { src: media.url, alt }}
    >
      {media?.kind === "video" ? <Film media={media} alt={alt} /> : media?.kind === "carousel" && media.frames.length > 1 ? <Cards media={media} alt={alt} news={news} /> : !media && ad.format !== "text" ? <FrameWords aspect="4:5">{ad.headline}</FrameWords> : undefined}
    </PlatformFrame>
  );
}
