import { randomUUID } from "node:crypto";
import { addDays, eachDay, PLATFORMS, type Goal, type Platform, type ReportRequest } from "@marketone/core";
import { createConnector, demoExternalId, type DemoBackend, type SimRow } from "@marketone/connectors";
import { must, ok } from "@marketone/core/db";
import { admin, makePerson, type Person } from "../support/db.ts";

/** What the stand-in ad platforms answer. Tests change these and pull again. */
export const platformWorld: { now: Date; per: (externalId: string, date: string) => Partial<SimRow>; reach: (externalId: string, days: number) => number; calls: ReportRequest[]; status: Map<string, { phase: "live" | "rejected" | "paused" | "learning"; reason: string | null }>; skip: Set<string> } = {
  now: new Date(), per: () => ({}), reach: () => 0, calls: [], status: new Map(), skip: new Set(),
};
const ROW = {
  spend: 12.5, impressions: 2000, reach: 1600, clicks: 60, linkClicks: 40, results: 4, resultsFromViews: 0, conversionValue: 0, videoStarts: 1500, views2s: 700, views3s: 600, views5s: 400, views6s: 350, p25: 500, p50: 300, p75: 200, p100: 120, watchSeconds: 4500,
  likes: 10, comments: 2, shares: 3, saves: 1, follows: 1, landingPageViews: 30, addToCarts: 0, isVideo: true,
};
const SLICES: Record<string, string[]> = { age: ["25-34", "35-44"], gender: ["female", "male"] };
export const backend: DemoBackend = {
  now: async () => platformWorld.now,
  status: async (_w, _p, ids) => ids.map((externalId) => ({ externalId, level: "ad" as const, ...(platformWorld.status.get(externalId) ?? { phase: "live" as const, reason: null }) })),
  performance: async (_w, _p, req) => {
    platformWorld.calls.push(req);
    const ids = req.externalIds ?? [];
    const base = (externalId: string, date: string) => ({ ...ROW, ...platformWorld.per(externalId, date) });
    const row = (externalId: string, date: string, over: Partial<SimRow> = {}): SimRow => ({ externalId, level: req.level, date, hour: null, breakdownValue: null, ...base(externalId, date), ...over });
    const days = eachDay(req.since, req.until).filter((d) => !platformWorld.skip.has(d));
    if (req.granularity === "total") return ids.map((id) => row(id, req.since, { reach: platformWorld.reach(id, days.length), impressions: 2000 * days.length, spend: 12.5 * days.length }));
    if (req.granularity === "hour") return ids.flatMap((id) => days.flatMap((d) => [9, 10].map((hour) => row(id, d, { hour, spend: 6.25, impressions: 1000, linkClicks: 20, results: 2 }))));
    if (req.breakdown) return (SLICES[req.breakdown] ?? ["other"]).flatMap((breakdownValue, n, all) => ids.flatMap((id) => days.map((d) => row(id, d, { breakdownValue, spend: 12.5 / all.length, impressions: 2000 / all.length, linkClicks: 40 / all.length, results: n === 0 ? 3 : 1 }))));
    return ids.flatMap((id) => days.map((d) => row(id, d)));
  },
};

export interface Made { person: Person; workspaceId: string; brandId: string; campaignId: string; groups: string[]; ads: { id: string; groupId: string }[]; entity: (p: Platform, level: "campaign" | "group" | "ad", id?: string) => string; launchDay: string }

/** One running campaign with two audiences, two ads each, on the platforms given. Everything belongs to a workspace made for the test. */
export async function makeCampaign(o: { label: string; platforms?: readonly Platform[]; goal?: Goal; daysLive?: number; accountCurrency?: string; target?: number | null; daily?: number; person?: Person; groups?: number }): Promise<Made> {
  const person = o.person ?? (await makePerson(o.label)), workspaceId = person.workspaceId, platforms = o.platforms ?? PLATFORMS, goal = o.goal ?? "leads", now = new Date();
  platformWorld.now = now;
  const launched = new Date(now.getTime() - (o.daysLive ?? 5) * 86_400_000), day = launched.toISOString().slice(0, 10);
  const brandId = randomUUID(), campaignId = randomUUID();
  ok(await admin.from("workspaces").update({ ads_mode: "demo" }).eq("id", workspaceId));
  ok(await admin.from("brands").insert({ id: brandId, workspace_id: workspaceId, name: "Tidewell", url: "https://example.com", status: "ready", card: { industry: "other" } }));
  ok(await admin.from("campaigns").insert({ id: campaignId, workspace_id: workspaceId, brand_id: brandId, name: "Spring", goal, status: "live", currency: "GBP", total_budget: 3000, target_cost: o.target === undefined ? 5 : o.target, starts_on: day, ends_on: addDays(day, Math.max(30, (o.daysLive ?? 5) + 10)), launched_at: launched.toISOString() }));
  const groups = Array.from({ length: o.groups ?? 2 }, () => randomUUID());
  ok(await admin.from("audience_groups").insert(groups.map((id, n) => ({ id, workspace_id: workspaceId, campaign_id: campaignId, name: `Audience ${n + 1}`, description: "People nearby", brief: {}, panel_key: `p${n}`, position: n, budget_share: 1 / groups.length, targeting: { countries: ["GB"], cities: [], ageMin: 18, ageMax: 65, genders: [], languages: [], interests: [], keywords: [], communities: [], broad: true } }))));
  const ads = groups.flatMap((groupId) => [0, 1].map(() => ({ id: randomUUID(), groupId })));
  ok(await admin.from("ads").insert(ads.map((a, n) => ({ id: a.id, workspace_id: workspaceId, brand_id: brandId, campaign_id: campaignId, group_id: a.groupId, name: `Ad ${n + 1}`, format: "video", status: "approved", judge_score: 60 + n }))));
  ok(await admin.from("budget_allocations").insert(groups.flatMap((group_id) => platforms.map((platform) => ({ campaign_id: campaignId, group_id, platform, workspace_id: workspaceId, daily_budget: o.daily ?? 30 })))));
  const id = (p: Platform, level: "campaign" | "group" | "ad", own: string = campaignId) => demoExternalId(p, level, `${level}-${own}`);
  for (const platform of platforms) {
    const existing = ok(await admin.from("ad_connections").select("id").eq("workspace_id", workspaceId).eq("platform", platform).maybeSingle()), connection_id = existing?.id ?? randomUUID();
    const { token: _t, tokenExpiresAt: _e, ...draft } = await createConnector(platform, "demo", { backend, sleep: async () => undefined, latency: null }).connect({ workspaceName: "T", brandName: "Tidewell", currency: o.accountCurrency ?? "GBP", timezone: "Europe/London", seed: 1 });
    if (!existing) must(await admin.from("ad_connections").insert({ id: connection_id, workspace_id: workspaceId, platform, mode: "demo", external_account_id: draft.accountId, account_name: "Tidewell", currency: o.accountCurrency ?? "GBP", timezone: "Europe/London", extra: draft.extra as never, scopes: draft.scopes }).select("id"));
    ok(await admin.from("campaign_platforms").insert({ campaign_id: campaignId, platform, workspace_id: workspaceId, connection_id, objective: "x", status: "live" }));
    const base = { workspace_id: workspaceId, campaign_id: campaignId, platform, connection_id, plain_status: "live" };
    ok(await admin.from("platform_entities").insert([
      { ...base, level: "campaign", external_id: id(platform, "campaign"), parent_external_id: null, group_id: null, ad_id: null },
      ...groups.map((g) => ({ ...base, level: "group", external_id: id(platform, "group", g), parent_external_id: id(platform, "campaign"), group_id: g, ad_id: null })),
      ...ads.map((a) => ({ ...base, level: "ad", external_id: id(platform, "ad", a.id), parent_external_id: id(platform, "group", a.groupId), group_id: a.groupId, ad_id: a.id })),
    ]));
  }
  return { person, workspaceId, brandId, campaignId, groups, ads, entity: id, launchDay: day };
}
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
export async function rowsOf(table: "metrics_daily" | "metrics_rollup_daily" | "metrics_hourly" | "metric_breakdowns_daily" | "metric_reach" | "metrics_raw" | "metric_pulls", workspaceId: string) {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) { const rows = must(await admin.from(table).select("*").eq("workspace_id", workspaceId).order(table === "metric_reach" ? "entity_id" : table === "metrics_rollup_daily" ? "ad_id" : table === "metrics_hourly" ? "entity_id" : "id").range(from, from + 999)); out.push(...(rows as Record<string, unknown>[])); if (rows.length < 1000) return out; }
}
export const total = (rows: Record<string, unknown>[], key: string) => Math.round(rows.reduce((s, r) => s + Number(r[key] ?? 0), 0) * 1e4) / 1e4;
