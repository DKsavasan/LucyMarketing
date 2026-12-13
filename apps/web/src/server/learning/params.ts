import { z } from "zod";

const share = z.number().min(0).max(1);
/** learning_rules.params per key. The seeded rows hold the numbers; these are only the limits and what happens when a row is gone. */
export const LEARNING_PARAMS = {
  lessons: z.object({
    minAds: z.number().int().min(2).default(2).describe("Ads with the trait that must have spent enough"),
    margin: share.default(0.1).describe("How far from comparable ads the result must be, for example 0.1 for 10 percent"),
    agreeShare: share.default(0.6).describe("Share of those ads that must point the same way"),
    clearAds: z.number().int().min(2).default(4).describe("From this many ads a lesson is called clear instead of early"),
    minResults: z.number().int().min(1).default(10).describe("Results both kinds of ads need together before anything is learned from them"),
    clearResults: z.number().int().min(1).default(30).describe("From this many results a lesson is called clear instead of early"),
    sure: z.number().min(0).max(4).default(1.28).describe("How far the cost of a result must be apart, in standard errors. 1.28 is right about nine times in ten"),
    maxPerCampaign: z.number().int().min(1).max(12).default(6), maxEvidence: z.number().int().min(4).max(60).default(60),
  }),
  recall: z.object({ timeoutMs: z.number().int().min(200).max(10_000).default(3000), lessons: z.number().int().min(1).max(20).default(8), traits: z.number().int().min(1).max(12).default(5), similarAds: z.number().int().min(0).max(10).default(5), minSimilarity: share.default(0.2) }),
  judge: z.object({ priorComparisons: z.number().min(1).max(200).default(10).describe("Imaginary coin flips added to the audience test's record, so its weight moves slowly") }),
  digest: z.object({ weekday: z.number().int().min(0).max(6).default(1).describe("0 is Sunday"), hour: z.number().int().min(0).max(23).default(8), lessons: z.number().int().min(1).max(5).default(3) }),
  voice: z.object({ minAds: z.number().int().min(2).max(20).default(3).describe("The same edit on this many ads becomes a preference") }),
} as const;
export type LearningKey = keyof typeof LEARNING_PARAMS;
export type LearningRules = { [K in LearningKey]: z.infer<(typeof LEARNING_PARAMS)[K]> };
