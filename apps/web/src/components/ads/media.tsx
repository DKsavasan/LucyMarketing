"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { PauseIcon } from "@phosphor-icons/react/dist/ssr/Pause";
import { PlayIcon } from "@phosphor-icons/react/dist/ssr/Play";
import { SpeakerHighIcon } from "@phosphor-icons/react/dist/ssr/SpeakerHigh";
import { SpeakerSlashIcon } from "@phosphor-icons/react/dist/ssr/SpeakerSlash";
import { cn, usePrefersReducedMotion } from "@marketone/ui";
import type { MediaView } from "@/server/generation/views.ts";

const knob = "pointer-events-auto flex items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-opacity duration-140 hover:bg-black/75 focus-visible:opacity-100";

/** Plays quietly the way a feed does, only while it is on screen, and never by itself for people who asked for less movement. */
export function Film({ media, alt }: { media: MediaView; alt: string }) {
  const still = usePrefersReducedMotion(), film = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false), [sound, setSound] = useState(false), stopped = useRef(false);
  useEffect(() => {
    const el = film.current;
    if (!el || still) return;
    const watch = new IntersectionObserver(([e]) => { if (e?.isIntersecting && !stopped.current) void el.play().catch(() => {}); else el.pause(); }, { threshold: 0.5 });
    watch.observe(el);
    return () => watch.disconnect();
  }, [still, media.url]);
  const toggle = () => { const el = film.current; if (!el) return; stopped.current = !el.paused; if (el.paused) void el.play().catch(() => {}); else el.pause(); };
  return (
    <div className="group/film absolute inset-0">
      <video ref={film} src={media.url} poster={media.posterUrl ?? undefined} aria-label={alt} muted={!sound} loop playsInline preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} className="absolute inset-0 size-full object-cover" />
      <button type="button" onClick={toggle} aria-label={playing ? "Pause the video" : "Play the video"} className={cn(knob, "absolute left-1/2 top-[44%] size-13 -translate-x-1/2 -translate-y-1/2", playing && "opacity-0 group-hover/film:opacity-100")}>
        {playing ? <PauseIcon weight="fill" className="size-5" /> : <PlayIcon weight="fill" className="ml-0.5 size-5" />}
      </button>
      <button type="button" onClick={() => setSound(!sound)} aria-pressed={sound} aria-label={sound ? "Turn the sound off" : "Turn the sound on"} className={cn(knob, "absolute left-2.5 top-[44%] size-8 -translate-y-1/2")}>
        {sound ? <SpeakerHighIcon weight="fill" className="size-4" /> : <SpeakerSlashIcon weight="fill" className="size-4" />}
      </button>
    </div>
  );
}

/** What changed on a carousel: which cards, how to mark them, and when, so the same card can be pointed out twice. */
export interface CardNews { cards: (of: number) => number[]; mark: ReactNode; at: string }
/** Cards side by side, moved with the arrows, a swipe or the arrow keys. After a change it turns to the first card that is different. */
export function Cards({ media, alt, news }: { media: MediaView; alt: string; news?: CardNews }) {
  const row = useRef<HTMLDivElement>(null), [at, setAt] = useState(0), last = media.frames.length - 1;
  const go = (to: number) => { const el = row.current; if (el) el.scrollTo({ left: el.clientWidth * Math.min(last, Math.max(0, to)), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const marked = news?.cards(media.frames.length) ?? [], first = marked[0], since = news?.at;
  // Only when something new came in, never while someone is looking through the cards
  useEffect(() => { if (since && first !== undefined) go(first); }, [since]);
  return (
    <div role="group" aria-roledescription="carousel" aria-label={`${alt}, card ${at + 1} of ${last + 1}`} className="absolute inset-0">
      <div ref={row} tabIndex={-1} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))} className="scrollbar-none flex size-full snap-x snap-mandatory overflow-x-auto">
        {media.frames.map((f, i) => (
          <div key={f.id} className="relative size-full shrink-0 snap-center">
            <img src={f.url} alt={i === 0 ? alt : ""} className="size-full object-cover" />
            {marked.includes(i) && news?.mark}
          </div>
        ))}
      </div>
      {at > 0 && <button type="button" onClick={() => go(at - 1)} aria-label="Previous card" className={cn(knob, "absolute left-2 top-1/2 size-8 -translate-y-1/2")}><CaretLeftIcon weight="bold" className="size-3.5" /></button>}
      {at < last && <button type="button" onClick={() => go(at + 1)} aria-label="Next card" className={cn(knob, "absolute right-2 top-1/2 size-8 -translate-y-1/2")}><CaretRightIcon weight="bold" className="size-3.5" /></button>}
      <span aria-hidden className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-xs font-[600] tabular text-white">{at + 1}/{last + 1}</span>
    </div>
  );
}
