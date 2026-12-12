import { AudienceTargeting } from "@marketone/core";

const AGE = /^(\d{2})\s*(?:-|–|to|_)\s*(\d{2})$/;
const AGE_OPEN = /^(\d{2})\s*(?:\+|plus)$/i;

/** The same audience, limited to one slice such as { age: "25-34", gender: "female" }. Null when no platform lets the app target that slice. */
export function narrowTargeting(targeting: unknown, slice: Record<string, string>): AudienceTargeting | null {
  const parsed = AudienceTargeting.safeParse(targeting);
  if (!parsed.success) return null;
  const next = { ...parsed.data };
  let used = 0;
  for (const [key, raw] of Object.entries(slice)) {
    const value = raw.trim();
    if (key === "age") {
      const range = AGE.exec(value), open = AGE_OPEN.exec(value);
      const from = Number(range?.[1] ?? open?.[1] ?? NaN), to = range ? Number(range[2]) : 65;
      if (!Number.isFinite(from)) return null;
      next.ageMin = Math.min(65, Math.max(13, from)); next.ageMax = Math.min(65, Math.max(next.ageMin, to));
    } else if (key === "gender") {
      const g = value.toLowerCase();
      if (g !== "female" && g !== "male") return null;
      next.genders = [g];
    } else if (key === "country" && /^[A-Za-z]{2}$/.test(value)) { next.countries = [value.toUpperCase()]; next.cities = []; }
    else if (key === "city") next.cities = [value];
    else if (key === "community") next.communities = [value.replace(/^r\//, "")];
    else if (key === "interest") { next.interests = [value]; next.broad = false; }
    else return null;
    used++;
  }
  return used > 0 ? next : null;
}
