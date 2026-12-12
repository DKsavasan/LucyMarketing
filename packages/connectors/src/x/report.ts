import type { Goal } from "@marketone/core";
import {
  addDays, asArray, asObject, asText, at, chunk, compact, dayFromUtcMidnight, daysBetween, micros, ratio, startOfDay, text, windows,
  type FilledReportRequest, type ReportCall, type ReportRecord, type ReportWriteInput,
} from "../base/index.ts";
import type { Connection, RawReport, SimRow } from "../types.ts";
import { config, OBJECT, REPORT_DAYS, REPORT_IDS } from "./config.ts";
import { time } from "./requests.ts";

/** Results from the site and from apps are metric groups of their own. Reach is in neither and has its own call. */
const DELIVERY = ["ENGAGEMENT", "BILLING", "VIDEO"];
const RESULTS: Record<Goal, readonly string[]> = { sales: ["WEB_CONVERSION"], leads: ["WEB_CONVERSION"], app_installs: ["MOBILE_CONVERSION"], traffic: [], awareness: [] };

/** Breakdown names in the app to X's segments. Anything else is X's own name in lower case. */
const SEGMENT: Record<string, string> = { device: "PLATFORMS", region: "REGIONS", metro: "METROS", dma: "METROS", conversion_tag: "CONVERSION_TAGS" };
const PLATFORM_NAMES: Record<string, string> = { ios: "iOS", android: "Android", desktop: "Desktop and laptop computers" };
const toSegment = (breakdown: string, value: string): string => (breakdown === "device" ? PLATFORM_NAMES[value] ?? value : breakdown === "gender" ? value.charAt(0).toUpperCase() + value.slice(1) : value);
function fromSegment(breakdown: string, name: string): string {
  if (breakdown === "device") return Object.entries(PLATFORM_NAMES).find(([, word]) => word === name)?.[0] ?? name.toLowerCase();
  if (breakdown === "gender") return name.toLowerCase();
  const ages = breakdown === "age" ? name.match(/\d+/g) : null;
  return ages ? (ages.length > 1 ? `${ages[0]}-${ages[1]}` : `${ages[0]}+`) : name;
}

/** Site results can only be split by event, and a split by event has nothing but site results. */
const groupsFor = (req: FilledReportRequest): string[] =>
  req.breakdown === "conversion_tag" ? ["WEB_CONVERSION"] : [...DELIVERY, ...RESULTS[req.goal].filter((g) => !req.breakdown || g !== "WEB_CONVERSION")];

/** Midnight to midnight on the account's clock. The end is not included. */
const spanOf = (c: Connection, since: string, until: string): { start_time: string; end_time: string } => ({ start_time: time(startOfDay(since, c.timezone)), end_time: time(startOfDay(addDays(until, 1), c.timezone)) });
const isReach = (url: string): boolean => new URL(url).pathname.endsWith("/reach/campaigns");

export function reportCalls(c: Connection, req: FilledReportRequest): ReportCall[] {
  const base = `${config.baseUrl}/stats`, account = `accounts/${c.accountId}`;
  const span = (since: string, until: string): Record<string, string> => spanOf(c, since, until);
  const call = (method: "GET" | "POST", path: string, ids: string[], since: string, until: string, params: Record<string, string>): ReportCall =>
    ({ since, until, externalIds: ids, request: { method, url: `${base}/${path}?${new URLSearchParams(params)}`, body: null } });
  const groups = chunk(req.externalIds, REPORT_IDS);

  if (req.granularity === "total" && !req.breakdown) {
    // X counts people for campaigns only and for a week at most, and weeks of people cannot be added up.
    if (daysBetween(req.since, req.until) >= REPORT_DAYS.day) return [];
    if (req.level === "campaign") return groups.map((ids) => call("GET", `${account}/reach/campaigns`, ids, req.since, req.until, { campaign_ids: ids.join(","), ...span(req.since, req.until) }));
  }
  const segment = req.breakdown ? SEGMENT[req.breakdown] ?? req.breakdown.toUpperCase() : null;
  const hourly = req.granularity === "hour";
  // The answer holds numbers by position, without times. One day per call keeps every hour on the right day when the clocks change.
  const spans = windows(req.since, req.until, hourly ? 1 : segment ? REPORT_DAYS.breakdown : REPORT_DAYS.day);
  return spans.flatMap(({ since, until }) => groups.map((ids) => call(segment ? "POST" : "GET", segment ? `jobs/${account}` : account, ids, since, until, {
    entity: OBJECT[req.level].entity, entity_ids: ids.join(","), ...span(since, until), granularity: req.granularity.toUpperCase(), metric_groups: groupsFor(req).join(","), placement: "ALL_ON_TWITTER",
    ...(segment ? { segmentation_type: segment } : {}),
  })));
}

type Metrics = Record<string, number | Record<string, number> | null>;
/** Money in millionths. A number the simulator does not have comes back as null, which is how X leaves one out. */
function metricsOf(row: SimRow, req: FilledReportRequest, groups: readonly string[]): Metrics {
  const clicked = Math.max(0, row.results - row.resultsFromViews);
  const conversion = (goal: Goal, value: number): Record<string, number> | null =>
    (req.goal === goal ? { metric: row.results, post_engagement: clicked, post_view: row.resultsFromViews, order_quantity: row.results, sale_amount: micros(value) } : null);
  return {
    ...(groups.includes("ENGAGEMENT") ? {
      impressions: row.impressions, engagements: row.clicks + row.likes + row.shares + row.comments + row.follows, clicks: row.clicks, url_clicks: row.linkClicks, likes: row.likes, retweets: row.shares, replies: row.comments, follows: row.follows,
      card_engagements: null, carousel_swipes: null, qualified_impressions: null,
    } : {}),
    ...(groups.includes("BILLING") ? { billed_charge_local_micro: micros(row.spend), billed_engagements: null } : {}),
    ...(groups.includes("VIDEO") ? {
      video_total_views: row.views2s, video_content_starts: row.videoStarts, video_3s100pct_views: row.views3s, video_6s_views: row.views6s, video_15s_views: null,
      video_views_25: row.p25, video_views_50: row.p50, video_views_75: row.p75, video_views_100: row.p100, video_cta_clicks: null,
    } : {}),
    ...(groups.includes("WEB_CONVERSION") ? { conversion_purchases: conversion("sales", row.conversionValue), conversion_sign_ups: conversion("leads", 0) } : {}),
    ...(groups.includes("MOBILE_CONVERSION") ? { mobile_conversion_installs: { post_engagement: clicked, post_view: row.resultsFromViews } } : {}),
  };
}

type Columns = Record<string, number[] | Record<string, number[]> | null>;
/** Every metric as a list with one number per slot of the period. */
function columnsOf(slots: { index: number; metrics: Metrics }[], length: number): Columns {
  const list = (pick: (m: Metrics) => number): number[] => { const out = Array.from({ length }, () => 0); for (const s of slots) out[s.index] = (out[s.index] ?? 0) + pick(s.metrics); return out; };
  return Object.fromEntries(Object.entries(slots[0]?.metrics ?? {}).map(([name, first]) => [
    name, first === null ? null : typeof first === "number" ? list((m) => Number(m[name] ?? 0)) : Object.fromEntries(Object.keys(first).map((part) => [part, list((m) => asObject(m[name])[part] as number)])),
  ]));
}

export function writeReport(i: ReportWriteInput): unknown {
  const { req, call } = i;
  const params = Object.fromEntries(new URL(call.request.url).searchParams);
  if (isReach(call.request.url)) {
    return { request: { params: { ...params, campaign_ids: call.externalIds } }, data: i.rows.map((r) => ({ id: r.externalId, total_audience_reach: r.reach, average_frequency: Number(ratio(r.impressions, r.reach).toFixed(4)) })) };
  }
  const groups = text(params.metric_groups).split(",");
  const length = params.granularity === "TOTAL" ? 1 : Math.round((Date.parse(text(params.end_time)) - Date.parse(text(params.start_time))) / (params.granularity === "HOUR" ? 3_600_000 : 86_400_000));
  const indexOf = (r: SimRow): number => Math.min(length - 1, params.granularity === "TOTAL" ? 0 : params.granularity === "HOUR" ? r.hour ?? 0 : daysBetween(call.since, r.date));
  const split = params.segmentation_type ? req.breakdown ?? null : null;
  const data = (call.externalIds ?? []).map((id) => {
    const own = i.rows.filter((r) => r.externalId === id);
    const segments = split ? [...new Set(own.map((r) => toSegment(split, r.breakdownValue ?? "unknown")))] : [null];
    return {
      id, id_data: segments.map((name) => ({
        segment: name === null ? null : { segment_name: name, segment_value: name },
        metrics: columnsOf(own.filter((r) => name === null || (split && toSegment(split, r.breakdownValue ?? "unknown") === name)).map((r) => ({ index: indexOf(r), metrics: metricsOf(r, req, groups) })), length),
      })),
    };
  });
  return { data_type: "stats", time_series_length: length, data, request: { params: compact({ ...params, entity_ids: call.externalIds, metric_groups: groups }) } };
}

/** The numbers of one slot, so that a metric reads as a plain number or an object of plain numbers. */
function slotOf(metrics: Record<string, unknown>, index: number): Record<string, unknown> {
  const one = (v: unknown): unknown => (Array.isArray(v) ? v[index] ?? null : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, one(x)])) : v ?? null);
  return Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, one(v)]));
}

const isEmpty = (v: unknown): boolean => v === null || v === 0 || (typeof v === "object" && Object.values(asObject(v)).every(isEmpty));

export function readReport(raw: RawReport): ReportRecord[] {
  const params = new URL(raw.request.url).searchParams;
  const { breakdown } = raw, first = dayFromUtcMidnight(params.get("start_time") ?? raw.fetchedAt);
  const entities = asArray(at(raw.response, "data")).map(asObject);
  if (isReach(raw.request.url)) {
    return entities.map((o) => ({ externalId: text(o.id), date: first, hour: null, breakdownValue: null, fields: { ...o, impressions: Math.round(Number(o.total_audience_reach ?? 0) * Number(o.average_frequency ?? 0)) } }));
  }
  const hourly = raw.granularity === "hour", length = Number(at(raw.response, "time_series_length") ?? 0);
  return entities.flatMap((o) => asArray(o.id_data).map(asObject).flatMap((part) => {
    const name = asText(at(part.segment, "segment_name"));
    return Array.from({ length }, (_, index) => index).flatMap((index): ReportRecord[] => {
      const fields = slotOf(asObject(part.metrics), index);
      // Every slot of the period is in the answer, also the days before an ad started.
      if (isEmpty(fields)) return [];
      return [{
        externalId: text(o.id), date: hourly ? first : addDays(first, index), hour: hourly ? index : null,
        breakdownValue: !breakdown ? null : name === null ? "unknown" : fromSegment(breakdown, name), fields,
      }];
    });
  }));
}
