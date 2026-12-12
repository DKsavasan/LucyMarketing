import { z } from "zod";
import { AdFormat } from "./platforms.ts";

/** Any rule may carry these. One that names ad formats or countries only counts for an ad in those formats, or an audience in one of those countries. */
const anyRule = {
  formats: z.array(AdFormat).nullish(), countries: z.array(z.string()).nullish(),
  default: z.union([z.string(), z.number(), z.array(z.string())]).nullish().describe("What use_default fills in"),
};
const limit = { currency: z.string().nullish(), by_currency: z.record(z.string(), z.number()).nullish().describe("The platform's own figure per currency. It wins over converting the one above") };

/** Rule kinds the engine understands. Rows in platform_rules hold the numbers; adding a limit is a row, not code. */
export const RuleParams = z.discriminatedUnion("kind", [
  z.object({ ...anyRule, kind: z.literal("required") }),
  z.object({ ...anyRule, kind: z.literal("max_length"), max: z.number().int(), cjk_counts_double: z.boolean().nullish().describe("Chinese, Japanese and Korean characters count as two") }),
  z.object({ ...anyRule, kind: z.literal("min_length"), min: z.number().int() }),
  z.object({ ...anyRule, kind: z.literal("forbid_pattern"), pattern: z.string(), flags: z.string().default("u"), what: z.string() }),
  z.object({ ...anyRule, kind: z.literal("one_of"), values: z.array(z.string()) }),
  z.object({ ...anyRule, ...limit, kind: z.literal("min_value"), min: z.number() }),
  z.object({ ...anyRule, ...limit, kind: z.literal("max_value"), max: z.number() }),
  z.object({ ...anyRule, kind: z.literal("max_count"), max: z.number().int(), min: z.number().int().nullish().describe("Fewest allowed, such as the 2 cards a carousel starts at") }),
  z.object({ ...anyRule, kind: z.literal("min_count"), min: z.number().int() }),
  z.object({ ...anyRule, kind: z.literal("aspect"), allowed: z.array(z.string()), preferred: z.string() }),
  z.object({ ...anyRule, kind: z.literal("duration"), min: z.number(), max: z.number() }),
  z.object({ ...anyRule, kind: z.literal("media_size"), minWidth: z.number().int(), minHeight: z.number().int(), maxMb: z.number().nullish(), types: z.array(z.string()).nullish() }),
  z.object({ ...anyRule, kind: z.literal("age_bracket"), brackets: z.array(z.tuple([z.number().int(), z.number().int()])) }),
  z.object({ ...anyRule, kind: z.literal("not_supported"), what: z.string() }),
]);
export type RuleParams = z.infer<typeof RuleParams>;
export type RuleKind = RuleParams["kind"];

/** Dot paths a rule can point at. `media.*` and `copy.*` are checked per ad; `targeting.*` and `group.*` per audience group. */
export const RULE_FIELDS = [
  "connection.pixelId", "connection.profileId", "connection.pageId", "connection.instagramId", "connection.fundingSourceId", "connection.status", "connection.scopes",
  "campaign.name", "campaign.specialCategories", "campaign.advertiserLegalName", "campaign.appId", "campaign.endsAt", "campaign.formats",
  "group.name", "group.dailyBudget", "group.adCount", "targeting.countries", "targeting.age", "targeting.ageMin", "targeting.genders", "targeting.interests", "targeting.communities",
  "copy.headline", "copy.body", "copy.button", "copy.brandName", "copy.displayUrl", "ad.link", "ad.format",
  "media.aspect", "media.image", "media.video", "media.duration", "media.count",
] as const;
export const RuleField = z.enum(RULE_FIELDS);
export type RuleField = z.infer<typeof RuleField>;

/** What the app does on its own before it ever asks the user. */
export const RuleFix = z.enum(["shorten", "strip", "crop", "trim_video", "raise_budget", "drop_field", "split_group", "nearest_bracket", "use_default", "drop_platform", "reconnect", "ask"]);
export type RuleFix = z.infer<typeof RuleFix>;
