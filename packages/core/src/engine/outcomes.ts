import type { OutcomePayload } from "../domain/memory.ts";
import type { Goal } from "../domain/platforms.ts";
import type { AdditiveValues, RangeReach } from "./metrics.ts";
import { aggregate, divide, ratios } from "./metrics.ts";
import { judgedResults } from "./insights.ts";
import { DAY_MS, addDays, startOfDay } from "./time.ts";

/** What an ad is compared with, for one platform and one goal. Awareness costs are per 1,000 people, the same unit as its target. */
export interface Baseline { costPerResult: number | null; ctr: number | null; hookRate: number | null; /** Results behind the cost, so a thin history counts for less. */ results: number }

/** The brand's own average over its other ads on this platform and goal. Leave the ad being scored out of `others`. */
export function brandBaseline(goal: Goal, others: readonly AdditiveValues[]): Baseline {
  const total = aggregate(others), results = judgedResults(goal, total), spend = Math.max(0, total.spend ?? 0), r = ratios(total);
  return { costPerResult: spend > 0 && results > 0 ? spend / results : null, ctr: r.ctr, hookRate: r.hook_rate, results };
}

/**
 * A brand with few results so far leans on the benchmark and moves to its own average as results come in.
 * `strength` is how many of its own results weigh as much as the benchmark.
 */
export function blendBaselines(brand: Baseline | null, benchmark: Baseline | null, strength = 10): Baseline | null {
  if (!brand || !benchmark) return brand ?? benchmark;
  const own = brand.results / (brand.results + strength);
  const mix = (a: number | null, b: number | null) => (a !== null && b !== null ? a * own + b * (1 - own) : (a ?? b));
  // Costs are averaged as results per money, the way spend actually adds up
  const perMoney = mix(brand.costPerResult ? 1 / brand.costPerResult : null, benchmark.costPerResult ? 1 / benchmark.costPerResult : null);
  return { costPerResult: perMoney ? 1 / perMoney : null, ctr: mix(brand.ctr, benchmark.ctr), hookRate: mix(brand.hookRate, benchmark.hookRate), results: brand.results };
}

export interface ScoreInput {
  goal: Goal; isVideo: boolean;
  /** Everything from launch to the checkpoint on one platform. */
  values: AdditiveValues; reach?: RangeReach | null;
  brand: Baseline | null; benchmark: Baseline | null;
  targetCost: number | null;
  /** Spend needed before the score counts, as a multiple of the target. The same number as the insight rules. */
  minSpendMultiple?: number;
  isFinal: boolean;
}
export interface OutcomeScore {
  /** Against the brand's own average (or the benchmark until it has one). 1 is average, above 1 is better. */
  qualityIndex: number;
  /** Against the benchmark alone. Null when there is none. */
  benchmarkIndex: number | null;
  /** cost: by cost per result. rate: by click-through or hook rate, because results are missing. none: nothing to compare with. */
  basis: "cost" | "rate" | "none";
  /** For awareness, per 1,000 people. */
  costPerResult: number | null; ctr: number | null; hookRate: number | null; frequency: number | null; spend: number; results: number; isFinal: boolean; enoughSpend: boolean;
}

const clamp = (v: number) => Math.round(Math.min(5, Math.max(0.1, v)) * 1000) / 1000;

function indexAgainst(i: ScoreInput, base: Baseline | null): { index: number; basis: OutcomeScore["basis"] } {
  const none = { index: 1, basis: "none" as const };
  if (!base) return none;
  const spend = Math.max(0, i.values.spend ?? 0), counted = i.goal === "awareness" || (i.values.results !== null && i.values.results !== undefined);
  if (counted && base.costPerResult !== null && base.costPerResult > 0) {
    // One average result is added to both sides, so an ad with no results yet scores low instead of zero and a lucky first one does not score sky high
    return { index: clamp((base.costPerResult * (1 + judgedResults(i.goal, i.values))) / (base.costPerResult + spend)), basis: "cost" };
  }
  const r = ratios(i.values), views = Math.max(0, i.values.impressions ?? 0);
  const pick = i.goal === "awareness" && i.isVideo && r.hook_rate !== null && base.hookRate ? { rate: r.hook_rate, usual: base.hookRate } : r.ctr !== null && base.ctr ? { rate: r.ctr, usual: base.ctr } : null;
  if (!pick) return none;
  const prior = 1 / pick.usual;
  return { index: clamp((pick.rate * views + 1) / (views + prior) / pick.usual), basis: "rate" };
}

/** Scores one ad on one platform at a checkpoint. */
export function scoreOutcome(i: ScoreInput): OutcomeScore {
  const own = blendBaselines(i.brand, i.benchmark), score = indexAgainst(i, own), against = indexAgainst(i, i.benchmark), r = ratios(i.values, i.reach);
  const spend = Math.max(0, i.values.spend ?? 0), results = Math.max(0, i.values.results ?? 0), reference = i.targetCost && i.targetCost > 0 ? i.targetCost : (own?.costPerResult ?? null);
  return {
    qualityIndex: score.index, benchmarkIndex: against.basis === "none" ? null : against.index, basis: score.basis,
    costPerResult: i.goal === "awareness" ? divide(i.values.spend, judgedResults(i.goal, i.values)) : r.cost_per_result, ctr: r.ctr, hookRate: i.isVideo ? r.hook_rate : null, frequency: r.frequency, spend, results, isFinal: i.isFinal,
    enoughSpend: score.basis !== "none" && reference !== null && spend >= reference * (i.minSpendMultiple ?? 2),
  };
}

export const toOutcomePayload = (s: OutcomeScore, ids: Pick<OutcomePayload, "outcomeId" | "adId" | "platform" | "day">): OutcomePayload => ({
  ...ids, index: s.qualityIndex, costPerResult: s.costPerResult, ctr: s.ctr, hookRate: s.hookRate, frequency: s.frequency, spend: s.spend, results: s.results, isFinal: s.isFinal, enoughSpend: s.enoughSpend,
});

/** A day's numbers stop changing once the platform's correction window (platforms.correction_window_days) has passed. */
export function isDayFinal(date: string, i: { now: Date; timeZone: string; correctionWindowDays: number }): boolean {
  return i.now.getTime() >= startOfDay(addDays(date, 1), i.timeZone).getTime() + Math.max(0, i.correctionWindowDays) * DAY_MS;
}

/**
 * Whether a saved score should be worked out again: never once it was final, always when it becomes final,
 * and in between only when a correction really moved the numbers.
 */
export function needsRescore(saved: { isFinal: boolean; spend: number; results: number }, fresh: { values: AdditiveValues; isFinal: boolean }, tolerance = 0.02): boolean {
  if (saved.isFinal) return false;
  if (fresh.isFinal) return true;
  const moved = (a: number, b: number) => Math.abs(a - b) > tolerance * Math.max(Math.abs(a), Math.abs(b), 1e-9);
  return moved(saved.spend, Math.max(0, fresh.values.spend ?? 0)) || moved(saved.results, Math.max(0, fresh.values.results ?? 0));
}
