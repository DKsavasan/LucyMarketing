import "server-only";
import {
  addDays, aggregate, dateInZone, daysBetween, parseInsightRules, PLATFORMS, SuccessTarget, type AdFormat, type Goal, type InsightAd, type InsightDay, type InsightInput, type InsightSlice, type PaceStart, type ParsedInsightRules,
  type PlainStatus, type Platform, type Problem,
} from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { benchmarkFor } from "@marketone/simulator";
import { routes } from "@/lib/routes.ts";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { connectionsFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { allocationsOf } from "./action-plan.ts";
import type { Allocation } from "./budget-math.ts";
import { queryMetrics, type Scope } from "./data.ts";
import { minimumBudget } from "./minimums.ts";
import { benchmarkRows, goalRows, industryRows, insightRuleRows, platformRows, rateOn, workspaceRow, type GoalRow } from "./reference.ts";
import { pages, resultsRpc } from "./rpc.ts";
import { pixelSilence } from "./silence.ts";
import { narrowTargeting } from "./split.ts";
import { asObject, groupBy, sum } from "./util.ts";

const CAMPAIGN = "id, brand_id, name, goal, status, currency, total_budget, target_cost, starts_on, ends_on, launched_at, landing_url, is_history, advanced, success:plan->successTarget" as const;
/** Days of audience slices looked at. Enough for a pattern, recent enough to still be true. */
const SLICE_DAYS = 30;

/** An ad runs on several platforms at once. The best state anywhere is how it is doing overall. */
const ORDER: PlainStatus[] = ["live", "learning", "in_review", "submitted", "created", "paused", "rejected", "error", "ended"];
export const combined = (statuses: PlainStatus[]): PlainStatus => ORDER.find((s) => statuses.includes(s)) ?? "created";

/** A saved target, in the workspace currency. Return on spend is a ratio and needs no conversion. */
export function targetOf(c: { goal: string; target_cost: number | null; success?: unknown }, rate: number): SuccessTarget | null {
  const saved = SuccessTarget.safeParse(c.success);
  const metric = saved.success ? saved.data.metric : c.goal === "awareness" ? "cpm_reach" : "cost_per_result";
  const value = saved.success ? saved.data.value : c.target_cost === null ? null : Number(c.target_cost);
  if (!value || value <= 0) return null;
  return { metric, value: metric === "roas" ? value : value * rate, label: saved.success ? saved.data.label : "" };
}

/** Where the spending plan counts from: the launch, or the last time a person changed the budget. */
export function countFrom(c: { launched_at: string; advanced: unknown }, rate: number): PaceStart {
  const set = asObject(asObject(c.advanced).budgetFrom), at = typeof set.at === "string" ? Date.parse(set.at) : NaN;
  return Number.isFinite(at) && typeof set.spent === "number" ? { at: new Date(at), spent: set.spent * rate } : { at: new Date(c.launched_at), spent: 0 };
}

export interface CampaignInput {
  input: InsightInput; rules: ParsedInsightRules; workspace: Row<"workspaces">; source: "demo" | "live"; goal: GoalRow;
  brandId: string; brandName: string; status: string; isHistory: boolean; launched: boolean; currency: string; rate: number; allocations: Allocation[]; country: string | null; industry: string | null;
  /** Least one audience may spend a day on each platform, in the workspace currency. */ minimums: Map<Platform, number>;
}

/** Everything the detectors need to know about one campaign, with all money in the workspace currency. Null for a campaign that has never run. */
export async function campaignInput(workspaceId: string, campaignId: string): Promise<CampaignInput | null> {
  const db = serviceDb();
  const c = ok(await db.from("campaigns").select(CAMPAIGN).eq("workspace_id", workspaceId).eq("id", campaignId).maybeSingle());
  if (!c || !c.launched_at) return null;
  const [workspace, source, now, platforms, goals, ruleRows, brand, groups, ads, entities, connections, allocations, left] = await Promise.all([
    workspaceRow(db, workspaceId), sourceFor(workspaceId), workspaceNow(workspaceId), platformRows(), goalRows(), insightRuleRows(),
    db.from("brands").select("id, name, card").eq("id", c.brand_id).maybeSingle().then(ok), db.from("audience_groups").select("id, name, is_test, targeting, status").eq("campaign_id", c.id).order("position").then(must),
    db.from("ads").select("id, name, group_id, format, status, judge_score").eq("campaign_id", c.id).then(must),
    pages<{ level: string; platform: string; ad_id: string | null; group_id: string | null; plain_status: string; review_reason: string | null }>((from, to) => db.from("platform_entities").select("level, platform, ad_id, group_id, plain_status, review_reason").eq("campaign_id", c.id).order("id").range(from, to)),
    connectionsFor(workspaceId), allocationsOf(c.id), db.from("campaign_platforms").select("platform").eq("campaign_id", c.id).eq("status", "excluded").then(must),
  ]);
  const goal = goals.find((g) => g.key === c.goal);
  if (!goal) return null;
  const rules = parseInsightRules(ruleRows), today = dateInZone(now, workspace.timezone), launchDay = dateInZone(new Date(c.launched_at), workspace.timezone);
  const rate = (await rateOn(c.currency, workspace.currency, today)) ?? 1;
  const scope: Scope = { workspaceId, source, platforms: null, campaigns: [c.id], group: null, ad: null, goal: null, format: null };
  const all = { since: addDays(launchDay, -1), until: addDays(today, 1) }, yesterday = addDays(today, -1);
  const fatigueDays = rules.params.ad_tiring?.fatigueDays ?? 7, recentFrom = addDays(today, -Math.max(7, 2 * fatigueDays));

  const [byPlatform, byAd, byGroupDay, byAdDay, frequency] = await Promise.all([
    queryMetrics(db, scope, all, ["platform"]), queryMetrics(db, scope, all, ["ad"]), queryMetrics(db, scope, all, ["group", "date"]), queryMetrics(db, scope, { since: recentFrom, until: yesterday }, ["ad", "platform", "date"]), dailyFrequency(c.id, source, recentFrom, yesterday),
  ]);

  const groupInfo = groups.map((g) => {
    const days = byGroupDay.filter((r) => r.groupId === g.id && (r.values.impressions ?? 0) > 0), first = days.map((d) => d.date!).sort()[0];
    return { id: g.id, name: g.name, isTest: g.is_test, daysLive: first ? daysBetween(first, today) : 0, lastWeek: aggregate(days.filter((d) => d.date! >= addDays(today, -7) && d.date! < today).map((d) => d.values)) };
  });
  const active = new Set(groups.filter((g) => g.status === "active").map((g) => g.id));
  // A new audience is always split off the one that spends the most, so only its slices are worth comparing
  const home = groupInfo.filter((g) => active.has(g.id) && !g.isTest).sort((a, b) => (b.lastWeek.spend ?? 0) - (a.lastWeek.spend ?? 0))[0];
  const slices = home && c.status === "live" ? await homeSlices(scope, home.id, groups.find((g) => g.id === home.id)?.targeting, addDays(today, -SLICE_DAYS), today) : [];

  const live = allocations.filter((a) => active.has(a.groupId) && a.daily > 0);
  // A platform somebody left out has nothing left to repair. It only counts for what it spent before
  const gone = new Set(left.map((l) => l.platform)), isOn = (p: string) => !gone.has(p);
  const onPlatform = [...new Set([...entities.map((e) => e.platform as Platform), ...live.map((a) => a.platform)])].filter((p) => isOn(p) || byPlatform.some((r) => r.platform === p)).sort((a, b) => PLATFORMS.indexOf(a) - PLATFORMS.indexOf(b));
  const minimums = new Map(await Promise.all(onPlatform.map(async (p) => [p, await minimumBudget(p, workspace.currency, today, connections.find((x) => x.platform === p)?.currency)] as const)));
  const adEntities = entities.filter((e) => e.level === "ad" && e.ad_id);
  const platformInputs = onPlatform.map((p) => {
    const own = live.filter((a) => a.platform === p), statuses = adEntities.filter((e) => e.platform === p).map((e) => e.plain_status as PlainStatus);
    return {
      platform: p, name: platforms.find((x) => x.key === p)?.name ?? p, status: combined(statuses), totals: aggregate(byPlatform.filter((r) => r.platform === p).map((r) => r.values)),
      dailyBudget: sum(own.map((a) => a.daily)) * rate, minDailyBudget: (minimums.get(p) ?? 0) * own.length,
    };
  });
  const statusesByAd = groupBy(adEntities, (e) => e.ad_id!), daysByAd = groupBy(byAdDay, (r) => r.adId!), totalsByAd = new Map(byAd.map((r) => [r.adId, r.values]));
  const adInputs: InsightAd[] = ads.filter((a) => statusesByAd.has(a.id) || totalsByAd.has(a.id)).map((a) => ({
    id: a.id, name: a.name, groupId: a.group_id, format: a.format as AdFormat, status: combined((statusesByAd.get(a.id) ?? []).map((e) => e.plain_status as PlainStatus)), totals: aggregate([totalsByAd.get(a.id) ?? {}]),
    daily: (daysByAd.get(a.id) ?? []).map((r): InsightDay => ({ date: r.date!, platform: r.platform!, values: r.values, frequency: frequency.get(`${a.id}|${r.platform}|${r.date}`) ?? null })),
  }));

  const card = asObject(brand?.card), audience = groups[0] ? asObject(groups[0].targeting) : {};
  const country = Array.isArray(audience.countries) && typeof audience.countries[0] === "string" ? audience.countries[0] : null;
  const industry = (await industryRows()).find((i) => i.key === card.industry)?.benchmark_key ?? null;
  const problems = c.status === "live" ? [...(await rejections()), ...connectionProblems(), ...(await silences())] : [];
  const target = targetOf(c, rate);

  return {
    rules, workspace, source, goal, brandId: c.brand_id, brandName: brand?.name ?? "", status: c.status, isHistory: c.is_history, launched: true, currency: c.currency, rate, allocations, country, industry, minimums,
    input: {
      now, timeZone: workspace.timezone,
      campaign: {
        id: c.id, name: c.name, goal: c.goal as Goal, currency: workspace.currency, words: { singular: goal.result_singular, plural: goal.result_plural }, targetCost: target && target.metric !== "roas" ? target.value : null,
        totalBudget: c.total_budget === null ? null : Number(c.total_budget) * rate, startsOn: c.starts_on && c.starts_on > launchDay ? c.starts_on : launchDay, endsOn: c.ends_on ?? addDays(today, 30), countFrom: countFrom({ launched_at: c.launched_at, advanced: c.advanced }, rate), landingUrl: c.landing_url,
      },
      platforms: platformInputs, groups: groupInfo.filter((g) => active.has(g.id)), ads: adInputs, slices, problems,
      normal: { conversionRate: await usualRate(onPlatform, c.goal as Goal, industry, country, platformInputs.map((p) => p.totals.link_clicks ?? 0)) },
      links: { campaign: routes.campaignResults(c.id), budget: `${routes.campaignResults(c.id)}&edit=budget`, connections: routes.connections, market: routes.market, copy: `${routes.plan(c.id)}?copy=goal` },
    },
  };

  async function rejections(): Promise<Problem[]> {
    const refused = adEntities.filter((e) => e.plain_status === "rejected" && isOn(e.platform));
    if (refused.length === 0) return [];
    // The publish screen may already have replaced it
    const runs = must(await db.from("publish_runs").select("rejection").eq("campaign_id", campaignId).not("rejection", "is", null));
    const settled = new Set(runs.flatMap((r) => (Array.isArray(r.rejection) ? r.rejection : [r.rejection])).map(asObject).filter((r) => r.status === "replaced" || r.status === "replacing").map((r) => `${r.adId}|${r.platform}`));
    return refused.filter((e) => !settled.has(`${e.ad_id}|${e.platform}`)).map((e) => {
      const ad = ads.find((a) => a.id === e.ad_id);
      const spare = ads.filter((a) => a.group_id === ad?.group_id && a.status === "runner_up" && a.format === ad.format).sort((a, b) => Number(b.judge_score ?? 0) - Number(a.judge_score ?? 0))[0];
      return { kind: "ad_rejected" as const, platform: e.platform as Platform, adId: e.ad_id!, adName: ad?.name ?? "an ad", reason: e.review_reason, replacementAdId: spare?.id ?? null };
    });
  }
  function connectionProblems(): Problem[] {
    return connections.filter((x) => onPlatform.includes(x.platform) && isOn(x.platform)).flatMap((x): Problem[] => {
      if (x.status === "expired" || x.status === "error" || x.status === "disconnected") return [{ kind: "connection_lost", platform: x.platform }];
      // A sign-in runs out on the real date, also where results follow a simulated clock
      const ends = x.row.connection_expires_at ? now.getTime() + Date.parse(x.row.connection_expires_at) - Date.now() : null;
      return ends === null ? [] : [{ kind: "connection_expiring", platform: x.platform, expiresAt: new Date(ends).toISOString() }];
    });
  }
  async function silences(): Promise<Problem[]> {
    if (c!.goal === "awareness" || c!.goal === "traffic") return [];
    const quiet = await pixelSilence({ workspaceId, source, platforms: onPlatform.filter(isOn), now });
    return quiet.map((q) => ({ kind: "pixel_silent" as const, platform: q.platform, silentHours: q.hours }));
  }
}

/** Views per person per day, as each platform reported it. Days and platforms are never added together. */
async function dailyFrequency(campaignId: string, source: string, since: string, until: string): Promise<Map<string, number>> {
  const rows = await pages<{ ad_id: string | null; platform: string; date: string; reach: number | null; impressions: number }>((from, to) =>
    serviceDb().from("metrics_daily").select("ad_id, platform, date, reach, impressions").eq("campaign_id", campaignId).eq("source", source).eq("level", "ad").gte("date", since).lte("date", until).gt("reach", 0).order("entity_id").order("date").range(from, to));
  return new Map(rows.filter((r) => r.ad_id && r.reach).map((r) => [`${r.ad_id}|${r.platform}|${r.date}`, Number(r.impressions) / Number(r.reach)]));
}

/** Slices of one audience that ads can really be aimed at. A finding nobody can act on is left out. */
async function homeSlices(s: Scope, groupId: string, targeting: unknown, since: string, until: string): Promise<InsightSlice[]> {
  const rows = await resultsRpc(serviceDb(), "breakdowns_query", { p_workspace: s.workspaceId, p_source: s.source, p_since: since, p_until: until, p_campaigns: s.campaigns, p_group: groupId });
  return rows.filter((r) => narrowTargeting(targeting, { [r.breakdown]: r.value }) !== null)
    .map((r) => ({ breakdown: r.breakdown, value: r.value, values: { spend: Number(r.spend), impressions: Number(r.impressions), link_clicks: Number(r.link_clicks), results: Number(r.results), conversion_value: Number(r.conversion_value) } }));
}

/** What share of clicks usually turns into results, weighed by where this campaign's clicks come from. */
async function usualRate(platforms: Platform[], goal: Goal, industry: string | null, country: string | null, clicks: number[]): Promise<number | null> {
  const rows = await benchmarkRows();
  const known = platforms.map((platform, i) => ({ clicks: Number(clicks[i] ?? 0), rate: benchmarkFor(rows, { platform, goal, industry, country, metric: "conversion_rate" })?.mid ?? null })).filter((k) => k.rate !== null && k.clicks > 0);
  const total = sum(known.map((k) => k.clicks));
  return total > 0 ? sum(known.map((k) => k.rate! * k.clicks)) / total : null;
}
