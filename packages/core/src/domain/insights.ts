import { z } from "zod";
import { Platform } from "./platforms.ts";

export const INSIGHT_KINDS = ["winner_found", "weak_ad", "ad_tiring", "better_platform", "landing_leak", "weak_opening", "surprise_audience", "stuck_learning", "pacing", "something_broke", "market_change"] as const;
export const InsightKind = z.enum(INSIGHT_KINDS);
export type InsightKind = z.infer<typeof InsightKind>;

/** What one tap does. The dashboard, Autopilot and Undo all run these. */
export const ActionPayload = z.discriminatedUnion("type", [
  z.object({ type: z.literal("move_budget"), from: z.object({ platform: Platform, groupId: z.string().nullish() }), to: z.object({ platform: Platform, groupId: z.string().nullish() }), amountPerDay: z.number().positive() }),
  z.object({ type: z.literal("set_budget"), platform: Platform, groupId: z.string().nullish(), dailyBudget: z.number().positive(), previous: z.number().nonnegative() }),
  z.object({ type: z.literal("pause_ad"), adId: z.string(), platforms: z.array(Platform).nullish() }),
  z.object({ type: z.literal("resume_ad"), adId: z.string(), platforms: z.array(Platform).nullish() }),
  z.object({ type: z.literal("make_variants"), adId: z.string(), count: z.number().int().min(1).max(3), instruction: z.string() }),
  z.object({ type: z.literal("refresh_creative"), adId: z.string(), instruction: z.string() }),
  z.object({ type: z.literal("regenerate_hook"), adId: z.string() }),
  z.object({ type: z.literal("split_audience"), groupId: z.string(), slice: z.record(z.string(), z.string()), name: z.string() }),
  z.object({ type: z.literal("merge_groups"), groupIds: z.array(z.string()).min(2) }),
  z.object({ type: z.literal("change_destination"), campaignId: z.string(), currentUrl: z.string().nullish() }),
  z.object({ type: z.literal("swap_ad"), rejectedAdId: z.string(), replacementAdId: z.string(), platform: Platform }),
  z.object({ type: z.literal("reconnect"), platform: Platform }),
  z.object({ type: z.literal("open"), href: z.string(), label: z.string() }),
]);
export type ActionPayload = z.infer<typeof ActionPayload>;

export const InsightDraft = z.object({
  kind: InsightKind, severity: z.enum(["good", "info", "warn", "urgent"]),
  what: z.string(), why: z.string(), moneyAtStake: z.number().nullable(), actionLabel: z.string(), action: ActionPayload.nullable(),
  evidence: z.array(z.object({ label: z.string(), value: z.string() })), dedupeKey: z.string(),
  campaignId: z.string().nullish(), groupId: z.string().nullish(), adId: z.string().nullish(), platform: Platform.nullish(),
});
export type InsightDraft = z.infer<typeof InsightDraft>;

export const AutopilotSettings = z.object({
  enabled: z.boolean().default(false), maxDailyMovePerPlatform: z.number().positive().default(20), canPauseAds: z.boolean().default(true), canMoveBudget: z.boolean().default(true),
});
export type AutopilotSettings = z.infer<typeof AutopilotSettings>;
