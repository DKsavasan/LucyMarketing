import type { AudienceTargeting } from "@marketone/core";
import type { Connection, LaunchSpec } from "../types.ts";
import { asArray, asObject } from "./value.ts";

export type LookupKind = "interests" | "cities" | "languages" | "countries";

/**
 * Platforms take interests and cities as their own IDs, found through a lookup call. A live connection has to carry the
 * answers in connection.extra.targetingIds[kind][name]; the demo makes up a steady ID in the right format instead.
 */
export function lookupId(c: Connection, kind: LookupKind, name: string, sample: () => string): string {
  const known = (c.extra.targetingIds as Partial<Record<LookupKind, Record<string, string>>> | undefined)?.[kind]?.[name];
  if (known) return known;
  if (c.mode === "live") throw new Error(`${c.platform} has no ID for "${name}" yet. Look up its ${kind} before building the requests.`);
  return sample();
}

/** The platform's age buckets that overlap a range. Buckets without an upper end use Infinity. */
export function ageBuckets<T extends { min: number; max: number }>(buckets: readonly T[], ageMin: number, ageMax: number): T[] {
  return buckets.filter((b) => b.max >= ageMin && b.min <= (ageMax >= 65 ? Infinity : ageMax));
}

export function oneGender(genders: readonly string[]): "female" | "male" | null {
  const set = new Set(genders.filter((g) => g !== "all"));
  if (genders.includes("all") || set.size !== 1) return null;
  return set.has("female") ? "female" : "male";
}

/**
 * What the special_categories rows say about this platform, or null when they ask for nothing here.
 * Some limits only hold once an ad runs in the countries listed under declared_in.
 */
export function categoryLimit(spec: LaunchSpec): Record<string, unknown> | null {
  const limit = asObject(spec.specialCategoryLimits[spec.platform]);
  if (Object.keys(limit).length === 0) return null;
  const only = asArray(limit.declared_in);
  return only.length === 0 || spec.groups.some((g) => g.targeting.countries.some((c) => only.includes(c))) ? limit : null;
}

/** What a platform calls each special category, by our own key. An empty list means there is nothing to declare there for that category. */
export type CategoryWords = Readonly<Record<string, readonly string[]>>;

export class UnknownCategoryError extends Error {
  readonly platform: string;
  readonly category: string;
  constructor(platform: string, category: string) {
    super(`We do not know how to declare "${category}" ads on ${platform}, so nothing was sent.`);
    this.name = "UnknownCategoryError";
    this.platform = platform;
    this.category = category;
  }
}

/**
 * The declared categories in the platform's words. A launch may name them by our key or in those words already. Anything else stops the
 * build: a campaign that goes out undeclared, or under a made-up word, breaks the platform's rules and sometimes the law.
 */
export function declaredCategories(spec: LaunchSpec, words: CategoryWords): string[] {
  const own = new Map(Object.entries(words)), known = new Set(Object.values(words).flat());
  const named = spec.specialCategories.map((c) => c.trim()).filter((c) => c.toLowerCase() !== "none");
  return [...new Set(named.flatMap((c) => {
    const found = own.get(c.toLowerCase()) ?? (known.has(c.toUpperCase()) ? [c.toUpperCase()] : null);
    if (!found) throw new UnknownCategoryError(spec.platform, c);
    return found;
  }))];
}

const numberOf = (v: unknown): number => (typeof v === "number" ? v : 0);
/** The audience once those limits are applied. A platform that names a top age does not allow narrowing by age at all. */
export function allowedAudience(spec: LaunchSpec, t: AudienceTargeting): AudienceTargeting {
  const limit = categoryLimit(spec);
  if (!limit) return t;
  const byCountry = asObject(limit.age_min_by_country);
  const floor = Math.max(numberOf(limit.age_min), ...t.countries.map((c) => numberOf(byCountry[c])));
  const everyAge = typeof limit.age_max === "number";
  const ageMin = everyAge && floor > 0 ? floor : Math.max(t.ageMin, floor);
  return {
    ...t, ageMin, ageMax: everyAge ? numberOf(limit.age_max) : Math.max(t.ageMax, ageMin),
    genders: limit.genders === "all" ? ["all"] : t.genders, interests: limit.narrow_interests === false ? [] : t.interests,
  };
}
