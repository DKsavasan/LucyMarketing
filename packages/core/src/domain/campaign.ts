import { z } from "zod";
import { AdFormat, AspectRatio, Goal, Platform } from "./platforms.ts";
import { AudienceTargeting, BuyerBrief } from "./brand.ts";

export const CampaignStatus = z.enum(["draft", "planning", "plan_ready", "generating", "review", "publishing", "live", "paused", "ended", "failed"]);
export type CampaignStatus = z.infer<typeof CampaignStatus>;

export const CampaignSize = z.enum(["quick_boost", "standard", "launch", "always_on"]);

export const SuccessTarget = z.object({ metric: z.enum(["cost_per_result", "cpm_reach", "roas"]), value: z.number().positive(), label: z.string().describe("For example: sign-ups under $8 each") });
export type SuccessTarget = z.infer<typeof SuccessTarget>;

export const PlanAudienceGroup = z.object({
  personaId: z.string().uuid().nullish(), name: z.string(), description: z.string(), brief: BuyerBrief, targeting: AudienceTargeting,
  isTest: z.boolean().default(false), budgetShare: z.number().min(0).max(1),
});
export type PlanAudienceGroup = z.infer<typeof PlanAudienceGroup>;

export const PlanPlatform = z.object({ platform: Platform, reason: z.string(), dailyBudget: z.number().nonnegative(), objective: z.string(), formats: z.array(AdFormat) });
export type PlanPlatform = z.infer<typeof PlanPlatform>;

/** campaigns.plan: the editable plan card. */
export const CampaignPlan = z.object({
  name: z.string(),
  goal: Goal,
  promoted: z.object({ kind: z.enum(["product", "offer", "page", "event", "app", "brand"]), title: z.string(), productId: z.string().uuid().nullish(), detail: z.string().nullish() }),
  landingUrl: z.string().nullish(),
  groups: z.array(PlanAudienceGroup).min(1).max(4),
  platforms: z.array(PlanPlatform).min(1),
  totalBudget: z.number().positive(),
  currency: z.string().length(3),
  startsOn: z.string().describe("YYYY-MM-DD"),
  endsOn: z.string().describe("YYYY-MM-DD"),
  adsPerGroup: z.number().int().min(1).max(5),
  formats: z.array(AdFormat).min(1),
  size: CampaignSize,
  successTarget: SuccessTarget,
  expect: z.object({ resultsLow: z.number(), resultsHigh: z.number(), costPerResultLow: z.number(), costPerResultHigh: z.number(), basis: z.enum(["your_history", "benchmarks"]), note: z.string() }),
  warnings: z.array(z.object({ code: z.string(), message: z.string(), platform: Platform.nullish() })),
  learned: z.array(z.object({ lesson: z.string(), change: z.string(), evidence: z.string() })).default([]).describe("What past results changed in this plan"),
});
export type CampaignPlan = z.infer<typeof CampaignPlan>;

/** Advanced drawer. Null means: use the platform's automatic option. */
export const AdvancedSettings = z.object({
  bidStrategy: z.string().nullish(), bidAmount: z.number().positive().nullish().describe("For bid strategies that need an amount. In the ad account's currency once it reaches a connector"),
  placements: z.array(z.string()).nullish(), dayparting: z.array(z.number()).nullish(),
  frequencyCap: z.number().nullish(), excludedAudiences: z.array(z.string()).nullish(), attributionWindow: z.string().nullish(),
});
export type AdvancedSettings = z.infer<typeof AdvancedSettings>;

export const ConceptDraft = z.object({
  angle: z.string(), frameworkKey: z.string(), hook: z.string(), offer: z.string(), button: z.string(),
  visualIdea: z.string(), format: AdFormat, factIds: z.array(z.string()).min(1), buyerPhrase: z.string().nullish(),
  answersObjection: z.string().nullish(), explores: z.boolean().describe("True when it deliberately tries something untested for this brand"),
  slots: z.record(z.string(), z.string()).describe("Framework slots filled from the facts bank and buyer brief"),
});
export type ConceptDraft = z.infer<typeof ConceptDraft>;

/** One platform's text. Field names are the app's own; connectors map them onto each API. */
export const PlatformCopy = z.object({ headline: z.string(), body: z.string(), button: z.string(), brandName: z.string().nullish(), displayUrl: z.string().nullish() });
export type PlatformCopy = z.infer<typeof PlatformCopy>;
export const AdCopy = z.object({ platforms: z.partialRecord(Platform, PlatformCopy), overlay: z.object({ headline: z.string(), sub: z.string().nullish(), price: z.string().nullish(), button: z.string().nullish() }) });
export type AdCopy = z.infer<typeof AdCopy>;

/** Built from PANO reference descriptions, never from the reference images. */
export const VisualSpec = z.object({
  subject: z.string(), scene: z.string(), composition: z.string(), focalPoint: z.string(), lighting: z.string(), camera: z.string(), mood: z.array(z.string()),
  palette: z.array(z.object({ hex: z.string(), role: z.string() })),
  overlay: z.object({
    template: z.enum(["bottom_panel", "top_headline", "side_split", "quiet_corner", "big_number", "quote_card"]),
    textZone: z.enum(["top", "bottom", "left", "right", "center"]),
    textColor: z.string(), panelColor: z.string().nullish(), headlineScale: z.enum(["s", "m", "l", "xl"]),
  }),
  negatives: z.array(z.string()), finish: z.string(),
});
export type VisualSpec = z.infer<typeof VisualSpec>;

export const VideoScript = z.object({
  hookFrame: z.string(),
  shots: z.array(z.object({ seconds: z.number().min(2).max(10), visual: z.string(), motion: z.string(), voiceover: z.string(), caption: z.string() })).min(1).max(5),
  musicMood: z.string(), voice: z.string(),
});
export type VideoScript = z.infer<typeof VideoScript>;

/** Creative traits. The learning loop and the simulator both read these. */
export const AdTraits = z.object({
  hookType: z.enum(["question", "offer", "story", "testimonial", "number", "how_to", "contrast", "statement"]),
  format: AdFormat, style: z.enum(["product_photo", "lifestyle", "ugc", "graphic", "illustration", "screen"]),
  angle: z.string(), framework: z.string(), hasPerson: z.boolean(), hasPrice: z.boolean(), hasProof: z.boolean(),
  realProductPhoto: z.boolean(), concreteOffer: z.boolean(), lengthSeconds: z.number().nullish(), wordCount: z.number().int(),
});
export type AdTraits = z.infer<typeof AdTraits>;

export const CriticVerdict = z.object({
  pass: z.boolean(),
  bannedPhrases: z.array(z.string()),
  specificity: z.number().min(0).max(10),
  swapTest: z.object({ pass: z.boolean(), reason: z.string() }).describe("Fails when a competitor could run the ad unchanged"),
  claims: z.array(z.object({ claim: z.string(), supported: z.boolean(), factId: z.string().nullish() })),
  visual: z.object({ artifacts: z.array(z.string()), productIntact: z.boolean(), brandColours: z.boolean(), garbledText: z.boolean() }).nullish(),
  policyRisks: z.array(z.object({ platform: Platform.nullish(), risk: z.string(), severity: z.enum(["low", "high"]) })),
  note: z.string().describe("What to change on the next try"),
});
export type CriticVerdict = z.infer<typeof CriticVerdict>;

export const AssetKind = z.enum(["image", "carousel_frame", "video", "audio", "music", "poster", "raw_image", "raw_video"]);
export const AssetNeed = z.object({ kind: AssetKind, aspect: AspectRatio, platforms: z.array(Platform) });
export type AssetNeed = z.infer<typeof AssetNeed>;
