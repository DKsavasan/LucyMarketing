import { z } from "zod";
import { InsightKind } from "../domain/insights.ts";

const ratio = z.number().positive();
const share = z.number().min(0).max(1);

/**
 * insight_rules.params per kind. Every threshold the detectors use is one of these numbers.
 * Optional ones are extra guards: when the row leaves one out, that guard is simply not applied.
 */
export const INSIGHT_PARAMS = {
  winner_found: z.object({
    minSpendMultipleOfTarget: z.number().positive().describe("Spend needed before judging, as a multiple of the target cost per result"),
    winnerMaxCostRatio: ratio.describe("Ad cost per result at or below this share of the rest of its group, for example 0.75"),
    minResults: z.number().nonnegative().optional(),
    minConfidence: share.optional().describe("Chance that the ad really is better, 0 to 1"),
  }),
  weak_ad: z.object({
    minSpendMultipleOfTarget: z.number().positive(),
    weakMinCostRatio: ratio.describe("Ad cost per result at or above this multiple of the rest of its group, for example 1.5"),
    minConfidence: share.optional(),
  }),
  ad_tiring: z.object({
    fatigueDays: z.number().int().min(1).describe("Recent days compared with the same number of days before them"),
    fatigueCtrDrop: share.describe("Fall in click-through rate, for example 0.2 for 20 percent"),
    fatigueFrequencyRise: z.number().nonnegative().optional().describe("Rise in views per person, for example 0.1 for 10 percent"),
    fatigueMinFrequency: z.number().nonnegative().optional(),
    fatigueMinImpressions: z.number().nonnegative().optional().describe("Impressions needed in each of the two periods"),
  }),
  better_platform: z.object({
    minSpendMultipleOfTarget: z.number().positive(),
    platformGapRatio: ratio.describe("Cheaper platform's cost at or below this share of the dearer one's, for example 0.7"),
    minConfidence: share.optional(),
    maxMoveShare: share.optional().describe("Largest part of a platform's daily budget to move in one go"),
  }),
  landing_leak: z.object({
    leakMinClicks: z.number().nonnegative(),
    leakConversionRatio: ratio.describe("Conversion rate at or below this share of what is normal for this goal, for example 0.5"),
  }),
  weak_opening: z.object({
    hookRateFloor: share.describe("Share of impressions that keep watching past the opening, for example 0.15"),
    hookMinImpressions: z.number().nonnegative().optional(),
  }),
  surprise_audience: z.object({
    sliceMinResults: z.number().nonnegative(),
    sliceCostRatio: ratio.describe("Slice cost per result at or below this share of everyone else's, for example 0.6"),
    sliceMaxPValue: share.optional().describe("Chance the difference is luck, for example 0.05"),
  }),
  stuck_learning: z.object({
    learningResultsPerWeek: z.number().positive(),
    learningStuckShare: share.describe("Stuck when weekly results are below this share of learningResultsPerWeek, for example 0.5"),
    learningMinDays: z.number().nonnegative().optional().describe("Days live before saying so"),
  }),
  pacing: z.object({
    paceTolerance: share.describe("How far spend may drift from plan, for example 0.15"),
    paceMinDays: z.number().nonnegative().optional().describe("Full days live before judging"),
  }),
  something_broke: z.object({
    expiryWarningDays: z.number().nonnegative(),
    pixelSilentHours: z.number().nonnegative(),
  }),
  market_change: z.object({ maxAgeDays: z.number().positive() }),
} as const satisfies Record<InsightKind, z.ZodType>;

export type InsightParams = { [K in InsightKind]: z.infer<(typeof INSIGHT_PARAMS)[K]> };

/** insight_rules row. */
export interface InsightRuleRow { kind: string; params: unknown; enabled?: boolean | null; label?: string | null; sort?: number | null }

export interface ParsedInsightRules {
  params: Partial<InsightParams>;
  /** Enabled rows that could not be read. Those kinds stay quiet, so log this. */
  problems: { kind: string; problem: string }[];
}

export function parseInsightRules(rows: readonly InsightRuleRow[]): ParsedInsightRules {
  const params: Partial<Record<InsightKind, unknown>> = {};
  const problems: ParsedInsightRules["problems"] = [];
  for (const row of rows) {
    if (row.enabled === false) continue;
    const kind = InsightKind.safeParse(row.kind);
    if (!kind.success) { problems.push({ kind: row.kind, problem: "unknown insight kind" }); continue; }
    const parsed = INSIGHT_PARAMS[kind.data].safeParse(row.params);
    if (parsed.success) params[kind.data] = parsed.data;
    else problems.push({ kind: row.kind, problem: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  }
  return { params: params as Partial<InsightParams>, problems };
}
