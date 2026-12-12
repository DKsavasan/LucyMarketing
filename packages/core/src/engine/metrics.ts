import type { SuccessTarget } from "../domain/campaign.ts";
import type { MetricKey, RatioKey } from "../domain/metrics.ts";
import { METRIC_KEYS } from "../domain/metrics.ts";
import type { Goal } from "../domain/platforms.ts";
import { addDays, dateInZone, daysBetween, daysInclusive } from "./time.ts";

/**
 * Reach counts people, so two days or two platforms added together would count the same person twice.
 * Everything that adds rows up takes and returns these types, which have no reach. Reach only ever comes from a range pull (RangeReach).
 */
export type AdditiveKey = Exclude<MetricKey, "reach">;
export const ADDITIVE_KEYS = METRIC_KEYS.filter((k): k is AdditiveKey => k !== "reach");
export type AdditiveValues = Partial<Record<AdditiveKey, number | null>> & { reach?: never };
export type Totals = Record<AdditiveKey, number | null>;

/** One metric_reach row: people reached by one object over one exact period, with the impressions of that same period. */
export interface RangeReach { reach: number; impressions: number }

export type Ratios = Record<RatioKey, number | null>;
export interface Summary { totals: Totals; ratios: Ratios; reach: number | null }

/** Drops reach (and anything that is not a metric) from a row so it can be added up. */
export function additive(values: Partial<Record<MetricKey, number | null>>): AdditiveValues {
  const out: Partial<Record<AdditiveKey, number | null>> = {};
  for (const key of ADDITIVE_KEYS) if (values[key] !== undefined) out[key] = values[key];
  return out;
}

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
/** Null when either side is missing, the bottom is zero, or a platform's correction has pushed either side below zero. */
export function divide(top: number | null | undefined, bottom: number | null | undefined): number | null {
  return finite(top) && finite(bottom) && bottom > 0 && top >= 0 ? top / bottom : null;
}

/** Adds rows up. A metric no row reported stays null, which is different from zero. */
export function aggregate(rows: Iterable<AdditiveValues>): Totals {
  const out = Object.fromEntries(ADDITIVE_KEYS.map((k) => [k, null])) as Totals;
  for (const row of rows) for (const key of ADDITIVE_KEYS) { const v = row[key]; if (finite(v)) out[key] = (out[key] ?? 0) + v; }
  return out;
}

/**
 * Whether these numbers come from a video. Rollups store 0 for a still image's video numbers, and Snapchat counts every time an ad is shown as a
 * start, stills included. So only people who watched for a while count as proof: short or long views, or a quarter of the way through.
 */
export const hasVideo = (v: AdditiveValues): boolean => [v.video_views_short, v.video_views_long, v.video_p25, v.video_p50, v.video_p75, v.video_p100].some((n) => finite(n) && n > 0);

/** The app's own formulas, the same on every platform. Percentages are shares from 0 to 1. Frequency needs the reach of the same period. */
export function ratios(v: AdditiveValues, reach?: RangeReach | null): Ratios {
  const cpm = divide(v.spend, v.impressions);
  // Without a video there is no hook, which is different from a hook rate of zero
  const video = hasVideo(v);
  return {
    ctr: divide(v.link_clicks, v.impressions),
    cpc: divide(v.spend, v.link_clicks),
    cpm: cpm === null ? null : cpm * 1000,
    cost_per_result: divide(v.spend, v.results),
    roas: divide(v.conversion_value, v.spend),
    conversion_rate: divide(v.results, v.link_clicks),
    frequency: reach ? divide(reach.impressions, reach.reach) : null,
    hook_rate: video ? divide(v.video_views_short, v.impressions) : null,
    completion_rate: video ? divide(v.video_p100, v.video_starts) : null,
  };
}

export function summarise(rows: Iterable<AdditiveValues>, reach?: RangeReach | null): Summary {
  const totals = aggregate(rows);
  return { totals, ratios: ratios(totals, reach), reach: reach?.reach ?? null };
}
export const costPerThousandReached = (spend: number | null | undefined, reach: RangeReach | null | undefined): number | null => {
  const each = divide(spend, reach?.reach);
  return each === null ? null : each * 1000;
};

/** The number a goal is judged by, and the base metrics it needs. */
export function goalNumber(metric: SuccessTarget["metric"], v: AdditiveValues, reach?: RangeReach | null): number | null {
  if (metric === "cpm_reach") return costPerThousandReached(v.spend, reach);
  return ratios(v)[metric];
}
export const targetMetricFor = (goal: Goal): SuccessTarget["metric"] => (goal === "awareness" ? "cpm_reach" : "cost_per_result");

/* ---------- Formatting ---------- */

export interface FormatOptions { locale?: string; empty?: string }
const EMPTY = "No data";
const numberFormats = new Map<string, Intl.NumberFormat>();
function nf(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = locale + JSON.stringify(options);
  let f = numberFormats.get(key);
  if (!f) { f = new Intl.NumberFormat(locale, options); numberFormats.set(key, f); }
  return f;
}
/** Decimal places of a currency: 2 for USD, 0 for JPY, 3 for KWD. */
export function currencyDigits(currency: string): number {
  try { return nf("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; }
}

/** Cents show below 100 and whenever asked for; whole units above, because $1,284 reads faster than $1,283.97. */
export function formatMoney(value: number | null | undefined, currency: string, o: FormatOptions & { compact?: boolean; cents?: boolean } = {}): string {
  if (!finite(value)) return o.empty ?? EMPTY;
  const locale = o.locale ?? "en-US", digits = currencyDigits(currency), size = Math.abs(value);
  try {
    if (o.compact && size >= 1000) return nf(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol", notation: "compact", maximumFractionDigits: 1 }).format(value);
    const tiny = size > 0 && size < 10 ** -digits;
    const whole = !tiny && (o.cents === undefined ? size >= 100 || Number.isInteger(Number(value.toFixed(digits))) : !o.cents);
    const places = whole ? 0 : tiny ? digits + 2 : digits;
    return nf(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: whole ? 0 : digits, maximumFractionDigits: places }).format(value === 0 ? 0 : value);
  } catch { return `${formatNumber(value, o)} ${currency}`; }
}
export function formatNumber(value: number | null | undefined, o: FormatOptions & { digits?: number } = {}): string {
  if (!finite(value)) return o.empty ?? EMPTY;
  return nf(o.locale ?? "en-US", { maximumFractionDigits: o.digits ?? (Math.abs(value) < 10 && !Number.isInteger(value) ? 1 : 0) }).format(value === 0 ? 0 : value);
}
/** Takes a share: 0.0123 is 1.2%. */
export function formatPercent(value: number | null | undefined, o: FormatOptions & { digits?: number; sign?: boolean } = {}): string {
  if (!finite(value)) return o.empty ?? EMPTY;
  const size = Math.abs(value * 100);
  return nf(o.locale ?? "en-US", { style: "percent", maximumFractionDigits: o.digits ?? (size >= 10 || size === 0 ? 0 : size >= 1 ? 1 : 2), signDisplay: o.sign ? "exceptZero" : "auto" }).format(value === 0 ? 0 : value);
}
/** 1,284 as 1.3K. */
export function compact(value: number | null | undefined, o: FormatOptions = {}): string {
  if (!finite(value)) return o.empty ?? EMPTY;
  return Math.abs(value) < 1000 ? formatNumber(value, o) : nf(o.locale ?? "en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export type MetricFormat = "money" | "number" | "percent" | "ratio" | "seconds";
/** Formats by metric_catalog.format, so a new metric is a row, not a code change. */
export function formatMetric(value: number | null | undefined, format: MetricFormat, currency: string, o: FormatOptions & { compact?: boolean } = {}): string {
  if (!finite(value)) return o.empty ?? EMPTY;
  switch (format) {
    case "money": return formatMoney(value, currency, o);
    case "percent": return formatPercent(value, o);
    case "ratio": return `${formatNumber(value, { ...o, digits: 2 })}x`;
    case "seconds": return value < 60 ? `${formatNumber(value, { ...o, digits: 1 })}s` : `${Math.floor(value / 60)}m ${Math.round(value % 60)}s`;
    default: return o.compact ? compact(value, o) : formatNumber(value, o);
  }
}

/* ---------- Change against the previous period ---------- */

/** metric_catalog.better */
export type Better = "higher" | "lower" | "none";
export interface Delta {
  change: number | null;
  /** Share of the previous value: 0.2 is up 20%. Null when there was nothing to compare with. */
  changeShare: number | null;
  direction: "up" | "down" | "flat" | "unknown";
  verdict: "better" | "worse" | "same" | "unknown";
}
/** `flatWithin` is the share of change too small to mention. */
export function delta(current: number | null | undefined, previous: number | null | undefined, better: Better, flatWithin = 0.005): Delta {
  if (!finite(current) || !finite(previous)) return { change: null, changeShare: null, direction: "unknown", verdict: "unknown" };
  const change = current - previous;
  const changeShare = previous === 0 ? null : change / Math.abs(previous);
  const flat = change === 0 || (changeShare !== null && Math.abs(changeShare) < flatWithin);
  const direction = flat ? "flat" : change > 0 ? "up" : "down";
  const verdict = flat || better === "none" ? "same" : (change > 0) === (better === "higher") ? "better" : "worse";
  return { change, changeShare, direction, verdict };
}

/* ---------- Date ranges ---------- */

export const RANGE_PRESETS = ["today", "yesterday", "last_7", "last_14", "last_30", "last_90", "this_month", "custom"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export const RANGE_LABELS: Record<RangePreset, string> = { today: "Today", yesterday: "Yesterday", last_7: "Last 7 days", last_14: "Last 14 days", last_30: "Last 30 days", last_90: "Last 90 days", this_month: "This month", custom: "Custom" };

export interface DateRange { preset: RangePreset; label: string; since: string; until: string; days: number; granularity: "hour" | "day" }
/**
 * Days in the ad account's own time zone, both ends included. "Last 7 days" ends today, so a campaign launched this morning shows up.
 * A custom range with its ends swapped is put the right way round.
 */
export function dateRange(preset: RangePreset, o: { now: Date; timeZone: string; custom?: { since: string; until: string } | null }): DateRange {
  const today = dateInZone(o.now, o.timeZone);
  const make = (since: string, until: string): DateRange => {
    const days = daysInclusive(since, until);
    return { preset, label: RANGE_LABELS[preset], since, until, days, granularity: days === 1 ? "hour" : "day" };
  };
  switch (preset) {
    case "today": return make(today, today);
    case "yesterday": return make(addDays(today, -1), addDays(today, -1));
    case "last_7": return make(addDays(today, -6), today);
    case "last_14": return make(addDays(today, -13), today);
    case "last_30": return make(addDays(today, -29), today);
    case "last_90": return make(addDays(today, -89), today);
    case "this_month": return make(`${today.slice(0, 8)}01`, today);
    case "custom": {
      if (!o.custom) throw new RangeError("A custom range needs a start and an end");
      const { since, until } = o.custom;
      return daysBetween(since, until) >= 0 ? make(since, until) : make(until, since);
    }
  }
}
/** Same length, ending the day before. "This month" compares with the same days of last month. */
export function previousRange(range: DateRange): DateRange {
  if (range.preset === "this_month") {
    const lastOfPrevious = addDays(range.since, -1);
    const since = `${lastOfPrevious.slice(0, 8)}01`;
    const sameDay = addDays(since, range.days - 1);
    const until = daysBetween(sameDay, lastOfPrevious) >= 0 ? sameDay : lastOfPrevious;
    return { ...range, preset: "custom", label: "Same days last month", since, until, days: daysInclusive(since, until) };
  }
  return { ...range, preset: "custom", label: range.days === 1 ? "The day before" : `The ${range.days} days before`, since: addDays(range.since, -range.days), until: addDays(range.since, -1) };
}

/* ---------- Link tags ---------- */

export interface UtmInput { source: string; medium?: string; campaign: string; content?: string | null; term?: string | null; extra?: Record<string, string> }
/**
 * Adds the app's own link tags and keeps everything else in the link. The app's tags replace any utm_ tags already there,
 * because the site-side count depends on them. Throws when the link is not a web address.
 */
export function buildUtmUrl(link: string, utm: UtmInput): string {
  const trimmed = link.trim();
  const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  const tags: Record<string, string | null | undefined> = { utm_source: utm.source, utm_medium: utm.medium ?? "paid_social", utm_campaign: utm.campaign, utm_content: utm.content, utm_term: utm.term, ...utm.extra };
  for (const [key, value] of Object.entries(tags)) if (value) url.searchParams.set(key, value); else if (key.startsWith("utm_")) url.searchParams.delete(key);
  return url.toString();
}
/** Reads them back, for matching a site visit to an ad. */
export function readUtm(link: string): { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null } {
  const q = new URL(link).searchParams;
  return { source: q.get("utm_source"), medium: q.get("utm_medium"), campaign: q.get("utm_campaign"), content: q.get("utm_content"), term: q.get("utm_term") };
}
