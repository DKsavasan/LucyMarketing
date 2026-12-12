import type { EntityLevel, Goal } from "@marketone/core";
import {
  amountText, asArray, asObject, asText, compact, ratio, text,
  type FilledReportRequest, type ReportCall, type ReportPage, type ReportRecord, type ReportWriteInput,
} from "../base/index.ts";
import type { Connection, RawReport, SentRequest, SimRow } from "../types.ts";
import { config } from "./config.ts";
import { attributionSpec } from "./requests.ts";

const ID_FIELD: Record<EntityLevel, string> = { campaign: "campaign_id", group: "adset_id", ad: "ad_id" };
const LEVEL: Record<EntityLevel, string> = { campaign: "campaign", group: "adset", ad: "ad" };
const HOURLY = "hourly_stats_aggregated_by_advertiser_time_zone";

const CORE = ["account_currency", "spend", "impressions", "clicks", "ctr", "cpc", "cpm", "inline_link_clicks", "inline_post_engagement", "outbound_clicks", "actions", "action_values", "purchase_roas", "results", "cost_per_result", "attribution_setting"];
const PEOPLE = ["reach", "frequency"];
const VIDEO = [
  "video_play_actions", "video_continuous_2_sec_watched_actions", "video_6_sec_watched_actions", "video_thruplay_watched_actions", "video_avg_time_watched_actions",
  "video_p25_watched_actions", "video_p50_watched_actions", "video_p75_watched_actions", "video_p100_watched_actions",
];

/** Breakdown names in the app to Meta's columns. Anything else is passed through as Meta's own name. */
const COLUMNS: Record<string, readonly string[]> = { placement: ["publisher_platform", "platform_position"], device: ["impression_device"] };
const columnsFor = (breakdown: string): readonly string[] => COLUMNS[breakdown] ?? [breakdown];

const PLACEMENT: Record<string, { publisher_platform: string; platform_position: string }> = {
  feed: { publisher_platform: "facebook", platform_position: "feed" }, stories: { publisher_platform: "instagram", platform_position: "instagram_stories" },
  reels: { publisher_platform: "instagram", platform_position: "instagram_reels" }, marketplace: { publisher_platform: "facebook", platform_position: "marketplace" },
};
const DEVICE: Record<string, string> = { ios: "iphone", android: "android_smartphone", desktop: "desktop" };
const DEVICE_NAME: Record<string, string> = { iphone: "ios", ipad: "ios", ipod: "ios", android_smartphone: "android", android_tablet: "android" };

function breakdownColumns(breakdown: string, value: string): Record<string, string> {
  if (breakdown === "placement") { const p = PLACEMENT[value]; return p ?? { publisher_platform: "facebook", platform_position: value }; }
  if (breakdown === "device") return { impression_device: DEVICE[value] ?? value };
  return { [columnsFor(breakdown)[0] ?? breakdown]: value };
}
/** Facebook stories and Instagram stories are one placement to the person reading the dashboard. */
function breakdownValue(breakdown: string, row: Record<string, unknown>): string | null {
  if (breakdown === "placement") { const p = asText(row.platform_position)?.replace(/^(facebook|instagram)_/, "").replace(/^story$/, "stories"); return p ?? asText(row.publisher_platform); }
  if (breakdown === "device") { const d = asText(row.impression_device); return d === null ? null : DEVICE_NAME[d] ?? d; }
  return asText(row[columnsFor(breakdown)[0] ?? breakdown]);
}

export function reportCalls(c: Connection, req: FilledReportRequest): ReportCall[] {
  const hourly = req.granularity === "hour";
  const fields = [ID_FIELD[req.level], ...CORE, ...(hourly ? [] : [...PEOPLE, ...VIDEO])];
  const params = new URLSearchParams(compact({
    level: LEVEL[req.level], fields: fields.join(","), time_range: JSON.stringify({ since: req.since, until: req.until }), time_increment: req.granularity === "total" ? "all_days" : "1",
    breakdowns: hourly ? HOURLY : req.breakdown ? columnsFor(req.breakdown).join(",") : undefined,
    action_attribution_windows: JSON.stringify(attributionSpec(req.attribution).map((a) => `${a.window_days}d_${a.event_type === "VIEW_THROUGH" ? "view" : "click"}`)),
    filtering: JSON.stringify([{ field: `${LEVEL[req.level]}.id`, operator: "IN", value: req.externalIds }]), limit: String(config.reportPageSize),
  }));
  return [{ since: req.since, until: req.until, externalIds: null, request: { method: "GET", url: `${config.baseUrl}/${c.accountId}/insights?${params}`, body: null } }];
}

const cursor = (page: number): string => Buffer.from(`page:${page}`).toString("base64url");
export const pageRequest = (call: ReportCall, page: ReportPage): SentRequest => ({ ...call.request, url: `${call.request.url}&after=${cursor(page.number - 1)}` });

/** The action names each goal's result shows up under. Meta repeats one event under several names. */
const RESULT_ACTIONS: Record<Goal, readonly string[]> = {
  sales: ["purchase", "omni_purchase", "offsite_conversion.fb_pixel_purchase"],
  leads: ["lead", "offsite_conversion.fb_pixel_lead"],
  app_installs: ["mobile_app_install", "omni_app_install"],
  traffic: ["landing_page_view", "omni_landing_page_view"],
  awareness: [],
};

function insight(row: SimRow, i: ReportWriteInput): Record<string, unknown> {
  const { req, connection: c } = i;
  const money = (n: number): string => amountText(n, c.currency);
  const windows = attributionSpec(req.attribution);
  const clickWindow = windows.find((w) => w.event_type === "CLICK_THROUGH"), viewWindow = windows.find((w) => w.event_type === "VIEW_THROUGH");
  const action = (action_type: string, value: number | string): Record<string, string> => ({ action_type, value: String(value) });
  /** With windows asked for, Meta adds the click and view parts of each conversion beside the total. */
  const conversion = (action_type: string, total: number, fromViews: number, show: (n: number) => string): Record<string, string> => ({
    ...action(action_type, show(total)), ...(clickWindow ? { [`${clickWindow.window_days}d_click`]: show(total - fromViews) } : {}), ...(viewWindow && fromViews > 0 ? { [`${viewWindow.window_days}d_view`]: show(fromViews) } : {}),
  });
  const named = RESULT_ACTIONS[req.goal];
  const visits = req.goal === "traffic" ? row.results : row.landingPageViews;
  const engagement = row.likes + row.comments + row.shares + row.saves + row.linkClicks + row.videoStarts;
  const actions = [
    ["link_click", row.linkClicks], ...(req.goal === "traffic" ? [] : [["landing_page_view", visits], ["omni_landing_page_view", visits]]), ["add_to_cart", row.addToCarts], ["offsite_conversion.fb_pixel_add_to_cart", row.addToCarts],
    ["post_reaction", row.likes], ["comment", row.comments], ["post", row.shares], ["onsite_conversion.post_save", row.saves], ["follow", row.follows], ["post_engagement", engagement], ["page_engagement", engagement + row.follows],
    ["video_view", row.views3s],
  ].filter((a): a is [string, number] => Number(a[1]) > 0).map(([type, n]) => action(type, n));
  if (row.results > 0) actions.push(...named.map((type) => conversion(type, row.results, row.resultsFromViews, String)));
  const values = row.conversionValue > 0 && named.length > 0 ? named.map((type) => conversion(type, row.conversionValue, row.results > 0 ? (row.conversionValue * row.resultsFromViews) / row.results : 0, money)) : null;
  const indicator = req.goal === "awareness" ? "reach" : `actions:${named.at(-1) ?? "link_click"}`;
  const video = row.isVideo && req.granularity !== "hour";
  const views = (n: number): Record<string, string>[] => [action("video_view", n)];
  const hour = row.hour === null ? null : String(row.hour).padStart(2, "0");
  const people = req.granularity !== "hour";

  return compact({
    [ID_FIELD[req.level]]: row.externalId, account_currency: c.currency, impressions: String(row.impressions), clicks: String(row.clicks), spend: money(row.spend),
    reach: people ? String(row.reach) : undefined, frequency: people && row.reach > 0 ? ratio(row.impressions, row.reach).toFixed(6) : undefined,
    ctr: (ratio(row.clicks, row.impressions) * 100).toFixed(6), cpc: row.clicks > 0 ? ratio(row.spend, row.clicks).toFixed(6) : undefined, cpm: (ratio(row.spend, row.impressions) * 1000).toFixed(6),
    inline_link_clicks: row.linkClicks > 0 ? String(row.linkClicks) : undefined, inline_post_engagement: engagement > 0 ? String(engagement) : undefined,
    outbound_clicks: row.linkClicks > 0 ? [action("outbound_click", row.linkClicks)] : undefined,
    actions: actions.length > 0 ? actions : undefined, action_values: values,
    purchase_roas: values && req.goal === "sales" && row.spend > 0 ? [action("omni_purchase", ratio(row.conversionValue, row.spend).toFixed(6))] : undefined,
    results: row.results > 0 ? [{ indicator, values: [{ value: String(row.results), attribution_windows: ["default"] }] }] : undefined,
    cost_per_result: row.results > 0 ? [{ indicator, values: [{ value: ratio(row.spend, row.results).toFixed(6), attribution_windows: ["default"] }] }] : undefined,
    video_play_actions: video ? views(row.videoStarts) : undefined, video_continuous_2_sec_watched_actions: video ? views(row.views2s) : undefined, video_6_sec_watched_actions: video ? views(row.views6s) : undefined,
    video_thruplay_watched_actions: video ? views(row.p100) : undefined, video_avg_time_watched_actions: video ? [action("video_view", ratio(row.watchSeconds, row.videoStarts).toFixed(2))] : undefined,
    video_p25_watched_actions: video ? views(row.p25) : undefined, video_p50_watched_actions: video ? views(row.p50) : undefined, video_p75_watched_actions: video ? views(row.p75) : undefined, video_p100_watched_actions: video ? views(row.p100) : undefined,
    attribution_setting: windows.map((w) => `${w.window_days}d_${w.event_type === "VIEW_THROUGH" ? "view" : "click"}`).join("_"),
    date_start: req.granularity === "total" ? req.since : row.date, date_stop: req.granularity === "total" ? req.until : row.date,
    ...(hour ? { [HOURLY]: `${hour}:00:00 - ${hour}:59:59` } : {}), ...(req.breakdown && row.breakdownValue !== null ? breakdownColumns(req.breakdown, row.breakdownValue) : {}),
  });
}

export function writeReport(i: ReportWriteInput): unknown {
  const { page } = i;
  const last = page.number >= page.totalPages;
  return {
    data: i.rows.map((r) => insight(r, i)),
    paging: compact({ cursors: { before: cursor(page.number - 1), after: cursor(page.number) }, next: last ? undefined : `${i.call.request.url.replace(/&after=[^&]*$/, "")}&after=${cursor(page.number)}` }),
  };
}

export function readReport(raw: RawReport): ReportRecord[] {
  return asArray(asObject(raw.response).data).map((x) => {
    const fields = asObject(x);
    const hour = asText(fields[HOURLY]);
    return { externalId: text(fields[ID_FIELD[raw.level]]), date: text(fields.date_start), hour: hour === null ? null : Number(hour.slice(0, 2)), breakdownValue: raw.breakdown ? breakdownValue(raw.breakdown, fields) : null, fields };
  });
}
