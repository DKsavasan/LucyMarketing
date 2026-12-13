"use client";
import type { ReactNode } from "react";
import { cn, PlatformMark, Sparkline, ToneShape, Unsettled, useDates } from "@marketone/ui";
import type { Platform } from "@marketone/core";
import type { Numbers } from "@/server/results/types.ts";
import { ZoomLink } from "./nav.tsx";
import { scaleFor, segments } from "./scale.ts";
import { changeWords, countWords, LABEL_TONE, numberOf, roundMoney, type Units } from "./words.ts";

export interface Lane {
  id: string; name: string; href: string; platform?: Platform; thumbnail?: ReactNode;
  label: { label: string; why: string } | null; /** A state worth knowing, such as Paused. */ status?: string | null;
  numbers: Numbers; previous: Numbers | null; trend?: { date: string; value: number | null }[]; open?: number; canChange: boolean; billed?: string | null;
}

const COLUMNS = {
  trend: "@3xl:grid-cols-[minmax(150px,1.15fr)_minmax(220px,2.5fr)_minmax(84px,0.6fr)_minmax(84px,0.6fr)_104px]",
  plain: "@3xl:grid-cols-[minmax(150px,1.15fr)_minmax(220px,2.5fr)_minmax(84px,0.6fr)_minmax(84px,0.6fr)]",
};
const grid = (trend: boolean) => cn("@3xl:grid @3xl:items-center @3xl:gap-x-6", trend ? COLUMNS.trend : COLUMNS.plain);

/**
 * Who brings results for the least money. Every cost is drawn on one scale against one line, your target,
 * and whatever goes past the line is drawn differently, so the answer is visible before a number is read.
 */
export function Lanes({ lanes, units, label, showTrend }: { lanes: Lane[]; units: Units; label: string; showTrend: boolean }) {
  const cost = (l: Lane) => numberOf(l.numbers, units.costKey), spend = (l: Lane) => numberOf(l.numbers, "spend");
  const max = scaleFor(lanes.map((l) => cost(l) ?? spend(l)), units.target), at = units.target === null ? null : (units.target / max) * 100;
  const sorted = [...lanes].sort((a, b) => (cost(a) ?? Infinity) - (cost(b) ?? Infinity) || (spend(b) ?? 0) - (spend(a) ?? 0));
  const compare = lanes.some((l) => l.previous);
  return (
    <div role="table" aria-label={label} className="@container min-w-0">
      {at !== null && <p aria-hidden className="type-dense mb-2.5 flex items-center gap-2 text-ink-2 @3xl:hidden"><span className="h-4 w-[2px] bg-ink" />Your {roundMoney(units.target, units.currency)} target</p>}
      <div role="row" className={cn(grid(showTrend), "type-dense hidden h-8 text-ink-2 @3xl:grid")}>
        <span role="columnheader"><span className="sr-only">Name</span></span>
        <span role="columnheader" className="relative grid grid-cols-[92px_1fr] gap-x-4">
          <span className="text-right">{units.costLabel}</span>
          <span className="relative">{at !== null && <span className="absolute -translate-x-1/2 whitespace-nowrap font-[580] text-ink" style={{ left: `${at}%` }}>Your {roundMoney(units.target, units.currency)} target</span>}</span>
        </span>
        <span role="columnheader" className="text-right">{upper(units.goal.plural)}</span>
        <span role="columnheader" className="text-right">Spent</span>
        {showTrend && <span role="columnheader" className="text-right">Last 7 days</span>}
      </div>
      {sorted.map((l) => <Row key={l.id} lane={l} {...{ units, max, at, compare, showTrend }} />)}
    </div>
  );
}

function Row({ lane: l, units, max, at, compare, showTrend }: { lane: Lane; units: Units; max: number; at: number | null; compare: boolean; showTrend: boolean }) {
  const cost = numberOf(l.numbers, units.costKey), spend = numberOf(l.numbers, "spend"), results = numberOf(l.numbers, "results");
  const waiting = cost === null, unsure = l.label?.label === "Learning", value = cost ?? spend, best = l.label?.label === "Best" || l.label?.label === "Winner";
  const change = compare ? changeWords(cost, numberOf(l.previous, units.costKey)) : null;
  const dates = useDates(), word = l.label && l.label.label !== "Fine" ? l.label.label : null, status = l.status === word ? null : l.status;
  return (
    <div role="row" className={cn(grid(showTrend), "group relative border-t border-line py-3.5 hover:bg-[color-mix(in_oklab,var(--ink)_3%,transparent)] @3xl:min-h-[68px] @3xl:py-2.5")}>
      <div role="cell" className="flex min-w-0 items-center gap-3">
        {l.platform ? <PlatformMark platform={l.platform} size={28} decorative /> : l.thumbnail}
        <div className="min-w-0 flex-1">
          <ZoomLink href={l.href} title={l.label?.why} className="block truncate rounded-[4px] font-[600] after:absolute after:inset-0 group-hover:underline">{l.name}</ZoomLink>
          {(word || status) && (
            <p className="type-note flex items-center gap-1.5 text-ink-2">
              {word && <><ToneShape tone={LABEL_TONE[l.label!.label] ?? "neutral"} className="size-2.5" />{word}</>}
              {word && status && <span aria-hidden className="h-2.5 w-px bg-line-strong" />}
              {status}
            </p>
          )}
        </div>
        <Cost className="@3xl:hidden" {...{ cost, waiting, units, canChange: l.canChange }} />
      </div>
      <div role="cell" className="mt-3 @3xl:mt-0 @3xl:grid @3xl:grid-cols-[92px_1fr] @3xl:items-center @3xl:gap-x-4">
        <span className="hidden flex-col items-end @3xl:flex">
          <Cost {...{ cost, waiting, units, canChange: l.canChange }} />
          {change && <span className="type-dense text-ink-2">{change.text}</span>}
        </span>
        <CostBar value={value} max={max} target={units.target} at={at} waiting={waiting} unsure={unsure} best={best} />
      </div>
      <div role="cell" className="type-dense mt-2.5 text-ink-2 @3xl:mt-0 @3xl:text-right @3xl:text-[15px] @3xl:text-ink">
        <span className="@3xl:hidden">{waiting && !results ? `No ${units.goal.plural} yet` : countWords(results, units.goal)}{`, ${roundMoney(spend, units.currency)} spent`}{change && `, ${change.text.toLowerCase()} per ${units.goal.singular}`}</span>
        <span className="hidden @3xl:inline">{results === null ? "–" : Math.round(results).toLocaleString("en-US")}</span>
      </div>
      <div role="cell" className="type-dense hidden text-right text-[15px] @3xl:block" title={l.billed ?? undefined}>{roundMoney(spend, units.currency)}</div>
      {showTrend && <div role="cell" className="hidden justify-end @3xl:flex">
        {l.trend && <Sparkline values={l.trend.map((t) => t.value)} unsettled={l.open ?? 0} width={96} height={28} color={l.platform ? `var(--${l.platform})` : undefined} label={`${upper(units.goal.plural)} a day, ${dates.day(l.trend[0]?.date ?? "")} to ${dates.day(l.trend.at(-1)?.date ?? "")}`} />}
      </div>}
    </div>
  );
}

function Cost({ cost, waiting, units, canChange, className }: { cost: number | null; waiting: boolean; units: Units; canChange: boolean; className?: string }) {
  if (waiting) return <span className={cn("type-dense text-right text-ink-2", className)}>None yet</span>;
  return <span className={cn("type-figure whitespace-nowrap text-[19px]", className)}>{roundMoney(cost, units.currency)}{canChange && <Unsettled />}</span>;
}

const NO_RESULT = "hatch text-line-strong shadow-[inset_0_0_0_1px_var(--line-strong)]", UNSURE = "hatch bg-accent-soft text-accent-ink shadow-[inset_0_0_0_1px_var(--accent-line)]", TOO_MUCH = "hatch text-bad shadow-[inset_0_0_0_1px_var(--bad)]";
/** Hatched means nobody should judge it yet: money spent without a result, or too few results to go by. Only a sure thing is drawn in red. */
export const fillOf = ({ waiting, unsure, best }: { waiting: boolean; unsure: boolean; best: boolean }) => ({
  within: waiting ? NO_RESULT : unsure ? UNSURE : best ? "brand-fill" : "bg-accent-line",
  over: unsure ? (waiting ? NO_RESULT : UNSURE) : waiting ? TOO_MUCH : "bg-bad",
});

/** Up to the line in the brand's colour, past it in red. */
export function CostBar({ value, max, target, at, waiting, unsure, best }: { value: number | null; max: number; target: number | null; at: number | null; waiting: boolean; unsure: boolean; best: boolean }) {
  const s = segments(value, max, target), fill = fillOf({ waiting, unsure, best });
  return (
    <span aria-hidden className="relative block h-5 @3xl:h-7">
      <span className="absolute inset-y-0 left-0 right-0 my-auto h-px bg-line @3xl:hidden" />
      {s && (
        <>
          <span className={cn("absolute inset-y-1 left-0 transition-[width] duration-420 ease-settle @3xl:inset-y-1.5", s.over ? "" : "rounded-r-[4px]", fill.within)} style={{ width: `${s.within}%` }} />
          {s.over > 0 && <span className={cn("absolute inset-y-1 rounded-r-[4px] transition-[width,left] duration-420 ease-settle @3xl:inset-y-1.5", fill.over)} style={{ left: `calc(${s.within}% + 2px)`, width: `calc(${s.over}% - 2px)` }} />}
          {s.cut && <span className="absolute inset-y-0 right-[14px] w-[5px] -skew-x-12 bg-ground" />}
        </>
      )}
      {at !== null && <span className="absolute -inset-y-1 w-[2px] -translate-x-1/2 bg-ink @3xl:-inset-y-3" style={{ left: `${at}%` }} />}
    </span>
  );
}
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
