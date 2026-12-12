import { METRIC_KEYS, type BreakdownRow, type Goal, type MetricKey, type MetricMapRow, type NormalisedRow } from "@marketone/core";
import type { AdConnector, RawReport } from "../types.ts";
import type { PlatformDefinition } from "./definition.ts";
import { readField, tidy, toNumber } from "./fields.ts";
import { addDays } from "./time.ts";

type Normalised = ReturnType<AdConnector["normalise"]>;
/** Counts are whole numbers in the database; these four are not. */
const FRACTIONAL: ReadonlySet<string> = new Set<MetricKey>(["spend", "conversion_value", "watch_seconds", "results"]);
const isMetric = (key: string): key is MetricKey => (METRIC_KEYS as readonly string[]).includes(key);
const version = (v: string): string => v.toLowerCase().replace(/^v/, "");

/** One row per target field: the rows for this API version, with a goal's own row winning over the one for every goal. */
export function rowsFor(map: MetricMapRow[], raw: Pick<RawReport, "platform" | "apiVersion">, goal: Goal): MetricMapRow[] {
  const own = map.filter((m) => m.platform === raw.platform && (m.goal === null || m.goal === goal));
  const current = own.filter((m) => version(m.apiVersion) === version(raw.apiVersion));
  if (own.length > 0 && current.length === 0) throw new Error(`metric_map has no rows for ${raw.platform} ${raw.apiVersion}`);
  const byTarget = new Map<string, MetricMapRow>();
  for (const row of current) if (row.goal !== null || !byTarget.has(row.targetField)) byTarget.set(row.targetField, row);
  return [...byTarget.values()];
}

/** Two platform buckets can be one to the person reading, such as Facebook stories and Instagram stories. Their counts add up; people reached does not. */
function joinSame(rows: BreakdownRow[]): BreakdownRow[] {
  const out = new Map<string, BreakdownRow>();
  for (const row of rows) {
    const key = [row.externalId, row.date, row.hour, row.value].join("|");
    const first = out.get(key);
    if (!first) { out.set(key, row); continue; }
    const metrics = { ...first.metrics };
    for (const [k, v] of Object.entries(row.metrics) as [MetricKey, number | null][]) metrics[k] = v === null ? metrics[k] ?? null : tidy((metrics[k] ?? 0) + v);
    if ("reach" in metrics) metrics.reach = null;
    out.set(key, { ...first, metrics, extras: {}, isFinal: first.isFinal && row.isFinal });
  }
  return [...out.values()];
}

/** Turns a platform's own report into the app's rows, using only metric_map to know which field means what. */
export function normalise(def: PlatformDefinition, source: "demo" | "live", correctionWindowDays: number, raw: RawReport, map: MetricMapRow[], goal: Goal): Normalised {
  const out: Normalised = { rows: [], breakdowns: [], reach: [] };
  const rows = rowsFor(map, raw, goal);
  const fetchedDay = raw.fetchedAt.slice(0, 10);
  for (const record of def.readReport(raw, goal)) {
    const metrics: NormalisedRow["metrics"] = {};
    const extras: NormalisedRow["extras"] = {};
    for (const { sourceField, targetField, divisor } of rows) {
      const value = readField(sourceField, record.fields, def.config.zeroWhenAbsent);
      if (targetField.startsWith("extras.")) {
        if (value !== null) extras[targetField.slice("extras.".length)] = typeof value === "number" ? tidy(value / divisor) : value;
      } else if (isMetric(targetField)) {
        const n = toNumber(value);
        metrics[targetField] = n === null ? null : FRACTIONAL.has(targetField) ? tidy(n / divisor) : Math.round(n / divisor);
      }
    }
    if (raw.granularity === "total" && !raw.breakdown) {
      // Reach over a range cannot be added up from days, so range pulls only ever give reach.
      if (typeof metrics.reach === "number") out.reach.push({ externalId: record.externalId, level: raw.level, reach: metrics.reach, impressions: metrics.impressions ?? 0 });
      continue;
    }
    const row: NormalisedRow = {
      platform: raw.platform, level: raw.level, externalId: record.externalId, date: record.date, hour: record.hour, currency: raw.currency, attribution: raw.attribution,
      metrics, extras, isFinal: record.isFinal ?? addDays(record.date, correctionWindowDays) < fetchedDay, source,
    };
    if (!raw.breakdown) out.rows.push(row);
    else if (record.breakdownValue !== null) out.breakdowns.push({ ...row, breakdown: raw.breakdown, value: record.breakdownValue } satisfies BreakdownRow);
  }
  return { ...out, breakdowns: joinSame(out.breakdowns) };
}
