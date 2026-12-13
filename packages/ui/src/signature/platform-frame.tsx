import type { AspectRatio, Platform } from "@marketone/core";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { PLATFORM_NAMES } from "../components/platform.tsx";

export interface FrameMedia { src: string; kind?: "image" | "video"; poster?: string | null; alt?: string }
export interface PlatformFrameProps {
  platform: Platform;
  /** Meta only: an Instagram feed post or a story. The other platforms have one look. */
  placement?: "feed" | "story";
  brandName: string;
  /** The brand's logo or photo. Falls back to its first letter. */
  avatarUrl?: string | null;
  /** The brand's colour behind that letter. */
  brandColor?: string;
  headline?: string;
  body?: string;
  /** The button's words, such as "Book a table". */
  button?: string;
  displayUrl?: string;
  /** Several make a carousel. */
  media?: FrameMedia | FrameMedia[] | null;
  /** Shape of the media in feeds. Full-screen placements fill the screen. */
  aspect?: AspectRatio;
  /** Draws the ad yourself instead of `media`. */
  children?: ReactNode;
  /** "phone" is a whole screen in a phone; "post" is only the ad. */
  frame?: "phone" | "post";
  /** The platform's own theme. Follows the app when left out. */
  appearance?: "light" | "dark";
  /** Any CSS width. Fills its container when left out; made to read well from 180 px up. */
  width?: number | string;
  /** Over the media while it is being made. */
  overlay?: ReactNode;
  className?: string;
}

/** Design units: the screen is 360 units wide at any size. Text never drops below `floor` pixels. */
const u = (n: number) => `calc(var(--u) * ${n})`;
const t = (n: number, floor = 7.5) => `max(${floor}px, calc(var(--u) * ${n}))`;
const RATIO: Record<AspectRatio, string> = { "9:16": "9 / 16", "4:5": "4 / 5", "1:1": "1 / 1", "1.91:1": "1.91 / 1", "16:9": "16 / 9" };
const FULL_SCREEN: Platform[] = ["tiktok", "snapchat"];
const PHONE_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const clampLines = (n: number): CSSProperties => ({ display: "-webkit-box", WebkitLineClamp: n, WebkitBoxOrient: "vertical", overflow: "hidden" });

type Ad = Omit<PlatformFrameProps, "platform" | "placement" | "width" | "className">;

/** One ad the way people will meet it: inside that platform's feed, on a phone. */
export function PlatformFrame({ platform, placement = "feed", width, className, frame = "phone", appearance, ...ad }: PlatformFrameProps) {
  const full = FULL_SCREEN.includes(platform) || (platform === "meta" && placement === "story");
  const where = platform === "meta" ? (placement === "story" ? "Instagram story" : "Instagram feed") : PLATFORM_NAMES[platform];
  const scheme: CSSProperties = { colorScheme: full ? "dark" : appearance };
  const shared = { ...ad, frame };
  const screen =
    platform === "tiktok" ? <TikTok {...shared} /> : platform === "snapchat" ? <Snapchat {...shared} /> : platform === "reddit" ? <Reddit {...shared} /> : platform === "x" ? <XPost {...shared} /> : full ? <Story {...shared} /> : <InstagramFeed {...shared} />;

  return (
    <div role="group" aria-label={`${ad.brandName} ad on ${where}`} className={cn("@container shrink-0 select-none", className)} style={{ width: width ?? "100%", fontFamily: PHONE_FONT, fontStretch: "100%", ...scheme }}>
      <div style={{ "--u": frame === "phone" ? "calc(100cqi / 382)" : "calc(100cqi / 360)", letterSpacing: "-0.005em" } as CSSProperties}>
        {frame === "phone" ? (
          <div className="relative bg-[#0d0e10]" style={{ padding: u(11), borderRadius: u(54), boxShadow: `inset 0 0 0 ${u(1.5)} #3b3e43, 0 0 0 1px color-mix(in oklab, var(--ink) 14%, transparent)` }}>
            <div className="relative flex flex-col overflow-hidden" style={{ aspectRatio: "360 / 752", borderRadius: u(43), background: full ? "#000" : "var(--pf-bg)", ...feedColours }}>
              {screen}
              <span aria-hidden className="absolute left-1/2 -translate-x-1/2 rounded-full bg-black" style={{ top: u(10), width: u(92), height: u(26) }} />
            </div>
          </div>
        ) : (
          <div className="relative flex flex-col overflow-hidden" style={{ aspectRatio: full ? "9 / 16" : undefined, borderRadius: full ? u(16) : u(14), background: full ? "#000" : "var(--pf-bg)", boxShadow: "0 0 0 1px color-mix(in oklab, var(--ink) 12%, transparent)", ...feedColours }}>
            {screen}
          </div>
        )}
      </div>
    </div>
  );
}

// Neutral feed colours, light and dark. Apps use their own greys here, not the brand's.
const feedColours = {
  "--pf-bg": "light-dark(#ffffff, #0b0c0e)", "--pf-ink": "light-dark(#0f1419, #eceef0)", "--pf-dim": "light-dark(#5c656d, #9aa2a9)",
  "--pf-line": "light-dark(#e6e9ec, #25292d)", "--pf-fill": "light-dark(#eef1f3, #1d2125)", color: "var(--pf-ink)",
} as CSSProperties;

/* ---------- Shared parts ---------- */

function Media({ media, children, aspect, overlay, rounded, full }: Pick<Ad, "media" | "children" | "aspect" | "overlay"> & { rounded?: string; full?: boolean }) {
  const items = Array.isArray(media) ? media : media ? [media] : [];
  const box: CSSProperties = full ? { position: "absolute", inset: 0 } : { aspectRatio: RATIO[aspect ?? "1:1"], borderRadius: rounded };
  return (
    <div className={cn("overflow-hidden bg-[var(--pf-fill)]", !full && "relative w-full")} style={box}>
      {children ? (
        <div className="absolute inset-0">{children}</div>
      ) : items.length > 1 ? (
        <div className="scrollbar-none absolute inset-0 flex snap-x snap-mandatory overflow-x-auto">
          {items.map((m, i) => <div key={i} className="relative h-full w-full shrink-0 snap-center"><One media={m} /></div>)}
        </div>
      ) : items[0] ? (
        <One media={items[0]} />
      ) : (
        <div className="absolute inset-0 bg-accent-soft" />
      )}
      {/* It only points something out, so the arrows and play buttons under it still take the press */}
      {overlay && <div className="pointer-events-none absolute inset-0">{overlay}</div>}
    </div>
  );
}

function One({ media }: { media: FrameMedia }) {
  return media.kind === "video" ? (
    <video src={media.src} poster={media.poster ?? undefined} aria-label={media.alt} muted loop playsInline autoPlay className="absolute inset-0 size-full object-cover" />
  ) : (
    <img src={media.src} alt={media.alt ?? ""} className="absolute inset-0 size-full object-cover" />
  );
}

function Dots({ count }: { count: number }) {
  return <span aria-hidden className="flex" style={{ gap: u(4) }}>{Array.from({ length: count }, (_, i) => <span key={i} className="rounded-full" style={{ width: u(6), height: u(6), background: i ? "var(--pf-line)" : "#1877f2" }} />)}</span>;
}

function BrandPhoto({ name, url, color, size, square }: { name: string; url?: string | null; color?: string; size: number; square?: boolean }) {
  return (
    <span aria-hidden className="relative flex shrink-0 items-center justify-center overflow-hidden font-[700]" style={{ width: u(size), height: u(size), borderRadius: square ? u(size * 0.24) : "50%", background: color ?? "var(--accent)", color: color ? "#fff" : "var(--on-accent)", fontSize: u(size * 0.44) }}>
      {[...name][0]?.toUpperCase()}
      {url && <img src={url} alt="" className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}

const paths = {
  heart: "M12 20.3S3.6 15.4 3.6 9.2A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.4 2.6c0 6.2-8.4 11.1-8.4 11.1Z",
  comment: "M12 4.2c4.7 0 8.4 3.3 8.4 7.5s-3.7 7.5-8.4 7.5c-.9 0-1.9-.1-2.7-.4L5 20.4l.9-3.5a7.1 7.1 0 0 1-2.3-5.2c0-4.2 3.7-7.5 8.4-7.5Z",
  share: "M20.6 3.6 10.4 13.8M20.6 3.6l-6.3 17-3.9-6.8-6.8-3.9Z",
  save: "M6.4 4h11.2v16L12 15.6 6.4 20Z",
  home: "M4 11.2 12 4.4l8 6.8V20h-5.4v-5.4H9.4V20H4Z",
  search: "M10.8 17.4a6.6 6.6 0 1 0 0-13.2 6.6 6.6 0 0 0 0 13.2ZM15.6 15.6l4.6 4.6",
  plus: "M12 5v14M5 12h14",
  bell: "M6.2 16.6V11a5.8 5.8 0 0 1 11.6 0v5.6l1.4 1.6H4.8ZM10 20.4h4",
  person: "M12 11.6a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 20.2a7.2 7.2 0 0 1 14.4 0",
  up: "M12 4.2 19.6 12h-4.2v7.8H8.6V12H4.4Z",
  down: "M12 19.8 4.4 12h4.2V4.2h6.8V12h4.2Z",
  repeat: "M4 11V8.8A2.8 2.8 0 0 1 6.8 6h10.4M14.4 3.2 17.2 6l-2.8 2.8M20 13v2.2a2.8 2.8 0 0 1-2.8 2.8H6.8M9.6 20.8 6.8 18l2.8-2.8",
  views: "M5 19.4v-7M9.7 19.4V5M14.4 19.4v-9.6M19 19.4V7.6",
  chevronUp: "m6 14.4 6-6 6 6",
  chevronRight: "m9.4 6 6 6-6 6",
  arrow: "M14 5.4 20.6 12 14 18.6v-4c-5.2-.2-8.6 1.2-11 4.6.9-5.6 4.2-9.2 11-9.9Z",
  play: "M8 5.2v13.6L19 12Z",
} as const;

function Glyph({ name, size = 24, fill, weight = 1.7, color }: { name: keyof typeof paths; size?: number; fill?: boolean; weight?: number; color?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="shrink-0" style={{ width: u(size), height: u(size), color }} fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

const More = ({ color }: { color?: string }) => <span aria-hidden className="flex shrink-0" style={{ gap: u(3), color }}>{[0, 1, 2].map((i) => <span key={i} className="rounded-full bg-current" style={{ width: u(3.6), height: u(3.6) }} />)}</span>;

/** Time and battery, so the screen reads as a phone. */
function StatusBar({ light }: { light?: boolean }) {
  return (
    <div aria-hidden className="relative z-10 flex shrink-0 items-center justify-between font-[640]" style={{ height: u(46), padding: `${u(4)} ${u(26)} 0`, fontSize: t(14.5, 6), color: light ? "#fff" : undefined }}>
      <span>9:41</span>
      <span className="relative" style={{ width: u(23), height: u(11.5), borderRadius: u(3.6), boxShadow: `inset 0 0 0 ${u(1.1)} currentColor` }}><span className="absolute bg-current" style={{ inset: u(2.2), right: u(5), borderRadius: u(1.8) }} /></span>
    </div>
  );
}

function NavBar({ items, dark }: { items: (keyof typeof paths)[]; dark?: boolean }) {
  return (
    <div aria-hidden className="relative z-10 mt-auto flex shrink-0 items-start justify-around" style={{ height: u(56), paddingTop: u(9), borderTop: `1px solid ${dark ? "rgb(255 255 255 / 0.14)" : "var(--pf-line)"}`, background: dark ? "#000" : "var(--pf-bg)", color: dark ? "#fff" : "var(--pf-ink)" }}>
      {items.map((name, i) => <Glyph key={name} name={name} size={25} fill={i === 0} />)}
    </div>
  );
}

/** Holds the posts; what doesn't fit runs under the bar at the bottom, as it does in a real feed. */
const Feed = ({ phone, children }: { phone: boolean; children: ReactNode }) => (phone ? <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div> : <>{children}</>);

/** The next post starting, so the ad sits in a feed. */
function NextPost() {
  const bar = { height: u(9), borderRadius: u(4), background: "var(--pf-fill)" };
  return (
    <div aria-hidden className="min-h-0 flex-1 overflow-hidden" style={{ borderTop: "1px solid var(--pf-line)", padding: u(13) }}>
      <div className="flex items-center" style={{ gap: u(10) }}>
        <span className="rounded-full" style={{ width: u(32), height: u(32), background: "var(--pf-fill)" }} />
        <span style={{ ...bar, width: u(110) }} />
      </div>
      <div style={{ ...bar, width: "92%", marginTop: u(14) }} />
      <div style={{ ...bar, width: "64%", marginTop: u(8) }} />
      <div style={{ ...bar, height: u(240), borderRadius: u(12), marginTop: u(14) }} />
    </div>
  );
}

const shade = "linear-gradient(to top, rgb(0 0 0 / 0.78), rgb(0 0 0 / 0.42) 45%, transparent)";
const handle = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

/* ---------- Instagram ---------- */

function InstagramFeed({ brandName, avatarUrl, brandColor, body, headline, button, media, aspect = "4:5", children, overlay, frame }: Ad) {
  const many = Array.isArray(media) && media.length > 1 ? media.length : 0;
  return (
    <>
      {frame === "phone" && <StatusBar />}
      {frame === "phone" && (
        <div aria-hidden className="flex shrink-0 items-center justify-between" style={{ height: u(38), padding: `0 ${u(14)}` }}>
          <span className="font-[700]" style={{ fontSize: t(20) }}>Instagram</span>
          <span className="flex" style={{ gap: u(18) }}><Glyph name="heart" /><Glyph name="share" size={23} /></span>
        </div>
      )}
      <Feed phone={frame === "phone"}>
      <div className="flex shrink-0 items-center" style={{ gap: u(10), padding: `${u(7)} ${u(12)}` }}>
        <BrandPhoto name={brandName} url={avatarUrl} color={brandColor} size={32} />
        <div className="min-w-0 flex-1 leading-[1.22]">
          <div className="truncate font-[620]" style={{ fontSize: t(13) }}>{handle(brandName)}</div>
          <div style={{ fontSize: t(11.5, 7), color: "var(--pf-dim)" }}>Sponsored</div>
        </div>
        <More />
      </div>
      <div className="relative shrink-0"><Media {...{ media, aspect, overlay }}>{children}</Media></div>
      {button && (
        <div className="flex shrink-0 items-center justify-between font-[620]" style={{ padding: `${u(9.5)} ${u(13)}`, fontSize: t(13.5, 8), borderBottom: "1px solid var(--pf-line)", color: "light-dark(#0a5fd6, #5aa2ff)" }}>
          {button}<Glyph name="chevronRight" size={17} weight={2.2} />
        </div>
      )}
      <div className="relative flex shrink-0 items-center" style={{ gap: u(15), padding: `${u(9)} ${u(13)} ${u(5)}` }}>
        <Glyph name="heart" size={25} /><Glyph name="comment" size={25} /><Glyph name="share" size={23} />
        {many > 0 && <span className="absolute left-1/2 -translate-x-1/2"><Dots count={many} /></span>}
        <span className="ml-auto"><Glyph name="save" size={24} /></span>
      </div>
      <p className="shrink-0" style={{ padding: `0 ${u(13)} ${u(13)}`, fontSize: t(13, 8), lineHeight: 1.38, ...clampLines(3), paddingBottom: 0, marginBottom: u(13) }}>
        <b className="font-[640]">{handle(brandName)}</b> {body ?? headline}
      </p>
      {frame === "phone" && <NextPost />}
      </Feed>
      {frame === "phone" && <NavBar items={["home", "search", "plus", "play", "person"]} />}
    </>
  );
}

function Story({ brandName, avatarUrl, brandColor, button, media, children, overlay, headline, frame }: Ad) {
  return (
    <>
      <div className="relative min-h-0 flex-1 overflow-hidden text-white" style={frame === "phone" ? { borderRadius: `${u(43)} ${u(43)} ${u(14)} ${u(14)}` } : undefined}>
        <Media full {...{ media, overlay }}>{children}</Media>
        <div className="absolute inset-x-0 top-0" style={{ height: u(150), background: "linear-gradient(rgb(0 0 0 / 0.5), transparent)" }} />
        <div className="relative" style={{ padding: `${frame === "phone" ? u(46) : u(12)} ${u(12)} 0` }}>
          <div aria-hidden className="flex" style={{ gap: u(4) }}>{[1, 0.45, 0].map((f, i) => <span key={i} className="flex-1 overflow-hidden rounded-full bg-white/35" style={{ height: u(2.5) }}><span className="block h-full bg-white" style={{ width: `${f * 100}%` }} /></span>)}</div>
          <div className="flex items-center" style={{ gap: u(9), marginTop: u(11) }}>
            <BrandPhoto name={brandName} url={avatarUrl} color={brandColor} size={32} />
            <span className="min-w-0 leading-[1.2]"><b className="block truncate font-[640]" style={{ fontSize: t(13.5, 8) }}>{handle(brandName)}</b><span className="block opacity-85" style={{ fontSize: t(11.5, 7) }}>Sponsored</span></span>
            <span className="ml-auto"><More /></span>
          </div>
        </div>
        {headline && !children && !media && <p className="absolute inset-x-0 top-[42%] text-center font-[700]" style={{ fontSize: t(24), padding: `0 ${u(26)}` }}>{headline}</p>}
        {button && (
          <div className="absolute inset-x-0 bottom-0 flex flex-col items-center" style={{ paddingBottom: u(20), paddingTop: u(40), background: "linear-gradient(to top, rgb(0 0 0 / 0.45), transparent)" }}>
            <Glyph name="chevronUp" size={22} weight={2.4} />
            <span className="max-w-[84%] truncate rounded-full bg-white font-[640] text-[#101214]" style={{ fontSize: t(14, 8.5), padding: `${u(9)} ${u(22)}`, marginTop: u(3) }}>{button}</span>
          </div>
        )}
      </div>
      {frame === "phone" && (
        <div aria-hidden className="flex shrink-0 items-center text-white" style={{ height: u(66), gap: u(14), padding: `0 ${u(16)} ${u(8)}` }}>
          <span className="flex-1 rounded-full" style={{ height: u(38), boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.45)" }} />
          <Glyph name="heart" size={25} /><Glyph name="share" size={24} />
        </div>
      )}
    </>
  );
}

/* ---------- TikTok ---------- */

function TikTok({ brandName, avatarUrl, brandColor, body, headline, button, media, children, overlay, frame }: Ad) {
  const rail: [keyof typeof paths, boolean][] = [["heart", true], ["comment", true], ["save", true], ["arrow", true]];
  return (
    <>
      <div className="relative min-h-0 flex-1 text-white">
        <Media full {...{ media, overlay }}>{children}</Media>
        <div className="absolute inset-x-0 bottom-0 h-[46%]" style={{ background: shade }} />
        {frame === "phone" && <div className="absolute inset-x-0 top-0" style={{ height: u(130), background: "linear-gradient(rgb(0 0 0 / 0.34), transparent)" }} />}
        {frame === "phone" && (
          <>
            <StatusBar light />
            <div aria-hidden className="relative flex justify-center font-[640]" style={{ gap: u(20), fontSize: t(15.5, 7.5), marginTop: u(4), textShadow: "0 1px 4px rgb(0 0 0 / 0.35)" }}>
              <span className="opacity-70">Following</span>
              <span className="relative">For You<span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-white" style={{ bottom: u(-6), width: u(26), height: u(2.6) }} /></span>
            </div>
          </>
        )}
        <div aria-hidden className="absolute flex flex-col items-center" style={{ right: u(10), bottom: u(22), gap: u(19), filter: "drop-shadow(0 1px 3px rgb(0 0 0 / 0.35))" }}>
          <span className="relative"><span className="block rounded-full bg-white" style={{ padding: u(1.5) }}><BrandPhoto name={brandName} url={avatarUrl} color={brandColor} size={44} /></span><span className="absolute left-1/2 flex -translate-x-1/2 items-center justify-center rounded-full bg-[#fe2c55]" style={{ bottom: u(-8), width: u(19), height: u(19) }}><Glyph name="plus" size={13} weight={3} /></span></span>
          {rail.map(([name, fill]) => <Glyph key={name} name={name} size={33} fill={fill} />)}
        </div>
        <div className="absolute bottom-0 left-0" style={{ right: u(74), padding: `0 0 ${u(15)} ${u(13)}` }}>
          <div className="flex items-center font-[660]" style={{ fontSize: t(15.5, 8.5), gap: u(6) }}><span className="truncate">{brandName}</span></div>
          <p style={{ fontSize: t(14, 8), lineHeight: 1.34, marginTop: u(4), ...clampLines(2) }}>{body ?? headline}</p>
          <span className="inline-block font-[560]" style={{ fontSize: t(11.5, 7), padding: `${u(2)} ${u(6)}`, marginTop: u(7), borderRadius: u(3.5), background: "rgb(255 255 255 / 0.22)" }}>Sponsored</span>
          {button && <div className="flex items-center justify-between bg-[#fe2c55] font-[640]" style={{ fontSize: t(14, 8.5), padding: `${u(10)} ${u(12)}`, marginTop: u(10), borderRadius: u(5) }}><span className="truncate">{button}</span><Glyph name="chevronRight" size={16} weight={2.6} /></div>}
        </div>
      </div>
      {frame === "phone" && (
        <div aria-hidden className="flex shrink-0 items-start justify-around bg-black text-white" style={{ height: u(56), paddingTop: u(9) }}>
          <Glyph name="home" size={25} fill /><Glyph name="search" size={25} />
          <span className="relative flex items-center justify-center bg-white text-black" style={{ width: u(40), height: u(26), borderRadius: u(8), boxShadow: `${u(-3)} 0 0 #25f4ee, ${u(3)} 0 0 #fe2c55` }}><Glyph name="plus" size={17} weight={3} /></span>
          <Glyph name="comment" size={25} /><Glyph name="person" size={25} />
        </div>
      )}
    </>
  );
}

/* ---------- Snapchat ---------- */

function Snapchat({ brandName, avatarUrl, brandColor, headline, body, button, media, children, overlay, frame }: Ad) {
  return (
    <div className="relative flex-1 text-white">
      <Media full {...{ media, overlay }}>{children}</Media>
      <div className="absolute inset-x-0 top-0" style={{ height: u(140), background: "linear-gradient(rgb(0 0 0 / 0.5), transparent)" }} />
      <div className="absolute inset-x-0 bottom-0 h-[34%]" style={{ background: shade }} />
      <div className="relative flex items-center" style={{ gap: u(10), padding: `${frame === "phone" ? u(50) : u(14)} ${u(14)} 0` }}>
        <BrandPhoto name={brandName} url={avatarUrl} color={brandColor} size={36} />
        <span className="min-w-0 flex-1 leading-[1.22]" style={{ textShadow: "0 1px 3px rgb(0 0 0 / 0.4)" }}>
          <b className="block truncate font-[680]" style={{ fontSize: t(15, 8.5) }}>{brandName}</b>
          <span className="block truncate opacity-90" style={{ fontSize: t(12.5, 7.5) }}>{headline ?? body}</span>
        </span>
        <span className="font-[680]" style={{ fontSize: t(12, 7.5), padding: `${u(2)} ${u(7)}`, borderRadius: u(5), background: "rgb(0 0 0 / 0.42)" }}>Ad</span>
      </div>
      {button && (
        <div className="absolute inset-x-0 bottom-0 flex items-center" style={{ padding: `0 ${u(14)} ${frame === "phone" ? u(30) : u(16)}`, gap: u(10) }}>
          <span className="flex min-w-0 flex-1 items-center justify-center rounded-full bg-white font-[700] text-[#101214]" style={{ fontSize: t(15.5, 9), height: u(50), padding: `0 ${u(18)}` }}><span className="truncate">{button}</span></span>
          <span aria-hidden className="flex items-center justify-center rounded-full bg-white/22" style={{ width: u(50), height: u(50) }}><Glyph name="arrow" size={25} fill /></span>
        </div>
      )}
    </div>
  );
}

/* ---------- Reddit ---------- */

function Reddit({ brandName, avatarUrl, brandColor, headline, body, button, displayUrl, media, aspect = "1.91:1", children, overlay, frame }: Ad) {
  const pill: CSSProperties = { height: u(33), padding: `0 ${u(11)}`, gap: u(8), background: "var(--pf-fill)", borderRadius: u(20) };
  const visual = Boolean(media || children || overlay);
  return (
    <>
      {frame === "phone" && <StatusBar />}
      {frame === "phone" && (
        <div aria-hidden className="flex shrink-0 items-center" style={{ height: u(46), gap: u(12), padding: `0 ${u(14)}`, borderBottom: "1px solid var(--pf-line)" }}>
          <span className="font-[720]" style={{ fontSize: t(19), color: "#ff4500" }}>reddit</span>
          <span className="flex flex-1 items-center rounded-full" style={{ height: u(32), background: "var(--pf-fill)", padding: `0 ${u(11)}`, color: "var(--pf-dim)" }}><Glyph name="search" size={17} /></span>
          <Glyph name="bell" size={23} />
        </div>
      )}
      <Feed phone={frame === "phone"}>
      <article className="shrink-0" style={{ padding: `${u(13)} ${u(14)} ${u(12)}` }}>
        <div className="flex items-center" style={{ gap: u(8), fontSize: t(12.5, 7.5) }}>
          <BrandPhoto name={brandName} url={avatarUrl} color={brandColor} size={26} />
          <b className="truncate font-[620]">u/{handle(brandName)}</b>
          <span className="shrink-0" style={{ color: "var(--pf-dim)" }}>Promoted</span>
          <span className="ml-auto"><More color="var(--pf-dim)" /></span>
        </div>
        <h3 className="font-[660]" style={{ fontSize: t(17.5, 10), lineHeight: 1.26, margin: `${u(9)} 0 0`, fontStretch: "100%", letterSpacing: "-0.01em", ...clampLines(3) }}>{headline ?? body}</h3>
        {!visual && body && headline && <p style={{ fontSize: t(14, 8.5), lineHeight: 1.42, marginTop: u(7), color: "var(--pf-dim)", ...clampLines(5) }}>{body}</p>}
        {visual && <div style={{ marginTop: u(11) }}><Media rounded={u(16)} {...{ media, aspect, overlay }}>{children}</Media></div>}
        {button && (
          <div className="flex items-center justify-between" style={{ marginTop: u(10), gap: u(10) }}>
            <span className="truncate" style={{ fontSize: t(12.5, 7.5), color: "var(--pf-dim)" }}>{displayUrl}</span>
            <span className="shrink-0 rounded-full font-[640] text-white" style={{ fontSize: t(13, 8), padding: `${u(7)} ${u(14)}`, background: "light-dark(#0a449b, #2d6fd6)" }}>{button}</span>
          </div>
        )}
        <div aria-hidden className="flex" style={{ gap: u(8), marginTop: u(12) }}>
          <span className="flex items-center" style={pill}><Glyph name="up" size={18} /><span style={{ width: 1, height: u(16), background: "var(--pf-line)" }} /><Glyph name="down" size={18} /></span>
          <span className="flex items-center" style={pill}><Glyph name="comment" size={18} /></span>
          <span className="ml-auto flex items-center" style={pill}><Glyph name="arrow" size={18} /></span>
        </div>
      </article>
      {frame === "phone" && <NextPost />}
      </Feed>
      {frame === "phone" && <NavBar items={["home", "person", "plus", "comment", "bell"]} />}
    </>
  );
}

/* ---------- X ---------- */

function XPost({ brandName, avatarUrl, brandColor, headline, body, displayUrl, button, media, aspect = "1.91:1", children, overlay, frame }: Ad) {
  const visual = Boolean(media || children || overlay);
  return (
    <>
      {frame === "phone" && <StatusBar />}
      {frame === "phone" && (
        <div aria-hidden className="flex shrink-0 items-end justify-around font-[620]" style={{ height: u(42), fontSize: t(14.5, 7.5), borderBottom: "1px solid var(--pf-line)" }}>
          <span className="relative" style={{ paddingBottom: u(11) }}>For you<span className="absolute inset-x-0 bottom-0 rounded-full bg-[#1d9bf0]" style={{ height: u(3.5) }} /></span>
          <span style={{ paddingBottom: u(11), color: "var(--pf-dim)" }}>Following</span>
        </div>
      )}
      <Feed phone={frame === "phone"}>
      <article className="flex shrink-0" style={{ gap: u(10), padding: `${u(12)} ${u(14)} ${u(11)}` }}>
        <BrandPhoto name={brandName} url={avatarUrl} color={brandColor} size={40} />
        <div className="min-w-0 flex-1" style={{ fontSize: t(14.5, 8.5), lineHeight: 1.34 }}>
          <div className="flex items-baseline" style={{ gap: u(5) }}>
            <b className="shrink-0 font-[700]">{brandName}</b>
            <span className="truncate" style={{ color: "var(--pf-dim)" }}>@{handle(brandName)}</span>
            <span className="ml-auto flex shrink-0 items-center" style={{ gap: u(8), color: "var(--pf-dim)", fontSize: t(12.5, 7.5) }}>Ad<More /></span>
          </div>
          <p className="whitespace-pre-line" style={{ marginTop: u(1), ...clampLines(visual ? 4 : 8) }}>{body ?? headline}</p>
          {visual && (
            <div className="relative" style={{ marginTop: u(10) }}>
              <Media rounded={u(16)} {...{ media, aspect, overlay }}>{children}</Media>
              {headline && body && <span className="absolute truncate text-white" style={{ left: u(9), bottom: u(9), maxWidth: "88%", fontSize: t(12, 7.5), padding: `${u(2.5)} ${u(7)}`, borderRadius: u(5), background: "rgb(0 0 0 / 0.76)" }}>{headline}</span>}
              <span aria-hidden className="pointer-events-none absolute inset-0" style={{ borderRadius: u(16), boxShadow: "inset 0 0 0 1px var(--pf-line)" }} />
            </div>
          )}
          {(displayUrl || button) && (
            <div className="flex items-center justify-between" style={{ marginTop: u(7), gap: u(10) }}>
              <span className="truncate" style={{ fontSize: t(12.5, 7.5), color: "var(--pf-dim)" }}>{displayUrl && `From ${displayUrl}`}</span>
              {button && <span className="shrink-0 rounded-full font-[680]" style={{ fontSize: t(12.5, 8), padding: `${u(5)} ${u(13)}`, background: "var(--pf-ink)", color: "var(--pf-bg)" }}>{button}</span>}
            </div>
          )}
          <div aria-hidden className="flex items-center justify-between" style={{ marginTop: u(11), color: "var(--pf-dim)" }}>
            <Glyph name="comment" size={18} /><Glyph name="repeat" size={19} /><Glyph name="heart" size={18} /><Glyph name="views" size={18} /><Glyph name="save" size={18} />
          </div>
        </div>
      </article>
      {frame === "phone" && <NextPost />}
      </Feed>
      {frame === "phone" && <NavBar items={["home", "search", "plus", "bell", "person"]} />}
    </>
  );
}
