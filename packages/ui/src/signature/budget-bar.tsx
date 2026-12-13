"use client";
import type { Platform } from "@marketone/core";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { clamp, money, percent } from "../lib/format.ts";
import { PlatformMark, platformColor } from "../components/platform.tsx";

export interface BudgetSegment {
  id: string;
  label: string;
  /** Money, in the same currency and period as the others. */
  amount: number;
  platform?: Platform;
  icon?: ReactNode;
  /** The least this one can get, for example a platform's minimum. */
  min?: number;
  /** Stays as it is; its dividers don't move. */
  locked?: boolean;
  /** One line for the list under the bar. */
  note?: ReactNode;
}
export interface BudgetBarProps {
  segments: BudgetSegment[];
  /** Moves money between two neighbours. The total never changes. Leave out for a read-only bar. */
  onChange?: (segments: BudgetSegment[]) => void;
  /** Fires when a drag ends or a key is let go. */
  onCommit?: (segments: BudgetSegment[]) => void;
  currency: string;
  /** For example "a day". */
  per?: string;
  /** Money moves in steps of this much. */
  step?: number;
  /** Says what is being split: "Budget by platform". */
  label: string;
  /** "lg" is for the plan: a bar you can feel, with the amounts large inside it. */
  size?: "lg" | "md" | "sm";
  className?: string;
}

// Groups have no colour of their own, so they step through the brand's hue.
const GROUP_STEPS = [34, 22, 14, 8];

export function BudgetBar({ segments, onChange, onCommit, currency, per, step = 1, label, size = "md", className }: BudgetBarProps) {
  const bar = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; segments: BudgetSegment[] } | null>(null);
  const latest = useRef(segments);
  const [held, setHeld] = useState<number | null>(null);
  latest.current = segments;
  const total = segments.reduce((n, s) => n + s.amount, 0) || 1;
  const small = size === "sm", large = size === "lg";

  const shift = (base: BudgetSegment[], i: number, by: number): BudgetSegment[] => {
    const [a, b] = [base[i]!, base[i + 1]!];
    const moved = clamp(Math.round(by / step) * step, (a.min ?? 0) - a.amount, b.amount - (b.min ?? 0));
    return base.map((s, j) => (j === i ? { ...s, amount: s.amount + moved } : j === i + 1 ? { ...s, amount: s.amount - moved } : s));
  };
  const update = (next: BudgetSegment[]) => {
    latest.current = next;
    onChange?.(next);
  };
  const down = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    start.current = { x: e.clientX, segments };
    setHeld(i);
  };
  const move = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current || !bar.current) return;
    update(shift(start.current.segments, i, ((e.clientX - start.current.x) / bar.current.clientWidth) * total));
  };
  const up = () => {
    if (!start.current) return;
    start.current = null;
    setHeld(null);
    onCommit?.(latest.current);
  };
  const key = (i: number) => (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 10, PageDown: -10, Home: -1e9, End: 1e9 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const next = shift(segments, i, by * step * (e.shiftKey ? 10 : 1));
    update(next);
    onCommit?.(next);
  };

  return (
    <div role="group" aria-label={label} className={className}>
      <div ref={bar} className={cn("relative flex select-none", small ? "h-9" : large ? "h-[104px] md:h-[132px]" : "h-[60px]")}>
        {segments.map((s, i) => {
          const share = s.amount / total;
          const tint = s.platform ? `color-mix(in oklab, ${platformColor(s.platform)} ${large ? 30 : 17}%, var(--surface))` : `color-mix(in oklab, var(--mark) ${GROUP_STEPS[i % GROUP_STEPS.length]}%, var(--surface))`;
          const strip = s.platform ? platformColor(s.platform) : "var(--accent-ink)";
          const amount = money(large && s.amount >= 20 ? Math.round(s.amount) : s.amount, currency), long = amount.length > 4;
          const draggable = Boolean(onChange) && i < segments.length - 1 && !s.locked && !segments[i + 1]!.locked;
          return (
            <div key={s.id} className="relative min-w-0" style={{ width: `${share * 100}%` }}>
              <div className={cn("@container absolute inset-y-0 left-0 overflow-hidden", i < segments.length - 1 ? "right-[2px]" : "right-0", "rounded-[5px]", i === 0 && "rounded-l-control", i === segments.length - 1 && "rounded-r-control")} style={{ background: tint }}>
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-1" style={{ background: strip }} />
                <span className={cn("flex h-full flex-col justify-center pb-1", small ? "px-2.5" : "px-3.5", large && "justify-between pb-4 pt-3", i > 0 && onChange && (small ? "pl-3.5" : "pl-[18px]"))} aria-hidden>
                  <span className={cn("hidden items-center gap-1.5 text-sm font-[540] leading-tight @min-[64px]:flex", small && "@min-[64px]:hidden @min-[120px]:flex", large && s.platform && "@min-[44px]:flex")}>
                    {s.platform && <PlatformMark platform={s.platform} size={15} decorative />}
                    {s.icon}
                    <span className={cn("truncate", s.platform && "hidden @min-[92px]:block")}>{s.label}</span>
                  </span>
                  {!small && <span className={cn("type-figure mt-1 hidden text-[17px] tracking-[-0.02em] @min-[64px]:block", large && "mt-0 pb-0.5 text-xl tracking-[-0.03em]", large && (long ? "@min-[64px]:hidden @min-[104px]:block @min-[176px]:pb-0 @min-[176px]:text-3xl" : "@min-[120px]:pb-0 @min-[120px]:text-3xl"))}>{amount}</span>}
                </span>
              </div>
              {draggable && (
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={`Money between ${s.label} and ${segments[i + 1]!.label}`}
                  aria-valuemin={s.min ?? 0}
                  aria-valuemax={s.amount + segments[i + 1]!.amount - (segments[i + 1]!.min ?? 0)}
                  aria-valuenow={s.amount}
                  aria-valuetext={`${s.label} ${money(s.amount, currency)}, ${segments[i + 1]!.label} ${money(segments[i + 1]!.amount, currency)}`}
                  onPointerDown={down(i)}
                  onPointerMove={move(i)}
                  onPointerUp={up}
                  onPointerCancel={up}
                  onKeyDown={key(i)}
                  className="group absolute -right-[10px] top-1/2 z-10 flex h-[calc(100%+8px)] w-5 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center outline-none"
                >
                  <span className={cn("frame-grip flex items-center justify-center group-focus-visible:outline-2 group-focus-visible:outline-offset-3 group-focus-visible:outline-accent-ink", small ? "h-5 w-3" : large ? "h-[60px] w-[15px]" : "h-[26px] w-[15px]")}>
                    <span className="h-2.5 w-[1.5px] rounded-full bg-accent-ink opacity-50" />
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5">
        {segments.map((s, i) => (
          <li key={s.id} className={cn("flex items-baseline gap-2 text-sm", held !== null && held !== i && held + 1 !== i && "opacity-50")}>
            <span aria-hidden className="h-3 w-[7px] translate-y-[1px] rounded-[2px]" style={{ background: s.platform ? platformColor(s.platform) : `color-mix(in oklab, var(--accent-ink) ${[100, 66, 42, 26][i % 4]}%, var(--surface))` }} />
            <span className="text-ink-2">{s.label}</span>
            <span className="type-dense font-[620]">{money(s.amount, currency)}{per && ` ${per}`}</span>
            <span className="type-dense text-ink-3">{percent(s.amount / total, { digits: 0 })}</span>
            {s.note && <span className="text-ink-3">{s.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
