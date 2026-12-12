import { aggregate, costPerThousandReached, ratios, RATIO_KEYS, type AdditiveValues, type Goal, type RangeReach } from "@marketone/core";
import type { CatalogEntry } from "./reference.ts";
import type { ExtraSum } from "./rpc.ts";
import type { Numbers } from "./types.ts";

const VIDEO = ["video_starts", "video_views_short", "video_views_long", "video_p25", "video_p50", "video_p75", "video_p100", "watch_seconds"] as const;
const tidy = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * Every number for one row. People reached are only known for one object on one platform, and an awareness result is a person, so both stay empty
 * wherever that count does not exist.
 */
export function numbersOf(values: AdditiveValues | readonly AdditiveValues[], o: { goal: Goal; reach?: RangeReach | null }): Numbers {
  const v = aggregate(Array.isArray(values) ? values : [values as AdditiveValues]), r = ratios(v, o.reach);
  const out: Numbers = { ...v, ...r, reach: o.reach?.reach ?? null };
  for (const key of Object.keys(out)) { const n = out[key]; if (typeof n === "number") out[key] = tidy(n); }
  if (!v.video_starts && !v.video_views_short) for (const key of VIDEO) out[key] = null;
  if (!v.conversion_value) { out.conversion_value = null; out.roas = null; }
  if (o.goal === "awareness") { out.results = o.reach?.reach ?? null; out.cost_per_result = costPerThousandReached(v.spend, o.reach); out.conversion_rate = null; }
  return out;
}
export const isRatio = (key: string): boolean => (RATIO_KEYS as readonly string[]).includes(key);

/** Counts add up over days. Rates, times and money per action are averaged, each day weighing as much as its views. */
export function extraValue(entry: Pick<CatalogEntry, "format">, row: ExtraSum): number | string | null {
  if (row.total === null) return row.latest;
  if (entry.format === "number") return tidy(Number(row.total));
  return Number(row.impressions) > 0 ? tidy(Number(row.weighted) / Number(row.impressions)) : null;
}
export function extrasOf(catalogue: CatalogEntry[], rows: ExtraSum[]): Numbers {
  const out: Numbers = {};
  for (const row of rows) { const entry = catalogue.find((c) => c.key === row.key && c.kind === "platform"); if (entry) out[entry.key] = extraValue(entry, row); }
  return out;
}
