import type { CSSProperties, ReactNode } from "react";
import { PLATFORM_NAMES, PlatformMark, type LineupFrame } from "@marketone/ui";
import type { AspectRatio, Platform } from "@marketone/core";
import { BikeScene, BrunchScene, ClimbScene, PotteryScene, type SceneProps } from "./scenes.tsx";

/** Invented people who work for themselves. Each shows one sentence and the five ads it becomes, with words written the way each platform talks. */
export interface Example {
  key: string; business: string; kind: string; handle: string; color: string; idea: string;
  type: CSSProperties; Scene: (p: SceneProps) => ReactNode; views: Record<Platform, string>;
  tiktok: string[]; /** How far down the TikTok words sit, so they stay off a face. */ tiktokAt?: string; meta: { headline: string; button: string; ink: string; size: string; at: "top" | "bottom"; /** The solid block behind a headline at the top. */ panel?: string }; reddit: string; x: string; snapchat: { line: string; button: string };
}

export const EXAMPLES: Example[] = [
  {
    key: "pottery", business: "Kiln Street", kind: "a potter who teaches on Thursdays", handle: "kilnstreet", color: "#2549B4", idea: "Fill my Thursday pottery class", Scene: PotteryScene,
    type: { fontFamily: 'Georgia, "Iowan Old Style", "Times New Roman", serif', fontWeight: 400, letterSpacing: "-0.025em", lineHeight: 1 },
    views: { tiktok: "230 20 520 930", meta: "180 200 900 720", reddit: "560 520 620 366", x: "20 270 1180 664", snapchat: "640 180 420 760" },
    tiktok: ["my first vase", "vs my teacher's vase"], meta: { headline: "Make your own mug.", button: "Reserve a wheel", ink: "#f3ecdf", size: "15cqw", at: "top", panel: "#2549B4" },
    reddit: "Never touched clay? Half of my Thursday class hadn't either. Ask me anything.", x: "Two hours. One wheel. Your bowl.", snapchat: { line: "date night, with clay", button: "See Thursdays" },
  },
  {
    key: "brunch", business: "Jo's Mornings", kind: "a recipe creator", handle: "josmornings", color: "#E0492A", idea: "Sell my breakfast recipe book", Scene: BrunchScene,
    type: { fontWeight: 800, fontStretch: "125%", letterSpacing: "-0.045em", lineHeight: 0.92 },
    views: { tiktok: "250 130 610 1080", meta: "190 210 860 688", reddit: "300 330 560 330", x: "40 180 1140 640", snapchat: "640 60 560 1000" },
    tiktok: ["ten minutes,", "one pan, done"], meta: { headline: "Breakfast, sorted.", button: "Get the book", ink: "#fff8ee", size: "13.4cqw", at: "top", panel: "#E0492A" },
    reddit: "I cooked eggs forty ways so you don't have to. Here are the six worth it.", x: "Thirty breakfasts. Ten minutes each.", snapchat: { line: "cereal again?", button: "See the book" },
  },
  {
    key: "climb", business: "Climb with Ash", kind: "a climbing coach", handle: "climbwithash", color: "#5733CF", idea: "Get beginners into my climbing group", Scene: ClimbScene,
    type: { fontWeight: 900, fontStretch: "62%", letterSpacing: "-0.02em", lineHeight: 0.86 },
    views: { tiktok: "230 70 630 1120", meta: "220 60 850 1062", reddit: "330 180 640 378", x: "30 180 1140 641", snapchat: "300 120 580 1030" },
    tiktok: ["day 1: fell 14 times", "day 9: sent it"], tiktokAt: "59cqh", meta: { headline: "Fall off something tonight.", button: "Join a session", ink: "#ffffff", size: "20cqw", at: "bottom" },
    reddit: "No partner, no ropes, shoes included. What beginners get wrong in week one.", x: "Beginners, Mon to Thu evenings.", snapchat: { line: "your first wall?", button: "Pick an evening" },
  },
  {
    key: "bike", business: "Truewheel", kind: "someone who fixes bikes at home", handle: "truewheel", color: "#0E8A66", idea: "Get bookings for my bike repairs", Scene: BikeScene,
    type: { fontWeight: 720, fontStretch: "100%", letterSpacing: "-0.05em", lineHeight: 0.93 },
    views: { tiktok: "280 80 600 1066", meta: "120 110 840 1050", reddit: "330 380 640 378", x: "100 230 1080 608", snapchat: "480 60 620 1100" },
    tiktok: ["that clicking noise?", "it's this"], meta: { headline: "Ready before the first warm day.", button: "Book a service", ink: "#ffffff", size: "13.4cqw", at: "bottom" },
    reddit: "What I check in a spring service, and the two things you can do yourself.", x: "In by ten, riding home by five.", snapchat: { line: "your bike misses you", button: "Pick a day" },
  },
];

const SHAPES: [Platform, AspectRatio][] = [["tiktok", "9:16"], ["meta", "4:5"], ["reddit", "1:1"], ["x", "16:9"], ["snapchat", "9:16"]];
const SYSTEM = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

export const framesFor = (e: Example): LineupFrame[] => SHAPES.map(([platform, aspect]) => ({
  id: `${e.key}-${platform}`, aspect, alt: `${PLATFORM_NAMES[platform]} ad for ${e.business}`, element: <ExampleAd example={e} platform={platform} />,
  caption: <span className="flex items-center gap-1.5 text-ink"><PlatformMark platform={platform} size={14} decorative /><span className="truncate max-sm:hidden">{PLATFORM_NAMES[platform]}</span></span>,
}));

function ExampleAd({ example: e, platform }: { example: Example; platform: Platform }) {
  const Ad = ADS[platform];
  return <span className="absolute inset-0 block select-none overflow-hidden [container-type:size]" style={{ fontFamily: SYSTEM, fontStretch: "100%", letterSpacing: "-0.01em" }}><Ad e={e} /></span>;
}

const dark = (from: string, size = "46%"): CSSProperties => ({ background: `linear-gradient(to ${from === "bottom" ? "top" : "bottom"}, rgb(10 8 6 / 0.62), transparent)`, height: size, [from]: 0 });
const Glyph = ({ d, fill = true }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" className="w-full" fill={fill ? "#fff" : "none"} stroke={fill ? "none" : "#fff"} strokeWidth="2.2" strokeLinejoin="round"><path d={d} /></svg>;

const ADS: Record<Platform, (p: { e: Example }) => ReactNode> = {
  tiktok: ({ e }) => (
    <>
      <e.Scene view={e.views.tiktok} />
      <span className="absolute inset-x-0" style={dark("bottom", "34%")} />
      <span className="absolute inset-x-0 flex flex-col items-center" style={{ top: e.tiktokAt ?? "17cqh" }}>
        {e.tiktok.map((line, i) => <span key={line} className="whitespace-nowrap bg-white text-center font-[700] text-[#111]" style={{ fontSize: "8.3cqw", lineHeight: 1.18, padding: "1.6cqw 4cqw", borderRadius: "3cqw", marginTop: i ? "-1cqw" : 0 }}>{line}</span>)}
      </span>
      <span className="absolute flex flex-col" style={{ right: "4cqw", bottom: "15cqw", width: "10cqw", gap: "5.5cqw", filter: "drop-shadow(0 1px 2px rgb(0 0 0 / 0.4))" }}>
        <Glyph d="M12 20.3S3.6 15.4 3.6 9.2A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.4 2.6c0 6.2-8.4 11.1-8.4 11.1Z" /><Glyph d="M12 4.2c4.7 0 8.4 3.3 8.4 7.5s-3.7 7.5-8.4 7.5c-.9 0-1.9-.1-2.7-.4L5 20.4l.9-3.5a7.1 7.1 0 0 1-2.3-5.2c0-4.2 3.7-7.5 8.4-7.5Z" /><Glyph d="M14 5.4 20.6 12 14 18.6v-4c-5.2-.2-8.6 1.2-11 4.6.9-5.6 4.2-9.2 11-9.9Z" />
      </span>
      <span className="absolute text-white" style={{ left: "6cqw", right: "20cqw", bottom: "6cqw" }}>
        <span className="block font-[700]" style={{ fontSize: "7.6cqw", lineHeight: 1.2 }}>{e.business}</span>
        <span className="block opacity-90" style={{ fontSize: "6cqw", marginTop: "0.5cqw" }}>Sponsored</span>
      </span>
    </>
  ),
  meta: ({ e }) => {
    const top = e.meta.at === "top";
    const words: CSSProperties = { ...e.type, color: e.meta.ink, fontFamily: e.type.fontFamily ?? "var(--font-sans)", left: "6.5cqw", right: "6.5cqw" };
    return (
      <>
        <span className={top ? "absolute inset-x-0 bottom-0 block" : "absolute inset-0 block"} style={top ? { top: "33cqh" } : undefined}><e.Scene view={e.views.meta} /></span>
        {top ? <span className="absolute inset-x-0 top-0" style={{ height: "33.5cqh", background: e.meta.panel }} /> : <span className="absolute inset-0" style={{ background: `linear-gradient(to top, ${e.color}, color-mix(in oklab, ${e.color} 62%, transparent) 32%, transparent 58%)` }} />}
        <span className="absolute block" style={{ ...words, fontSize: e.meta.size, ...(top ? { top: "7.5cqw" } : { bottom: "23cqw" }) }}>{e.meta.headline}</span>
        <span className="absolute rounded-full font-[650]" style={{ left: "6.5cqw", bottom: "6.5cqw", fontSize: "5.6cqw", letterSpacing: "-0.01em", padding: "2.6cqw 5cqw", background: "#fff", color: "#171412" }}>{e.meta.button}</span>
      </>
    );
  },
  reddit: ({ e }) => (
    <span className="absolute inset-0 flex flex-col bg-white text-[#12181c]" style={{ padding: "5.5cqw", gap: "3.4cqw" }}>
      <span className="flex items-center" style={{ gap: "2.4cqw", fontSize: "4.9cqw" }}>
        <span className="flex items-center justify-center rounded-full font-[700] text-white" style={{ width: "8.4cqw", height: "8.4cqw", background: e.color, fontSize: "4.6cqw" }}>{e.business[0]}</span>
        <span className="truncate font-[620]">u/{e.handle}</span><span className="text-[#5c656d]">Promoted</span>
      </span>
      <span className="font-[680]" style={{ fontSize: "6.5cqw", lineHeight: 1.22, letterSpacing: "-0.012em" }}>{e.reddit}</span>
      <span className="relative min-h-0 flex-1 overflow-hidden" style={{ borderRadius: "4cqw" }}><e.Scene view={e.views.reddit} /></span>
    </span>
  ),
  x: ({ e }) => (
    <>
      <e.Scene view={e.views.x} />
      <span className="absolute font-[640] text-white" style={{ left: "3.5cqw", bottom: "3.5cqw", maxWidth: "90cqw", fontSize: "5cqw", lineHeight: 1.2, padding: "1.5cqw 3cqw", borderRadius: "1.6cqw", background: "rgb(8 10 12 / 0.78)" }}>{e.x}</span>
    </>
  ),
  snapchat: ({ e }) => (
    <>
      <e.Scene view={e.views.snapchat} />
      <span className="absolute inset-x-0" style={dark("top", "26%")} />
      <span className="absolute flex items-center text-white" style={{ left: "5cqw", right: "5cqw", top: "5cqw", gap: "3cqw" }}>
        <span className="flex shrink-0 items-center justify-center rounded-full font-[700]" style={{ width: "15cqw", height: "15cqw", background: e.color, fontSize: "7.4cqw", boxShadow: "0 0 0 0.9cqw #fff" }}>{e.business[0]}</span>
        <span className="min-w-0 flex-1 truncate font-[700]" style={{ fontSize: "7.8cqw" }}>{e.business}</span><span className="font-[650]" style={{ fontSize: "6.4cqw" }}>Ad</span>
      </span>
      <span className="absolute inset-x-0 flex items-center justify-center text-center font-[500] text-white" style={{ top: "49cqh", fontSize: "7.4cqw", lineHeight: 1.25, padding: "2.6cqw 4cqw", background: "rgb(0 0 0 / 0.56)" }}>{e.snapchat.line}</span>
      <span className="absolute truncate rounded-full bg-white text-center font-[720] text-[#101214]" style={{ left: "8cqw", right: "8cqw", bottom: "8cqw", fontSize: "7.8cqw", padding: "3.6cqw 4cqw" }}>{e.snapchat.button}</span>
    </>
  ),
};
