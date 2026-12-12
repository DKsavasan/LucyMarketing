import type { AudienceTargeting, Goal, Platform } from "@marketone/core";
import type { DemoBackend } from "@marketone/connectors";
import type { Instant } from "./clock.ts";
import type { BenchmarkRow } from "./benchmarks.ts";
import type { SettingsOverride } from "./settings.ts";

export type SimPhase = Awaited<ReturnType<DemoBackend["status"]>>[number]["phase"];
export interface PhaseEvent { at: Instant; phase: SimPhase; reason?: string | null }
/** The daily budget from this moment on, in the ad account's currency. 0 stops delivery. */
export interface BudgetChange { at: Instant; dailyBudget: number }

export interface SimAdInput {
  externalId: string;
  /** Seeds this ad's luck. Pass something stable across demo resets, such as "g1-a2"; defaults to externalId. */
  key?: string;
  /** From hiddenAppeal for this platform. 0 is typical. */
  appeal: number;
  isVideo: boolean; videoSeconds?: number | null;
  launchedAt: Instant;
  /** Delivers only while the latest event is learning or live. Without events it delivers from launchedAt. */
  timeline?: PhaseEvent[];
}
export interface SimGroupInput {
  externalId: string; campaignExternalId: string;
  /** Same audience group on every platform, so the same people respond best everywhere. Defaults to externalId. */
  key?: string;
  /** Same campaign on every platform, so a slow landing page hurts all of them. Defaults to campaignExternalId. */
  campaignKey?: string;
  platform: Platform; goal: Goal;
  budget: BudgetChange[];
  /** People this targeting can reach on this platform. estimateAudience gives a believable one. */
  audienceSize: number;
  targeting: AudienceTargeting;
  endsAt?: Instant | null;
  /** Pauses of the group or its campaign. */
  timeline?: PhaseEvent[];
  /** Ad account overrides when they differ from the profile. */
  timezone?: string; currency?: string;
  ads: SimAdInput[];
}

export interface AccountProfile {
  age: "new" | "established";
  /** benchmark_key of the industry. */
  industry: string | null;
  country: string | null; currency: string; timezone: string;
  /** Average order value in `currency`, or null to use the benchmark. */
  aov: number | null;
  /** When the ad account first ran anything. Defaults to the earliest launch. Only matters for new accounts. */
  startedAt?: Instant | null;
}
export interface SimOptions {
  profile: AccountProfile;
  benchmarks: readonly BenchmarkRow[];
  seed: number;
  now: Instant;
  /** How many units of each currency one US dollar buys, from fx_rates. Needed when the account is not in the benchmark's currency. */
  fx?: Record<string, number>;
  settings?: SettingsOverride;
}

export interface SiteRow { externalId: string; platform: Platform; date: string; visits: number; results: number }
export interface LearningState { resultsLast7Days: number; needed: number; done: boolean; doneAt: string | null }
