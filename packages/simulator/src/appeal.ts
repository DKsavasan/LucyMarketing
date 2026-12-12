import type { AdFormat, AdTraits, Goal, Platform } from "@marketone/core";
import { hash, normalCdf, Rng } from "./rng.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";

export interface TraitEffect { trait: "hookType" | "style" | "hasPerson"; value: string; effect: number }
/** What this brand's buyers really like. The learning loop has to discover it, so it is the same for every campaign of the brand. */
export type BrandTaste = readonly TraitEffect[];

export interface AppealInput {
  traits: AdTraits; platform: Platform; goal: Goal;
  /** The twins' 0 to 5 score, or null when no study ran. */
  twinScore: number | null;
  seed: number | string;
  taste?: BrandTaste;
  /** goal_platforms.best_formats for this goal and platform. */
  bestFormats?: readonly AdFormat[];
}
export interface AppealComponents {
  formatFit: number; hook: number; offer: number; productPhoto: number; proof: number; length: number; taste: number; twins: number; noise: number;
}
/** 0 is a typical ad, 1 is one standard deviation better. Multiplies click and conversion rates inside the simulator. */
export interface Appeal { appeal: number; components: AppealComponents }

const HOOKS: AdTraits["hookType"][] = ["question", "offer", "story", "testimonial", "number", "how_to", "contrast", "statement"];
const STYLES: AdTraits["style"][] = ["product_photo", "lifestyle", "ugc", "graphic", "illustration", "screen"];
/** Hooks that fit what the ad asks for a little better, on top of the brand's own taste. */
const HOOK_FIT: Record<Goal, AdTraits["hookType"][]> = {
  sales: ["offer", "testimonial"], leads: ["question", "number"], app_installs: ["how_to", "number"], traffic: ["question", "contrast"], awareness: ["story", "contrast"],
};
const TWIN_SHARE = 0.38;
const NOISE_SHARE = 0.45;
/** The middle and spread of 0 to 5 twin scores. */
const TWIN_MID = 3.2;
const TWIN_SPREAD = 0.6;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The same seed always gives the same taste: two hooks and one style that win, one of each that loses, and a view on people in the picture. */
export function brandTaste(seed: number | string): BrandTaste {
  const rng = Rng.of("taste", seed);
  const likely = rng.shuffle<AdTraits["hookType"]>(["offer", "number", "testimonial", "question"]);
  const [good, second] = [likely[0]!, likely[1]!];
  const bad = rng.pick(HOOKS.filter((h) => h !== good && h !== second));
  const styles = rng.shuffle(STYLES.slice(0, 4));
  return [
    { trait: "hookType", value: good, effect: rng.between(0.7, 0.9) }, { trait: "hookType", value: second, effect: rng.between(0.25, 0.4) }, { trait: "hookType", value: bad, effect: -rng.between(0.45, 0.65) },
    { trait: "style", value: styles[0]!, effect: rng.between(0.5, 0.7) }, { trait: "style", value: styles[1]!, effect: -rng.between(0.35, 0.5) },
    { trait: "hasPerson", value: String(rng.chance(0.5)), effect: rng.between(0.25, 0.4) },
  ];
}

type Features = Omit<AppealComponents, "twins" | "noise">;
function features(i: AppealInput): Features {
  const { traits: t, platform, goal } = i;
  const formats = i.bestFormats?.length ? i.bestFormats : DEFAULT_SETTINGS.bestFormats[platform];
  const place = formats.indexOf(t.format);
  const seconds = t.lengthSeconds ?? null;
  const length = (t.format === "video" && seconds !== null ? (seconds < 6 ? -0.12 : seconds > 35 ? -0.25 : seconds <= 20 ? 0.08 : 0) : 0) + (t.wordCount > 60 ? -0.15 : t.wordCount > 0 && t.wordCount <= 25 ? 0.05 : 0);
  return {
    formatFit: place === 0 ? 0.3 : place > 0 ? 0.1 : -0.55,
    hook: HOOK_FIT[goal].includes(t.hookType) ? 0.18 : t.hookType === "statement" ? -0.12 : 0,
    offer: t.concreteOffer ? 0.24 : -0.24,
    productPhoto: t.realProductPhoto ? 0.2 : -0.2,
    proof: t.hasProof ? 0.16 : -0.16,
    length,
    taste: (i.taste ?? []).reduce((sum, e) => sum + (String(t[e.trait]) === e.value ? e.effect : 0), 0),
  };
}

const twinPart = (score: number | null): number => (score === null ? 0 : TWIN_SHARE * clamp((score - TWIN_MID) / TWIN_SPREAD, -2.2, 2.2));
function total(f: Features, twins: number, noise: number): Appeal {
  const components: AppealComponents = { ...f, twins, noise };
  return { appeal: Object.values(components).reduce((a, b) => a + b, 0), components };
}
const noiseFor = (seed: number | string, platform: Platform, attempt: number): number => {
  // Most of an ad's luck follows it everywhere; a little is the platform's own.
  const shared = Rng.of("appeal", seed, attempt).normal(), own = Rng.of("appeal", seed, attempt, platform).normal();
  return NOISE_SHARE * (0.85 * shared + 0.53 * own);
};

/** One ad on its own. Use hiddenAppeals for ads that were ranked together, so the twins are right as often as they claim. */
export function hiddenAppeal(i: AppealInput): Appeal { return total(features(i), twinPart(i.twinScore), noiseFor(i.seed, i.platform, 0)); }

export interface AppealGroupInput {
  platform: Platform; goal: Goal;
  /** How often the judge says its top pick is the best ad, for example the sector's brox_prior. */
  judgeAccuracy: number;
  /** One seed per audience group, the same on every platform. */
  seed: number | string;
  taste?: BrandTaste; bestFormats?: readonly AdFormat[];
  ads: { key: string; traits: AdTraits; twinScore: number | null }[];
}

/**
 * Every ad of one audience group on one platform. The features, the twins' modest share and the noise are the same mix as
 * hiddenAppeal. Whether the twins' top pick wins is drawn first, with their stated accuracy, and the noise is redrawn until it
 * agrees, so the win rate holds for any number of ads, any spread of scores and any set of traits.
 */
export function hiddenAppeals(g: AppealGroupInput): Record<string, Appeal> {
  const ads = [...g.ads].sort((a, b) => (a.key < b.key ? -1 : 1));
  const parts = ads.map((ad) => ({ f: features({ ...ad, platform: g.platform, goal: g.goal, seed: ad.key, ...(g.taste ? { taste: g.taste } : {}), ...(g.bestFormats ? { bestFormats: g.bestFormats } : {}) }), twins: twinPart(ad.twinScore), seed: hash(g.seed, ad.key) }));
  const draw = (attempt: number): Appeal[] => parts.map((p) => total(p.f, p.twins, noiseFor(p.seed, g.platform, attempt)));
  const asRecord = (list: Appeal[]): Record<string, Appeal> => Object.fromEntries(list.map((a, i) => [ads[i]!.key, a]));

  const judged = ads.filter((a) => a.twinScore !== null);
  if (judged.length < 2) return asRecord(draw(0));
  const top = ads.indexOf(judged.reduce((a, b) => (b.twinScore! > a.twinScore! ? b : a)));
  // Being right or wrong mostly carries over between platforms, without being identical on all of them.
  const verdict = 0.8 * Rng.of("judge", g.seed).normal() + 0.6 * Rng.of("judge", g.seed, g.platform).normal();
  const right = normalCdf(verdict) < clamp(g.judgeAccuracy, 0, 1);
  const winner = (list: Appeal[]): number => list.reduce((best, a, i) => (a.appeal > list[best]!.appeal ? i : best), 0);
  for (let attempt = 0; attempt < 120; attempt++) {
    const list = draw(attempt);
    if ((winner(list) === top) === right) return asRecord(list);
  }
  // The features settled it on their own: move just enough luck onto one ad to change the winner.
  const list = draw(0), best = winner(list);
  const lift = right ? top : list.reduce((pick, a, i) => (i !== top && (pick === top || a.appeal > list[pick]!.appeal) ? i : pick), top);
  const { twins, noise, ...f } = list[lift]!.components;
  list[lift] = total(f, twins, noise + list[best]!.appeal - list[lift]!.appeal + 0.05);
  return asRecord(list);
}
