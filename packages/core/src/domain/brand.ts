import { z } from "zod";
import { Goal } from "./platforms.ts";

export const ColorRole = z.enum(["primary", "secondary", "accent", "background", "text", "other"]);
export const BrandColor = z.object({ hex: z.string().regex(/^#[0-9a-fA-F]{6}$/), role: ColorRole, name: z.string().nullish() });
export type BrandColor = z.infer<typeof BrandColor>;

export const BrandFont = z.object({ family: z.string(), role: z.enum(["display", "body", "other"]), source: z.enum(["google", "self_hosted", "system", "unknown"]).default("unknown"), fallback: z.string().nullish() });
export type BrandFont = z.infer<typeof BrandFont>;

export const BrandVoice = z.object({
  adjectives: z.array(z.string()).min(1).max(5),
  summary: z.string(),
  do: z.array(z.string()),
  dont: z.array(z.string()),
  examples: z.array(z.string()).describe("Short lines copied word for word from the site that show the voice"),
});
export type BrandVoice = z.infer<typeof BrandVoice>;

export const BusinessModel = z.enum(["online_shop", "software", "local_service", "app", "lead_generation", "marketplace", "media", "nonprofit", "other"]);

/** Saved in brands.card. Every field is editable by the user; edits are stored in brands.corrections and win over later scrapes. */
export const BrandCard = z.object({
  name: z.string(),
  oneLiner: z.string().describe("What they sell, to whom, in one plain sentence"),
  whatTheySell: z.string(),
  whoItsFor: z.array(z.string()),
  voice: BrandVoice,
  colors: z.array(BrandColor),
  fonts: z.array(BrandFont),
  logoAssetId: z.string().uuid().nullish(),
  languages: z.array(z.string()).describe("BCP 47 codes"),
  countries: z.array(z.string()).describe("ISO 3166-1 alpha-2"),
  industry: z.string().describe("Key from the industries table"),
  sector: z.string().describe("Key from the sectors table"),
  keyPages: z.array(z.object({ url: z.string(), kind: z.string(), title: z.string().nullish() })),
  people: z.array(z.object({ name: z.string(), role: z.string().nullish(), photoUrl: z.string().nullish(), consent: z.boolean().default(false) })),
});
export type BrandCard = z.infer<typeof BrandCard>;

export const Positioning = z.object({
  promise: z.string(),
  priceTier: z.enum(["budget", "mid", "premium", "luxury", "unknown"]),
  differentiators: z.array(z.string()),
  businessModel: BusinessModel,
  likelyGoals: z.array(Goal),
  seasonality: z.array(z.object({ when: z.string(), why: z.string() })),
});
export type Positioning = z.infer<typeof Positioning>;

/** The brand's look in PANO's own vocabulary, so reference searches start from the real brand. */
export const DesignProfile = z.object({
  styles: z.array(z.string()),
  colors: z.array(z.string()),
  typography: z.array(z.string()),
  moods: z.array(z.string()),
  industries: z.array(z.string()),
  summary: z.string(),
  photography: z.string(),
});
export type DesignProfile = z.infer<typeof DesignProfile>;

export const FactKind = z.enum(["price", "spec", "benefit", "guarantee", "delivery", "returns", "review", "rating", "number", "press", "customer", "award", "offer", "ingredient", "other"]);
export const FactDraft = z.object({
  kind: FactKind,
  text: z.string().describe("One concrete, checkable statement"),
  value: z.string().nullish(),
  quote: z.string().nullish().describe("Exact words from the page when this is a review or testimonial"),
  attribution: z.string().nullish().describe("First name or role only, never a full name with contact details"),
  rating: z.number().min(0).max(5).nullish(),
  sourceUrl: z.string(),
  productName: z.string().nullish(),
});
export type FactDraft = z.infer<typeof FactDraft>;

export const CompetitorCard = z.object({
  name: z.string(), url: z.string(), offer: z.string(), pricePoints: z.array(z.string()), promise: z.string(),
  differentiators: z.array(z.string()), proof: z.array(z.string()), visualStyle: z.string(), tone: z.string(), logoUrl: z.string().nullish(),
});
export type CompetitorCard = z.infer<typeof CompetitorCard>;

export const MarketGap = z.object({ title: z.string(), evidence: z.string(), angle: z.string().describe("How an ad can use this gap") });
export type MarketGap = z.infer<typeof MarketGap>;

export const BuyerBrief = z.object({
  situation: z.string(), jobToBeDone: z.string(), pains: z.array(z.string()), desiredResult: z.string(),
  objections: z.array(z.string()), phrases: z.array(z.string()).describe("Buyers' own words"),
});
export type BuyerBrief = z.infer<typeof BuyerBrief>;

/** Plain-language persona plus targeting facts. Per-platform targeting is derived from this by each connector. */
export const AudienceTargeting = z.object({
  countries: z.array(z.string()), cities: z.array(z.string()).default([]),
  ageMin: z.number().int().min(13).max(65), ageMax: z.number().int().min(13).max(65).describe("65 means 65 and over"),
  genders: z.array(z.enum(["female", "male", "all"])), languages: z.array(z.string()).default([]),
  interests: z.array(z.string()), keywords: z.array(z.string()).default([]),
  communities: z.array(z.string()).default([]).describe("Subreddits without the r/ prefix"),
  broad: z.boolean().default(true),
});
export type AudienceTargeting = z.infer<typeof AudienceTargeting>;

export const PersonaDraft = z.object({ name: z.string(), description: z.string(), why: z.string(), brief: BuyerBrief, targeting: AudienceTargeting });
export type PersonaDraft = z.infer<typeof PersonaDraft>;

/** The five onboarding questions. Stored in brands.answers. */
export const OnboardingAnswers = z.object({
  win: Goal.nullish(),
  locations: z.object({ countries: z.array(z.string()), cities: z.array(z.string()) }).nullish(),
  monthlyBudget: z.object({ min: z.number(), max: z.number().nullish() }).nullish(),
  has: z.object({ app: z.boolean(), shop: z.boolean(), booking: z.boolean() }).nullish(),
  specialCategories: z.array(z.string()).nullish().describe("Keys from special_categories; empty array means none apply"),
});
export type OnboardingAnswers = z.infer<typeof OnboardingAnswers>;

export const CreativeSettings = z.object({
  wordsToUse: z.array(z.string()).default([]),
  wordsToAvoid: z.array(z.string()).default([]),
  mustMention: z.array(z.string()).default([]),
  tonePlayful: z.number().min(0).max(100).default(50).describe("0 serious, 100 playful"),
  toneBold: z.number().min(0).max(100).default(50).describe("0 calm, 100 bold"),
  realPeople: z.boolean().default(true),
  ownPhotosOnly: z.boolean().default(false),
  claimStrictness: z.enum(["standard", "strict"]).default("strict"),
  moodboard: z.array(z.object({ referenceId: z.string(), title: z.string(), summary: z.string() })).default([]),
  voicePreferences: z.array(z.object({ rule: z.string(), learnedFrom: z.string(), at: z.string() })).default([]),
});
export type CreativeSettings = z.infer<typeof CreativeSettings>;
