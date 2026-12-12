import { formatMoney, sliceLabel, standoutSlices, type Goal, type InsightParams, type InsightSlice, type Platform } from "@marketone/core";
import { numbersOf } from "./numbers.ts";
import type { SliceView } from "./types.ts";
import { groupBy, sum } from "./util.ts";

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const weekday = (date: string) => WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;
export const WEEKDAY = "day_of_week";
/** Days of the week as slices. Needs two of each day, or one good Saturday would look like a pattern. */
export function weekdaySlices(days: { date: string | null; values: InsightSlice["values"] }[], length: number): InsightSlice[] {
  return length < 14 ? [] : days.filter((d) => d.date).map((d) => ({ breakdown: WEEKDAY, value: weekday(d.date!), values: d.values }));
}

/**
 * Who is responding. A breakdown is listed only when one slice clearly differs from everyone else, unless `all` asks for every one
 * (one platform, or one ad).
 */
export function slicesView(i: {
  slices: InsightSlice[]; rule: InsightParams["surprise_audience"] | undefined; goal: Goal; currency: string; singular: string; all: boolean; breakdowns: { key: string; label: string; platform: Platform; delayHours: number }[];
}): SliceView[] {
  const out = [...groupBy(i.slices, (s) => s.breakdown)].flatMap(([breakdown, list]): (SliceView & { stake: number })[] => {
    const found = i.rule ? standoutSlices(list, i.rule, i.goal) : [];
    const best = found[0];
    if (!best && !i.all) return [];
    const merged = [...groupBy(list, (s) => s.value)].map(([value, parts]) => ({ value, values: parts.map((p) => p.values) }));
    const spend = sum(list.map((s) => s.values.spend)), about = i.breakdowns.filter((b) => b.key === breakdown), delay = Math.max(0, ...about.map((b) => b.delayHours));
    const rows = merged.map((m) => {
      const own = sum(m.values.map((v) => v.spend));
      return { value: m.value, label: sliceLabel(breakdown, m.value), numbers: numbersOf(m.values, { goal: i.goal }), share: spend > 0 ? own / spend : 0, standsOut: found.find((f) => f.value === m.value)?.direction ?? null };
    });
    // Days stay in week order; the rest go by money
    rows.sort((a, b) => (breakdown === WEEKDAY ? WEEKDAYS.indexOf(a.value) - WEEKDAYS.indexOf(b.value) : b.share - a.share));
    const money = (v: number) => formatMoney(v, i.currency), unit = i.goal === "awareness" ? "1,000 views cost" : `one ${i.singular} costs`;
    return [{
      breakdown, label: breakdown === WEEKDAY ? "Day of the week" : (about[0]?.label ?? sliceLabel("", breakdown)), platforms: [...new Set(about.map((b) => b.platform))], note: delay > 0 ? `These numbers can arrive up to ${delay} hours late.` : null, rows,
      finding: best ? `${best.label}: ${unit} ${money(best.cost)}, against ${money(best.restCost)} for everyone else.` : null, stake: best ? Math.abs(best.restCost - best.cost) * best.results : -1,
    }];
  });
  return out.sort((a, b) => b.stake - a.stake).map(({ stake: _, ...s }) => s);
}
