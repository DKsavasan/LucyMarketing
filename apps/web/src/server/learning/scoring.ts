import "server-only";
import {
  addDays, aggregate, brandBaseline, dateInZone, isDayFinal, parseInsightRules, scoreOutcome, type AdditiveValues, type AdFormat, type AdTraits, type Baseline, type Goal, type OutcomeScore, type Platform, type RangeReach,
} from "@marketone/core";
import { benchmarkFor } from "@marketone/simulator";
import { sourceFor } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { currentRates, publishedCosts } from "@/server/plan/inputs.ts";
import { queryMetrics, type Scope } from "@/server/results/data.ts";
import { targetOf } from "@/server/results/input.ts";
import { benchmarkRows, industryRows, insightRuleRows, platformRows, rateOn } from "@/server/results/reference.ts";
import { pages } from "@/server/results/rpc.ts";
import { asObject, groupBy } from "@/server/results/util.ts";

/** How far back a brand's own average looks. Older prices say little about today's. */
const BASELINE_DAYS = 365;

export interface LearningAd { id: string; name: string; groupId: string; format: AdFormat; traits: Partial<AdTraits> | null; conceptId: string | null; judgeScore: number | null; judgeRank: number | null; explores: boolean }
export interface AdDay { adId: string; platform: Platform; date: string; values: AdditiveValues }
export interface CampaignFacts {
  workspaceId: string; source: "demo" | "live"; branch: "demo" | "main"; currency: string; timezone: string; now: Date; today: string;
  campaign: { id: string; brandId: string; name: string; goal: Goal; ended: boolean; launchedAt: string; request: string | null };
  ads: Map<string, LearningAd>; days: AdDay[]; target: number | null; minSpendMultiple: number;
  /** Days are counted in the ad account's own time zone, and each platform keeps correcting its numbers for a different time. */
  platforms: Map<Platform, { timeZone: string; correctionWindowDays: number }>;
}

/** One campaign's ads, their daily numbers and what they are measured against. Null when it has never run. */
export async function campaignFacts(workspaceId: string, campaignId: string, now: Date): Promise<CampaignFacts | null> {
  const db = serviceDb();
  const c = ok(await db.from("campaigns").select("id, brand_id, name, goal, status, currency, target_cost, launched_at, ended_at, request_text, success:plan->successTarget").eq("workspace_id", workspaceId).eq("id", campaignId).maybeSingle());
  if (!c?.launched_at) return null;
  const [workspace, source, platforms, rules, ads, entities] = await Promise.all([
    db.from("workspaces").select("currency, timezone, memory_branch").eq("id", workspaceId).single().then(must), sourceFor(workspaceId), platformRows(), insightRuleRows(),
    db.from("ads").select("id, name, group_id, format, traits, concept_id, judge_score, judge_rank, explores").eq("campaign_id", campaignId).then(must),
    db.from("platform_entities").select("platform, ad_connections (timezone)").eq("campaign_id", campaignId).eq("level", "campaign").then(must),
  ]);
  const today = dateInZone(now, workspace.timezone), rate = (await rateOn(c.currency, workspace.currency, today)) ?? 1, target = targetOf(c, rate);
  const scope: Scope = { workspaceId, source, platforms: null, campaigns: [campaignId], group: null, ad: null, goal: null, format: null };
  const rows = await queryMetrics(db, scope, { since: addDays(dateInZone(new Date(c.launched_at), workspace.timezone), -1), until: addDays(today, 1) }, ["ad", "platform", "date"]);
  const silent = await neverReported(campaignId, source, rows);
  const zoneOf = (p: string) => (entities.find((e) => e.platform === p)?.ad_connections as { timezone: string | null } | null)?.timezone || workspace.timezone;
  return {
    workspaceId, source, branch: workspace.memory_branch as "demo" | "main", currency: workspace.currency, timezone: workspace.timezone, now, today,
    campaign: { id: c.id, brandId: c.brand_id, name: c.name, goal: c.goal as Goal, ended: c.status === "ended" || (!!c.ended_at && new Date(c.ended_at) <= now), launchedAt: c.launched_at, request: c.request_text },
    ads: new Map(ads.map((a) => [a.id, {
      id: a.id, name: a.name, groupId: a.group_id, format: a.format as AdFormat, traits: a.traits as Partial<AdTraits> | null, conceptId: a.concept_id,
      judgeScore: a.judge_score === null ? null : Number(a.judge_score), judgeRank: a.judge_rank, explores: a.explores,
    }])),
    days: rows.filter((r) => r.adId && r.platform && r.date && ((r.values.impressions ?? 0) > 0 || (r.values.spend ?? 0) > 0)).map((r) => ({ adId: r.adId!, platform: r.platform!, date: r.date!, values: silent.has(`${r.adId}|${r.platform}`) ? { ...r.values, results: null } : r.values })),
    // Return on spend is a target without a price, so the usual cost per result stands in for it
    target: target && target.metric !== "roas" ? target.value : null, minSpendMultiple: parseInsightRules(rules).params.winner_found?.minSpendMultipleOfTarget ?? 2,
    platforms: new Map(platforms.map((p) => [p.key as Platform, { timeZone: zoneOf(p.key), correctionWindowDays: p.correction_window_days }])),
  };
}

/** Totals hold 0 where a platform never said anything about results, for example without a pixel. The daily rows still know the difference. */
async function neverReported(campaignId: string, source: string, rows: { adId: string | null; platform: string | null; values: AdditiveValues }[]): Promise<Set<string>> {
  const empty = [...groupBy(rows.filter((r) => r.adId), (r) => `${r.adId}|${r.platform}`)].filter(([, days]) => days.every((d) => !d.values.results)).map(([key]) => key);
  if (empty.length === 0) return new Set();
  const ids = [...new Set(empty.map((k) => k.split("|")[0]!))], said = new Map<string, boolean>();
  for (const r of await pages<{ ad_id: string | null; platform: string; results: number | null }>((from, to) => serviceDb().from("metrics_daily").select("ad_id, platform, results").eq("campaign_id", campaignId).eq("source", source).eq("level", "ad").in("ad_id", ids).order("id").range(from, to))) {
    const key = `${r.ad_id}|${r.platform}`;
    said.set(key, (said.get(key) ?? false) || r.results !== null);
  }
  return new Set(empty.filter((k) => said.get(k) === false));
}

export interface Runs { adId: string; platform: Platform; days: AdDay[]; first: string; last: string }
/** Each ad on each platform, from the first day it was shown there. */
export function runsOf(f: CampaignFacts): Runs[] {
  return [...groupBy(f.days.filter((d) => f.ads.has(d.adId)), (d) => `${d.adId}|${d.platform}`).values()].map((days) => {
    const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
    return { adId: sorted[0]!.adId, platform: sorted[0]!.platform, days: sorted, first: sorted[0]!.date, last: sorted.at(-1)!.date };
  });
}

/** A platform that never reported results for this ad is not the same as no results. */
export function valuesUntil(days: readonly AdDay[], until: string): AdditiveValues {
  const own = days.filter((d) => d.date <= until), total = aggregate(own.map((d) => d.values));
  return own.some((d) => d.values.results !== null && d.values.results !== undefined) ? total : { ...total, results: null };
}

export interface Baselines { (adId: string, platform: Platform): { brand: Baseline; benchmark: Baseline | null } }
/** The brand's other ads on the same platform with the same goal, and the published figures for its kind of business. */
export async function baselinesFor(f: CampaignFacts): Promise<Baselines> {
  const db = serviceDb(), { goal, brandId } = f.campaign;
  const [own, brand, group, rows, rates, industries] = await Promise.all([
    pages<{ id: string }>((from, to) => db.from("campaigns").select("id").eq("workspace_id", f.workspaceId).eq("brand_id", brandId).eq("goal", goal).not("launched_at", "is", null).order("id").range(from, to)),
    db.from("brands").select("card").eq("id", brandId).eq("workspace_id", f.workspaceId).maybeSingle().then(ok), db.from("audience_groups").select("targeting").eq("campaign_id", f.campaign.id).order("position").limit(1).maybeSingle().then(ok),
    benchmarkRows(), currentRates(), industryRows(),
  ]);
  const history = own.length ? await queryMetrics(db, { workspaceId: f.workspaceId, source: f.source, platforms: null, campaigns: own.map((c) => c.id), group: null, ad: null, goal: null, format: null }, { since: addDays(f.today, -BASELINE_DAYS), until: addDays(f.today, 1) }, ["ad", "platform"]) : [];
  const countries = asObject(group?.targeting).countries, country = Array.isArray(countries) && typeof countries[0] === "string" ? countries[0] : null;
  const industry = industries.find((x) => x.key === asObject(brand?.card).industry)?.benchmark_key ?? null;
  const costs = publishedCosts(rows, { goal, industry, country, currency: f.currency }, rates);
  const rate = (platform: Platform, metric: "ctr" | "hook_rate") => benchmarkFor(rows, { platform, metric, industry, goal, country })?.mid ?? null;
  const published = new Map<Platform, Baseline | null>();
  return (adId, platform) => {
    if (!published.has(platform)) {
      const b: Baseline = { costPerResult: costs[platform]?.mid ?? null, ctr: rate(platform, "ctr"), hookRate: rate(platform, "hook_rate"), results: 0 };
      published.set(platform, b.costPerResult === null && b.ctr === null && b.hookRate === null ? null : b);
    }
    return { brand: brandBaseline(goal, history.filter((h) => h.platform === platform && h.adId !== adId).map((h) => h.values)), benchmark: published.get(platform) ?? null };
  };
}

export function scoreRun(f: CampaignFacts, base: Baselines, run: Pick<Runs, "adId" | "platform" | "days">, until: string, reach: RangeReach | null = null): OutcomeScore {
  return scoreOutcome({
    goal: f.campaign.goal, isVideo: f.ads.get(run.adId)?.format === "video", values: valuesUntil(run.days, until), reach, ...base(run.adId, run.platform),
    targetCost: f.target, minSpendMultiple: f.minSpendMultiple, isFinal: finalOn(f, run.platform, until),
  });
}
export const finalOn = (f: CampaignFacts, platform: Platform, date: string): boolean => {
  const p = f.platforms.get(platform);
  return isDayFinal(date, { now: f.now, timeZone: p?.timeZone ?? f.timezone, correctionWindowDays: p?.correctionWindowDays ?? 28 });
};
