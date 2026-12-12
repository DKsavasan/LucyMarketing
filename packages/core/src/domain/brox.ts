import { z } from "zod";
import { Platform } from "./platforms.ts";

export const BROX_QUESTIONS = ["stop", "understanding", "relevance", "offer", "trust", "next_step", "intent", "barrier", "feeling", "head_to_head"] as const;
export const BroxQuestionKey = z.enum(BROX_QUESTIONS);
export type BroxQuestionKey = z.infer<typeof BroxQuestionKey>;

export const BroxAdapter = z.enum(["simulated", "brox_demo_import", "brox_live"]);
export type BroxAdapter = z.infer<typeof BroxAdapter>;

export const BroxAudience = z.object({
  key: z.string().describe("Stable id for the audience group, so the same twins answer each time"),
  name: z.string(), description: z.string(), ageMin: z.number().int(), ageMax: z.number().int(),
  countries: z.array(z.string()), interests: z.array(z.string()), situation: z.string(), sector: z.string(),
});
export type BroxAudience = z.infer<typeof BroxAudience>;

export const BroxItem = z.object({
  itemId: z.string(), platform: Platform, headline: z.string(), body: z.string(), offer: z.string().nullish(), button: z.string().nullish(),
  visualDescription: z.string(), imageUrls: z.array(z.string()).default([]).describe("Finished image, or video key frames"),
  script: z.string().nullish(), intendedMessage: z.string(),
});
export type BroxItem = z.infer<typeof BroxItem>;

export const BroxStudyInput = z.object({
  round: z.union([z.literal(1), z.literal(2)]),
  campaign: z.object({ brand: z.string(), product: z.string(), goalAction: z.string().describe("buy, sign up, book, install, visit") }),
  audience: BroxAudience,
  context: z.string().nullish().describe("Optional mood or moment added to every twin"),
  items: z.array(BroxItem).min(1).max(12),
  panelSize: z.number().int().min(10).max(50).default(40),
});
export type BroxStudyInput = z.infer<typeof BroxStudyInput>;

export const BroxItemResult = z.object({
  itemId: z.string(), rank: z.number().int(), score: z.number().min(0).max(5),
  questions: z.object({ stop: z.number(), relevance: z.number(), offer: z.number().nullish(), trust: z.number(), intent: z.number() }),
  understoodCorrectly: z.number().min(0).max(1), topReasons: z.array(z.string()), objections: z.array(z.string()), feelings: z.array(z.string()), phrases: z.array(z.string()).default([]),
  bestVotes: z.number().int().default(0), worstVotes: z.number().int().default(0),
});
export type BroxItemResult = z.infer<typeof BroxItemResult>;

export const BroxTwinAnswer = z.object({ twinRef: z.string(), itemId: z.string(), question: BroxQuestionKey, score: z.number().nullish(), answer: z.string() });
export type BroxTwinAnswer = z.infer<typeof BroxTwinAnswer>;

export const BroxStudy = z.object({
  studyId: z.string(), status: z.enum(["queued", "running", "complete", "failed"]), source: BroxAdapter, round: z.number().int(),
  progress: z.number().min(0).max(1),
  panel: z.object({ requested: z.number().int(), matched: z.number().int(), matchQuality: z.number() }),
  sector: z.string(),
  confidence: z.object({ overall: z.number(), sectorPrior: z.number(), agreement: z.number().nullish(), caveats: z.array(z.string()) }),
  items: z.array(BroxItemResult), twinAnswers: z.array(BroxTwinAnswer), error: z.string().nullish(),
});
export type BroxStudy = z.infer<typeof BroxStudy>;
