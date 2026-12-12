import type { AudienceTargeting, Platform } from "@marketone/core";
import { Rng } from "./rng.ts";
import type { Share, SimSettings } from "./settings.ts";

export interface SliceTable { values: string[]; people: Float64Array; clicks: Float64Array; converts: Float64Array; cost: Float64Array; best: string | null }
export type Dimension = "age" | "gender" | "country" | "placement" | "device" | "region" | "community";

const ALIASES: Record<string, Dimension> = {
  age: "age", age_range: "age", gender: "gender", country: "country", country_code: "country", placement: "placement", platform: "placement", publisher_platform: "placement", platform_position: "placement",
  device: "device", device_platform: "device", impression_device: "device", os: "device", operating_system: "device", os_type: "device", region: "region", province: "region", dma: "region", metro: "region", city: "region",
  community: "community", subreddit: "community",
};
export const dimensionOf = (breakdown: string): Dimension | null => ALIASES[breakdown.toLowerCase()] ?? null;

const uneven = (values: string[], key: string): Share[] => values.map((value, i) => ({ value, share: (1 / (1 + i * 0.55)) * Rng.of(key, value).between(0.75, 1.25) }));

function shares(dim: Dimension, targeting: AudienceTargeting, platform: Platform, country: string | null, key: string, s: SimSettings): Share[] {
  const countries = targeting.countries.length > 0 ? targeting.countries : [country ?? "US"];
  switch (dim) {
    case "age": {
      const inRange = s.ages.flatMap(({ value, share }) => {
        const [lo, hi] = value.endsWith("+") ? [65, 80] : (value.split("-").map(Number) as [number, number]);
        const from = Math.max(lo!, targeting.ageMin), to = Math.min(hi!, targeting.ageMax >= 65 ? 80 : targeting.ageMax);
        return to >= from ? [{ value, share: (share * (to - from + 1)) / (hi! - lo! + 1) }] : [];
      });
      return inRange.length > 0 ? inRange : s.ages;
    }
    case "gender": {
      const all = targeting.genders.length === 0 || targeting.genders.includes("all") || targeting.genders.length > 1;
      return all ? s.genders : s.genders.filter((g) => g.value === targeting.genders[0]);
    }
    case "country": return uneven(countries, "country");
    case "device": return s.devices;
    case "placement": return s.placements[platform] ?? [{ value: "feed", share: 1 }];
    case "region": {
      if (targeting.cities.length > 0) return uneven(targeting.cities, "city");
      const merged = new Map<string, number>();
      for (const c of uneven(countries, "country")) for (const r of s.regions[c.value] ?? [{ value: c.value, share: 1 }]) merged.set(r.value, (merged.get(r.value) ?? 0) + r.share * c.share);
      return [...merged].map(([value, share]) => ({ value, share }));
    }
    case "community": {
      const named = uneven(targeting.communities, key);
      return targeting.broad || named.length === 0 ? [...named, { value: "other", share: named.length === 0 ? 1 : 0.35 * named.reduce((a, b) => a + b.share, 0) }] : named;
    }
  }
}

/** Which slice, if any, clearly does better for this audience. The same on every platform, except communities. */
function standout(groupKey: string, seed: number, dim: Dimension, targeting: AudienceTargeting, s: SimSettings): boolean {
  if (dim === "community") return targeting.communities.length > 1 && Rng.of(seed, groupKey, "community-standout").chance(s.standout.communityChance);
  const rng = Rng.of(seed, groupKey, "standout");
  if (!rng.chance(s.standout.chance)) return false;
  const many = targeting.countries.length > 1;
  const options: [Dimension, number][] = [["age", 5], ["gender", 3], ["device", 2], ["placement", 2], ["region", 1.5], ["country", many ? 3 : 0]];
  let u = rng.next() * options.reduce((a, [, w]) => a + w, 0);
  for (const [d, w] of options) { u -= w; if (u < 0) return d === dim; }
  return false;
}

export function sliceTable(breakdown: string, g: { key: string; platform: Platform; targeting: AudienceTargeting; country: string | null; seed: number; settings: SimSettings }): SliceTable {
  const dim = dimensionOf(breakdown);
  const list: Share[] = dim ? shares(dim, g.targeting, g.platform, g.country, g.key, g.settings) : [{ value: "unknown", share: 1 }];
  const n = list.length, rng = Rng.of(g.seed, g.key, dim ?? breakdown, "slices");
  const t: SliceTable = { values: list.map((x) => x.value), people: new Float64Array(n), clicks: new Float64Array(n), converts: new Float64Array(n), cost: new Float64Array(n), best: null };
  for (let i = 0; i < n; i++) {
    t.people[i] = Math.max(1e-6, list[i]!.share) * rng.lognormal(0.14);
    t.clicks[i] = rng.lognormal(0.07); t.converts[i] = rng.lognormal(0.07); t.cost[i] = rng.lognormal(0.05);
  }
  if (dim && n > 1 && standout(g.key, g.seed, dim, g.targeting, g.settings)) {
    const sum = t.people.reduce((a, b) => a + b, 0);
    const big = [...t.people.keys()].filter((i) => t.people[i]! / sum >= 0.1 && t.people[i]! / sum <= 0.55 && !/^(unknown|other)/i.test(t.values[i]!));
    if (big.length > 0) {
      const i = rng.pick(big);
      t.clicks[i] = t.clicks[i]! * g.settings.standout.clicks; t.converts[i] = t.converts[i]! * g.settings.standout.converts; t.best = t.values[i]!;
    }
  }
  return t;
}

/** A believable number of people for a persona on one platform. Pretend, like everything else in this package. */
export function estimateAudience(i: { targeting: AudienceTargeting; platform: Platform; seed: number | string }): number {
  const { targeting: t } = i;
  const rng = Rng.of("audience", i.seed, i.platform);
  const years = Math.max(1, Math.min(t.ageMax, 65) - t.ageMin) / 52;
  const places = t.cities.length > 0 ? t.cities.length * 0.06 : Math.max(1, t.countries.length);
  const oneGender = t.genders.length === 1 && t.genders[0] !== "all" ? 0.5 : 1;
  const focus = t.broad ? 1 : Math.min(0.5, 0.05 + 0.03 * (t.interests.length + t.keywords.length));
  if (i.platform === "reddit" && t.communities.length > 0 && !t.broad) return Math.round(t.communities.length * 140_000 * rng.between(0.6, 1.5));
  return Math.max(8_000, Math.round(9_000_000 * places * years * oneGender * focus * rng.between(0.6, 1.4)));
}
