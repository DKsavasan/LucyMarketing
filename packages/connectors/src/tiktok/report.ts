import type { EntityLevel } from "@marketone/core";
import {
  amountText, asArray, asObject, asText, at, groupRows, ratio, text, upperAlnum, windows,
  type FilledReportRequest, type ReportCall, type ReportPage, type ReportRecord, type ReportWriteInput,
} from "../base/index.ts";
import type { Connection, RawReport, SentRequest, SimRow } from "../types.ts";
import { AGE_GROUPS, config, REPORT_DAYS } from "./config.ts";
import { isSmartId } from "./objects.ts";

const DATA_LEVEL: Record<EntityLevel, string> = { campaign: "AUCTION_CAMPAIGN", group: "AUCTION_ADGROUP", ad: "AUCTION_AD" };
/** For a Smart+ ad, `ad_id` counts each creative inside it and `ad_id_v2` counts the ad. */
const idDimension = (level: EntityLevel, smart: boolean): string => (level === "campaign" ? "campaign_id" : level === "group" ? "adgroup_id" : smart ? "ad_id_v2" : "ad_id");

const CORE = ["spend", "impressions", "clicks", "ctr", "cpc", "cpm", "conversion", "cost_per_conversion", "conversion_rate_v2", "result", "cost_per_result", "currency"];
const RESULTS = ["complete_payment", "total_complete_payment_rate", "complete_payment_roas", "total_purchase_value", "web_event_add_to_cart", "total_landing_page_view", "form", "onsite_form", "app_install", "real_time_app_install", "vta_conversion", "cta_conversion"];
const VIDEO = ["video_play_actions", "video_watched_2s", "video_watched_6s", "video_views_p25", "video_views_p50", "video_views_p75", "video_views_p100", "average_video_play", "engaged_view", "engaged_view_15s"];
const SOCIAL = ["engagements", "likes", "comments", "shares", "follows", "profile_visits"];
const PEOPLE = ["reach", "frequency"];

/** Breakdown names in the app to TikTok's dimensions. Anything else is passed through as TikTok's own name. */
const DIMENSION: Record<string, string> = { country: "country_code", device: "platform", region: "province_id" };
const dimensionOf = (breakdown: string): string => DIMENSION[breakdown] ?? breakdown;

function toDimension(breakdown: string, value: string): string {
  if (breakdown === "age") return AGE_GROUPS.find((a) => a.min === Number.parseInt(value, 10))?.id ?? (Number.parseInt(value, 10) >= 55 ? "AGE_55_100" : "NONE");
  if (breakdown === "gender") return value === "unknown" ? "NONE" : value.toUpperCase();
  if (breakdown === "device") return value === "desktop" ? "PC" : value.toUpperCase();
  if (breakdown === "placement") return value === "feed" ? "TikTok" : value;
  return value;
}
function fromDimension(breakdown: string, value: string): string {
  if (breakdown === "age") return AGE_GROUPS.find((a) => a.id === value)?.name ?? "unknown";
  if (breakdown === "gender") return value === "NONE" ? "unknown" : value.toLowerCase();
  if (breakdown === "device") return value === "PC" ? "desktop" : value.toLowerCase();
  if (breakdown === "placement") return value === "TikTok" ? "feed" : value;
  return value;
}

export function reportCalls(c: Connection, req: FilledReportRequest): ReportCall[] {
  const people = req.granularity === "hour" || req.breakdown ? [] : PEOPLE;
  const metrics = [...CORE, ...RESULTS, ...(req.breakdown ? [] : [...VIDEO, ...SOCIAL]), ...people];
  const spans = req.granularity === "total" ? [{ since: req.since, until: req.until }] : windows(req.since, req.until, REPORT_DAYS[req.granularity]);
  return [false, true].flatMap((smart) => {
    const ids = req.externalIds.filter((id) => isSmartId(c, id) === smart);
    if (ids.length === 0) return [];
    const dimensions = [idDimension(req.level, smart), ...(req.granularity === "day" ? ["stat_time_day"] : req.granularity === "hour" ? ["stat_time_hour"] : []), ...(req.breakdown ? [dimensionOf(req.breakdown)] : [])];
    return spans.map(({ since, until }) => {
      const params = new URLSearchParams({
        advertiser_id: c.accountId, report_type: req.breakdown ? "AUDIENCE" : "BASIC", data_level: DATA_LEVEL[req.level], dimensions: JSON.stringify(dimensions), metrics: JSON.stringify(metrics), start_date: since, end_date: until,
        filtering: JSON.stringify([{ field_name: `${smart && req.level === "ad" ? "smart_plus_ad" : req.level === "group" ? "adgroup" : req.level}_ids`, filter_type: "IN", filter_value: JSON.stringify(ids) }]), page: "1", page_size: String(config.reportPageSize),
      });
      return { since, until, externalIds: ids, request: { method: "GET", url: `${config.baseUrl}/report/integrated/get/?${params}`, body: null } };
    });
  });
}

export function pageRequest(call: ReportCall, page: ReportPage): SentRequest {
  const url = new URL(call.request.url);
  url.searchParams.set("page", String(page.number));
  return { ...call.request, url: url.toString() };
}

/** Every number comes back as text. */
function metricsOf(row: SimRow, i: ReportWriteInput): Record<string, string> {
  const { req, connection: c } = i;
  const money = (n: number): string => amountText(n, c.currency);
  const n = (value: number): string => String(Math.round(value));
  const only = (goal: string): number => (req.goal === goal ? row.results : 0);
  const visits = req.goal === "traffic" ? row.results : row.landingPageViews;
  // TikTok calls these conversions only when the ad group is paid by conversion.
  const conversions = req.goal === "awareness" ? 0 : row.results;
  const out: Record<string, string> = {
    spend: money(row.spend), impressions: n(row.impressions), clicks: n(row.linkClicks), ctr: (ratio(row.linkClicks, row.impressions) * 100).toFixed(2), cpc: ratio(row.spend, row.linkClicks).toFixed(2), cpm: (ratio(row.spend, row.impressions) * 1000).toFixed(2),
    conversion: n(conversions), cost_per_conversion: ratio(row.spend, conversions).toFixed(2), conversion_rate_v2: (ratio(conversions, row.linkClicks) * 100).toFixed(2), result: n(row.results), cost_per_result: ratio(row.spend, row.results).toFixed(2), currency: c.currency,
    complete_payment: n(only("sales")), total_complete_payment_rate: money(row.conversionValue), complete_payment_roas: ratio(row.conversionValue, row.spend).toFixed(2), total_purchase_value: money(row.conversionValue),
    web_event_add_to_cart: n(row.addToCarts), total_landing_page_view: n(visits), form: n(only("leads")), onsite_form: "0", app_install: n(only("app_installs")), real_time_app_install: n(only("app_installs")),
    vta_conversion: n(req.goal === "awareness" ? 0 : row.resultsFromViews), cta_conversion: n(conversions - (req.goal === "awareness" ? 0 : row.resultsFromViews)),
  };
  if (!req.breakdown) {
    Object.assign(out, {
      video_play_actions: n(row.videoStarts), video_watched_2s: n(row.views2s), video_watched_6s: n(row.views6s), video_views_p25: n(row.p25), video_views_p50: n(row.p50), video_views_p75: n(row.p75), video_views_p100: n(row.p100),
      average_video_play: ratio(row.watchSeconds, row.videoStarts).toFixed(2), engaged_view: n(row.views6s), engaged_view_15s: n(row.p75),
      engagements: n(row.likes + row.comments + row.shares + row.follows + row.linkClicks), likes: n(row.likes), comments: n(row.comments), shares: n(row.shares), follows: n(row.follows), profile_visits: n(row.clicks - row.linkClicks),
    });
    if (req.granularity !== "hour") Object.assign(out, { reach: n(row.reach), frequency: ratio(row.impressions, row.reach).toFixed(2) });
  }
  return out;
}

export function writeReport(i: ReportWriteInput): unknown {
  const { req, page } = i;
  const { breakdown } = req;
  const rows = breakdown ? groupRows(i.rows, (v) => toDimension(breakdown, v)) : i.rows;
  const list = rows.map((r) => ({
    dimensions: {
      [idDimension(req.level, isSmartId(i.connection, r.externalId))]: r.externalId,
      ...(req.granularity === "day" ? { stat_time_day: `${r.date} 00:00:00` } : req.granularity === "hour" ? { stat_time_hour: `${r.date} ${String(r.hour ?? 0).padStart(2, "0")}:00:00` } : {}),
      ...(breakdown ? { [dimensionOf(breakdown)]: r.breakdownValue ?? "NONE" } : {}),
    },
    metrics: metricsOf(r, i),
  }));
  return { code: 0, message: "OK", request_id: `20261212${upperAlnum(`request|${i.seed}`, 26)}`, data: { list, page_info: { page: page.number, page_size: page.size, total_number: page.totalRows, total_page: page.totalPages } } };
}

export function readReport(raw: RawReport): ReportRecord[] {
  const since = new URL(raw.request.url).searchParams.get("start_date") ?? raw.fetchedAt.slice(0, 10);
  return asArray(at(raw.response, "data.list")).map((x) => {
    const dimensions = asObject(at(x, "dimensions")), metrics = asObject(at(x, "metrics"));
    const time = asText(dimensions.stat_time_hour) ?? asText(dimensions.stat_time_day);
    const part = raw.breakdown ? asText(dimensions[dimensionOf(raw.breakdown)]) : null;
    return {
      externalId: text(dimensions.campaign_id ?? dimensions.adgroup_id ?? dimensions.ad_id_v2 ?? dimensions.ad_id), date: time?.slice(0, 10) ?? since,
      hour: dimensions.stat_time_hour ? Number(time?.slice(11, 13)) : null, breakdownValue: raw.breakdown && part !== null ? fromDimension(raw.breakdown, part) : null,
      // Both `spend` and `metrics.spend` work in metric_map.
      fields: { ...metrics, metrics, dimensions },
    };
  });
}
