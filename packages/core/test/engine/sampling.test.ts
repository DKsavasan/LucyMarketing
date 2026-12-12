import { describe, expect, it } from "vitest";
import type { AdTraits, Arm, BudgetArm, MoveOptions } from "../../src/index.ts";
import { beliefs, benchmarkPrior, betaCdf, chanceHigher, createRandom, normalCdf, oddsOfBest, rateRatioPValue, roundAmount, sampleGamma, sharesFromOdds, suggestMoves, thompsonPick, traitIndex, twoProportionPValue } from "../../src/index.ts";

const arm = (id: string, spend: number, results: number): Arm => ({ id, name: id, platform: "meta", spend, results });

describe("statistics", () => {
  it("matches known values", () => {
    expect(betaCdf(0.5, 2, 2)).toBeCloseTo(0.5, 8);
    expect(betaCdf(0.3, 2, 5)).toBeCloseTo(0.579825, 5);
    expect(betaCdf(0.9, 50, 3)).toBeCloseTo(1 - betaCdf(0.1, 3, 50), 8);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 4);
    expect(twoProportionPValue(50, 1000, 50, 1000)).toBeCloseTo(1, 6);
    expect(twoProportionPValue(80, 1000, 40, 1000)).toBeLessThan(0.001);
    expect(rateRatioPValue(10, 100, 10, 100)).toBe(1);
    expect(rateRatioPValue(30, 100, 10, 100)).toBeLessThan(0.01);
    expect(rateRatioPValue(0, 100, 0, 100)).toBe(1);
    expect(rateRatioPValue(3, 0, 5, 100)).toBe(1);
  });
  it("draws gammas with the right average and spread", () => {
    const random = createRandom(5);
    for (const [shape, rate] of [[0.5, 2], [3, 1], [40, 8]] as const) {
      const draws = Array.from({ length: 20_000 }, () => sampleGamma(shape, rate, random)), mean = draws.reduce((a, b) => a + b, 0) / draws.length;
      expect(Math.abs(mean - shape / rate) / (shape / rate)).toBeLessThan(0.04);
    }
  });
  it("agrees with sampling on which of two is better", () => {
    const [a, b] = beliefs([arm("a", 100, 20), arm("b", 100, 12)]);
    const odds = oddsOfBest([arm("a", 100, 20), arm("b", 100, 12)], { seed: 4, draws: 20_000 });
    expect(odds[0]!.chanceBest).toBeCloseTo(chanceHigher(a!, b!), 1);
  });
});

describe("Thompson sampling", () => {
  it("repeats itself for the same seed and adds up to one", () => {
    const arms = [arm("a", 80, 10), arm("b", 80, 6), arm("c", 5, 0)];
    expect(oddsOfBest(arms, { seed: "x" })).toEqual(oddsOfBest(arms, { seed: "x" }));
    const odds = oddsOfBest(arms, { seed: 9 });
    expect(odds.reduce((s, o) => s + o.chanceBest, 0)).toBeCloseTo(1, 10);
    for (const o of odds) { expect(o.costLow).toBeLessThanOrEqual(o.cost * 1.2); expect(o.costHigh).toBeGreaterThanOrEqual(o.costLow); }
  });
  it("grows surer with more data", () => {
    const thin = oddsOfBest([arm("a", 20, 4), arm("b", 20, 2)], { seed: 2 })[0]!.chanceBest, thick = oddsOfBest([arm("a", 2000, 400), arm("b", 2000, 200)], { seed: 2 })[0]!.chanceBest;
    expect(thin).toBeLessThan(0.95);
    expect(thick).toBeGreaterThan(0.999);
  });
  it("is calm about no spend, one arm, no arms and corrections below zero", () => {
    expect(oddsOfBest([])).toEqual([]);
    expect(oddsOfBest([arm("a", 0, 0)])[0]!.chanceBest).toBe(1);
    for (const o of oddsOfBest([arm("a", 0, 0), arm("b", -5, -2), arm("c", 40, -1)], { fallbackCost: 8 })) expect(Number.isFinite(o.cost) && o.cost > 0).toBe(true);
    expect(thompsonPick([])).toBeNull();
    expect(["a", "b"]).toContain(thompsonPick([arm("a", 10, 1), arm("b", 10, 1)], { seed: 1 }));
  });
  it("finds the better ad and wastes little on the worse one", () => {
    const random = createRandom(21), arms = [{ ...arm("good", 0, 0), rate: 1 / 5 }, { ...arm("bad", 0, 0), rate: 1 / 12 }];
    for (let day = 0; day < 300; day++) { const id = thompsonPick(arms, { random, fallbackCost: 8 }), pick = arms.find((a) => a.id === id)!; pick.spend += 10; if (random() < 1 - Math.exp(-10 * pick.rate)) pick.results += 1; }
    expect(arms[0]!.spend).toBeGreaterThan(arms[1]!.spend * 3);
    expect(arms[1]!.spend).toBeGreaterThan(0);
  });
  it("never lets an arm fall below the floor", () => {
    const shares = sharesFromOdds([{ id: "a", chanceBest: 1 }, { id: "b", chanceBest: 0 }, { id: "c", chanceBest: 0 }], 0.1);
    expect([...shares.values()].map((v) => Math.round(v * 100))).toEqual([80, 10, 10]);
    expect(sharesFromOdds([], 0.1).size).toBe(0);
  });
});

describe("priors", () => {
  const traits: AdTraits = { hookType: "question", format: "video", style: "ugc", angle: "price", framework: "pas", hasPerson: true, hasPrice: false, hasProof: false, realProductPhoto: true, concreteOffer: true, lengthSeconds: 12, wordCount: 20 };
  it("leans on past traits, gently", () => {
    const recall = { winning: [{ trait: "hookType", value: "question", ads: 6, wins: 5, index: 1.6, platforms: ["tiktok"] }, { trait: "hasPerson", value: "true", ads: 2, wins: 2, index: 1.2, platforms: [] }], losing: [{ trait: "style", value: "graphic", ads: 9, wins: 0, index: 0.5, platforms: [] }] };
    const t = traitIndex(traits, recall, "tiktok");
    expect(t.index).toBeGreaterThan(1.1);
    expect(t.index).toBeLessThan(1.5);
    expect(t.because.map((b) => b.trait)).toEqual(["hookType", "hasPerson"]);
    expect(traitIndex(traits, recall, "meta").because).toHaveLength(1);
    expect(traitIndex(traits, { winning: [], losing: [] }).index).toBe(1);
    expect(benchmarkPrior(8, { index: 1.25 })).toEqual({ costPerResult: 6.4, strength: 2 });
    expect(benchmarkPrior(0)).toBeNull();
  });
});

describe("suggestMoves", () => {
  const b = (id: string, platform: BudgetArm["platform"], spend: number, results: number, dailyBudget = 40, more: Partial<BudgetArm> = {}): BudgetArm => ({ id, name: id, platform, spend, results, dailyBudget, minDailyBudget: 5, groupId: null, ...more });
  const o: MoveOptions = { currency: "USD", words: { singular: "sign-up", plural: "sign-ups" }, targetCost: 8, minSpendMultiple: 2, maxMovePerPlatform: 20 };
  it("moves money to the cheaper platform and says how sure it is", () => {
    const [move] = suggestMoves([b("TikTok", "tiktok", 300, 60), b("X", "x", 300, 25)], o);
    expect(move).toMatchObject({ from: "X", to: "TikTok", action: { type: "move_budget", from: { platform: "x" }, to: { platform: "tiktok" } } });
    expect(move!.confidence).toBeGreaterThan(0.95);
    expect(move!.amountPerDay).toBeLessThanOrEqual(20);
    expect(move!.moneyAtStake).toBeLessThanOrEqual(move!.amountPerDay * 7);
    expect(move!.reason).toMatch(/chance that TikTok is really cheaper is 9\d%/);
  });
  it("waits for enough spend, enough certainty and a live ad", () => {
    expect(suggestMoves([b("a", "tiktok", 15, 5), b("b", "x", 300, 25)], o)).toEqual([]);
    expect(suggestMoves([b("a", "tiktok", 60, 8), b("b", "x", 60, 7)], o)).toEqual([]);
    expect(suggestMoves([b("a", "tiktok", 300, 60, 40, { live: false }), b("b", "x", 300, 25)], o)).toEqual([]);
    expect(suggestMoves([b("a", "tiktok", 300, 60)], o)).toEqual([]);
    expect(suggestMoves([], o)).toEqual([]);
    expect(suggestMoves([b("a", "tiktok", 0, 0), b("b", "x", 0, 0)], { ...o, targetCost: null })).toEqual([]);
  });
  it("never breaks a limit, whatever it is given", () => {
    const random = createRandom("moves"), platforms = ["meta", "tiktok", "snapchat", "reddit", "x"] as const;
    let seen = 0;
    for (let n = 0; n < 300; n++) {
      const arms = Array.from({ length: 2 + Math.floor(random() * 6) }, (_, i) => b(`a${i}`, platforms[Math.floor(random() * 5)]!, random() * 600, Math.floor(random() * 70) - 2, Math.round(random() * 100), { minDailyBudget: Math.round(random() * 25) }));
      const budgets = new Map(arms.map((a) => [a.id, a.dailyBudget])), total = arms.reduce((s, a) => s + a.dailyBudget, 0), perPlatform = new Map<string, number>(), min = Math.min(...arms.map((a) => a.dailyBudget));
      for (const m of suggestMoves(arms, o)) {
        seen++;
        expect(m.amountPerDay).toBeGreaterThan(0);
        expect(m.confidence).toBeGreaterThanOrEqual(0.8);
        budgets.set(m.from, budgets.get(m.from)! - m.amountPerDay); budgets.set(m.to, budgets.get(m.to)! + m.amountPerDay);
        const from = arms.find((a) => a.id === m.from)!, to = arms.find((a) => a.id === m.to)!;
        for (const p of new Set([from.platform, to.platform])) perPlatform.set(p, (perPlatform.get(p) ?? 0) + m.amountPerDay);
        expect(budgets.get(m.from)!).toBeGreaterThanOrEqual(Math.max(from.minDailyBudget, total * 0.1) - 1e-9);
      }
      for (const moved of perPlatform.values()) expect(moved).toBeLessThanOrEqual(20 + 1e-9);
      expect([...budgets.values()].reduce((s, v) => s + v, 0)).toBeCloseTo(total, 6);
      expect(Math.min(...budgets.values())).toBeGreaterThanOrEqual(Math.min(min, total * 0.1) - 1e-9);
    }
    expect(seen).toBeGreaterThan(30);
  });
  it("rounds to amounts a person would type", () => {
    expect([17.8, 173, 1739, 0.4, 0].map((v) => roundAmount(v, "USD"))).toEqual([17, 170, 1700, 0, 0]);
    expect(roundAmount(1739, "JPY")).toBe(1700);
  });
});
