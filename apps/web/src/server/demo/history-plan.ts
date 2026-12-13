import "server-only";
import { randomUUID } from "node:crypto";
import { AudienceTargeting, BuyerBrief, PLATFORMS, type AdFormat, type Goal, type Platform } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import { planHistory, type HistoryCampaign, type HistoryPersona } from "@marketone/simulator";
import { answersOf, brandContext, type BrandContext } from "@/server/brand/context.ts";
import { goalOf } from "@/server/brand/recommend.ts";
import { rulesFor } from "@/server/connectors.ts";
import { must, serviceDb } from "@/server/db.ts";
import { buttonLabel, buttonsFor, maxFor } from "@/server/generation/limits.ts";
import { niceAmount } from "@/server/plan/fx.ts";
import { publishedCosts } from "@/server/plan/inputs.ts";
import { minimumBudget } from "@/server/results/minimums.ts";
import { benchmarkRows } from "@/server/results/reference.ts";
import { benchmarkIndustry, brandSide, fxRates, orderValue, ratesFor } from "./pins.ts";
import { demoSettings, saveDemoSettings } from "./settings.ts";
import type { PinnedProfile } from "./tables.ts";

/** demo_settings.history_plan. Holds hidden values: it stays on the server. */
export interface HistoryPlan { id: string; /** Platforms whose past is complete. */ done: Platform[]; seed: number; profile: PinnedProfile; /** What one result usually costs, per goal, in the workspace currency. */ targets: Partial<Record<Goal, number>>; campaigns: HistoryCampaign[] }

const DAYS = 80, MONTH = 30;
/** Results a day each platform should bring, so the past is worth learning from. */
const RESULTS_A_DAY = 2;
/** Buyers to choose from. Each campaign takes the ones its product is for. */
const BUYERS = 12;
/** The smaller of two audiences gets this share of a platform's budget at least. */
const SMALLEST_SHARE = 0.2;

/**
 * Past campaigns for all five platforms, planned once and kept. An account connected later then shows its part of the same past.
 * Null when there is nothing about the brand to make ads from yet, or nothing good enough to stand in one.
 */
export async function historyPlan(workspace: Row<"workspaces">, brandId: string, connected: Platform[], now: Date): Promise<HistoryPlan | null> {
  const settings = await demoSettings(workspace.id);
  if (settings.historyPlan) return settings.historyPlan as HistoryPlan;
  const context = await brandContext(workspace.id, brandId), { brand, card } = context;
  if (context.products.length === 0 && context.facts.length === 0) return null;

  const db = serviceDb(), currency = workspace.currency, goal = goalOf(brand);
  const [side, personas, frameworks, fits, rates, benchmarks] = await Promise.all([
    brandSide(brandId), db.from("personas").select("*").eq("brand_id", brandId).eq("active", true).order("created_at").order("id").limit(BUYERS).then(must), db.from("frameworks").select("key, hook_types").eq("enabled", true).order("key").then(must),
    db.from("goal_platforms").select("goal, platform, best_formats").then(must), fxRates(), benchmarkRows(),
  ]);
  const industry = (await benchmarkIndustry(settings.profile.industry)) ?? side.industry, country = settings.profile.country ?? side.country;
  const goals = [goal, ...likelyGoals(brand).filter((g) => g !== goal && (g !== "app_installs" || answersOf(brand).has?.app))].slice(0, 2);
  const rules = new Map(await Promise.all(PLATFORMS.map(async (p) => [p, await rulesFor(p)] as const)));
  const isOffer = (p: Row<"products">) => p.kind === "offer", things = context.products.filter((p) => !isOffer(p)), priceOf = (p: Row<"products">) => p.price_text ?? (p.price !== null && p.currency ? `${p.price} ${p.currency}` : null);

  const usual = new Map(goals.map((g) => [g, middle(Object.values(publishedCosts(benchmarks, { goal: g, industry, country, currency }, rates)).map((c) => c.mid))]));
  const leasts = await Promise.all(PLATFORMS.map((p) => minimumBudget(p, currency, now.toISOString().slice(0, 10))));
  const wanted = settings.profile.dailyBudget ?? monthly(brand) / MONTH, platforms = [...PLATFORMS].sort((a, b) => Number(connected.includes(b)) - Number(connected.includes(a)));
  const perPlatform = Math.max(wanted / Math.max(1, connected.length), (usual.get(goal) ?? 0) * RESULTS_A_DAY, Math.max(...leasts) / SMALLEST_SHARE);

  const { campaigns } = planHistory({
    brand: { name: card.name, oneLiner: card.oneLiner, whatTheySell: card.whatTheySell, website: brand.url },
    products: things.map((p) => ({ id: p.id, name: p.name, description: p.description, priceText: priceOf(p), url: p.url, bestSeller: p.best_seller })),
    facts: context.facts.map((f) => ({ id: f.id, kind: f.kind, text: f.text, quote: f.quote, attribution: f.attribution, rating: f.rating, productId: f.product_id })),
    language: card.languages[0] ?? "en", otherNames: context.products.filter(isOffer).map((p) => p.name), avoid: [...context.competitors.map((c) => c.name), ...context.settings.wordsToAvoid],
    personas: personas.length ? personas.map((p): HistoryPersona => ({ id: p.id, name: p.name, description: p.description, brief: BuyerBrief.parse(p.brief), targeting: AudienceTargeting.parse(p.targeting) })) : [buyerFrom(context, country)],
    platforms, goals, dailyBudget: perPlatform * platforms.length, currency, timezone: workspace.timezone, seed: settings.seed, now, days: DAYS, judgeAccuracy: side.judgeAccuracy, frameworks: frameworks.map((f) => ({ key: f.key, hookTypes: f.hook_types })),
    bestFormats: Object.fromEntries(fits.map((f) => [`${f.goal}:${f.platform}`, f.best_formats as AdFormat[]])), buttons: Object.fromEntries(goals.map((g) => [g, buttonFor(rules.get(platforms[0]!) ?? [], g)]).filter(([, b]) => b)),
    limits: Object.fromEntries(PLATFORMS.map((p) => [p, Object.fromEntries((["headline", "body"] as const).flatMap((f) => { const max = maxFor(rules.get(p) ?? [], goal, f); return max === null ? [] : [[f, max]]; }))])),
  });
  if (campaigns.length === 0) return null;
  const aov = settings.profile.aov ?? (await orderValue({ brandId, productId: null, industry, country, currency }));
  const plan: HistoryPlan = { id: randomUUID(), done: [], seed: settings.seed, profile: { age: "established", industry, country, aov, currency, startedAt: campaigns.map((c) => c.launchedAt).sort()[0] ?? null, fx: ratesFor(rates, [currency]) }, targets: Object.fromEntries([...usual].filter(([, v]) => v > 0).map(([g, v]) => [g, niceAmount(v)])), campaigns };
  await saveDemoSettings(workspace.id, { history_plan: plan as unknown as Json });
  return plan;
}

const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
const likelyGoals = (brand: Row<"brands">): Goal[] => ((brand.positioning as { likelyGoals?: Goal[] } | null)?.likelyGoals ?? []);
const buttonFor = (rules: Parameters<typeof buttonsFor>[0], goal: Goal): string | null => { const b = buttonsFor(rules, goal).fallback; return b ? buttonLabel(b) : null; };
function monthly(brand: Row<"brands">): number {
  const budget = answersOf(brand).monthlyBudget;
  return budget ? (budget.min + (budget.max ?? budget.min)) / 2 : 0;
}

/** Before the buyers have been worked out, the brand card already says who this is for. */
function buyerFrom({ card, phrases, facts }: BrandContext, country: string | null): HistoryPersona {
  const of = (...kinds: string[]) => phrases.filter((p) => !p.simulated && kinds.includes(p.kind)).map((p) => p.text).slice(0, 5);
  const who = card.whoItsFor[0] ?? card.name;
  return {
    id: null, name: who, description: card.oneLiner || card.whatTheySell,
    brief: { situation: of("situation")[0] ?? "", jobToBeDone: card.whatTheySell, pains: of("pain"), desiredResult: of("desire")[0] ?? facts.find((f) => f.kind === "benefit")?.text ?? "", objections: of("objection"), phrases: of("phrase", "desire") },
    targeting: AudienceTargeting.parse({ countries: card.countries.length ? card.countries : country ? [country] : [], ageMin: 18, ageMax: 65, genders: ["all"], languages: card.languages, interests: [] }),
  };
}
