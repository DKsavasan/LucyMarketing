import { describe, expect, it } from "vitest";
import type { Baseline, ScoreInput } from "../../src/index.ts";
import { OutcomePayload, blendBaselines, brandBaseline, createRandom, isDayFinal, needsRescore, scoreOutcome, toOutcomePayload } from "../../src/index.ts";

const brand: Baseline = { costPerResult: 8, ctr: 0.01, hookRate: 0.25, results: 1000 }, benchmark: Baseline = { costPerResult: 16, ctr: 0.008, hookRate: 0.2, results: 0 };
const input = (more: Partial<ScoreInput> = {}): ScoreInput => ({ goal: "sales", isVideo: false, values: { spend: 800, results: 100, impressions: 100_000, link_clicks: 1000 }, brand, benchmark, targetCost: 8, isFinal: true, ...more });

describe("scoreOutcome", () => {
  it("scores an average ad about 1, and a cheaper one above it", () => {
    expect(scoreOutcome(input()).qualityIndex).toBeCloseTo(1, 1);
    expect(scoreOutcome(input()).benchmarkIndex).toBeCloseTo(2, 1);
    expect(scoreOutcome(input({ values: { spend: 800, results: 200 } })).qualityIndex).toBeGreaterThan(1.8);
    expect(scoreOutcome(input({ values: { spend: 800, results: 50 } })).qualityIndex).toBeLessThan(0.6);
  });
  it("guards against too little spend and keeps a lucky first result in check", () => {
    const lucky = scoreOutcome(input({ values: { spend: 2, results: 1 } }));
    expect(lucky.enoughSpend).toBe(false);
    expect(lucky.qualityIndex).toBeLessThan(2);
    expect(scoreOutcome(input({ values: { spend: 16, results: 0 } }))).toMatchObject({ enoughSpend: true, costPerResult: null });
    expect(scoreOutcome(input({ values: { spend: 16, results: 0 } })).qualityIndex).toBeLessThan(0.4);
    expect(scoreOutcome(input({ values: {} }))).toMatchObject({ spend: 0, results: 0, enoughSpend: false });
  });
  it("falls back to click rate when the pixel sent nothing, and to nothing when there is no baseline", () => {
    const blind = scoreOutcome(input({ values: { spend: 100, results: null, impressions: 100_000, link_clicks: 2000 } }));
    expect(blind.basis).toBe("rate");
    expect(blind.qualityIndex).toBeCloseTo(2, 1);
    expect(scoreOutcome(input({ brand: null, benchmark: null }))).toMatchObject({ basis: "none", qualityIndex: 1, benchmarkIndex: null, enoughSpend: false });
  });
  it("judges awareness by the price of 1,000 people", () => {
    const base = { costPerResult: 6, ctr: 0.01, hookRate: 0.2, results: 500 };
    expect(scoreOutcome(input({ goal: "awareness", brand: base, benchmark: null, targetCost: 6, values: { spend: 300, impressions: 100_000, results: null } }))).toMatchObject({ basis: "cost", enoughSpend: true });
    expect(scoreOutcome(input({ goal: "awareness", brand: base, benchmark: null, targetCost: 6, values: { spend: 300, impressions: 100_000, results: null } })).qualityIndex).toBeCloseTo(2, 1);
  });
  it("stays in range and never falls when results go up", () => {
    const random = createRandom(2);
    for (let n = 0; n < 300; n++) {
      const spend = random() * 500 - 5, results = Math.floor(random() * 60) - 2, a = scoreOutcome(input({ values: { spend, results } })), more = scoreOutcome(input({ values: { spend, results: results + 5 } }));
      expect(a.qualityIndex).toBeGreaterThanOrEqual(0.1);
      expect(a.qualityIndex).toBeLessThanOrEqual(5);
      expect(more.qualityIndex).toBeGreaterThanOrEqual(a.qualityIndex);
      expect(OutcomePayload.safeParse(toOutcomePayload(a, { outcomeId: "o", adId: "a", platform: "x", day: 7 })).success).toBe(true);
    }
  });
});

describe("baselines", () => {
  it("moves from the benchmark to the brand's own average as results come in", () => {
    const at = (results: number) => blendBaselines({ ...brand, results }, benchmark)!.costPerResult!;
    expect(at(0)).toBeCloseTo(16, 5);
    expect(at(10)).toBeCloseTo(32 / 3, 5);
    expect(at(1e6)).toBeCloseTo(8, 2);
    expect(blendBaselines(null, benchmark)).toBe(benchmark);
    expect(blendBaselines(null, null)).toBeNull();
    expect(blendBaselines(brandBaseline("sales", []), benchmark)).toMatchObject({ costPerResult: 16, ctr: 0.008 });
  });
  it("averages the brand's other ads by money, not by ad", () => {
    expect(brandBaseline("sales", [{ spend: 10, results: 10 }, { spend: 90, results: 10 }])).toMatchObject({ costPerResult: 5, results: 20, ctr: null });
  });
});

describe("re-scoring", () => {
  it("settles once final", () => {
    const saved = { isFinal: false, spend: 100, results: 10 };
    expect(needsRescore(saved, { values: { spend: 100, results: 10 }, isFinal: false })).toBe(false);
    expect(needsRescore(saved, { values: { spend: 100, results: 12 }, isFinal: false })).toBe(true);
    expect(needsRescore(saved, { values: { spend: 100, results: 10 }, isFinal: true })).toBe(true);
    expect(needsRescore({ ...saved, isFinal: true }, { values: { spend: 900, results: 1 }, isFinal: true })).toBe(false);
  });
  it("knows when a day stops changing", () => {
    const at = (now: string) => isDayFinal("2026-12-01", { now: new Date(now), timeZone: "America/New_York", correctionWindowDays: 7 });
    expect(at("2026-12-09T04:59:00Z")).toBe(false);
    expect(at("2026-12-09T05:00:00Z")).toBe(true);
  });
});
