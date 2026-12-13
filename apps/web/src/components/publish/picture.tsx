"use client";
import { useState, type CSSProperties } from "react";
import { cn, FRAME_SHAPES, FrameWords } from "@marketone/ui";
import type { AdPicture } from "./pictures.ts";

/** Space between two ads that stand next to each other. */
export const GAP = 8;
export interface Standing { key: string; picture: AdPicture }

/** One ad in its true shape, as tall as `--H` allows. Grey until it is live. The place stays calm when a picture is missing. */
export function Picture({ picture: p, name, dim, play, bad, className }: { picture: AdPicture; /** The browser carries a named picture from one view to the next. */ name?: string; dim?: boolean; play?: boolean; bad?: boolean; className?: string }) {
  const [gone, setGone] = useState(false);
  const shape = FRAME_SHAPES[p.aspect], line = bad ? "shadow-[inset_0_0_0_2.5px_var(--bad)]" : "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)]";
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-media rounded-b-[3px] bg-accent-soft", className)} style={{ width: `calc(var(--H) * ${shape.w})`, height: `calc(var(--H) * ${shape.t})`, viewTransitionName: name } as CSSProperties}>
      <span className="absolute inset-0 transition-[filter,opacity] duration-[520ms]" style={dim ? { filter: "grayscale(1) contrast(.92)", opacity: 0.5 } : undefined}>
        {(gone || !p.still) && !p.film ? <FrameWords aspect={p.aspect}>{p.words || "Ad"}</FrameWords> : p.still && !gone && <img src={p.still} alt={p.words ? `Ad: ${p.words}` : "Ad"} onError={() => setGone(true)} className="size-full object-cover" />}
        {p.film && (play || !p.still) && <video src={p.film} aria-hidden muted loop playsInline autoPlay={play} preload="metadata" onError={(e) => { e.currentTarget.style.display = "none"; }} className="absolute inset-0 size-full object-cover" />}
      </span>
      <span aria-hidden className={cn("absolute inset-0 rounded-media rounded-b-[3px]", line)} />
    </span>
  );
}

const widest = (ads: readonly Standing[]) => Math.max(...ads.map((a) => FRAME_SHAPES[a.picture.aspect].w), 0);
/** How far apart ads stand inside `room`, as CSS. With too little room they overlap like cards in a hand, so no ad is ever left out. */
export function stepOf(ads: readonly Standing[], room: string): string {
  const w = `var(--H) * ${widest(ads)}`;
  return ads.length < 2 ? "0px" : `max(6px, min(${w} + ${GAP}px, (${room} - ${w}) / ${ads.length - 1}))`;
}

/** A platform's ads side by side on the line they stand on. */
export function Standings({ ads, play, nameOf, className }: { ads: readonly Standing[]; play?: boolean; nameOf?: (a: Standing) => string | undefined; className?: string }) {
  const step = stepOf(ads, "100cqw");
  return (
    <div className={cn("relative h-[var(--H)] [container-type:inline-size]", className)}>
      {ads.map((a, i) => (
        <span key={a.key} className="absolute bottom-0 left-0" style={{ transform: `translateX(calc(${i} * ${step}))` }}><Picture picture={a.picture} play={play} name={nameOf?.(a)} /></span>
      ))}
    </div>
  );
}
