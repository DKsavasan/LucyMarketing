import { z } from "zod";
import { EntityLevel, Goal, Platform } from "./platforms.ts";

/** Normalised metrics: one name per meaning, the same on every platform. Columns of metrics_daily. */
export const METRIC_KEYS = [
  "spend", "impressions", "reach", "clicks", "link_clicks", "results", "conversion_value",
  "video_starts", "video_views_short", "video_views_long", "video_p25", "video_p50", "video_p75", "video_p100",
  "watch_seconds", "engagement",
] as const;
export const MetricKey = z.enum(METRIC_KEYS);
export type MetricKey = z.infer<typeof MetricKey>;
export type MetricValues = Partial<Record<MetricKey, number | null>>;

/** Ratios are always computed by the app so they mean the same thing everywhere. */
export const RATIO_KEYS = ["ctr", "cpc", "cpm", "cost_per_result", "roas", "conversion_rate", "frequency", "hook_rate", "completion_rate"] as const;
export const RatioKey = z.enum(RATIO_KEYS);
export type RatioKey = z.infer<typeof RatioKey>;

export const MetricSource = z.enum(["demo", "live"]);

/** One normalised row: one platform object, one day (in the ad account's time zone), one attribution setting. */
export const NormalisedRow = z.object({
  platform: Platform, level: EntityLevel, externalId: z.string(), date: z.string(), hour: z.number().int().min(0).max(23).nullish(),
  currency: z.string(), attribution: z.string(), metrics: z.partialRecord(MetricKey, z.number().nullable()),
  extras: z.record(z.string(), z.union([z.number(), z.string(), z.null()])), isFinal: z.boolean(), source: MetricSource,
});
export type NormalisedRow = z.infer<typeof NormalisedRow>;

export const BreakdownRow = NormalisedRow.extend({ breakdown: z.string(), value: z.string() });
export type BreakdownRow = z.infer<typeof BreakdownRow>;

/** metric_map row: field names are data, so a renamed field is a row change, not a code change. */
export const MetricMapRow = z.object({
  platform: Platform, apiVersion: z.string(), goal: Goal.nullable().describe("Only used when this goal applies; null for every goal"),
  sourceField: z.string().describe("Dot path; array lookups as actions[action_type=purchase].value"),
  targetField: z.string().describe("A MetricKey, or extras.<name>"), divisor: z.number().default(1), verified: z.boolean(),
});
export type MetricMapRow = z.infer<typeof MetricMapRow>;

export const ReportRequest = z.object({
  level: EntityLevel, externalIds: z.array(z.string()).optional(), since: z.string(), until: z.string(),
  granularity: z.enum(["day", "hour", "total"]), breakdown: z.string().nullish(), attribution: z.string().nullish(), goal: Goal,
});
export type ReportRequest = z.infer<typeof ReportRequest>;
