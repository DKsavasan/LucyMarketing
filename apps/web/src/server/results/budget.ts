import "server-only";
import { addDays, AutopilotSettings, benchmarkPrior, dateInZone, judgedResults, suggestMoves, traitIndex, type AdTraits, type BudgetArm, type BudgetMove, type Goal, type InsightDraft, type Platform, type Prior } from "@marketone/core";
import { benchmarkFor } from "@marketone/simulator";
import { workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { recallFor } from "@/server/learning/recall.ts";
import { queryMetrics } from "./data.ts";
import { campaignInput, type CampaignInput } from "./input.ts";
import { budgetKey } from "./insights.ts";
import { minimumBudget } from "./minimums.ts";
import { benchmarkRows, rateOn } from "./reference.ts";
import { storeInsights } from "./store.ts";
import { resultsDb } from "./tables.ts";
import { groupBy, sum } from "./util.ts";

const EVERY_HOURS = 4;
/** Older results say less about what a budget buys now. */
const LOOK_BACK = 30;

/** Weighs every running budget again, at most once every few hours on the workspace's own clock. */
export async function reviewBudgets(i: { workspaceId: string; campaignIds?: string[] }): Promise<{ reviewed: number; moves: number }> {
  const db = serviceDb(), now = await workspaceNow(i.workspaceId);
  let q = db.from("campaigns").select("id").eq("workspace_id", i.workspaceId).eq("status", "live").eq("is_history", false).not("launched_at", "is", null);
  if (i.campaignIds) q = q.in("id", i.campaignIds);
  const live = must(await q).map((c) => c.id);
  if (live.length === 0) return { reviewed: 0, moves: 0 };
  const last = new Map(must(await resultsDb(db).from("budget_reviews").select("campaign_id, reviewed_at").in("campaign_id", live)).map((r) => [r.campaign_id, Date.parse(r.reviewed_at)]));
  // A demo reset turns the clock back, so a review "in the future" counts as none
  const due = live.filter((id) => { const at = last.get(id); return at === undefined || at > now.getTime() || now.getTime() - at >= EVERY_HOURS * 3_600_000; });
  let moves = 0;
  for (const campaignId of due) {
    moves += await reviewCampaign(i.workspaceId, campaignId);
    ok(await resultsDb(db).from("budget_reviews").upsert({ campaign_id: campaignId, workspace_id: i.workspaceId, reviewed_at: now.toISOString() }, { onConflict: "campaign_id" }));
  }
  return { reviewed: due.length, moves };
}

async function reviewCampaign(workspaceId: string, campaignId: string): Promise<number> {
  const c = await campaignInput(workspaceId, campaignId);
  if (!c) return 0;
  const found = await budgetMoves(c);
  const drafts = found.map(({ move, arms }): InsightDraft => ({
    kind: "better_platform", severity: "info", campaignId, groupId: arms.to.groupId ?? null, platform: arms.to.platform, what: `${arms.to.name} brings ${c.input.campaign.words.plural} for less than ${arms.from.name}.`, why: move.reason,
    moneyAtStake: move.moneyAtStake, actionLabel: move.label, action: move.action, evidence: [arms.to, arms.from].map((a) => evidence(c, a)), dedupeKey: `${budgetKey(campaignId)}:${move.from}:${move.to}`,
  }));
  await storeInsights({ workspaceId, campaignId, brandId: c.brandId, brandName: c.brandName, source: c.source, now: c.input.now, drafts, owns: (key) => key.startsWith(`${budgetKey(campaignId)}:`) });
  return drafts.length;
}

const evidence = (c: CampaignInput, a: BudgetArm) => {
  const { currency, words, goal } = c.input.campaign, money = new Intl.NumberFormat("en", { style: "currency", currency }).format(a.spend);
  const count = goal === "awareness" ? `${Math.round(a.results * 1000).toLocaleString("en")} views` : `${Math.round(a.results).toLocaleString("en")} ${Math.round(a.results) === 1 ? words.singular : words.plural}`;
  return { label: a.name, value: `${count} for ${money}` };
};

/**
 * Thompson sampling over every audience on every platform: each budget starts from what is usual for its platform, learns from its own results, and money
 * moves towards the one most likely to be cheaper. The same evidence on the same day always gives the same answer.
 */
export async function budgetMoves(c: CampaignInput): Promise<{ move: BudgetMove; arms: { from: BudgetArm; to: BudgetArm } }[]> {
  const { input, rules, workspace } = c, rule = rules.params.better_platform, goal = input.campaign.goal;
  if (!rule) return [];
  const today = dateInZone(input.now, input.timeZone), groups = new Map(input.groups.map((g) => [g.id, g]));
  const own = c.allocations.filter((a) => a.daily > 0 && groups.has(a.groupId));
  if (own.length < 2) return [];
  const rows = await queryMetrics(serviceDb(), { workspaceId: workspace.id, source: c.source, platforms: null, campaigns: [input.campaign.id], group: null, ad: null, goal: null, format: null }, { since: addDays(today, -LOOK_BACK), until: addDays(today, 1) }, ["platform", "group"]);
  const running = await runningGroups(input.campaign.id), learned = await learnedIndex(c, [...new Set(own.map((a) => a.platform))]);
  const severalGroups = new Set(own.map((a) => a.groupId)).size > 1, severalPlatforms = new Set(own.map((a) => a.platform)).size > 1;
  const priors = new Map(await Promise.all([...new Set(own.map((a) => a.platform))].map(async (p) => [p, { prior: await priorFor(c, p, goal, today), least: await minimumBudget(p, workspace.currency, today) }] as const)));
  const arms = own.map((a): BudgetArm => {
    const totals = rows.find((r) => r.platform === a.platform && r.groupId === a.groupId)?.values ?? {}, platform = input.platforms.find((p) => p.platform === a.platform)?.name ?? a.platform, group = groups.get(a.groupId)!;
    const daily = a.daily * c.rate, { prior: usual, least } = priors.get(a.platform)!;
    // Ads built from what worked for this brand before are expected to cost less, and the other way round
    const prior = usual && { ...usual, costPerResult: usual.costPerResult / (learned.get(`${a.platform}.${a.groupId}`) ?? 1) };
    return {
      id: `${a.platform}.${a.groupId}`, platform: a.platform, groupId: a.groupId, name: !severalGroups ? platform : severalPlatforms ? `${group.name} on ${platform}` : group.name, spend: totals.spend ?? 0, results: judgedResults(goal, totals), prior,
      // The test audience keeps its budget: it exists to try things, not to win
      dailyBudget: daily, minDailyBudget: Math.max(least, daily * (1 - (rule.maxMoveShare ?? 1))), live: running.has(`${a.platform}.${a.groupId}`) && !group.isTest,
    };
  });
  // Sized to the limit, so Autopilot can make the whole move instead of refusing it
  const autopilot = AutopilotSettings.parse(workspace.autopilot), room = autopilot.enabled ? autopilot.maxDailyMovePerPlatform : Infinity;
  const moves = suggestMoves(arms, {
    currency: workspace.currency, words: input.campaign.words, targetCost: input.campaign.targetCost, minSpendMultiple: rule.minSpendMultipleOfTarget, maxMovePerPlatform: room, seed: `${input.campaign.id}:${today}`,
    ...(rule.minConfidence === undefined ? {} : { minConfidence: rule.minConfidence }),
  });
  const armOf = (id: string) => arms.find((a) => a.id === id)!;
  return moves.map((move) => ({ move, arms: { from: armOf(move.from), to: armOf(move.to) } }));
}

async function runningGroups(campaignId: string): Promise<Set<string>> {
  const rows = must(await serviceDb().from("platform_entities").select("platform, group_id").eq("campaign_id", campaignId).eq("level", "ad").in("plain_status", ["live", "learning"]).limit(1000));
  return new Set(rows.map((r) => `${r.platform}.${r.group_id}`));
}

/** How the traits of the ads running in each audience did for this brand before: 1 is average, 1.2 is a fifth better. Empty without past results. */
async function learnedIndex(c: CampaignInput, platforms: Platform[]): Promise<Map<string, number>> {
  const { id, goal } = c.input.campaign;
  const { recall } = await recallFor({ workspaceId: c.workspace.id, brandId: c.brandId, audience: "", platforms, goal });
  if (!recall) return new Map();
  const rows = must(await serviceDb().from("platform_entities").select("platform, group_id, ads (traits)").eq("campaign_id", id).eq("level", "ad").in("plain_status", ["live", "learning"]).limit(1000));
  const found = groupBy(rows.filter((r) => r.group_id && r.ads?.traits), (r) => `${r.platform}.${r.group_id}`);
  return new Map([...found].map(([key, own]) => [key, sum(own.map((r) => traitIndex(r.ads!.traits as unknown as AdTraits, recall, r.platform as Platform).index)) / own.length]));
}

/** What a result usually costs on this platform, in the workspace currency. Worth about two results of evidence, so real results soon outweigh it. */
async function priorFor(c: CampaignInput, platform: Platform, goal: Goal, today: string): Promise<Prior | null> {
  const awareness = goal === "awareness";
  const found = benchmarkFor(await benchmarkRows(), { platform, goal, industry: c.industry, country: c.country, metric: awareness ? "cpm" : "cost_per_result" });
  if (!found) return null;
  const rate = await rateOn(found.currency ?? "USD", c.workspace.currency, today);
  return rate === null ? null : benchmarkPrior(found.mid * rate);
}
