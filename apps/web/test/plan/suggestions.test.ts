import { describe, expect, it } from "vitest";
import { estimateCost, type EstimateInput } from "../../src/server/plan/estimate.ts";
import { buildSuggestions, type SuggestionInput } from "../../src/server/plan/suggestions.ts";
import { draft, inputs, pick } from "./fixtures.ts";
import { computePlan } from "../../src/server/plan/compute.ts";
import { minimumFor, publishedCosts } from "../../src/server/plan/inputs.ts";
import { usdRates } from "../../src/server/plan/fx.ts";

const product = (id: string, o: Partial<SuggestionInput["products"][number]> = {}) => ({ id, name: `Product ${id}`, kind: "product", price_text: "$40", best_seller: false, active: true, ...o });
const base: SuggestionInput = { today: "2026-12-12", southern: false, defaultGoal: "sales", products: [], photos: [], facts: [], seasonality: [], gaps: [], lessons: [], busyProductIds: [], advertisedProductIds: [] };

describe("what should we advertise", () => {
  it("mixes offers, best sellers, the season, gaps and lessons", () => {
    const s = buildSuggestions({
      ...base, products: [product("a"), product("b", { best_seller: true }), product("c", { best_seller: true }), product("d", { best_seller: true }), product("o", { kind: "offer", name: "Two for one" })], photos: [{ id: "photo", productId: "b" }],
      seasonality: [{ when: "December", why: "People buy gifts" }, { when: "July", why: "Summer" }], gaps: [{ title: "Nobody shows prices", evidence: "4 of 5 hide them", angle: "Show yours" }],
      lessons: [{ id: "l", text: "Video cost 20% less", effect: 0.2, created_at: "2026-11-01" }, { id: "m", text: "Text ads did worse", effect: -0.3, created_at: "2026-12-01" }],
    });
    expect(s).toHaveLength(6);
    expect(s[0]).toMatchObject({ kind: "offer", title: "Two for one" });
    expect(s.filter((x) => x.kind === "product")).toHaveLength(2);
    expect(new Set(s.map((x) => x.kind))).toEqual(new Set(["offer", "product", "season", "gap", "lesson"]));
    expect(s.find((x) => x.productId === "b")).toMatchObject({ imageAssetId: "photo" });
    expect(JSON.stringify(s)).not.toContain("did worse");
  });
  it("puts a product that is already running last", () => {
    expect(buildSuggestions({ ...base, products: [product("a", { best_seller: true }), product("b", { best_seller: true })], busyProductIds: ["a"] }).map((x) => x.productId)).toEqual(["b", "a"]);
  });
  it("has nothing to say about an empty brand", () => expect(buildSuggestions(base)).toEqual([]));
});

describe("what making the ads costs", () => {
  const plan = computePlan(draft({ platforms: [pick("meta")] }), inputs()).plan;
  const i: EstimateInput = {
    plan, campaignCapUsd: 15, monthLeftUsd: 100, work: { conceptsPerGroup: 10, sparePerGroup: 2, videosPerGroup: 1, maxVideoSeconds: 10, carouselFrames: 4, panelSize: 40, criticRetries: 2 },
    prices: { image_final: { unit: "image", output: 0.05 }, video_standard: { unit: "second", output: 0.1 }, concepts: { unit: "mtok", input: 5, output: 25 }, twin_answer: { unit: "mtok", input: 1, output: 5 } },
  };
  it("counts images, video and audience tests", () => {
    const e = estimateCost(i);
    expect(e.lines.map((l) => l.key)).toEqual(["images", "videos", "judge", "writing"]);
    expect(e.totalUsd).toBeGreaterThan(1);
    expect(e.overCap).toBeNull();
  });
  it("says which limit is in the way", () => {
    expect(estimateCost({ ...i, campaignCapUsd: 0.5 })).toMatchObject({ overCap: "campaign" });
    expect(estimateCost({ ...i, monthLeftUsd: 0.2 })).toMatchObject({ overCap: "month" });
  });
});

describe("numbers from the tables", () => {
  const rates = usdRates([{ base: "USD", quote: "GBP", date: "2026-12-11", rate: 0.8 }, { base: "EUR", quote: "USD", date: "2026-12-11", rate: 1.25 }]);
  const rule = (o: object) => ({ ruleKey: "min_daily_budget", level: "group", goal: null, kind: "min_value", field: "group.dailyBudget", params: {}, fix: null, severity: "block", message: "", question: null, effectiveFrom: null, verified: true, ...o }) as never;
  it("converts a minimum, or uses the platform's own for that currency", () => {
    const rules = [rule({ params: { min: 20, currency: "USD", by_currency: { EUR: 20 } } })];
    expect(minimumFor(rules, "group", "sales", "GBP", "2026-12-12", rates)).toEqual({ amount: 16, unchecked: false });
    expect(minimumFor(rules, "group", "sales", "EUR", "2026-12-12", rates)).toEqual({ amount: 20, unchecked: false });
    expect(minimumFor(rules, "group", "sales", "ISK", "2026-12-12", rates)).toEqual({ amount: null, unchecked: true });
    expect(minimumFor([rule({ params: { min: 9 }, effectiveFrom: "2027-01-01" })], "group", "sales", "GBP", "2026-12-12", rates)).toEqual({ amount: null, unchecked: false });
  });
  it("prices awareness per 1,000 people and fills a missing platform from the others", () => {
    const row = (platform: string, metric: string, mid: number, currency: string | null = "USD") => ({ platform, industry: "all", goal: null, country: "all", metric, low: mid, mid, high: mid, unit: "x", currency });
    const rows = [row("meta", "cpm", 10), row("meta", "frequency", 2, null), row("meta", "cost_per_result", 50)];
    expect(publishedCosts(rows, { goal: "awareness", industry: null, country: null, currency: "GBP" }, rates).meta).toMatchObject({ mid: 16 });
    const sales = publishedCosts(rows, { goal: "sales", industry: null, country: null, currency: "GBP" }, rates);
    expect(sales.meta!.mid).toBe(40);
    expect(sales.x!.mid).toBeCloseTo(40);
  });
});
