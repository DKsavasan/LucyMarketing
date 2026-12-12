"use client";
import { useEffect, useRef, useState } from "react";
import { cn, FRAME_SHAPES, ToneShape, Tooltip, Unsettled } from "@marketone/ui";
import type { AspectRatio } from "@marketone/core";
import type { TableRow } from "@/server/results/types.ts";
import { ZoomLink } from "./nav.tsx";
import { fillOf } from "./lanes.tsx";
import { scaleFor, segments } from "./scale.ts";
import { countWords, LABEL_TONE, numberOf, roundMoney, type Units } from "./words.ts";

/** Height of a 9:16 frame, and of the space its cost hangs in. */
const TALL = 158, DEEP = 84;

/**
 * The ads themselves, standing on one line in their true shapes, cheapest first. What each result costs hangs below its ad:
 * the longer it hangs the more it costs, and whatever falls past your target is drawn in red.
 */
export function AdBoard({ rows, units, label }: { rows: TableRow[]; units: Units; label: string }) {
  const cost = (r: TableRow) => numberOf(r.numbers, units.costKey), spend = (r: TableRow) => numberOf(r.numbers, "spend");
  const max = scaleFor(rows.map((r) => cost(r) ?? spend(r)), units.target), at = units.target === null ? null : (units.target / max) * DEEP;
  const first = rows[0] ? (cost(rows[0]) ?? spend(rows[0])) : null, free = units.target !== null && (first === null || first < units.target * 0.98);
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => { watch.disconnect(); el.removeEventListener("scroll", check); };
  }, [rows.length]);

  return (
    <div ref={box} tabIndex={more ? 0 : undefined} role="region" aria-label={label} className={cn("scrollbar-none -mx-1 overflow-x-auto px-1 pb-1", more && "[mask-image:linear-gradient(to_right,black_calc(100%-72px),transparent)]")}>
      <div className="relative w-max min-w-full">
        <div aria-hidden className="absolute inset-x-0 h-[2px] bg-ink" style={{ top: TALL }} />
        {at !== null && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10" style={{ top: TALL + 2 + at }}>
            <div className="border-t-2 border-dashed border-ink" />
            <span className={cn("type-dense absolute top-[5px] whitespace-nowrap font-[580]", free ? "left-0" : "right-0")}>Your {roundMoney(units.target, units.currency)} target</span>
          </div>
        )}
        <ol className="flex gap-x-5">
          {rows.map((r) => <Ad key={r.id} row={r} max={max} units={units} value={cost(r) ?? spend(r)} waiting={cost(r) === null} />)}
        </ol>
      </div>
    </div>
  );
}

function Ad({ row: r, max, units, value, waiting }: { row: TableRow; max: number; units: Units; value: number | null; waiting: boolean }) {
  const [aspect, setAspect] = useState<AspectRatio>(() => guess(r.format));
  const shape = FRAME_SHAPES[aspect], width = Math.round(TALL * shape.w);
  const s = segments(value, max, units.target), fill = fillOf({ waiting, unsure: r.label?.label === "Learning", best: r.label?.label === "Winner" });
  const tall = (share: number) => (share / 100) * DEEP;
  const facts = [`${countWords(numberOf(r.numbers, "results"), units.goal)} from ${roundMoney(numberOf(r.numbers, "spend"), units.currency)}.`, r.label?.why, r.reason].filter(Boolean).join(" ");
  return (
    <li className="shrink-0" style={{ width: Math.max(width, 104) }}>
      <Tooltip content={facts} side="top">
        <ZoomLink href={r.href} className="group block rounded-media outline-offset-4">
          <span className="flex items-end" style={{ height: TALL }}>
            <span className="relative block overflow-hidden rounded-media rounded-b-[3px] bg-sunken transition-[width,height] duration-420 ease-settle" style={{ width, height: TALL * shape.t }}>
              <Picture row={r} onShape={setAspect} />
              <span aria-hidden className="absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_12%,transparent)] group-hover:shadow-[inset_0_0_0_2.5px_var(--accent-ink)]" />
            </span>
          </span>
          <span aria-hidden className="relative mt-[2px] block" style={{ height: DEEP, width }}>
            {s && (
              <>
                <span className={cn("absolute inset-x-0 top-0", !s.over && "rounded-b-[5px]", fill.within)} style={{ height: tall(s.within) }} />
                {s.over > 0 && <span className={cn("absolute inset-x-0", s.cut ? "" : "rounded-b-[5px]", fill.over)} style={{ top: tall(s.within) + 1, height: tall(s.over) - 1 }} />}
                {s.cut && <span className="absolute inset-x-[-4px] bottom-[11px] h-[5px] -skew-y-3 bg-ground" />}
              </>
            )}
          </span>
          <span className="mt-3.5 block">
            <span className={cn("block whitespace-nowrap", waiting ? "type-dense leading-[22px] text-ink-2" : "type-figure text-[19px] leading-[22px]")}>
              {waiting ? `No ${units.goal.plural} yet` : roundMoney(value, units.currency)}{!waiting && !r.isFinal && <Unsettled />}
            </span>
            <span className="type-note mt-1 line-clamp-2 min-h-[2lh] text-ink-2 group-hover:underline">{r.name}</span>
            {(r.label || r.status === "paused") && (
              <span className="mt-1.5 flex items-center gap-1.5 text-sm font-[560]">
                {r.label ? <><ToneShape tone={LABEL_TONE[r.label.label] ?? "neutral"} className="size-2.5" />{r.label.label}</> : r.statusWord}
              </span>
            )}
          </span>
        </ZoomLink>
      </Tooltip>
    </li>
  );
}

/** The ad as it was made. Once the picture is here the frame settles into its real shape. */
function Picture({ row, onShape }: { row: Pick<TableRow, "thumbnail" | "name">; onShape: (a: AspectRatio) => void }) {
  const img = useRef<HTMLImageElement>(null);
  const read = () => { const el = img.current; if (el?.complete && el.naturalWidth) onShape(nearest(el.naturalWidth / el.naturalHeight)); };
  useEffect(read, [row.thumbnail]);
  if (!row.thumbnail) return <span className="type-dense flex size-full items-center bg-accent-soft p-2.5 font-[600] leading-tight text-accent-ink"><span className="line-clamp-5">{row.name}</span></span>;
  return <img ref={img} src={row.thumbnail} alt="" onLoad={read} className="size-full object-cover" />;
}

/** A small one for lists. */
export function Thumb({ row, size = 44 }: { row: Pick<TableRow, "thumbnail" | "name" | "format">; size?: number }) {
  return (
    <span aria-hidden className="relative block shrink-0 overflow-hidden rounded-[6px] bg-sunken shadow-[inset_0_0_0_1px_var(--line)]" style={{ width: size * 0.8, height: size }}>
      {row.thumbnail ? <img src={row.thumbnail} alt="" className="size-full object-cover" /> : <span className="block size-full bg-accent-soft" />}
    </span>
  );
}

const guess = (format: string | null): AspectRatio => (format === "video" ? "9:16" : format === "text" ? "1.91:1" : "4:5");
const RATIOS: [AspectRatio, number][] = [["9:16", 9 / 16], ["4:5", 0.8], ["1:1", 1], ["16:9", 16 / 9], ["1.91:1", 1.91]];
const nearest = (ratio: number): AspectRatio => [...RATIOS].sort((a, b) => Math.abs(Math.log(a[1] / ratio)) - Math.abs(Math.log(b[1] / ratio)))[0]![0];
