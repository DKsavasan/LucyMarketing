import { validateAgainstRules, type RateFunction, type RuleSubject } from "@marketone/core";
import type { LaunchSpec, RuleIssue, RuleRow } from "../types.ts";
import { asText } from "./value.ts";

/** A launch in the shape the rules engine reads. Its fields are the dot paths in RULE_FIELDS. */
export function toRuleSubject(spec: LaunchSpec): RuleSubject {
  const { connection: c } = spec;
  return {
    platform: spec.platform, goal: spec.goal, currency: c.currency, asOf: spec.startsAt,
    connection: {
      pixelId: c.pixelId, profileId: c.profileId, pageId: asText(c.extra.pageId) ?? c.profileId, instagramId: asText(c.extra.instagramId), fundingSourceId: asText(c.extra.fundingSourceId),
      status: asText(c.extra.status) ?? "connected", scopes: c.scopes,
    },
    campaign: { name: spec.name, specialCategories: spec.specialCategories, advertiserLegalName: spec.advertiserLegalName, appId: spec.appIds.ios ?? spec.appIds.android, endsAt: spec.endsAt },
    groups: spec.groups.map((g) => ({
      groupId: g.groupId, name: g.name, dailyBudget: g.dailyBudget, targeting: g.targeting,
      ads: g.ads.map((ad) => {
        const copy = ad.copy.platforms[spec.platform];
        return { adId: ad.adId, name: ad.name, format: ad.format, copy: copy ? { ...copy, brandName: copy.brandName ?? spec.brandName } : null, link: ad.link, media: ad.media };
      }),
    })),
  };
}

/** Checks a launch against the platform_rules rows. `rate` converts limits written in another currency. */
export const validate = (spec: LaunchSpec, rules: RuleRow[], rate?: RateFunction): RuleIssue[] => validateAgainstRules(toRuleSubject(spec), rules, rate ? { rate } : {});
