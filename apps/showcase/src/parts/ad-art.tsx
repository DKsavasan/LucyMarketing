import { useState, type CSSProperties, type ReactNode } from "react";
import { cn, PlatformFrame } from "@marketone/ui";
import { brand, change, products } from "../data/show.ts";
import type { Ad } from "../types.ts";

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 1.4 -.3"/></filter><rect width="180" height="180" filter="url(#n)"/></svg>')}")`;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** The ad's picture or film. The still picture is always underneath, so a film that is slow to start never leaves an empty box. `clear` 0 to 1 develops it: blur and grain give way to the picture. */
export function AdPicture({ ad, src, clear = 1, warm, className }: { ad: Ad; src?: string; clear?: number; warm?: boolean; className?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const fail = (file: string) => setFailed((f) => (f.includes(file) ? f : [...f, file]));
  const film = ad.kind === "video" && !src && !failed.includes(ad.src);
  const still = [src, ad.kind === "video" ? ad.poster : ad.src].find((f) => f && !failed.includes(f));
  const c = clamp(clear), busy = c < 1;
  const look: CSSProperties = {
    filter: busy ? `blur(${((1 - c) ** 1.6 * 7).toFixed(2)}cqi) saturate(${(0.35 + c * 0.65).toFixed(2)}) brightness(${(1.25 - c * 0.25).toFixed(2)})` : warm ? "sepia(.14) saturate(1.18) brightness(1.03)" : undefined,
    transform: busy ? `scale(${(1.12 - c * 0.12).toFixed(3)})` : undefined, opacity: clamp(c * 3),
  };
  return (
    <span className={cn("@container absolute inset-0 block overflow-hidden bg-accent-soft", className)}>
      {still && <img key={still} src={still} alt={film ? "" : ad.alt} onError={() => fail(still)} className="absolute inset-0 size-full object-cover" style={look} />}
      {film && <video key={ad.src} src={ad.src} poster={ad.poster} aria-label={ad.alt} muted loop playsInline autoPlay onError={() => fail(ad.src)} className="absolute inset-0 size-full object-cover" style={look} />}
      {busy && c > 0 && <span aria-hidden className="absolute inset-0 mix-blend-overlay" style={{ backgroundImage: GRAIN, opacity: 1 - c }} />}
    </span>
  );
}

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
/** The words on the picture, set the way each platform's own people set them. `bare` is the picture alone, without the post around it. */
export function AdWords({ ad, headline = ad.headline, show = 1, bare }: { ad: Ad; headline?: string; show?: number; bare?: boolean }) {
  if (show <= 0) return null;
  const style: CSSProperties = { opacity: clamp(show), transform: show < 1 ? `translateY(${(1 - show) * 10}px)` : undefined };
  let words: ReactNode = null;
  if (ad.platform === "meta") {
    const price = /£\d+/.test(ad.body) ? products[0]! : null;
    words = (
      <>
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-[58%]" style={{ background: "linear-gradient(to top, rgb(0 0 0 / .72), rgb(0 0 0 / .34) 52%, transparent)" }} />
        {price && <span className="absolute right-[5.5%] top-[5%] flex flex-col font-[640] leading-none text-[#111]" style={{ background: brand.colors[0]!.hex, padding: "3cqi 3.6cqi 3.2cqi", fontSize: "max(5px,3.7cqi)", borderRadius: "0.8cqi" }}><span>{price.name}</span><b className="font-[800] tracking-[-0.03em]" style={{ fontSize: "12cqi", marginTop: "1.4cqi", fontStretch: "110%" }}>{price.price}</b></span>}
        <b className="absolute inset-x-[6%] bottom-[6%] text-balance font-[720] leading-[1.0] tracking-[-0.03em] text-white" style={{ fontSize: "12.6cqi", fontStretch: "100%" }}>{headline.split(/(?<=\.) /).map((l) => <span key={l} className="block">{l}</span>)}</b>
      </>
    );
  } else if (ad.platform === "tiktok") {
    words = <span className="absolute inset-x-[4%] top-[18%] text-balance text-center" style={{ fontFamily: FONT }}><b className="box-decoration-clone bg-white font-[700] leading-[1.5] text-[#111]" style={{ fontSize: "7.4cqi", padding: "1.1cqi 2.4cqi", borderRadius: "1.8cqi" }}>{headline}</b></span>;
  } else if (ad.platform === "snapchat") {
    words = <span className="absolute inset-x-0 top-[60%] bg-black/60 text-center font-[500] text-white" style={{ fontFamily: FONT, fontSize: "7cqi", padding: "2.2cqi 4cqi" }}>{headline}</span>;
  } else if (ad.aspect === "16:9") {
    // The wall beside the desk is empty on purpose: that is where the words go
    words = <b className="absolute left-[5%] top-[9%] w-[58%] font-[740] leading-[1.04] tracking-[-0.03em] text-[#111]" style={{ fontSize: "7.2cqi" }}>{headline.replace(/^(.+?\. .+?\.) /, "$1\n").split("\n").map((l) => <span key={l} className="block text-balance">{l}</span>)}</b>;
  } else if (bare) {
    words = <span className="absolute inset-x-0 bottom-0 text-balance bg-white font-[640] leading-[1.22] text-[#111]" style={{ fontFamily: FONT, fontSize: "6cqi", padding: "3cqi 4cqi 3.4cqi" }}>{headline}</span>;
  }
  return words && <span className="@container pointer-events-none absolute inset-0 block overflow-hidden" style={style}>{words}</span>;
}

/** One ad as people meet it on its platform. */
export function AdPost({ ad, headline = ad.headline, body = ad.body, src, clear, words = 1, warm, width, frame = "post" }: { ad: Ad; headline?: string; body?: string; src?: string; clear?: number; words?: number; warm?: boolean; width?: number | string; frame?: "post" | "phone" }) {
  const said = ad.aspect === "16:9" ? { body } : ad.platform === "x" ? { headline: body, body: headline } : ad.platform === "snapchat" ? { headline: body, body: headline } : { headline, body };
  return (
    <PlatformFrame platform={ad.platform} placement={ad.placement} brandName={brand.name} brandColor={brand.accent} avatarUrl="media/brand/avatar.png" {...said} button={ad.button} displayUrl={brand.short} aspect={ad.aspect} frame={frame} width={width} appearance="light"
      overlay={<AdWords ad={ad} headline={headline} show={words} />}>
      <AdPicture ad={ad} src={src} clear={clear} warm={warm} />
    </PlatformFrame>
  );
}

/** The picture an ad has now: the changed one once it was asked for. */
export const pictureOf = (ad: Ad, kept: Record<string, unknown>): string | undefined => (ad.id === change.adId && kept.changed ? change.src : undefined);

/** A few pencil lines for the moment before there is a picture: a desk by a window, or shelves. `drawn` 0 to 1. */
export function Sketch({ ad, drawn, gone = 0 }: { ad: Ad; drawn: number; gone?: number }) {
  if (drawn <= 0 || gone >= 1) return null;
  const lines = ad.concept === "tonight" || ad.id === "x-small-room"
    ? ["M4 78H96", "M20 50H82V54H20Z", "M25 54V78M77 54V78", "M34 50V36L44 28L40 24", "M56 12H84V36H56ZM70 12V36", "M54 78V62H66V78M54 66H66", "M8 78V68H17V78"]
    : ["M4 84H96", "M28 14H72V84H28Z", "M50 14V84", "M28 31.5H72M28 49H72M28 66.5H72", "M32 31V22H37V31M39 31V20H43V31", "M55 49V40H67V49", "M33 66V58H45V66M56 84V74H66V84"];
  return (
    <svg aria-hidden viewBox="0 0 100 92" preserveAspectRatio="xMidYMid meet" className="absolute inset-x-[7%] inset-y-0 h-full w-[86%] text-accent-ink" style={{ opacity: 1 - gone }} fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
      {lines.map((d, i) => <path key={d} d={d} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - clamp(drawn * lines.length * 0.62 - i * 0.55)} />)}
    </svg>
  );
}
