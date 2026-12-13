import type { AdFormat, CampaignPlan, Goal, PlanAudienceGroup, Platform } from "@marketone/core";
import type { Allocation, PlanWarning } from "@marketone/core";

/*
 * Plain data only, so the plan screen can hold all of it in the browser and work out a new plan while someone drags a slider.
 * Money is in the campaign's currency throughout.
 */

export interface GoalInfo { key: Goal; label: string; description: string; singular: string; plural: string; verb: string; costLabel: string }
export interface PlatformGoal {
  objective: string; reason: string; weight: number; formats: AdFormat[]; needsPixel: boolean; needsApp: boolean;
  /** The platform wants a pixel attached but does not need it to have reported anything yet. */
  pixelMayBeSilent: boolean;
  /** Least one audience, and the whole campaign, must spend a day here. Null when the platform has no such rule. */
  minPerGroup: number | null; minPerCampaign: number | null;
}
export interface PlatformInputs {
  platform: Platform; name: string; color: string; character: string;
  goals: Partial<Record<Goal, PlatformGoal>>;
  /** Kinds of ad the platform takes at all, and what to say when none of the chosen ones is among them. Null when it has no such rule. */
  accepts: { formats: AdFormat[]; message: string } | null;
  connection: { id: string; status: string; accountName: string; pixelId: string | null; pixelStatus: string | null } | null;
  /** A minimum exists but there is no exchange rate to check it with. */
  minimumUnchecked: boolean;
  /** How this brand's own ads do here against its average, over all goals. 1 is average; null when there is nothing to compare. */
  historyIndex: number | null;
}
/** Cost of one result; of reaching 1,000 people when the goal is judged that way. */
export interface CostRange { low: number; mid: number; high: number; published: string | null }

/** A legal category the business declared once in onboarding, with what it rules out in targeting. */
export interface SpecialCategory { key: string; label: string; description: string; limits: Record<string, unknown> }

export interface PlanInputs {
  today: string; currency: string;
  goals: Record<Goal, GoalInfo>;
  platforms: PlatformInputs[];
  costs: Partial<Record<Goal, Partial<Record<Platform, CostRange>>>>;
  history: Partial<Record<Goal, Partial<Record<Platform, { spend: number; results: number }>>>>;
  /** Whose campaigns `history` holds. Examples only count until the brand has run something itself. Null or missing when nothing ever ran. */
  historyFrom?: "own" | "examples" | null;
  /** Platforms that did run, but whose lesson somebody switched off. `history` leaves them out. */
  setAside?: Platform[];
  /** Results an audience needs in a week before a platform has learned who to show ads to. From insight_rules. */
  learningResultsPerWeek: number;
  hasApp: boolean;
  /** What one of each product sells for, by product id. Only products with a known price. */
  prices?: Record<string, number>;
  monthlyBudget: { min: number; max: number | null } | null;
  specialCategories: SpecialCategory[];
}

export type PlanGroup = Omit<PlanAudienceGroup, "budgetShare"> & { id: string };
/** What a person or the planner decides. Every number on the plan card is worked out from this. */
export interface PlanDraft {
  name: string; goal: Goal; promoted: CampaignPlan["promoted"]; landingUrl: string | null;
  groups: PlanGroup[];
  /** `keep` is true once someone has seen and accepted it, so it stays even when it is not connected yet. */
  platforms: { platform: Platform; reason: string | null; formats: AdFormat[] | null; keep: boolean; /** Left out for now because of the budget. */ waiting?: boolean }[];
  totalBudget: number; startsOn: string; endsOn: string;
  learned: CampaignPlan["learned"];
  chosen: Chosen;
  /** Shares as they stand in the plan being changed, so moving one slider keeps the others in proportion. */
  current?: { platforms: Partial<Record<Platform, number>>; groups: Record<string, number> };
  /** Notes that stay with the plan when the numbers are worked out again. */
  notes: PlanWarning[];
}
/** What the user set by hand. Anything missing is worked out. */
export interface Chosen { platformShares: Partial<Record<Platform, number>>; groupShares: Record<string, number>; targetCost: number | null; adsPerGroup: number | null; formats: AdFormat[] | null }
export const nothingChosen = (): Chosen => ({ platformShares: {}, groupShares: {}, targetCost: null, adsPerGroup: null, formats: null });

export type LeftOutCode = "budget" | "not_connected" | "needs_pixel" | "needs_app" | "not_allowed" | "wrong_format" | "weak_fit" | "not_picked";
export interface LeftOut { platform: Platform; name: string; code: LeftOutCode; reason: string; /** It comes back by itself when the budget is large enough. */ waiting: boolean }

export interface PlanState {
  plan: CampaignPlan;
  /** plan.groups[i] is the audience group groupIds[i]. */
  groupIds: string[];
  split: Allocation[];
  byPlatform: { platform: Platform; dailyBudget: number; total: number; share: number }[];
  leftOut: LeftOut[];
  chosen: Chosen;
  days: number; dailyTotal: number;
  /** The smallest budget that would run every platform and audience in the plan. */
  totalForEverything: number;
}
