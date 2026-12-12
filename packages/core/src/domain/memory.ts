import { z } from "zod";
import { AdTraits } from "./campaign.ts";
import { Goal, Platform } from "./platforms.ts";

/** Contract between memory_outbox and the Python memory service. */
export const MemoryKind = z.enum(["brand", "lineage", "platform_ads", "brox_run", "outcome", "insight", "edit"]);
export type MemoryKind = z.infer<typeof MemoryKind>;
export const MemorySource = z.enum(["real", "simulated"]);

export const RecallRequest = z.object({ workspaceId: z.string(), brandId: z.string(), audience: z.string().nullish(), platforms: z.array(Platform).default([]), goal: Goal.nullish() });
export type RecallRequest = z.infer<typeof RecallRequest>;

export const TraitResult = z.object({ trait: z.string(), value: z.string(), ads: z.number().int(), wins: z.number().int(), index: z.number().describe("Average result against the brand's own average; 1 is average, above 1 is better"), platforms: z.array(z.string()) });
export const RecallResponse = z.object({
  branch: z.enum(["main", "demo"]), adsSeen: z.number().int(),
  winning: z.array(TraitResult), losing: z.array(TraitResult), untried: z.array(z.object({ trait: z.string(), value: z.string() })),
  insights: z.array(z.object({ id: z.string(), text: z.string(), evidence: z.array(z.string()), createdAt: z.string() })),
  objections: z.array(z.string()), phrases: z.array(z.string()),
  topAds: z.array(z.object({ adId: z.string(), hook: z.string(), index: z.number() })),
});
export type RecallResponse = z.infer<typeof RecallResponse>;

export const OutcomePayload = z.object({
  outcomeId: z.string(), adId: z.string(), platform: Platform, day: z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(14)]),
  index: z.number(), costPerResult: z.number().nullable(), ctr: z.number().nullable(), hookRate: z.number().nullable(), frequency: z.number().nullable(), spend: z.number(), results: z.number(), isFinal: z.boolean(), enoughSpend: z.boolean(),
});
export type OutcomePayload = z.infer<typeof OutcomePayload>;

export const JudgeGrade = z.object({ scope: z.object({ sector: z.string(), platform: z.string(), round: z.number().int() }), comparisons: z.number().int(), matchRate: z.number().nullable(), weight: z.number() });
export type JudgeGrade = z.infer<typeof JudgeGrade>;

export const LineageNode = z.object({ id: z.string(), label: z.string(), title: z.string(), detail: z.record(z.string(), z.unknown()) });
export const LineageEdge = z.object({ from: z.string(), to: z.string(), type: z.string() });
export const LineageResponse = z.object({ adId: z.string(), branch: z.enum(["main", "demo"]), nodes: z.array(LineageNode), edges: z.array(LineageEdge), commits: z.array(z.object({ id: z.string(), at: z.string(), message: z.string() })) });
export type LineageResponse = z.infer<typeof LineageResponse>;

export const LineagePayload = z.object({
  adId: z.string(), campaignId: z.string(), groupId: z.string(), brandId: z.string(), version: z.number().int(),
  campaign: z.object({ name: z.string(), goal: Goal }), group: z.object({ name: z.string(), description: z.string() }),
  concept: z.object({ id: z.string(), angle: z.string(), hook: z.string(), offer: z.string(), visualIdea: z.string(), explores: z.boolean() }),
  traits: AdTraits, framework: z.object({ key: z.string(), name: z.string(), version: z.number().int() }),
  facts: z.array(z.object({ id: z.string(), text: z.string(), sourceUrl: z.string().nullish() })),
  phrases: z.array(z.object({ text: z.string(), kind: z.string() })),
  references: z.array(z.object({ id: z.string(), title: z.string(), takeaway: z.string() })),
  prompts: z.array(z.object({ templateKey: z.string(), version: z.number().int() })),
  assets: z.array(z.object({ id: z.string(), kind: z.string(), aspect: z.string().nullish(), modelId: z.string(), seed: z.number().nullish(), costUsd: z.number(), prompt: z.string() })),
  basedOnAdId: z.string().nullish(),
});
export type LineagePayload = z.infer<typeof LineagePayload>;
