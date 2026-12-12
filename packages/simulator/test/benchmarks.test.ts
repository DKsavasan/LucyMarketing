import { describe, expect, it } from "vitest";
import { benchmarkElsewhere, benchmarkFor, referencesFor, type BenchmarkRow } from "../src/index.ts";

const r = (metric: string, mid: number, o: Partial<BenchmarkRow> = {}): BenchmarkRow => ({ platform: "meta", industry: "all", goal: null, country: "all", metric, low: mid / 2, mid, high: mid * 2, unit: "usd", currency: "USD", ...o });
const rows: BenchmarkRow[] = [
  r("cpm", 10), r("cpm", 12, { industry: "beauty" }), r("cpm", 3, { country: "TR" }), r("ctr", 0.01, { currency: null }), r("ctr", 0.02, { goal: "traffic", currency: null }),
  r("conversion_rate", 0.05, { goal: "leads", currency: null }), r("cpm", 99, { industry: "gaming" }), r("cpm", 6, { platform: "reddit" }), r("cpc", 0.6, { platform: "reddit" }), r("hook_rate", 0.3, { currency: null }),
];

describe("benchmarkFor", () => {
  it("goes from specific to general", () => {
    const q = { platform: "meta", metric: "cpm" } as const;
    expect(benchmarkFor(rows, { ...q, industry: "beauty" })?.mid).toBe(12);
    expect(benchmarkFor(rows, { ...q, industry: "beauty", country: "TR" })?.mid).toBe(3);
    expect(benchmarkFor(rows, { ...q, industry: "fitness", country: "US", goal: "sales" })).toMatchObject({ mid: 10, derived: false, matched: { industry: false, goal: false, country: false } });
    expect(benchmarkFor(rows, { platform: "meta", metric: "ctr", goal: "traffic" })?.mid).toBe(0.02);
  });
  it("works out missing figures, with the range the right way round", () => {
    const cpc = benchmarkFor(rows, { platform: "meta", metric: "cpc" })!;
    expect(cpc).toMatchObject({ derived: true, currency: "USD", basis: "cpm / (1000 x ctr)" });
    expect(cpc.mid).toBeCloseTo(1);
    expect(cpc.low).toBeLessThan(cpc.mid);
    expect(cpc.high).toBeGreaterThan(cpc.mid);
    expect(benchmarkFor(rows, { platform: "meta", metric: "cost_per_result", goal: "leads" })!.mid).toBeCloseTo(20);
    expect(benchmarkFor(rows, { platform: "reddit", metric: "ctr" })!.mid).toBeCloseTo(0.01);
  });
  it("says nothing when nothing supports it", () => {
    expect(benchmarkFor(rows, { platform: "x", metric: "cpm" })).toBeNull();
    expect(benchmarkFor(rows, { platform: "meta", metric: "cost_per_result", goal: "sales" })).toBeNull();
    expect(benchmarkElsewhere(rows, { platform: "x", metric: "hook_rate" })).toMatchObject({ derived: true });
  });
  it("reads numbers that arrive as text", () => { expect(benchmarkFor([r("cpm", 1, { mid: "7.5", low: "5", high: "9" })], { platform: "meta", metric: "cpm" })).toMatchObject({ low: 5, mid: 7.5, high: 9 }); });
});

describe("referencesFor", () => {
  const usual = { frequency: 2, hook: 0.3, completion: 0.1, arrives: 0.8 }, same = (n: number): number => n;
  it("finds one set that multiplies out when reports disagree", () => {
    const messy = [r("cpm", 10), r("ctr", 0.01, { currency: null }), r("cpc", 1.6), r("conversion_rate", 0.05, { goal: "sales", currency: null }), r("cost_per_result", 40, { goal: "sales" })];
    const x = referencesFor(messy, { platform: "meta", industry: null, goal: "sales", country: null, currency: "USD", aov: 50 }, same, usual);
    expect(x.cpc).toBeCloseTo(x.cpm / 1000 / x.ctr, 10);
    expect(x.costPerResult).toBeCloseTo(x.cpc / x.conversionRate, 10);
    expect(x.costPerResult).toBeGreaterThan(30);
    expect(x.costPerResult).toBeLessThan(42);
    expect(x.assumed).toEqual(expect.arrayContaining(["hook_rate", "frequency", "completion_rate"]));
  });
  it("refuses to invent a price", () => {
    expect(() => referencesFor(rows, { platform: "x", industry: null, goal: "sales", country: null, currency: "USD", aov: 50 }, same, usual)).toThrow(/benchmarks table/);
    expect(() => referencesFor(rows, { platform: "meta", industry: null, goal: "sales", country: null, currency: "USD", aov: 50 }, same, usual)).toThrow(/conversion_rate or cost_per_result/);
  });
});
