import type { Goal } from "@marketone/core";
import {
  addDays, asArray, asObject, asText, at, compact, dayFromUtcMidnight, groupRows, micros, ratio, startOfDay, text, windows, zoned,
  type FilledReportRequest, type ReportCall, type ReportPage, type ReportRecord, type ReportWriteInput,
} from "../base/index.ts";
import type { Connection, RawReport, SentRequest, SimRow } from "../types.ts";
import { config, OBJECT, REPORT_DAYS } from "./config.ts";

const CORE = ["IMPRESSIONS", "CLICKS", "SPEND", "CTR", "CPC", "ECPM", "CURRENCY", "ENGAGED_CLICK"];
const PEOPLE = ["REACH", "FREQUENCY"];
const VIDEO = [
  "VIDEO_STARTED", "VIDEO_WATCHED_3_SECONDS", "VIDEO_WATCHED_5_SECONDS", "VIDEO_WATCHED_10_SECONDS", "VIDEO_VIEWABLE_WATCHED_15_SECONDS", "VIDEO_WATCHED_25_PERCENT", "VIDEO_WATCHED_50_PERCENT", "VIDEO_WATCHED_75_PERCENT", "VIDEO_WATCHED_100_PERCENT",
];
/** What counts as a result has to be asked for by name. The plain app install numbers are refused since December 2026. */
const RESULTS: Record<Goal, readonly string[]> = {
  sales: ["CONVERSION_PURCHASE_CLICKS", "CONVERSION_PURCHASE_VIEWS", "CONVERSION_PURCHASE_TOTAL_VALUE", "CONVERSION_ROAS", "KEY_CONVERSION_TOTAL_COUNT"],
  leads: ["CONVERSION_LEAD_CLICKS", "CONVERSION_LEAD_VIEWS", "KEY_CONVERSION_TOTAL_COUNT"],
  app_installs: ["APP_INSTALL_MMP_INSTALL_COUNT", "APP_INSTALL_SKAN_INSTALL_COUNT"], traffic: [], awareness: [],
};

/** Breakdown names in the app to Reddit's. Anything else is Reddit's own name in lower case. */
const DIMENSION: Record<string, string> = { device: "OS_TYPE" };
const dimensionOf = (breakdown: string): string => DIMENSION[breakdown] ?? breakdown.toUpperCase();

const OS: Record<string, string> = { ios: "IOS", android: "ANDROID", desktop: "WINDOWS" };
const toDimension = (breakdown: string, value: string): string | null =>
  value === "unknown" ? null : breakdown === "device" ? OS[value] ?? null : breakdown === "placement" ? (value === "comments" || value === "replies" ? "COMMENTS_PAGE" : "FEED") : value;
function fromDimension(breakdown: string, value: string | null): string {
  if (value === null) return "unknown";
  if (breakdown === "device") return value === "IOS" ? "ios" : value === "ANDROID" ? "android" : "desktop";
  if (breakdown === "placement") return value === "COMMENTS_PAGE" ? "comments" : "feed";
  if (breakdown === "hour") return value.slice(11, 13);
  return breakdown === "gender" ? value.toLowerCase() : value;
}

const clock = (iso: string): string => `${iso.slice(0, 13)}:00:00Z`;
export function reportCalls(c: Connection, req: FilledReportRequest): ReportCall[] {
  const total = req.granularity === "total", hourly = req.granularity === "hour" || req.breakdown === "hour";
  const spans = total ? [{ since: req.since, until: req.until }] : windows(req.since, req.until, hourly ? REPORT_DAYS.hour : req.breakdown ? REPORT_DAYS.breakdown : REPORT_DAYS.day);
  const { breakdown, filter } = OBJECT[req.level];
  const breakdowns = [breakdown, ...(total ? [] : [hourly ? "HOUR" : "DATE"]), ...(req.breakdown && req.breakdown !== "hour" ? [dimensionOf(req.breakdown)] : [])];
  const fields = [...CORE, ...(hourly ? [] : PEOPLE), ...VIDEO, ...RESULTS[req.goal]];
  return spans.map(({ since, until }) => {
    const after = addDays(until, 1);
    // Reddit only reads time_zone_id when the rows carry a day. Without one, the times have to be moved to UTC first.
    const span = total
      ? { starts_at: clock(startOfDay(since, c.timezone).toISOString()), ends_at: clock(startOfDay(after, c.timezone).toISOString()) }
      : { starts_at: clock(`${since}T00`), ends_at: clock(`${after}T00`), time_zone_id: c.timezone };
    return {
      since, until, externalIds: req.externalIds,
      request: { method: "POST", url: `${config.baseUrl}/ad_accounts/${c.accountId}/reports?page.size=${config.reportPageSize}`, body: { data: { breakdowns, fields, ...span, filter: req.externalIds.map((id) => `${filter}==${id}`).join(",") } } },
    };
  });
}

const pageUrl = (first: string, page: number): string => (page <= 1 ? first : `${first}&page.token=${page}`);
export const pageRequest = (call: ReportCall, page: ReportPage): SentRequest => ({ ...call.request, url: pageUrl(call.request.url, page.number) });

/** Whole numbers: spend in millionths, conversion values in hundredths. A field the simulator has no number for comes back empty. */
function metricsOf(row: SimRow, i: ReportWriteInput, fields: readonly string[]): Record<string, unknown> {
  const { req, connection: c } = i;
  const fromClicks = Math.max(0, row.results - row.resultsFromViews);
  // Reddit has one number for clicks and does not split out the ones on the link.
  const clicks = row.linkClicks;
  const all: Record<string, unknown> = {
    impressions: row.impressions, clicks, spend: micros(row.spend), ctr: ratio(clicks, row.impressions), cpc: micros(ratio(row.spend, clicks)), ecpm: micros(ratio(row.spend, row.impressions) * 1000), currency: c.currency,
    reach: row.reach, frequency: ratio(row.impressions, row.reach),
    video_started: row.videoStarts, video_watched_3_seconds: row.views3s, video_watched_5_seconds: row.views5s,
    video_watched_25_percent: row.p25, video_watched_50_percent: row.p50, video_watched_75_percent: row.p75, video_watched_100_percent: row.p100,
    conversion_purchase_clicks: fromClicks, conversion_purchase_views: row.resultsFromViews, conversion_purchase_total_value: Math.round(row.conversionValue * 100), conversion_roas: ratio(row.conversionValue, row.spend), key_conversion_total_count: row.results,
    conversion_lead_clicks: fromClicks, conversion_lead_views: row.resultsFromViews, app_install_mmp_install_count: row.results,
  };
  return {
    ...Object.fromEntries(fields.map((f) => f.toLowerCase()).map((f) => [f, all[f] ?? null])),
    // Reddit answers with these as well, though its spec does not let a report ask for them.
    upvotes: row.likes, comment_submissions: row.comments,
  };
}

export function writeReport(i: ReportWriteInput): unknown {
  const { req, connection: c, page } = i;
  const { breakdown } = req;
  const asked = at(i.call.request.body, "data");
  const fields = asArray(at(asked, "fields")).map(String), hourly = asArray(at(asked, "breakdowns")).includes("HOUR");
  const rows = breakdown && breakdown !== "hour" ? groupRows(i.rows, (v) => toDimension(breakdown, v) ?? "unknown") : i.rows;
  const hourOf = (r: SimRow): string => {
    const h = r.hour ?? (Number(r.breakdownValue) || 0);
    return `${r.date}T${String(h).padStart(2, "0")}:00:00${zoned(new Date(startOfDay(r.date, c.timezone).getTime() + h * 3_600_000), c.timezone).slice(19)}`;
  };
  return {
    data: {
      metrics: rows.map((r) => ({
        [OBJECT[req.level].id]: r.externalId, ...(req.granularity === "total" ? {} : hourly ? { hour: hourOf(r) } : { date: r.date }),
        ...(breakdown && breakdown !== "hour" ? { [dimensionOf(breakdown).toLowerCase()]: r.breakdownValue === "unknown" ? null : r.breakdownValue } : {}), ...metricsOf(r, i, fields),
      })),
    },
    pagination: compact({ total_count: page.totalRows, page_index: page.number - 1, next_url: page.number < page.totalPages ? `${i.call.request.url.replace(/&page\.token=[^&]*$/, "")}&page.token=${page.number + 1}` : undefined }),
  };
}

export function readReport(raw: RawReport): ReportRecord[] {
  const asked = asObject(at(raw.request.body, "data"));
  const { breakdown } = raw;
  const total = raw.granularity === "total";
  return asArray(at(raw.response, "data.metrics")).map(asObject).flatMap((fields) => {
    const hour = asText(fields.hour);
    const date = asText(fields.date)?.slice(0, 10) ?? hour?.slice(0, 10) ?? (total ? dayFromUtcMidnight(text(asked.starts_at)) : text(asked.starts_at).slice(0, 10));
    // The end is the first hour after the range, so a row for that day is not part of it.
    if (!total && date >= text(asked.ends_at, "9999").slice(0, 10)) return [];
    return [{
      externalId: text(fields[OBJECT[raw.level].id]), date, hour: raw.granularity === "hour" && hour ? Number(hour.slice(11, 13)) : null,
      breakdownValue: breakdown ? fromDimension(breakdown, breakdown === "hour" ? hour : asText(fields[dimensionOf(breakdown).toLowerCase()])) : null, fields,
    }];
  });
}
