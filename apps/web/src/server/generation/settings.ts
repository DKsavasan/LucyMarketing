import { z } from "zod";
import type { CampaignPlan } from "@marketone/core";
import type { Row } from "@marketone/core/db";

/** How hard each campaign works before anything goes live. A workspace can override any of these in workspaces.settings.generation. */
export const GenerationSettings = z.object({
  conceptsPerGroup: z.number().int().min(4).max(12).default(10),
  /** Ideas are written in this many calls side by side, each with its own frameworks, so the first pictures come sooner. */
  conceptCalls: z.number().int().min(1).max(4).default(3),
  /** Repeats are dropped and not replaced while at least this many ideas are left. */
  fewestConcepts: z.number().int().min(3).max(12).default(8),
  /** Ideas per group whose picture is started before the first audience test is back. */
  earlyPerGroup: z.number().int().min(0).max(3).default(1),
  exploreShare: z.number().min(0).max(1).default(0.2),
  /** Ads built beyond the number that will run, so the second test has something to drop. */
  sparePerGroup: z.number().int().min(0).max(4).default(2),
  videosPerGroup: z.number().int().min(0).max(4).default(1),
  maxVideoSeconds: z.number().min(3).max(30).default(10),
  maxShots: z.number().int().min(1).max(5).default(2),
  /** Some platforms allow tens of thousands of characters; nobody reads an ad that long. */
  longestBody: z.number().int().min(100).max(3000).default(700),
  carouselFrames: z.number().int().min(3).max(5).default(4),
  panelSize: z.number().int().min(10).max(50).default(40),
  /** Cosine similarity above which two ideas count as the same idea. */
  sameIdea: z.number().min(0.5).max(1).default(0.86),
  sameAsPastAd: z.number().min(0.5).max(1).default(0.92),
  /** An ad fewer than this share of the panel understood is dropped whatever its score. */
  understoodFloor: z.number().min(0).max(1).default(0.5),
  /** Average relevance (1 to 5) below which the group itself is questioned. */
  relevanceFloor: z.number().min(1).max(5).default(2),
  specificityFloor: z.number().min(0).max(10).default(5),
  criticRetries: z.number().int().min(0).max(3).default(2),
  /** Share of a picture that must survive a crop before a new one is made for that shape. */
  cropKeep: z.number().min(0.3).max(1).default(0.6),
  references: z.number().int().min(0).max(5).default(3),
  referenceRestDays: z.number().int().min(0).max(365).default(45),
  judgeWaitSeconds: z.number().int().min(30).max(900).default(180),
  imageWaitSeconds: z.number().int().min(30).max(900).default(240),
  videoWaitSeconds: z.number().int().min(60).max(900).default(600),
  /** Longest one ad, or one film, may take before its campaign goes on without it. */
  adMinutes: z.number().int().min(5).max(60).default(15),
  filmMinutes: z.number().int().min(5).max(60).default(20),
  /** A campaign with no sign of work for this long is closed with what it has. Longer than the longest quiet wait, which is a video. */
  stalledMinutes: z.number().int().min(11).max(120).default(15),
  campaignCapUsd: z.number().positive().default(15),
});
export type GenerationSettings = z.infer<typeof GenerationSettings>;

const bySize: Record<CampaignPlan["size"], Partial<GenerationSettings>> = {
  quick_boost: { conceptsPerGroup: 9, sparePerGroup: 1, campaignCapUsd: 8 },
  standard: {},
  launch: { conceptsPerGroup: 12, videosPerGroup: 2, campaignCapUsd: 30 },
  always_on: {},
};

export function generationSettings(workspace: Pick<Row<"workspaces">, "settings">, size: CampaignPlan["size"]): GenerationSettings {
  const saved = (workspace.settings as { generation?: unknown } | null)?.generation;
  const own = GenerationSettings.partial().safeParse(saved);
  const overrides = own.success ? Object.fromEntries(Object.entries(saved && typeof saved === "object" ? saved : {}).filter(([k]) => k in GenerationSettings.shape)) : {};
  return GenerationSettings.parse({ ...bySize[size], ...overrides });
}
