import "server-only";
import type { AdditiveValues, Platform } from "@marketone/core";
import { ok, type Db } from "@marketone/core/db";
import type { Window } from "./ranges.ts";
import { PAGE, pages } from "./rpc.ts";

export type Dim = "platform" | "campaign" | "group" | "ad" | "date";
/** What a view looks at. Ids here have already been checked against the workspace. */
export interface Scope {
  workspaceId: string; source: "demo" | "live"; platforms: Platform[] | null;
  campaigns: string[] | null; group: string | null; ad: string | null; goal: string | null; format: string | null;
}
const COLUMNS = ["spend", "impressions", "clicks", "link_clicks", "results", "conversion_value", "video_starts", "video_views_short", "video_views_long", "video_p25", "video_p50", "video_p75", "video_p100", "watch_seconds", "engagement"] as const;
export interface MetricRow { platform: Platform | null; campaignId: string | null; groupId: string | null; adId: string | null; date: string | null; values: AdditiveValues; isFinal: boolean }

/** Sums from the dashboard totals, split by the dimensions asked for. One function behind every number on the results screen. */
export async function queryMetrics(db: Db, s: Scope, w: Window, dims: Dim[]): Promise<MetricRow[]> {
  const args = {
    p_workspace: s.workspaceId, p_source: s.source, p_since: w.since, p_until: w.until, p_dims: dims as string[],
    ...(s.platforms ? { p_platforms: s.platforms as string[] } : {}), ...(s.campaigns ? { p_campaigns: s.campaigns } : {}), ...(s.group ? { p_group: s.group } : {}), ...(s.ad ? { p_ad: s.ad } : {}),
    ...(s.goal ? { p_goal: s.goal } : {}), ...(s.format ? { p_format: s.format } : {}),
  };
  const first = ok(await db.rpc("metrics_query", args)) ?? [];
  const rows = first.length < PAGE ? first : await pages((from, to) => db.rpc("metrics_query", args).order("date").order("platform").order("campaign_id").order("group_id").order("ad_id").range(from, to));
  return rows.map((r) => ({
    platform: r.platform as Platform | null, campaignId: r.campaign_id, groupId: r.group_id, adId: r.ad_id, date: r.date,
    values: Object.fromEntries(COLUMNS.map((c) => [c, r[c] === null ? null : Number(r[c])])) as AdditiveValues, isFinal: r.is_final,
  }));
}

export interface ReachRow { platform: Platform; campaignId: string; level: "campaign" | "group" | "ad"; groupId: string | null; adId: string | null; rangeKey: string; reach: number; impressions: number }
/** People reached per object for the fixed periods the platforms were asked about. Never added together. */
export async function queryReach(db: Db, s: Scope, rangeKeys: string[]): Promise<ReachRow[]> {
  if (rangeKeys.length === 0) return [];
  type Raw = { platform: string; campaign_id: string; range_key: string; reach: number; impressions: number; platform_entities: { level: string; group_id: string | null; ad_id: string | null } };
  const rows = await pages<Raw>((from, to) => {
    let q = db.from("metric_reach").select("platform, campaign_id, range_key, reach, impressions, platform_entities!inner(level, group_id, ad_id)").eq("workspace_id", s.workspaceId).eq("source", s.source).in("range_key", rangeKeys);
    if (s.platforms) q = q.in("platform", s.platforms);
    if (s.campaigns) q = q.in("campaign_id", s.campaigns);
    if (s.ad) q = q.eq("platform_entities.ad_id", s.ad);
    else if (s.group) q = q.eq("platform_entities.group_id", s.group);
    return q.order("entity_id").order("range_key").range(from, to) as unknown as PromiseLike<{ data: Raw[] | null; error: { message: string } | null }>;
  });
  return rows.map((r) => ({
    platform: r.platform as Platform, campaignId: r.campaign_id, level: r.platform_entities.level as ReachRow["level"], groupId: r.platform_entities.group_id, adId: r.platform_entities.ad_id,
    rangeKey: r.range_key, reach: Number(r.reach), impressions: Number(r.impressions),
  }));
}
