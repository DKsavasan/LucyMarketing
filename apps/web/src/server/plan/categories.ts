import type { AudienceTargeting, Platform, PlanWarning } from "@marketone/core";
import type { SpecialCategory } from "./types.ts";

interface Limit { allowed: boolean; ageMin: number | null; ageMax: number | null; ageMinByCountry: Record<string, number>; everyGender: boolean; noInterests: boolean; bannedCountries: string[]; approval: string | null }

const num = (v: unknown) => (typeof v === "number" ? v : null);
/** special_categories.limits for one platform. A platform that is not listed has no known limit. */
function limitOn(category: SpecialCategory, platform: Platform): Limit | null {
  const raw = category.limits[platform] as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== "object") return null;
  const byCountry = raw.age_min_by_country && typeof raw.age_min_by_country === "object" ? Object.entries(raw.age_min_by_country).filter((e): e is [string, number] => typeof e[1] === "number") : [];
  return {
    allowed: raw.allowed !== false, ageMin: num(raw.age_min), ageMax: num(raw.age_max), ageMinByCountry: Object.fromEntries(byCountry), everyGender: raw.genders === "all", noInterests: raw.narrow_interests === false,
    bannedCountries: Array.isArray(raw.banned_countries) ? raw.banned_countries.map(String) : [], approval: typeof raw.approval === "string" ? raw.approval : null,
  };
}
const limitsFor = (categories: readonly SpecialCategory[], platforms: readonly Platform[]) => categories.flatMap((c) => platforms.flatMap((p) => limitOn(c, p) ?? []));
const lower = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);

/** Why a platform cannot run these ads at all, or null when it can. */
export function categoryBlock(categories: readonly SpecialCategory[], platform: Platform, name: string, countries: readonly string[]): string | null {
  for (const c of categories) {
    const limit = limitOn(c, platform);
    if (limit && !limit.allowed) return `${name} does not run ads about ${lower(c.label)}.`;
    if (limit && countries.length && countries.every((x) => limit.bannedCountries.includes(x))) return `${name} does not run ads about ${lower(c.label)} in ${countries.length === 1 ? "the country" : "the countries"} you want to reach.`;
  }
  return null;
}

/** Widens an audience to what every chosen platform insists on for these categories. */
export function applyLimits(t: AudienceTargeting, categories: readonly SpecialCategory[], platforms: readonly Platform[]): AudienceTargeting {
  const limits = limitsFor(categories, platforms);
  if (limits.length === 0) return t;
  const floor = Math.max(0, ...limits.map((l) => Math.max(l.ageMin ?? 0, ...t.countries.map((c) => l.ageMinByCountry[c] ?? 0))));
  // A platform that names a top age does not allow narrowing by age at all
  const everyAge = limits.some((l) => l.ageMax !== null);
  const ageMin = Math.min(65, everyAge && floor > 0 ? floor : Math.max(t.ageMin, floor));
  return { ...t, ageMin, ageMax: everyAge ? 65 : Math.max(t.ageMax, ageMin), genders: limits.some((l) => l.everyGender) ? ["all"] : t.genders, broad: t.broad || limits.some((l) => l.noInterests) };
}

export function limitNotes(categories: readonly SpecialCategory[], platforms: readonly { platform: Platform; name: string }[], countries: readonly string[]): PlanWarning[] {
  return categories.flatMap((c) => {
    const on = platforms.flatMap((p) => { const limit = limitOn(c, p.platform); return limit ? [{ ...p, limit }] : []; });
    const wider = on.some((x) => x.limit.ageMax !== null || x.limit.everyGender);
    const notes: PlanWarning[] = [{ code: "special_category", message: `These ads are declared as ${lower(c.label)} ads on every platform${wider ? ", so they reach all adult ages and genders" : ""}.` }];
    for (const { platform, limit, name } of on) {
      const banned = countries.filter((x) => limit.bannedCountries.includes(x));
      if (banned.length) notes.push({ code: "category_country", platform, message: `${name} will not show these ads in ${banned.join(", ")}.` });
      if (limit.approval) notes.push({ code: "category_approval", platform, message: limit.approval });
    }
    return notes;
  });
}
