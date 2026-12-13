"use client";
import type { Platform } from "@marketone/core";
import { useId, useMemo, useState, type ReactNode } from "react";
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, usePlotArea, useXAxisScale, useYAxisScale, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { cn } from "../lib/cn.ts";
import { useDates } from "../lib/use-dates.tsx";
import { number } from "../lib/format.ts";
import { platformColor } from "../components/platform.tsx";

export interface TrendPoint {
  /** YYYY-MM-DD, or an hour such as "14:00" with granularity="hour". */
  x: string;
  /** Series key to value. Null leaves a gap. */
  values: Record<string, number | null | undefined>;
  /** The same series one period earlier. */
  previous?: Record<string, number | null | undefined>;
  /** True while the platforms can still correct this day. */
  canChange?: boolean;
}
export interface TrendSeries { key: string; label: string; platform?: Platform; /** Any CSS colour. Platforms bring their own; one series alone takes the accent. */ color?: string }

export interface TrendChartProps {
  data: TrendPoint[];
  series: TrendSeries[];
  /** Says what is plotted, for screen readers and the data table. */
  label: string;
  format?: (value: number) => string;
  /** Shorter format for the axis. */
  formatAxis?: (value: number) => string;
  granularity?: "day" | "hour";
  /** A line to stay above or under, with its name and number. */
  target?: { value: number; label: string };
  /** Draws `previous` as a quiet dashed line. Only with one series. */
  compare?: boolean;
  /** Words for the compare line. */
  compareLabel?: string;
  height?: number;
  loading?: boolean;
  className?: string;
}

interface Row { at: string; [key: `v:${string}`]: number | null }
/** Where a series lives in a row. Prefixed, because a platform can be called "x". */
const cell = (key: string, part: "" | "open" | "previous" = "") => `v:${key}:${part}` as const;

const tick = { fontSize: 12, fontStretch: "85%", fontWeight: 480, fill: "var(--ink-3)", fontVariantNumeric: "tabular-nums" } as const;

export function TrendChart({ data, series, label, format = (v) => number(v), formatAxis, granularity = "day", target, compare = false, compareLabel = "Period before", height = 260, loading, className }: TrendChartProps) {
  const [solo, setSolo] = useState<string | null>(null);
  const id = useId();
  const one = series.length === 1;
  const showCompare = compare && one && data.some((p) => Object.keys(p.previous ?? {}).length > 0);
  const colorOf = (s: TrendSeries) => s.color ?? (s.platform ? platformColor(s.platform) : "var(--accent-ink)");
  const firstOpen = data.findIndex((p) => p.canChange);

  // Days that can still change are their own dashed line, joined to the last settled point.
  const rows = useMemo<Row[]>(
    () =>
      data.map((p, i) => {
        const row: Row = { at: p.x };
        for (const s of series) {
          const v = p.values[s.key] ?? null;
          row[cell(s.key)] = firstOpen === -1 || i < firstOpen ? v : null;
          row[cell(s.key, "open")] = firstOpen !== -1 && i >= firstOpen - 1 ? v : null;
          if (showCompare) row[cell(s.key, "previous")] = p.previous?.[s.key] ?? null;
        }
        return row;
      }),
    [data, series, firstOpen, showCompare],
  );

  const ticks = useMemo(() => {
    const values = data.flatMap((p) => series.flatMap((s) => [p.values[s.key], showCompare ? p.previous?.[s.key] : null]));
    return niceTicks(Math.max(target?.value ?? 0, ...values.map((v) => v ?? 0)));
  }, [data, series, showCompare, target?.value]);

  const dates = useDates(), tickText = (x: string) => (granularity === "hour" ? x : dates.day(x));
  const dim = (key: string) => (solo !== null && solo !== key ? 0.18 : 1);
  const line = { type: "monotone" as const, dot: false, isAnimationActive: false, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, connectNulls: false };

  return (
    <figure className={cn("m-0 min-w-0", className)}>
      {(!one || showCompare || firstOpen !== -1) && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-2">
          {!one &&
            series.map((s) => (
              <button key={s.key} type="button" aria-pressed={solo === s.key} onClick={() => setSolo(solo === s.key ? null : s.key)} title={solo === s.key ? "Show all" : `Show only ${s.label}`} className={cn("flex items-center gap-1.5 rounded-[4px] py-0.5 transition-opacity hover:text-ink", solo !== null && solo !== s.key && "opacity-50")}>
                <span aria-hidden className="h-3 w-[7px] rounded-[2px]" style={{ background: colorOf(s) }} />
                {s.label}
              </button>
            ))}
          {showCompare && (
            <span className="flex items-center gap-1.5">
              <svg aria-hidden width="16" height="4"><path d="M1 2h14" stroke="var(--ink-3)" strokeWidth="2" strokeDasharray="4 3" strokeLinecap="round" /></svg>
              {compareLabel}
            </span>
          )}
          {firstOpen !== -1 && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="hatch h-3 w-4 rounded-[3px] text-line-strong" />
              Can still change
            </span>
          )}
        </div>
      )}
      <div className={cn("transition-opacity", loading && "opacity-50")} style={{ height }} role="group" aria-label={`${label}. Use the arrow keys to read each point.`}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height }}>
          <ComposedChart data={rows} margin={{ top: 14, right: one ? 62 : 92, bottom: 0, left: 0 }} accessibilityLayer>
            <defs>
              <pattern id={`${id}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <path d="M0 0v6" stroke="var(--line-strong)" strokeWidth="1.5" />
              </pattern>
            </defs>
            <XAxis dataKey="at" tickFormatter={tickText} tick={tick} tickLine={false} axisLine={{ stroke: "var(--ink-3)", strokeWidth: 1 }} tickMargin={9} height={28} minTickGap={34} interval="preserveStartEnd" padding={{ left: 8, right: 4 }} />
            <YAxis width={Math.max(...ticks.map((v) => (formatAxis ?? format)(v).length)) * 6.6 + 10} tick={tick} tickLine={false} axisLine={false} tickMargin={6} ticks={ticks} interval={0} tickFormatter={formatAxis ?? format} domain={[0, ticks.at(-1)!]} />
            <Grid ticks={ticks} />
            {firstOpen !== -1 && <OpenDays from={rows[firstOpen]!.at} step={rows.length > 1 ? [rows[0]!.at, rows[1]!.at] : undefined} pattern={`url(#${id}-hatch)`} />}
            {target && <ReferenceLine y={target.value} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="6 4" />}
            {target && <TargetLabel value={target.value} text={`${target.label} ${format(target.value)}`} />}
            {showCompare && <Line {...line} dataKey={cell(series[0]!.key, "previous")} stroke="var(--ink-3)" strokeDasharray="4 4" strokeWidth={1.5} activeDot={false} />}
            {one && <Area type="monotone" dataKey={(r: Row) => r[cell(series[0]!.key)] ?? r[cell(series[0]!.key, "open")]} stroke="none" fill={colorOf(series[0]!)} fillOpacity={0.09} isAnimationActive={false} activeDot={false} />}
            {series.map((s) => (
              <Line key={s.key} {...line} dataKey={cell(s.key)} stroke={colorOf(s)} strokeOpacity={dim(s.key)} activeDot={{ r: 4.5, fill: colorOf(s), stroke: "var(--ground)", strokeWidth: 2 }} />
            ))}
            {series.map((s) => (
              <Line key={`${s.key}:open`} {...line} dataKey={cell(s.key, "open")} stroke={colorOf(s)} strokeOpacity={dim(s.key)} strokeDasharray="1 5" strokeWidth={2.25} activeDot={{ r: 4.5, fill: colorOf(s), stroke: "var(--ground)", strokeWidth: 2 }} />
            ))}
            <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--ink-3)", strokeWidth: 1 }} offset={14} content={(p) => <Readout {...p} data={data} series={series} colorOf={colorOf} format={format} title={tickText} compare={showCompare ? compareLabel : undefined} />} />
            <EndLabels data={data} series={series} colorOf={colorOf} named={!one} format={format} dim={dim} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only"><table>
        <caption>{label}</caption>
        <thead><tr><th scope="col">{granularity === "hour" ? "Hour" : "Day"}</th>{series.map((s) => <th key={s.key} scope="col">{s.label}</th>)}</tr></thead>
        <tbody>
          {data.map((p) => (
            <tr key={p.x}><th scope="row">{tickText(p.x)}{p.canChange ? ", can still change" : ""}</th>{series.map((s) => <td key={s.key}>{p.values[s.key] == null ? "No data" : format(p.values[s.key]!)}</td>)}</tr>
          ))}
        </tbody>
      </table></div>
    </figure>
  );
}

/** Zero and three or four round numbers, the last at or above the highest value. */
export function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / 3.4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const count = Math.ceil(max / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** Hairlines at the axis values, under everything. */
function Grid({ ticks }: { ticks: number[] }) {
  const area = usePlotArea();
  const y = useYAxisScale();
  if (!area || !y) return null;
  return (
    <g>
      {ticks.slice(1).map((t) => <path key={t} d={`M${area.x} ${Math.round(y(t) ?? 0) + 0.5}h${area.width}`} stroke="var(--line)" />)}
    </g>
  );
}

function OpenDays({ from, step, pattern }: { from: string; step?: [string, string]; pattern: string }) {
  const area = usePlotArea();
  const x = useXAxisScale();
  if (!area || !x) return null;
  const half = step ? ((x(step[1]) ?? 0) - (x(step[0]) ?? 0)) / 2 : 0;
  const left = Math.max(area.x, (x(from) ?? area.x) - half);
  return <rect x={left} y={area.y} width={Math.max(0, area.x + area.width - left)} height={area.height} fill={pattern} opacity={0.6} />;
}

function TargetLabel({ value, text }: { value: number; text: string }) {
  const area = usePlotArea();
  const y = useYAxisScale();
  if (!area || !y) return null;
  return <text x={area.x + 8} y={(y(value) ?? 0) - 6} style={{ ...tick, fill: "var(--ink-2)", fontWeight: 580, paintOrder: "stroke", stroke: "var(--ground)", strokeWidth: 4, strokeLinejoin: "round" }}>{text}</text>;
}

/** Names at the line ends. Labels that would touch are moved apart and tied back with a thin line. */
function EndLabels({ data, series, colorOf, named, format, dim }: { data: TrendPoint[]; series: TrendSeries[]; colorOf: (s: TrendSeries) => string; named: boolean; format: (v: number) => string; dim: (key: string) => number }) {
  const area = usePlotArea();
  const x = useXAxisScale();
  const y = useYAxisScale();
  if (!area || !x || !y) return null;
  const ends = series
    .flatMap((s) => {
      const point = data.findLast((p) => p.values[s.key] != null);
      return point ? [{ s, value: point.values[s.key]!, px: x(point.x) ?? 0, py: y(point.values[s.key]!) ?? 0, ly: 0 }] : [];
    })
    .sort((a, b) => a.py - b.py);
  const gap = 17;
  ends.forEach((e, i) => { e.ly = Math.max(e.py, i ? ends[i - 1]!.ly + gap : area.y + 4); });
  const spill = ends.length ? ends.at(-1)!.ly - (area.y + area.height - 4) : 0;
  if (spill > 0) for (let i = ends.length - 1, limit = area.y + area.height - 4; i >= 0; i--, limit -= gap) ends[i]!.ly = Math.min(ends[i]!.ly, limit);
  return (
    <g>
      {ends.map(({ s, value, px, py, ly }) => (
        <g key={s.key} opacity={dim(s.key)}>
          <circle cx={px} cy={py} r="4" fill={colorOf(s)} stroke="var(--ground)" strokeWidth="2" />
          {named ? (
            <>
              {Math.abs(ly - py) > 3 && <path d={`M${px + 6} ${py}L${px + 13} ${ly}`} stroke="var(--line-strong)" fill="none" />}
              <text x={px + 16} y={ly + 4} style={{ ...tick, fontSize: 13, fill: "var(--ink)", fontWeight: 580 }}>{s.label}</text>
            </>
          ) : (
            <text x={px + 11} y={py + 5} style={{ ...tick, fontSize: 15, fill: "var(--ink)", fontWeight: 650 }}>{format(value)}</text>
          )}
        </g>
      ))}
    </g>
  );
}

function Readout({ active, label, data, series, colorOf, format, title, compare }: TooltipContentProps & { data: TrendPoint[]; series: TrendSeries[]; colorOf: (s: TrendSeries) => string; format: (v: number) => string; title: (x: string) => string; compare?: string }): ReactNode {
  const point = active ? data.find((p) => p.x === label) : undefined;
  if (!point) return null;
  const rows = series.filter((s) => point.values[s.key] != null).sort((a, b) => (point.values[b.key] ?? 0) - (point.values[a.key] ?? 0));
  return (
    <div className="min-w-36 rounded-control bg-raised px-3 py-2.5 shadow-lift">
      <p className="type-note text-ink-2">{title(point.x)}</p>
      <ul className="mt-1 flex flex-col gap-1">
        {rows.map((s) => (
          <li key={s.key} className="type-dense flex items-center gap-2">
            <span aria-hidden className="h-[3px] w-3 rounded-full" style={{ background: colorOf(s) }} />
            <b className="text-[14px] font-[650] text-ink">{format(point.values[s.key]!)}</b>
            <span className="text-ink-2">{s.label}</span>
          </li>
        ))}
        {compare && point.previous?.[series[0]!.key] != null && (
          <li className="type-dense flex items-center gap-2">
            <span aria-hidden className="h-[2px] w-3 rounded-full bg-ink-3" />
            <b className="text-[14px] font-[560] text-ink">{format(point.previous[series[0]!.key]!)}</b>
            <span className="text-ink-2">{compare}</span>
          </li>
        )}
      </ul>
      {point.canChange && <p className="type-note mt-1.5 text-ink-2">This can still change</p>}
    </div>
  );
}
