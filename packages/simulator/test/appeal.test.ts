import { describe, expect, it } from "vitest";
import type { AdTraits, Platform } from "@marketone/core";
import { PLATFORMS } from "@marketone/core";
import { brandTaste, hiddenAppeal, hiddenAppeals } from "../src/index.ts";
import { Rng } from "../src/rng.ts";
import { goals, mean, traits } from "./fixtures.ts";

const HOOKS: AdTraits["hookType"][] = ["question", "offer", "story", "testimonial", "number", "how_to", "contrast", "statement"];
const randomTraits = (r: Rng): AdTraits => traits({
  hookType: r.pick(HOOKS), format: r.pick(["image", "video", "carousel", "text"] as const), style: r.pick(["product_photo", "lifestyle", "ugc", "graphic"] as const), hasPerson: r.chance(0.5), hasProof: r.chance(0.5),
  realProductPhoto: r.chance(0.6), concreteOffer: r.chance(0.5), wordCount: r.int(5, 80), lengthSeconds: r.int(5, 45),
});
/** Scores that partly follow what is on the page, as real twins' do, or not at all. */
const makeGroup = (n: number, size: number, follows: boolean) => {
  const r = Rng.of("test", n, size), platform: Platform = r.pick(PLATFORMS), goal = r.pick(goals);
  const ads = Array.from({ length: size }, (_, k) => { const t = randomTraits(r); return { key: `a${k}`, traits: t, twinScore: 3.2 + 0.55 * r.normal() + (follows ? (t.concreteOffer ? 0.25 : -0.25) + (t.hasProof ? 0.2 : -0.2) : 0) }; });
  return { platform, goal, seed: n, ads, taste: brandTaste(n % 40) };
};
const winRate = (accuracy: number, size: number, follows: boolean, groups = 4000): number => {
  let right = 0;
  for (let n = 0; n < groups; n++) {
    const g = makeGroup(n, size, follows), out = hiddenAppeals({ ...g, judgeAccuracy: accuracy });
    const best = g.ads.reduce((a, b) => (out[b.key]!.appeal > out[a.key]!.appeal ? b : a)), top = g.ads.reduce((a, b) => (b.twinScore > a.twinScore ? b : a));
    if (best.key === top.key) right++;
  }
  return right / groups;
};

describe("hidden appeal", () => {
  it("lets the twins' top pick win about as often as they claim, for any group size and any kind of score", () => {
    for (const accuracy of [0.6, 0.85]) for (const size of [2, 3, 5]) for (const follows of [true, false]) expect(Math.abs(winRate(accuracy, size, follows) - accuracy)).toBeLessThan(0.02);
  });

  it("gives the twins only a modest share of the score", () => {
    const parts = Array.from({ length: 3000 }, (_, n) => makeGroup(n, 3, true)).flatMap((g) => Object.values(hiddenAppeals({ ...g, judgeAccuracy: 0.85 })));
    const spread = (v: number[]): number => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)));
    const total = spread(parts.map((p) => p.appeal)), twins = spread(parts.map((p) => p.components.twins));
    expect(twins / total).toBeGreaterThan(0.2);
    expect(twins / total).toBeLessThan(0.5);
  });

  it("adds up its components and repeats itself", () => {
    const input = { traits: traits({ concreteOffer: true, hasProof: true }), platform: "meta", goal: "sales", twinScore: 3.9, seed: 12, taste: brandTaste(3) } as const;
    const a = hiddenAppeal(input);
    expect(Object.values(a.components).reduce((x, y) => x + y, 0)).toBeCloseTo(a.appeal, 10);
    expect(hiddenAppeal(input)).toEqual(a);
    expect(hiddenAppeal({ ...input, seed: 13 }).appeal).not.toBe(a.appeal);
    const g = makeGroup(5, 4, true);
    for (const x of Object.values(hiddenAppeals({ ...g, judgeAccuracy: 0.85 }))) expect(Object.values(x.components).reduce((p, q) => p + q, 0)).toBeCloseTo(x.appeal, 10);
    expect(hiddenAppeals({ ...g, judgeAccuracy: 0.85 })).toEqual(hiddenAppeals({ ...g, ads: [...g.ads].reverse(), judgeAccuracy: 0.85 }));
  });

  it("rewards an offer, proof, a real photo and the right format", () => {
    const score = (t: Partial<AdTraits>, platform: Platform = "tiktok"): number => mean(Array.from({ length: 400 }, (_, seed) => hiddenAppeal({ traits: traits(t), platform, goal: "sales", twinScore: 3.2, seed }).appeal));
    const base = score({ format: "image" });
    for (const t of [{ format: "video" as const, lengthSeconds: 15 }, { concreteOffer: true }, { hasProof: true }, { hookType: "offer" as const }]) expect(score({ format: "image", ...t })).toBeGreaterThan(base + 0.1);
    expect(score({ realProductPhoto: false })).toBeLessThan(base - 0.1);
    expect(hiddenAppeal({ traits: traits({ format: "text" }), platform: "meta", goal: "sales", twinScore: null, seed: 1, bestFormats: ["text"] }).components.formatFit).toBeGreaterThan(0);
  });

  it("works without any twin scores and keeps a verdict mostly the same across platforms", () => {
    const g = makeGroup(1, 3, true);
    expect(Object.keys(hiddenAppeals({ ...g, judgeAccuracy: 0.85, ads: g.ads.map((a) => ({ ...a, twinScore: null })) }))).toHaveLength(3);
    let same = 0;
    for (let n = 0; n < 500; n++) {
      const x = makeGroup(n, 3, true), best = (platform: Platform): string => { const o = hiddenAppeals({ ...x, platform, judgeAccuracy: 0.7 }); return Object.keys(o).reduce((a, b) => (o[b]!.appeal > o[a]!.appeal ? b : a)); };
      if (best("meta") === best("x")) same++;
    }
    expect(same / 500).toBeGreaterThan(0.6);
    expect(same / 500).toBeLessThan(0.99);
  });
});
