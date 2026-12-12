import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Platform } from "@marketone/core";
import { CheckIcon } from "@phosphor-icons/react";
import { Button, cn, PLATFORM_NAMES, PlatformMark, platformColor, WorkingMark } from "@marketone/ui";
import { accounts, PLATFORMS } from "../data/show.ts";
import { OnboardingFrame } from "../shell.tsx";
import { useAutoClick, useElapsed, useStage } from "../stage.tsx";
import { Foot } from "./setup-parts.tsx";
import "./opening/opening.css";

/** Each platform stands in the shape its ads take there. */
const SHAPE: Record<Platform, { w: number; t: number }> = { meta: { w: 0.62, t: 0.775 }, tiktok: { w: 0.5625, t: 1 }, snapchat: { w: 0.5625, t: 1 }, reddit: { w: 0.66, t: 0.66 }, x: { w: 0.72, t: 0.405 } };
const SIGN_IN = 600;

export default function Connect() {
  const { next, auto } = useStage(), all = useRef<HTMLButtonElement>(null), go = useRef<HTMLButtonElement>(null);
  // When each account was asked for, as a wait in ms so "all five" goes one after another
  const [asked, setAsked] = useState<Partial<Record<Platform, number>>>({});
  const [ready, setReady] = useState<Platform[]>([]);
  const open = PLATFORMS.filter((p) => asked[p] === undefined), started = open.length < PLATFORMS.length, done = ready.length === PLATFORMS.length;
  const connectAll = () => setAsked((a) => { const now = { ...a }; let i = 0; for (const p of PLATFORMS) if (now[p] === undefined) now[p] = i++ * 170; return now; });
  useAutoClick(all, !started, 950);
  useAutoClick(go, done, 900);
  return (
    <OnboardingFrame step={2}>
      <div className="mt-3 md:mt-7 md:min-h-[min(200px,22dvh)]">
        <h1 key={done ? "done" : "open"} className="type-display animate-fade-in max-w-[17ch] text-[clamp(38px,min(5.6vw,8.6dvh),76px)]">{done ? "All five are ready" : "Connect your ad accounts once"}</h1>
        {!auto && <p className="mt-5 max-w-[58ch] text-lg text-ink-2">{done ? "Lucy can now publish to them and read the results back." : "Nothing is published and nothing is spent until you press Publish."}</p>}
      </div>
      <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:mt-[4.4dvh] md:grid-cols-5 md:gap-x-0" style={{ "--H": "clamp(170px, calc(50dvh - 154px), 296px)" } as CSSProperties}>
        {PLATFORMS.map((p) => <Account key={p} platform={p} wait={asked[p]} onAsk={() => setAsked((a) => ({ ...a, [p]: 0 }))} onReady={() => setReady((r) => (r.includes(p) ? r : [...r, p]))} />)}
      </ul>
      <Foot action={open.length > 0
        ? <Button ref={all} variant="primary" size="lg" onClick={connectAll}>{started ? `Connect the other ${open.length === 1 ? "one" : ["", "", "two", "three", "four"][open.length]}` : "Connect all five"}</Button>
        : <Button ref={go} variant="primary" size="lg" disabled={!done} onClick={next}>Make your first campaign</Button>}
      >These are sample accounts.</Foot>
    </OnboardingFrame>
  );
}

function Account({ platform, wait, onAsk, onReady }: { platform: Platform; wait: number | undefined; onAsk: () => void; onReady: () => void }) {
  const asked = wait !== undefined, ms = useElapsed(asked, (wait ?? 0) + SIGN_IN);
  const connected = asked && ms >= wait + SIGN_IN, working = asked && !connected && ms >= wait;
  useEffect(() => { if (connected) onReady(); }, [connected]);
  const { w, t } = SHAPE[platform], colour = platformColor(platform), name = PLATFORM_NAMES[platform];
  return (
    <li className="flex min-w-0 flex-col">
      <div className="flex items-end border-b-2 border-ink" style={{ height: "calc(var(--H) + 2px)" }}>
        <div
          className="relative flex max-w-[calc(100%-12px)] items-center justify-center overflow-hidden rounded-media rounded-b-[3px] transition-[background-color,box-shadow] duration-[420ms] ease-settle"
          style={{ width: `calc(var(--H) * ${w})`, height: `calc(var(--H) * ${t})`, background: connected ? `color-mix(in oklab, ${colour} 22%, var(--surface))` : "var(--surface)", boxShadow: `inset 0 0 0 1.5px ${connected ? "transparent" : "var(--line-strong)"}` }}
        >
          <span className={cn("transition-[scale,opacity,filter] duration-[420ms] ease-settle", connected ? "scale-100" : working ? "scale-90 opacity-70" : "scale-75 opacity-45 grayscale")}><PlatformMark platform={platform} size={72} decorative /></span>
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 origin-left" style={{ background: colour, transform: `scaleX(${asked ? Math.max(0, Math.min(1, (ms - wait) / SIGN_IN)) : 0})` }} />
        </div>
      </div>
      <div className="min-h-[96px] pr-3 pt-3.5">
        <p className="type-heading">{name}</p>
        {connected ? (
          <div className="op-rise mt-1"><p className="truncate">{accounts[platform]}</p><p className="mt-1 flex items-center gap-1.5 font-[560] text-good-ink"><CheckIcon weight="bold" />Connected</p></div>
        ) : asked ? (
          <p className="mt-1 flex h-9 items-center gap-2 text-ink-2"><WorkingMark className="text-[12px] text-accent-ink" />Signing in</p>
        ) : <Button size="sm" className="mt-2" aria-label={`Connect ${name}`} onClick={onAsk}>Connect</Button>}
      </div>
    </li>
  );
}
