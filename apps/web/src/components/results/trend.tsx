"use client";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { Button, Menu, Segmented, TrendChart, useDates, useIsMobile } from "@marketone/ui";
import type { ResultsMetric } from "@/lib/results-params.ts";
import type { ResultsView } from "@/server/results/types.ts";
import { useResults } from "./nav.tsx";
import { Section } from "./section.tsx";
import { metricLabel, metricText, numberOf, unitsOf } from "./words.ts";

const FIRST: ResultsMetric[] = ["results", "cost_per_result", "spend"];
const FIRST_AWARENESS: ResultsMetric[] = ["impressions", "cpm", "spend"];

/** One line at a time: what happened, day by day, with the days that can still change drawn differently. */
export function Trend({ view }: { view: Pick<ResultsView, "trend" | "catalogue" | "currency" | "goal" | "target" | "platforms" | "state" | "previousRange" | "range" | "now"> }) {
  const { state, set } = useResults(), phone = useIsMobile(), dates = useDates();
  const { trend } = view, units = unitsOf(view);
  const usual = (view.goal.key === "awareness" ? FIRST_AWARENESS : FIRST).filter((m) => trend.metrics.includes(m));
  const tabs = usual.includes(trend.metric) ? usual : [...usual, trend.metric], rest = trend.metrics.filter((m) => !tabs.includes(m));
  const column = view.catalogue.find((c) => c.key === trend.metric), format = (v: number) => metricText(v, column ?? { format: "number" }, view.currency);
  const label = metricLabel(view.catalogue, trend.metric), days = new Set(trend.points.map((p) => p.date)).size;
  const x = (p: (typeof trend.points)[number]) => (p.hour === null ? p.date : `${days > 1 ? `${dates.day(p.date)}, ` : ""}${String(p.hour).padStart(2, "0")}:00`);
  const money = column?.format === "money";
  const ratio = trend.metric !== "results" && column?.format !== "number" && trend.metric !== "spend" && trend.metric !== "conversion_value";
  // The line runs from the first day anything ran to the last, not over weeks of nothing on either side
  const ran = trend.points.map((p) => (numberOf(p.numbers, "spend") ?? 0) > 0 || (numberOf(p.previous, "spend") ?? 0) > 0), last = ran.lastIndexOf(true);
  const quiet = trend.grain === "day" && last >= 0 && ran.length - 1 - last > 2;
  const data = trend.points.slice(Math.max(0, ran.indexOf(true)), quiet ? last + 1 : undefined).map((p) => ({ x: x(p), canChange: !p.isFinal, values: { it: numberOf(p.numbers, trend.metric) }, ...(p.previous ? { previous: { it: numberOf(p.previous, trend.metric) } } : {}) }));
  // Nobody makes half a sale, and one character is too narrow for the axis
  const axis = (v: number) => (column?.format === "number" && !Number.isInteger(v) ? "" : money ? format(v).replace(/\.00$/, "") : format(v)).padStart(2, "\u2007");
  const known = data.filter((d) => d.values.it !== null).length;

  return (
    <Section
      id="trend" title={trend.grain === "hour" ? "Hour by hour" : "Day by day"}
      aside={
        <div className="scrollbar-none -mx-4 flex max-w-[100vw] items-center gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
          {trend.canHour && <Segmented size="sm" aria-label="Steps" value={trend.grain} onChange={(grain) => set({ grain })} options={[{ value: "hour", label: "Hours" }, { value: "day", label: "Days" }]} />}
          <Segmented size="sm" aria-label="What to draw" value={state.metric && tabs.includes(state.metric) ? state.metric : trend.metric} onChange={(metric) => set({ metric })} options={tabs.map((m) => ({ value: m, label: metricLabel(view.catalogue, m) }))} />
          {rest.length > 0 && <Menu align="end" items={rest.map((m) => ({ label: metricLabel(view.catalogue, m), onSelect: () => set({ metric: m }) }))} trigger={<Button size="sm" variant="ghost" className="shrink-0 text-ink-2" iconAfter={<CaretDownIcon aria-hidden weight="bold" className="size-3" />}>More</Button>} />}
        </div>
      }
    >
      {known < 2 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="max-w-reading text-ink-2">{known === 0 ? `No ${label.toLowerCase()} to draw for this time yet.` : `One ${trend.grain} so far. A line needs at least two.`}</p>
          {trend.grain === "day" && view.range.until >= view.now.slice(0, 10) && <Button size="sm" onClick={() => set({ range: "today", from: null, to: null, grain: "hour" })}>See today hour by hour</Button>}
        </div>
      ) : (
        <TrendChart
          data={data} series={[{ key: "it", label }]} label={`${label} by ${trend.grain}`} format={format} formatAxis={axis} granularity={trend.grain} height={phone ? 210 : 280}
          compare={view.state.compare} compareLabel={view.previousRange ? dates.range({ from: view.previousRange.since, to: view.previousRange.until }) : undefined}
          {...(trend.metric === "cost_per_result" && units.target !== null ? { target: { value: units.target, label: "Your target" } } : {})}
        />
      )}
      {ratio && column?.meaning && <p className="type-note max-w-reading text-ink-2">{column.meaning}</p>}
    </Section>
  );
}
