import "server-only";
import { dateInZone, Goal, targetMetricFor, type CampaignStatus, type Platform } from "@marketone/core";
import type { Db, Row } from "@marketone/core/db";
import { routes } from "@/lib/routes.ts";
import { workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { signedUrls } from "@/server/media.ts";
import { queryMetrics, queryReach } from "@/server/results/data.ts";
import { goalRows } from "@/server/results/reference.ts";
import { isArchived } from "./copies.ts";
import { platformRows } from "./inputs.ts";
import { planOf } from "./save.ts";

const STATUS: Record<CampaignStatus, string> = {
  draft: "Not started", planning: "Making the plan", plan_ready: "Plan ready", generating: "Making ads", review: "Ads to review", publishing: "Publishing", live: "Live", paused: "Paused", ended: "Ended", failed: "Needs a look",
};
/** The screen for where a campaign is. A failed one goes back to the last step that worked. */
export function campaignPath(c: { id: string; status: string; launched: boolean; hasAds: boolean; /** It was sent, and no platform runs any of it. */ refused?: boolean }): string {
  switch (c.status as CampaignStatus) {
    case "generating": case "review": return routes.campaignAds(c.id);
    case "publishing": return routes.publish(c.id);
    case "live": case "paused": return routes.campaignResults(c.id);
    // One that was stopped before any ad ran has no results to look at
    case "ended": return c.launched ? routes.campaignResults(c.id) : routes.publish(c.id);
    case "failed": return c.refused ? routes.publish(c.id) : c.launched ? routes.campaignResults(c.id) : c.hasAds ? routes.campaignAds(c.id) : routes.plan(c.id);
    default: return routes.plan(c.id);
  }
}

export interface CampaignSummary {
  id: string; name: string; goal: { key: Goal; label: string }; status: CampaignStatus; statusLabel: string; error: string | null; href: string;
  startsOn: string | null; endsOn: string | null; createdAt: string; updatedAt: string;
  currency: string; totalBudget: number | null; spend: number; /** 0 to 1 of the budget, or null without a budget. */ spent: number | null;
  platforms: { platform: Platform; name: string; color: string; status: string }[];
  /** Null until something has run. `results` counts people for awareness. */
  result: { results: number; word: string; cost: number | null; costLabel: string; target: number | null; onTarget: boolean | null } | null;
  ads: { total: number; waiting: number; approved: number };
  thumbnails: { adId: string; url: string }[];
  isExample: boolean; isTemplate: boolean; archived: boolean;
}
export interface ListOptions { archived?: boolean; templates?: boolean; limit?: number }
const SHOWN = ["image", "carousel_frame", "poster"];

/** Campaigns of one workspace, newest first, with one query per kind of detail however long the list is. */
export async function listCampaigns(workspace: Pick<Row<"workspaces">, "id" | "timezone">, source: "demo" | "live", o: ListOptions = {}, db: Db = serviceDb()): Promise<CampaignSummary[]> {
  const all = must(await db.from("campaigns").select("*").eq("workspace_id", workspace.id).eq("is_template", o.templates === true).order("created_at", { ascending: false }).order("id").limit(o.limit ?? 200));
  const rows = all.filter((c) => isArchived(c) === (o.archived === true));
  if (!rows.length) return [];
  const ids = rows.map((c) => c.id), ran = rows.filter((c) => c.launched_at), today = ran.length ? dateInZone(await workspaceNow(workspace.id), workspace.timezone || "UTC") : "";
  const scope = { workspaceId: workspace.id, source, platforms: null, campaigns: ran.map((c) => c.id), group: null, ad: null, goal: null, format: null };
  const aware = ran.filter((c) => c.goal === "awareness").map((c) => c.id);
  const [goals, platforms, used, ads, metrics, reach] = await Promise.all([
    goalRows(), platformRows(), db.from("campaign_platforms").select("campaign_id, platform, status").in("campaign_id", ids).neq("status", "excluded").then(must),
    db.from("ads").select("id, campaign_id, status, judge_rank").in("campaign_id", ids).not("status", "in", "(declined,archived,failed)").order("judge_rank", { nullsFirst: false }).order("created_at").then(must),
    ran.length ? queryMetrics(db, scope, { since: "2000-01-01", until: today }, ["campaign"]) : [], aware.length ? queryReach(db, { ...scope, campaigns: aware }, ["lifetime"]) : [],
  ]);
  const pictures = await thumbnails(db, ids, ads);
  return rows.map((c) => {
    const goal = goals.find((g) => g.key === c.goal), key = Goal.parse(c.goal), m = metrics.find((x) => x.campaignId === c.id), spend = Number(m?.values.spend ?? 0);
    const mine = ads.filter((a) => a.campaign_id === c.id), plan = planOf(c), budget = c.total_budget === null ? null : Number(c.total_budget), target = c.target_cost === null ? null : Number(c.target_cost);
    const byReach = targetMetricFor(key) === "cpm_reach";
    const people = reach.filter((r) => r.campaignId === c.id && r.level === "campaign").reduce((s, r) => s + r.reach, 0);
    const results = byReach ? people : Number(m?.values.results ?? 0), cost = results > 0 ? (spend / results) * (byReach ? 1000 : 1) : null;
    const chosen = used.filter((u) => u.campaign_id === c.id), order = plan?.platforms.map((p) => p.platform as string) ?? [];
    return {
      id: c.id, name: c.name, goal: { key, label: goal?.label ?? c.goal }, status: c.status as CampaignStatus, statusLabel: c.status === "ended" && !c.launched_at ? "Stopped" : STATUS[c.status as CampaignStatus] ?? c.status, error: c.status === "failed" ? c.error : null,
      href: campaignPath({ id: c.id, status: c.status, launched: c.launched_at !== null, hasAds: mine.length > 0, refused: chosen.some((u) => u.status === "failed") }), startsOn: c.starts_on, endsOn: c.ends_on, createdAt: c.created_at, updatedAt: c.updated_at,
      currency: c.currency, totalBudget: budget, spend, spent: budget ? spend / budget : null,
      platforms: platforms.filter((p) => chosen.some((u) => u.platform === p.key)).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).map((p) => ({ platform: p.key as Platform, name: p.name, color: p.color, status: chosen.find((u) => u.platform === p.key)?.status ?? "planned" })),
      result: spend > 0 ? { results, word: results === 1 ? goal?.result_singular ?? "result" : goal?.result_plural ?? "results", cost, costLabel: goal?.cost_label ?? "Cost per result", target, onTarget: cost !== null && target !== null ? cost <= target : null } : null,
      ads: { total: mine.length, waiting: mine.filter((a) => a.status === "ready").length, approved: mine.filter((a) => a.status === "approved").length },
      thumbnails: pictures.get(c.id) ?? [], isExample: c.is_history, isTemplate: c.is_template, archived: isArchived(c),
    };
  });
}

/** Up to three pictures per campaign, best ads first. */
async function thumbnails(db: Db, campaignIds: string[], ads: { id: string; campaign_id: string; status: string }[]): Promise<Map<string, { adId: string; url: string }[]>> {
  const picked = campaignIds.flatMap((id) => { const mine = ads.filter((a) => a.campaign_id === id); return [...mine.filter((a) => a.status === "approved"), ...mine.filter((a) => a.status !== "approved")].slice(0, 6); });
  const files: { ad_id: string | null; storage_path: string | null; kind: string; aspect: string | null; position: number }[] = [];
  for (let i = 0; i < picked.length; i += 150) files.push(...must(await db.from("assets").select("ad_id, storage_path, kind, aspect, position").in("ad_id", picked.slice(i, i + 150).map((a) => a.id)).eq("status", "ready").in("kind", SHOWN).not("storage_path", "is", null).order("position").order("id")));
  // A square or 4:5 picture crops best into a small tile
  const rank = (f: (typeof files)[number]) => (f.aspect === "1:1" ? 0 : f.aspect === "4:5" ? 1 : 2) + f.position * 10;
  const best = new Map<string, string>();
  for (const ad of picked) { const f = files.filter((x) => x.ad_id === ad.id).sort((a, b) => rank(a) - rank(b))[0]; if (f?.storage_path) best.set(ad.id, f.storage_path); }
  const urls = await signedUrls([...best.values()]), out = new Map<string, { adId: string; url: string }[]>();
  for (const ad of picked) {
    const url = urls[best.get(ad.id) ?? ""], list = out.get(ad.campaign_id) ?? [];
    if (url && list.length < 3) out.set(ad.campaign_id, [...list, { adId: ad.id, url }]);
  }
  return out;
}

export async function pathFor(campaign: Pick<Row<"campaigns">, "id" | "status" | "launched_at">, db: Db = serviceDb()): Promise<string> {
  const hasAds = campaign.status === "failed" && !campaign.launched_at ? (ok(await db.from("ads").select("id").eq("campaign_id", campaign.id).limit(1)) ?? []).length > 0 : false;
  const refused = campaign.status === "failed" ? (ok(await db.from("campaign_platforms").select("platform").eq("campaign_id", campaign.id).eq("status", "failed").limit(1)) ?? []).length > 0 : false;
  return campaignPath({ id: campaign.id, status: campaign.status, launched: campaign.launched_at !== null, hasAds, refused });
}
