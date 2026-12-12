import type { EntityLevel } from "@marketone/core";
import {
  addDays, asArray, asObject, at, compact, micros, ratio, startOfDay, text, windows, zoned,
  type FilledReportRequest, type ReportCall, type ReportRecord, type ReportWriteInput,
} from "../base/index.ts";
import type { Connection, RawReport, SimRow } from "../types.ts";
import { config, REPORT_DAYS } from "./config.ts";
import { envelope } from "./objects.ts";

const OBJECT: Record<EntityLevel, { plural: string; type: string; breakdown: string }> = {
  campaign: { plural: "campaigns", type: "CAMPAIGN", breakdown: "campaign" }, group: { plural: "adsquads", type: "AD_SQUAD", breakdown: "adsquad" }, ad: { plural: "ads", type: "AD", breakdown: "ad" },
};

const CORE = ["impressions", "swipes", "spend"];
const PEOPLE = ["uniques", "frequency"];
const DELIVERY = ["swipe_up_percent", "landing_page_views", "profile_clicks", "video_views", "video_views_5s", "quartile_1", "quartile_2", "quartile_3", "view_completion", "screen_time_millis", "avg_screen_time_millis"];
const CONVERSIONS = ["conversion_purchases", "conversion_purchases_value", "conversion_purchases_swipe_up", "conversion_purchases_view", "conversion_add_cart", "conversion_sign_ups", "native_leads", "total_installs"];

/** Asked for, but left out of demo answers: the simulator counts installs without saying which store they came from. */
const STORES = ["ios_installs", "android_installs"];

/** Breakdown names in the app to what Snapchat is asked for and what it answers with. */
const DIMENSION: Record<string, { ask: string; key: string }> = { age: { ask: "age", key: "age_bucket" }, device: { ask: "os", key: "os" } };
const dimensionOf = (breakdown: string): { ask: string; key: string } => DIMENSION[breakdown] ?? { ask: breakdown, key: breakdown };
/** Snapchat gives these splits without results, only how often an ad was shown and opened and what it cost. */
const CORE_ONLY = new Set(["region", "dma", "make", "lifestyle_category"]);

const OS: Record<string, string> = { ios: "iOS", android: "ANDROID", desktop: "WEB" };
const toDimension = (breakdown: string, value: string): string => (breakdown === "country" ? value.toLowerCase() : breakdown === "device" ? OS[value] ?? value : value);
const fromDimension = (breakdown: string, value: string): string =>
  breakdown === "country" ? (value.toLowerCase() === "uk" ? "GB" : value.toUpperCase()) : breakdown === "device" ? Object.entries(OS).find(([, word]) => word === value)?.[0] ?? value.toLowerCase() : breakdown === "gender" ? value.toLowerCase() : value;

function fieldsFor(req: FilledReportRequest): string[] {
  if (req.breakdown && CORE_ONLY.has(req.breakdown)) return CORE;
  return [...CORE, ...(req.granularity === "hour" ? [] : PEOPLE), ...DELIVERY, ...CONVERSIONS, ...(req.goal === "app_installs" ? STORES : [])];
}

/** "28d_click_1d_view" as Snapchat's two window settings. */
function attribution(setting: string): Record<string, string> {
  const days = (what: string): string | null => new RegExp(`(\\d+)d_${what}`).exec(setting)?.[1] ?? null;
  const view = days("view");
  return { swipe_up_attribution_window: `${days("click") ?? "28"}_DAY`, view_attribution_window: view ? `${view}_DAY` : "none" };
}

/** Days start at midnight in the ad account's time zone, and the end is the first hour that is not included. */
const spanOf = (c: Connection, since: string, until: string): { start_time: string; end_time: string } =>
  ({ start_time: zoned(startOfDay(since, c.timezone), c.timezone), end_time: zoned(startOfDay(addDays(until, 1), c.timezone), c.timezone) });

/** Campaigns and ads come back together for the whole account. Ad squads, and anything split by audience, are asked for one by one. */
export function reportCalls(c: Connection, req: FilledReportRequest): ReportCall[] {
  const spans = req.granularity === "total" ? [{ since: req.since, until: req.until }] : windows(req.since, req.until, REPORT_DAYS[req.granularity]);
  const { plural, breakdown } = OBJECT[req.level];
  const together = req.level !== "group" && !req.breakdown;
  const targets = together ? [{ path: `/adaccounts/${c.accountId}/stats`, ids: req.externalIds }] : req.externalIds.map((id) => ({ path: `/${plural}/${id}/stats`, ids: [id] }));
  return spans.flatMap(({ since, until }) => targets.map(({ path, ids }) => {
    const params = new URLSearchParams(compact({
      granularity: req.granularity.toUpperCase(), ...spanOf(c, since, until), fields: fieldsFor(req).join(","), ...attribution(req.attribution), breakdown: together ? breakdown : undefined, limit: together ? "200" : undefined,
      report_dimension: req.breakdown ? dimensionOf(req.breakdown).ask : undefined,
    }) as Record<string, string>);
    return { since, until, externalIds: ids, request: { method: "GET", url: `${config.baseUrl}${path}?${params}`, body: null } };
  }));
}

/** Plain numbers, money in millionths, time in milliseconds. */
function statsOf(row: SimRow, req: FilledReportRequest): Record<string, number> {
  const only = (goal: string): number => (req.goal === goal ? row.results : 0);
  const purchases = only("sales");
  const all: Record<string, number> = {
    impressions: row.impressions, swipes: row.linkClicks, spend: micros(row.spend), uniques: row.reach, frequency: ratio(row.impressions, row.reach), swipe_up_percent: Number(ratio(row.linkClicks, row.impressions).toFixed(6)),
    landing_page_views: req.goal === "traffic" ? row.results : row.landingPageViews, profile_clicks: Math.max(0, row.clicks - row.linkClicks),
    video_views: row.views2s, video_views_5s: row.views5s, quartile_1: row.p25, quartile_2: row.p50, quartile_3: row.p75, view_completion: row.p100,
    screen_time_millis: Math.round(row.watchSeconds * 1000), avg_screen_time_millis: Math.round(ratio(row.watchSeconds * 1000, row.impressions)),
    conversion_purchases: purchases, conversion_purchases_value: micros(row.conversionValue), conversion_purchases_swipe_up: purchases && purchases - row.resultsFromViews, conversion_purchases_view: purchases && row.resultsFromViews,
    conversion_add_cart: row.addToCarts, conversion_sign_ups: only("leads"), native_leads: 0, total_installs: only("app_installs"),
  };
  return Object.fromEntries(fieldsFor(req).flatMap((f) => (all[f] === undefined ? [] : [[f, all[f]]])));
}

/** An hour on the account's own clock. The offset comes from the day itself, so it holds on days the clocks change. */
const localHour = (date: string, hour: number, timezone: string): string =>
  `${date}T${String(hour).padStart(2, "0")}:00:00${zoned(new Date(startOfDay(date, timezone).getTime() + hour * 3_600_000), timezone).slice(19)}`;

/** The stats of one object, in the shape its granularity has. */
function node(id: string, rows: SimRow[], i: ReportWriteInput): Record<string, unknown> {
  const { req, connection: c, call } = i;
  const span = spanOf(c, call.since, call.until);
  const { breakdown } = req;
  const numbers = (group: SimRow[]): Record<string, unknown> => breakdown
    ? { dimension_stats: group.map((r) => ({ [dimensionOf(breakdown).key]: toDimension(breakdown, r.breakdownValue ?? "unknown"), ...statsOf(r, req) })) }
    : { stats: group[0] ? statsOf(group[0], req) : {} };
  const head = { id, type: OBJECT[req.level].type, granularity: req.granularity.toUpperCase(), ...span };
  if (req.granularity === "total") return { ...head, ...numbers(rows) };
  const slots = new Map<string, SimRow[]>();
  for (const r of rows) { const key = localHour(r.date, r.hour ?? 0, c.timezone); slots.set(key, [...(slots.get(key) ?? []), r]); }
  const timeseries = [...slots].sort(([a], [b]) => a.localeCompare(b)).map(([start_time, group]) => ({
    start_time, end_time: zoned(req.granularity === "hour" ? new Date(Date.parse(start_time) + 3_600_000) : startOfDay(addDays(start_time.slice(0, 10), 1), c.timezone), c.timezone), ...numbers(group),
  }));
  return { ...head, timeseries };
}

export function writeReport(i: ReportWriteInput): unknown {
  const { req, connection: c, call } = i;
  const [list, single] = req.granularity === "total" ? ["total_stats", "total_stat"] as const : ["timeseries_stats", "timeseries_stat"] as const;
  const byId = new Map<string, SimRow[]>();
  for (const r of i.rows) byId.set(r.externalId, [...(byId.get(r.externalId) ?? []), r]);
  const together = new URL(call.request.url).searchParams.has("breakdown");
  const nodes = [...byId].map(([id, rows]) => node(id, rows, i));
  const whole = together
    ? { id: c.accountId, type: "AD_ACCOUNT", granularity: req.granularity.toUpperCase(), ...spanOf(c, call.since, call.until), breakdown_stats: { [OBJECT[req.level].breakdown]: nodes } }
    : nodes[0] ?? node(call.externalIds?.[0] ?? "", [], i);
  return envelope(i.seed, { paging: {}, [list]: [{ sub_request_status: "SUCCESS", [single]: whole }] });
}

export function readReport(raw: RawReport): ReportRecord[] {
  const since = new URL(raw.request.url).searchParams.get("start_time") ?? raw.fetchedAt;
  const { breakdown } = raw;
  const read = (externalId: string, slot: Record<string, unknown>): ReportRecord[] => {
    const start = text(slot.start_time, since);
    const base = { externalId, date: start.slice(0, 10), hour: raw.granularity === "hour" ? Number(start.slice(11, 13)) : null };
    if (!breakdown) { const stats = asObject(slot.stats); return Object.keys(stats).length > 0 ? [{ ...base, breakdownValue: null, fields: { ...stats, stats } }] : []; }
    return asArray(slot.dimension_stats).map(asObject).map((stats) => ({ ...base, breakdownValue: fromDimension(breakdown, text(stats[dimensionOf(breakdown).key], "unknown")), fields: { ...stats, stats } }));
  };
  return ["total_stats.0.total_stat", "timeseries_stats.0.timeseries_stat"].flatMap((path) => {
    const whole = asObject(at(raw.response, path));
    const parts = Object.values(asObject(whole.breakdown_stats)).flatMap(asArray).map(asObject);
    const nodes = parts.length > 0 || whole.breakdown_stats ? parts : Object.keys(whole).length > 0 ? [whole] : [];
    return nodes.flatMap((n) => (Array.isArray(n.timeseries) ? n.timeseries.map(asObject) : [n]).flatMap((slot) => read(text(n.id), slot)));
  });
}
