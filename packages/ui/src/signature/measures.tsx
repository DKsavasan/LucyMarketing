import type { Platform } from "@marketone/core";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { keepWhole } from "../lib/text.tsx";
import { clamp, number, percent } from "../lib/format.ts";
import { ToneShape, type Tone } from "../components/status.tsx";
import { PlatformMark } from "../components/platform.tsx";

/* ---------- Verdict ---------- */

export interface MeasureProps {
  label: ReactNode;
  value: number;
  /** The line to beat or the amount to use. */
  target: number;
  format: (value: number) => string;
  targetLabel: string;
  /** "under" when less is better (cost), "toward" when the target is where it should end up (budget). */
  kind?: "under" | "toward";
  /** Where the value should be by now, for pacing: the same unit as value. */
  expected?: number;
  tone?: Tone;
}

/** One value on a line against one target. */
export function Measure({ label, value, target, format, targetLabel, kind = "under", expected, tone }: MeasureProps) {
  const max = kind === "toward" ? Math.max(target, value) : Math.max(target * 1.5, value * 1.08);
  const at = (v: number) => `${clamp(v / max, 0, 1) * 100}%`;
  const mood = tone ?? (kind === "under" ? (value <= target ? "good" : value <= target * 1.25 ? "warn" : "bad") : "neutral");
  const fill = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", accent: "brand-fill", neutral: "bg-ink-3", learning: "bg-ink-3" }[mood];
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-ink-2">{label}</span>
        <span className="type-dense text-ink-2"><b className="text-base font-[650] text-ink">{format(value)}</b>{kind === "toward" && <> of {format(target)}</>}</span>
      </div>
      <div className="relative mt-2 h-5" role="img" aria-label={`${format(value)}, ${targetLabel} ${format(target)}`}>
        <span className="absolute inset-x-0 bottom-0 h-1.5 rounded-full bg-[color-mix(in_oklab,var(--ink)_11%,transparent)]" />
        <span className={cn("absolute bottom-0 left-0 h-1.5 rounded-full transition-[width] duration-420 ease-settle", fill)} style={{ width: at(value) }} />
        {kind === "under" && <span className="absolute bottom-0 h-4 w-[2px] -translate-x-1/2 rounded-full bg-ink" style={{ left: at(target) }} />}
        {kind === "toward" && expected !== undefined && <span className="absolute bottom-0 h-4 w-[2px] -translate-x-1/2 rounded-full bg-ink" style={{ left: at(expected) }} />}
      </div>
      <div className="type-dense relative mt-1 h-4 text-ink-2">
        {kind === "under" ? (
          <span className="absolute whitespace-nowrap" style={{ left: at(target), transform: "translateX(-50%)" }}>{targetLabel} {format(target)}</span>
        ) : expected !== undefined ? (
          <span className="absolute whitespace-nowrap" style={expected / max > 0.75 ? { right: `${100 - clamp(expected / max, 0, 1) * 100}%` } : { left: at(expected), transform: expected / max > 0.15 ? "translateX(-50%)" : undefined }}>{targetLabel}</span>
        ) : (
          <span>{targetLabel}</span>
        )}
      </div>
    </div>
  );
}

export interface VerdictProps {
  /** One sentence with the number in it: "You got 42 sign-ups at $6.10 each, under your $8 target." */
  children: ReactNode;
  tone: Extract<Tone, "good" | "warn" | "bad" | "learning">;
  /** The call in a word or two: "On track", "Costs too much", "Too early to tell". */
  word: string;
  /** Next to the word: dates, a Demo badge. */
  meta?: ReactNode;
  /** One line under the sentence. */
  note?: ReactNode;
  /** Up to three measures under the sentence. */
  measures?: MeasureProps[];
  as?: "h1" | "h2";
  className?: string;
}

/** The answer to "is it working", first thing on the page. */
export function Verdict({ children, tone, word, meta, note, measures, as: Heading = "h1", className }: VerdictProps) {
  return (
    <section className={className}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="type-subheading inline-flex items-center gap-2"><ToneShape tone={tone} className="size-3.5" />{word}</span>
        {meta}
      </div>
      <Heading className="type-verdict max-w-[24ch] sm:max-w-[27ch]">{keepWhole(children)}</Heading>
      {note && <p className="mt-3 max-w-reading text-ink-2">{note}</p>}
      {measures && measures.length > 0 && (
        <div className="mt-7 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:max-w-[820px]">
          {measures.map((m, i) => <Measure key={i} {...m} />)}
        </div>
      )}
    </section>
  );
}

/** Put after a number that isn't final yet. */
export function Unsettled({ title = "This number can still change" }: { title?: string }) {
  return <span role="img" aria-label={title} title={title} className="hatch ml-1 inline-block size-[9px] rounded-[2.5px] text-ink-3 shadow-[inset_0_0_0_1px_var(--ink-3)]" />;
}

/* ---------- Funnel ---------- */

export interface FunnelStep {
  /** "Saw an ad", "Clicked", "Opened the page", "Signed up". */
  label: string;
  value: number;
  /** The share of the step before that usually gets this far, 0 to 1. */
  typical?: number;
}
export interface FunnelProps {
  steps: FunnelStep[];
  /** Index of the weakest step. Worked out from `typical` when left out; null for none. */
  weakest?: number | null;
  /** What to do about the weakest step. */
  advice?: ReactNode;
  className?: string;
}

/**
 * Where people drop off. Counts fall by hundreds of times between steps, so bars of the counts would be unreadable;
 * each step shows how many carried on against how many usually do.
 */
export function Funnel({ steps, weakest, advice, className }: FunnelProps) {
  const rates = steps.map((s, i) => (i ? s.value / Math.max(1, steps[i - 1]!.value) : null));
  const ratios = steps.map((s, i) => (rates[i] !== null && s.typical ? rates[i]! / s.typical : null));
  const worst = ratios.reduce<number | null>((w, r, i) => (r !== null && r < 0.9 && (w === null || r < ratios[w]!) ? i : w), null);
  const weak = weakest === undefined ? worst : weakest;
  return (
    <div className={cn("@container", className)}>
      <ol className="grid gap-y-5 @2xl:grid-flow-col @2xl:auto-cols-fr @2xl:gap-x-8">
        {steps.map((s, i) => {
          const rate = rates[i] ?? null;
          const isWeak = weak === i;
          // The typical rate always sits two thirds along, so every step reads the same way.
          const fill = ratios[i] != null ? clamp((ratios[i]! * 2) / 3, 0.02, 1) : 1;
          return (
            <li key={s.label} className="flex min-w-0 flex-col">
              <div className="flex items-baseline justify-between gap-3 @2xl:block">
                <span className={cn("flex items-center gap-1.5", isWeak ? "font-[600]" : "text-ink-2")}>
                  {isWeak && <ToneShape tone="warn" />}
                  {s.label}
                </span>
                <span className="type-figure block text-[26px] @2xl:mt-1.5 @2xl:text-[34px]">{number(s.value, { compact: true })}</span>
              </div>
              <div className="relative mt-3 h-2" aria-hidden>
                <span className="absolute inset-0 rounded-[3px] bg-[color-mix(in_oklab,var(--ink)_9%,transparent)]" />
                <span className={cn("absolute inset-y-0 left-0 rounded-[3px]", isWeak ? "bg-warn" : "brand-fill")} style={{ width: `${fill * 100}%` }} />
                {ratios[i] != null && <span className="absolute -inset-y-1 left-[66.667%] w-[2px] -translate-x-1/2 rounded-full bg-ink" />}
              </div>
              <p className="type-dense mt-2.5 text-ink-2">
                {rate === null ? "Everyone your ads reached" : <><b className="font-[640] text-ink">{percent(rate)}</b> carried on{s.typical ? <>, {percent(s.typical)} is usual</> : null}</>}
              </p>
            </li>
          );
        })}
      </ol>
      {advice && weak != null && <p className="mt-5 max-w-reading">{advice}</p>}
    </div>
  );
}

/* ---------- Split bars ---------- */

export interface SplitRow { key: string; label: ReactNode; platform?: Platform; value: number; /** Small print, such as "18 sign-ups". */ note?: ReactNode; /** The slice worth acting on. Only one should stand out. */ highlight?: boolean }
export interface SplitBarsProps {
  rows: SplitRow[];
  format: (value: number) => string;
  /** Drawn as a line through every bar. */
  average?: { value: number; label: string };
  label: string;
  className?: string;
}

/** One measure across slices: cities, ages, devices. */
export function SplitBars({ rows, format, average, label, className }: SplitBarsProps) {
  const max = Math.max(average?.value ?? 0, ...rows.map((r) => r.value)) || 1;
  const avg = average ? (average.value / max) * 100 : 0;
  return (
    <div className={className}>
      <ul aria-label={label} className="grid grid-cols-[minmax(84px,auto)_1fr_auto] items-center gap-x-4">
        {rows.map((r) => (
          <li key={r.key} className="col-span-3 grid grid-cols-subgrid items-center py-[7px]">
            <span className={cn("flex min-w-0 items-center gap-2", r.highlight ? "font-[620]" : "text-ink-2")}>
              {r.platform && <PlatformMark platform={r.platform} size={18} decorative />}
              <span className="truncate">{r.label}</span>
            </span>
            <span className="relative flex min-h-4 items-center self-stretch">
              <span className={cn("h-4 rounded-r-[4px]", r.highlight ? "brand-fill" : "bg-accent-line")} style={{ width: `${Math.max(0.5, (r.value / max) * 100)}%` }} />
              {average && <span aria-hidden className="absolute -inset-y-[7px] w-[1.5px] bg-ink-2" style={{ left: `${avg}%` }} />}
            </span>
            <span className="type-dense min-w-14 text-right text-[14px]">
              <b className={r.highlight ? "font-[660]" : "font-[540]"}>{format(r.value)}</b>
              {r.note && <span className="block text-xs text-ink-3">{r.note}</span>}
            </span>
          </li>
        ))}
        {average && (
          <li className="col-span-3 grid grid-cols-subgrid" aria-label={`${average.label} ${format(average.value)}`}>
            <span />
            <span className="relative h-5">
              <span className="type-dense absolute whitespace-nowrap text-ink-2" style={avg > 60 ? { right: `${100 - avg}%` } : { left: `${avg}%` }}>{average.label} {format(average.value)}</span>
            </span>
            <span />
          </li>
        )}
      </ul>
    </div>
  );
}
