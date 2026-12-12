import { dateInZone, eachDay, hourInZone, type DateRange, type Goal } from "@marketone/core";
import type { ResultsMetric, ResultsState } from "@/lib/results-params.ts";
import type { MetricRow } from "./data.ts";
import { numbersOf } from "./numbers.ts";
import type { HourSum } from "./rpc.ts";
import type { TrendPoint, TrendView } from "./types.ts";
import { groupBy } from "./util.ts";

/** People cannot be counted per day across ads, so a line of them would be wrong. */
const NO_LINE: ResultsMetric[] = ["reach", "frequency"];
const DAILY: ResultsMetric[] = ["results", "cost_per_result", "spend", "impressions", "link_clicks", "ctr", "cpc", "cpm", "conversion_rate", "conversion_value", "roas", "hook_rate", "completion_rate", "engagement", "clicks", "video_starts", "video_views_short", "video_views_long", "video_p25", "video_p50", "video_p75", "video_p100", "watch_seconds"];
const HOURLY: ResultsMetric[] = ["results", "cost_per_result", "spend", "impressions", "link_clicks", "ctr", "cpc", "cpm", "conversion_rate"];
/** Hours are only kept readable for a couple of days. */
export const HOURLY_DAYS = 2;

export function grainFor(state: Pick<ResultsState, "grain">, range: DateRange): "day" | "hour" {
  if (range.days > HOURLY_DAYS) return "day";
  return state.grain ?? range.granularity;
}

export function trendView(i: {
  state: ResultsState; range: DateRange; previous: DateRange | null; goal: Goal; now: Date; timeZone: string; days: MetricRow[]; previousDays: MetricRow[]; hours: HourSum[]; previousHours: HourSum[];
}): TrendView {
  const grain = grainFor(i.state, i.range), awareness = i.goal === "awareness";
  // An awareness result is a person, and people cannot be added up by day
  const metrics = (grain === "hour" ? HOURLY : DAILY).filter((m) => !NO_LINE.includes(m) && !(awareness && ["results", "cost_per_result", "conversion_rate", "conversion_value", "roas"].includes(m)));
  const metric = metrics.includes(i.state.metric) ? i.state.metric : metrics[0] === "results" ? "results" : "impressions";
  const today = dateInZone(i.now, i.timeZone), open = i.days.filter((d) => !d.isFinal && d.date && d.date >= i.range.since && d.date <= i.range.until).map((d) => d.date!).sort()[0] ?? null;

  if (grain === "day") {
    const byDay = groupBy(i.days, (d) => d.date), before = groupBy(i.previousDays, (d) => d.date), earlier = i.previous ? eachDay(i.previous.since, i.previous.until) : [];
    const of = (rows: MetricRow[] | undefined) => numbersOf(rows?.map((r) => r.values) ?? [{ spend: 0, impressions: 0, link_clicks: 0, results: 0 }], { goal: i.goal });
    const points = eachDay(i.range.since, i.range.until).filter((d) => d <= today).map((date, n): TrendPoint => ({
      date, hour: null, numbers: of(byDay.get(date)), previous: i.previous && earlier[n] ? of(before.get(earlier[n]!)) : null, isFinal: byDay.get(date)?.every((r) => r.isFinal) ?? date < today,
    }));
    return { grain, canHour: i.range.days <= HOURLY_DAYS, metric, metrics, points, firstOpenDay: open };
  }
  const key = (date: string, hour: number) => `${date}|${hour}`;
  const byHour = groupBy(i.hours, (h) => key(h.date, h.hour)), before = groupBy(i.previousHours, (h) => key(h.date, h.hour)), earlier = i.previous ? eachDay(i.previous.since, i.previous.until) : [];
  const of = (rows: HourSum[] | undefined) => numbersOf(rows?.map((r) => ({ spend: Number(r.spend), impressions: Number(r.impressions), link_clicks: Number(r.link_clicks), results: Number(r.results) })) ?? [{ spend: 0, impressions: 0, link_clicks: 0, results: 0 }], { goal: i.goal });
  const points = eachDay(i.range.since, i.range.until).flatMap((date, n) => Array.from({ length: 24 }, (_, hour) => ({ date, hour, n }))).filter((p) => p.date < today || (p.date === today && p.hour <= hourInZone(i.now, i.timeZone)))
    .map((p): TrendPoint => ({ date: p.date, hour: p.hour, numbers: of(byHour.get(key(p.date, p.hour))), previous: i.previous && earlier[p.n] ? of(before.get(key(earlier[p.n]!, p.hour))) : null, isFinal: i.days.filter((d) => d.date === p.date).every((d) => d.isFinal) && p.date < today }));
  return { grain, canHour: true, metric, metrics, points, firstOpenDay: open };
}
