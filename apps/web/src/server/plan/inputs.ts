import "server-only";
import { AdFormat, dateInZone, Goal, PLATFORMS, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { benchmarkElsewhere, benchmarkFor, type Benchmark, type BenchmarkMetric, type BenchmarkRow } from "@marketone/simulator";
import type { RuleRow } from "@marketone/connectors";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { connectionsFor, rulesFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { cached } from "@/server/reference.ts";
import { queryMetrics } from "@/server/results/data.ts";
import { benchmarkRows, goalRows, industryRows, insightRuleRows } from "@/server/results/reference.ts";
import { convert, usdRates, type UsdRates } from "./fx.ts";
import type { CostRange, PlanInputs, PlatformGoal, PlatformInputs } from "./types.ts";

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export const platformRows = () => cached("plan:platforms", async () => must(await serviceDb().from("platforms").select("*").eq("enabled", true).order("launch_order")));
const goalPlatformRows = () => cached("plan:goal-platforms", async () => must(await serviceDb().from("goal_platforms").select("*")));
export const specialCategoryRows = () => cached("plan:special-categories", async () => must(await serviceDb().from("special_categories").select("*").order("key")));
/** The last two weeks of rates are enough to have the latest one for every currency. */
export const currentRates = () => cached("plan:fx", async (): Promise<UsdRates> => usdRates(must(await serviceDb().from("fx_rates").select("base, quote, date, rate").order("date", { ascending: false }).limit(1000))));

/* ---------- Minimum budgets ---------- */

/** Least a day a platform accepts at one level, from platform_rules. `unchecked` when a rule exists but its currency cannot be converted. */
export function minimumFor(rules: readonly RuleRow[], level: "group" | "campaign", goal: Goal, currency: string, today: string, rates: UsdRates): { amount: number | null; unchecked: boolean } {
  let amount: number | null = null, unchecked = false;
  for (const r of rules) {
    if (r.kind !== "min_value" || r.field !== `${level}.dailyBudget` || (r.goal && r.goal !== goal) || (r.effectiveFrom && r.effectiveFrom > today)) continue;
    const own = Number(asObject(r.params.by_currency)[currency]), min = Number(r.params.min);
    const from = typeof r.params.currency === "string" ? r.params.currency : currency;
    const here = Number.isFinite(own) && own > 0 ? own : Number.isFinite(min) ? convert(min, from, currency, rates) : null;
    if (here === null) unchecked = true;
    else amount = Math.max(amount ?? 0, Math.ceil(here * 100 - 1e-6) / 100);
  }
  return { amount, unchecked };
}

/* ---------- Usual costs ---------- */

/** Published cost of one result on each platform, in the campaign's currency. Awareness is priced per 1,000 people reached. */
export function publishedCosts(rows: readonly BenchmarkRow[], q: { goal: Goal; industry: string | null; country: string | null; currency: string }, rates: UsdRates): Partial<Record<Platform, CostRange>> {
  const out: Partial<Record<Platform, CostRange>> = {};
  for (const platform of PLATFORMS) {
    const find = (metric: BenchmarkMetric) => { const ask = { platform, metric, industry: q.industry, goal: q.goal, country: q.country }; return benchmarkFor(rows, ask) ?? benchmarkElsewhere(rows, ask); };
    const here = (b: Benchmark | null): CostRange | null => {
      const [low, mid, high] = b ? [b.low, b.mid, b.high].map((n) => convert(n, b.currency, q.currency, rates)) : [];
      return low && mid && high ? { low, mid, high, published: b?.basis.match(/\b20\d\d\b/)?.[0] ?? null } : null;
    };
    if (q.goal === "awareness") {
      const cpm = here(find("cpm")), frequency = Math.max(1, find("frequency")?.mid ?? 1);
      // At this frequency it takes that many times 1,000 views to reach 1,000 people
      if (cpm) out[platform] = { low: cpm.low * frequency, mid: cpm.mid * frequency, high: cpm.high * frequency, published: cpm.published };
      continue;
    }
    const cost = here(find("cost_per_result") ?? (q.goal === "traffic" ? find("cpc") : null));
    if (cost) out[platform] = cost;
  }
  return out;
}

/* ---------- What this brand paid before ---------- */

type History = PlanInputs["history"];
async function brandHistory(workspaceId: string, brandId: string, today: string): Promise<{ history: History; currency: string }> {
  const db = serviceDb();
  const [source, campaigns, workspace] = await Promise.all([
    sourceFor(workspaceId), db.from("campaigns").select("id, goal").eq("workspace_id", workspaceId).eq("brand_id", brandId).not("launched_at", "is", null).order("launched_at", { ascending: false }).limit(200).then(must),
    db.from("workspaces").select("currency").eq("id", workspaceId).single().then(must),
  ]);
  const history: History = {};
  if (!campaigns.length) return { history, currency: workspace.currency };
  const rows = await queryMetrics(db, { workspaceId, source, platforms: null, campaigns: campaigns.map((c) => c.id), group: null, ad: null, goal: null, format: null }, { since: "2000-01-01", until: today }, ["campaign", "platform"]);
  for (const r of rows) {
    const goal = Goal.safeParse(campaigns.find((c) => c.id === r.campaignId)?.goal).data;
    if (!goal || !r.platform) continue;
    const sums = ((history[goal] ??= {})[r.platform] ??= { spend: 0, results: 0 });
    sums.spend += Number(r.values.spend ?? 0); sums.results += Number(r.values.results ?? 0);
  }
  // A person reached is not a result that can be added up over campaigns, so awareness always uses published figures
  delete history.awareness;
  return { history, currency: workspace.currency };
}

/** How far each platform beats its published cost for this brand, against the brand's average over platforms. */
export function historyIndexes(history: History, costs: PlanInputs["costs"], minResults = 20): Partial<Record<Platform, number>> {
  const expected = new Map<Platform, { worth: number; spend: number }>();
  for (const [goal, byPlatform] of Object.entries(history) as [Goal, Partial<Record<Platform, { spend: number; results: number }>>][]) {
    for (const [platform, h] of Object.entries(byPlatform) as [Platform, { spend: number; results: number }][]) {
      const usual = costs[goal]?.[platform]?.mid;
      if (!usual || h.results < minResults || h.spend <= 0) continue;
      const e = expected.get(platform) ?? { worth: 0, spend: 0 };
      expected.set(platform, { worth: e.worth + h.results * usual, spend: e.spend + h.spend });
    }
  }
  if (expected.size < 2) return {};
  const all = [...expected.values()], average = all.reduce((s, e) => s + e.worth, 0) / all.reduce((s, e) => s + e.spend, 0);
  return Object.fromEntries([...expected].map(([platform, e]) => [platform, Math.min(2, Math.max(0.5, e.worth / e.spend / average))]));
}

/* ---------- All of it ---------- */

export interface BrandFacts { industry: string | null; country: string | null; hasApp: boolean; monthlyBudget: PlanInputs["monthlyBudget"]; specialCategories: string[] }
/** The parts of a brand the numbers depend on, from its card and onboarding answers. */
export function brandFacts(brand: Pick<Row<"brands">, "answers" | "card">, productKinds: readonly string[] = []): BrandFacts {
  const answers = asObject(brand.answers), card = asObject(brand.card), budget = asObject(answers.monthlyBudget);
  const min = Number(budget.min ?? 0), max = budget.max === null || budget.max === undefined ? null : Number(budget.max);
  return {
    industry: typeof card.industry === "string" ? card.industry : null, country: asList(asObject(answers.locations).countries)[0] ?? asList(card.countries)[0] ?? null,
    hasApp: asObject(answers.has).app === true || productKinds.includes("app"), monthlyBudget: (min > 0 || (max ?? 0) > 0) ? { min, max } : null, specialCategories: asList(answers.specialCategories),
  };
}

export async function workspaceToday(workspace: Pick<Row<"workspaces">, "id" | "timezone">): Promise<string> {
  return dateInZone(await workspaceNow(workspace.id), workspace.timezone || "UTC");
}

/** Everything the plan's numbers are worked out from. Safe to send to the browser: no ids of other rows than the connection, no account secrets. */
export async function loadPlanInputs(i: { workspaceId: string; brandId: string; currency: string }): Promise<PlanInputs> {
  const db = serviceDb();
  const [workspace, brand, products] = await Promise.all([
    db.from("workspaces").select("id, timezone").eq("id", i.workspaceId).single().then(must),
    db.from("brands").select("answers, card").eq("id", i.brandId).eq("workspace_id", i.workspaceId).single().then(must),
    db.from("products").select("kind").eq("brand_id", i.brandId).eq("active", true).eq("kind", "app").limit(1).then(must),
  ]);
  const today = await workspaceToday(workspace), facts = brandFacts(brand, products.map((p) => p.kind));
  const [platforms, goals, goalPlatforms, industries, insightRules, special, benchmarks, rates, connections, past] = await Promise.all([
    platformRows(), goalRows(), goalPlatformRows(), industryRows(), insightRuleRows(), specialCategoryRows(), benchmarkRows(), currentRates(), connectionsFor(i.workspaceId), brandHistory(i.workspaceId, i.brandId, today),
  ]);
  const ruleSets = new Map(await Promise.all(platforms.map(async (p) => [p.key, await rulesFor(p.key as Platform)] as const)));
  const industry = industries.find((x) => x.key === facts.industry)?.benchmark_key ?? facts.industry;

  const costs: PlanInputs["costs"] = {}, history: History = {};
  for (const goal of Goal.options) {
    costs[goal] = publishedCosts(benchmarks, { goal, industry, country: facts.country, currency: i.currency }, rates);
    const paid = past.history[goal];
    if (paid) history[goal] = Object.fromEntries(Object.entries(paid).flatMap(([p, h]) => { const spend = convert(h.spend, past.currency, i.currency, rates); return spend === null ? [] : [[p, { ...h, spend }]]; }));
  }
  const indexes = historyIndexes(history, costs);

  return {
    today, currency: i.currency, costs, history, hasApp: facts.hasApp,
    goals: Object.fromEntries(goals.map((g) => [g.key, { key: g.key as Goal, label: g.label, description: g.description, singular: g.result_singular, plural: g.result_plural, verb: g.action_verb, costLabel: g.cost_label }])) as PlanInputs["goals"],
    learningResultsPerWeek: Number(asObject(insightRules.find((r) => r.kind === "stuck_learning")?.params).learningResultsPerWeek) || 50,
    monthlyBudget: facts.monthlyBudget && inCurrency(facts.monthlyBudget, past.currency, i.currency, rates),
    specialCategories: special.filter((s) => facts.specialCategories.includes(s.key)).map((s) => ({ key: s.key, label: s.label, description: s.description, limits: asObject(s.limits) })),
    platforms: platforms.map((p): PlatformInputs => {
      const platform = p.key as Platform, rules = ruleSets.get(p.key) ?? [];
      const mine = connections.filter((c) => c.platform === platform);
      const connection = mine.find((c) => c.status === "connected") ?? mine.find((c) => c.status === "expiring") ?? mine[0] ?? null;
      const known = rules.find((r) => r.field === "ad.format" && r.kind === "one_of");
      const formats = asList(known?.params.values).flatMap((f) => AdFormat.safeParse(f).data ?? []);
      let minimumUnchecked = false;
      const entries = goalPlatforms.filter((g) => g.platform === platform).map((g): [Goal, PlatformGoal] => {
        const goal = g.goal as Goal, group = minimumFor(rules, "group", goal, i.currency, today, rates), campaign = minimumFor(rules, "campaign", goal, i.currency, today, rates);
        if (group.unchecked || campaign.unchecked) minimumUnchecked = true;
        return [goal, {
          objective: g.objective, reason: g.reason, weight: Number(g.base_weight), formats: g.best_formats.flatMap((f) => AdFormat.safeParse(f).data ?? []), needsPixel: g.needs_pixel, needsApp: g.needs_app,
          pixelMayBeSilent: asObject(g.params).pixel_may_be_silent === true, minPerGroup: group.amount, minPerCampaign: campaign.amount,
        }];
      });
      return {
        platform, name: p.name, color: p.color, character: p.character, goals: Object.fromEntries(entries), accepts: known && formats.length ? { formats, message: known.message } : null,
        connection: connection && { id: connection.id, status: connection.status, accountName: connection.accountName ?? "", pixelId: connection.pixelId ?? null, pixelStatus: connection.pixelStatus ?? null },
        minimumUnchecked, historyIndex: indexes[platform] ?? null,
      };
    }),
  };
}

function inCurrency(b: { min: number; max: number | null }, from: string, to: string, rates: UsdRates): PlanInputs["monthlyBudget"] {
  const min = convert(b.min, from, to, rates), max = b.max === null ? null : convert(b.max, from, to, rates);
  return min === null ? null : { min, max };
}
