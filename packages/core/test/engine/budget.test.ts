import { describe, expect, it } from "vitest";
import type { PlatformCandidate, SplitInput } from "../../src/index.ts";
import { PLATFORMS, choosePlatforms, createRandom, currencyDigits, forecast, splitBudget, splitWithFloors } from "../../src/index.ts";

const base: SplitInput = {
  total: 3000, currency: "USD", start: "2026-12-12", end: "2026-12-25",
  groups: [{ id: "a", name: "Students", share: 0.5 }, { id: "b", name: "Parents", share: 0.3 }, { id: "t", name: "New idea", share: 0.2, isTest: true }],
  platforms: [{ platform: "meta", name: "Meta", weight: 1, minPerGroup: 1 }, { platform: "tiktok", name: "TikTok", weight: 0.8, minPerGroup: 20 }, { platform: "snapchat", name: "Snapchat", weight: 0.4, minPerGroup: 5 }],
};
const cents = (v: number) => Math.round(v * 100);

describe("splitWithFloors", () => {
  it("adds up exactly, keeps floors and follows weights", () => {
    expect(splitWithFloors(100, [{ weight: 1, floor: 0 }, { weight: 1, floor: 0 }, { weight: 1, floor: 0 }])).toEqual([34, 33, 33]);
    expect(splitWithFloors(100, [{ weight: 9, floor: 0 }, { weight: 1, floor: 40 }])).toEqual([60, 40]);
    expect(splitWithFloors(10, [{ weight: 0, floor: 0 }, { weight: 0, floor: 0 }])).toEqual([5, 5]);
    expect(splitWithFloors(5, [])).toEqual([]);
  });
});

describe("splitBudget", () => {
  it("keeps about a fifth for the test audience and runs everything on a healthy budget", () => {
    const s = splitBudget({ ...base, total: 8000 });
    expect(s.days).toBe(14);
    expect(s.dropped).toEqual([]);
    expect(s.byGroup.find((g) => g.groupId === "t")!.share).toBeCloseTo(0.2, 2);
    expect(s.byPlatform).toHaveLength(3);
    expect(s.totalForEverything).toBeLessThanOrEqual(8000);
  });
  it("runs the test audience only where its share meets the minimum", () => {
    const s = splitBudget({ ...base, total: 1400 });
    expect(s.byGroup.find((g) => g.groupId === "t")!.share).toBeLessThanOrEqual(0.2001);
    expect(s.allocations.filter((a) => a.groupId === "t").map((a) => a.platform)).toEqual(["meta", "snapchat"]);
    expect(s.warnings.map((w) => w.code)).toContain("test_group_partial");
  });
  it("leaves out platforms with a reason instead of starving them all", () => {
    const s = splitBudget({ ...base, total: 280 });
    expect(s.dropped.map((d) => d.id)).toContain("tiktok");
    expect(s.dropped.find((d) => d.id === "tiktok")!.reason).toMatch(/TikTok is left out\. It needs at least \$\d+ a day/);
    expect(s.warnings.some((w) => w.code === "platform_dropped" && w.platform === "tiktok")).toBe(true);
    expect(s.totalForEverything).toBeGreaterThan(280);
  });
  it("says what to do when the budget is below every minimum", () => {
    const s = splitBudget({ ...base, total: 30, platforms: base.platforms.filter((p) => p.platform !== "meta") });
    const warning = s.warnings.find((w) => w.code === "below_minimum")!;
    expect(warning.message).toContain("Snapchat");
    expect(warning.message).toContain("Raise the budget to $70 or run it for 6 days");
    expect(s.allocations).toHaveLength(1);
    expect(s.allocations[0]!.total).toBe(30);
  });
  it("copes with nothing, nonsense and backwards dates", () => {
    expect(splitBudget({ ...base, total: 0 }).warnings[0]!.code).toBe("no_budget");
    expect(splitBudget({ ...base, total: Number.NaN }).allocations).toEqual([]);
    expect(splitBudget({ ...base, platforms: [] }).warnings[0]!.code).toBe("nothing_to_fund");
    const back = splitBudget({ ...base, start: "2026-12-25", end: "2026-12-12" });
    expect(back.days).toBe(1);
    expect(back.warnings[0]!.code).toBe("dates_reversed");
    const only = splitBudget({ ...base, groups: [{ id: "t", name: "Only", share: 0, isTest: true }] });
    expect(only.byGroup[0]!.share).toBe(1);
  });
  it("warns when audiences are too small to learn from", () => {
    expect(splitBudget({ ...base, learning: { costPerResult: 30, resultsPerWeek: 50 } }).warnings.map((w) => w.code)).toContain("slow_learning");
    expect(splitBudget({ ...base, learning: { costPerResult: 0.2, resultsPerWeek: 50 } }).warnings.map((w) => w.code)).not.toContain("slow_learning");
  });
  it("holds its promises for any input", () => {
    const random = createRandom("budget");
    for (let n = 0; n < 400; n++) {
      const currency = random() < 0.15 ? "JPY" : "USD", scale = 10 ** currencyDigits(currency), big = currency === "JPY" ? 100 : 1;
      const platforms = PLATFORMS.filter(() => random() < 0.7).map((platform) => ({ platform, name: platform, weight: random() < 0.1 ? 0 : random(), minPerGroup: random() < 0.3 ? null : random() * 25 * big, minPerCampaign: random() < 0.2 ? random() * 60 * big : null }));
      const groups = Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => ({ id: `g${i}`, name: `G${i}`, share: random(), isTest: random() < 0.25 }));
      const days = 1 + Math.floor(random() * 40), end = new Date(Date.UTC(2026, 11, 11 + days)).toISOString().slice(0, 10);
      const total = Math.round(random() ** 2 * 5000 * big * scale) / scale;
      const s = splitBudget({ total, currency, start: "2026-12-12", end, groups, platforms });
      if (!platforms.length || total <= 0) { expect(s.allocations).toEqual([]); continue; }
      expect(s.days).toBe(days);
      expect(Math.round(s.allocations.reduce((a, b) => a + b.total * scale, 0))).toBe(Math.round(total * scale));
      const below = s.warnings.some((w) => w.code === "below_minimum");
      for (const a of s.allocations) {
        expect(a.dailyBudget * days).toBeLessThanOrEqual(a.total + 1e-6);
        expect(a.total - a.dailyBudget * days).toBeLessThan(days / scale);
        if (!below) expect(a.dailyBudget).toBeGreaterThanOrEqual((platforms.find((p) => p.platform === a.platform)!.minPerGroup ?? 0) - 1e-6);
      }
      const tests = groups.filter((g) => g.isTest), share = s.byGroup.filter((g) => tests.some((t) => t.id === g.groupId)).reduce((a, b) => a + b.share, 0);
      if (tests.length && tests.length < groups.length && share > 0 && total * scale > 1000) { expect(share).toBeGreaterThan(0.145); expect(share).toBeLessThan(0.205); }
      const used = new Set<string>(s.allocations.map((a) => a.platform));
      for (const p of platforms) expect(used.has(p.platform) || s.dropped.some((d) => d.id === p.platform)).toBe(true);
      for (const g of groups) expect(s.allocations.some((a) => a.groupId === g.id) || s.dropped.some((d) => d.id === g.id) || below).toBe(true);
      expect(cents(s.byPlatform.reduce((a, b) => a + b.share, 0))).toBe(100);
    }
  });
});

describe("forecast", () => {
  const words = { singular: "sign-up", plural: "sign-ups" }, spend = [{ platform: "meta" as const, name: "Meta", amount: 300 }, { platform: "x" as const, name: "X", amount: 100 }];
  it("uses benchmarks and says they are not the brand's own", () => {
    const f = forecast({ spend, benchmarks: [{ platform: "meta", low: 5, mid: 10, high: 15, published: "2025" }], currency: "USD", words })!;
    expect(f).toMatchObject({ basis: "benchmarks", resultsLow: 20, resultsHigh: 60, costPerResultLow: 5, costPerResultHigh: 15 });
    expect(f.note).toContain("rough range");
    expect(f.note).toContain("X is not counted");
  });
  it("prefers the brand's history once there is enough of it", () => {
    const history = [{ platform: "meta" as const, spend: 500, results: 100 }], f = forecast({ spend: spend.slice(0, 1), benchmarks: [{ platform: "meta", low: 8, mid: 10, high: 12 }], history, currency: "USD", words })!;
    expect(f.basis).toBe("your_history");
    expect(f.costPerResultLow).toBeLessThan(5);
    expect(f.costPerResultHigh).toBeGreaterThan(5);
    expect(forecast({ spend: spend.slice(0, 1), benchmarks: [{ platform: "meta", low: 8, mid: 10, high: 12 }], history: [{ platform: "meta", spend: 5, results: 1 }], currency: "USD", words })!.basis).toBe("benchmarks");
  });
  it("returns nothing rather than inventing a number", () => {
    expect(forecast({ spend, benchmarks: [], currency: "USD", words })).toBeNull();
    expect(forecast({ spend: [], benchmarks: [{ platform: "meta", low: 1, mid: 1, high: 1 }], currency: "USD", words })).toBeNull();
    expect(forecast({ spend: [{ platform: "meta", name: "Meta", amount: 3 }], benchmarks: [{ platform: "meta", low: null, mid: 10, high: null }], currency: "USD", words })!.note).toContain("may not see a single sign-up");
  });
});

describe("choosePlatforms", () => {
  const connected = { status: "connected", pixelId: "p", pixelStatus: "ok" };
  const c = (platform: PlatformCandidate["platform"], more: Partial<PlatformCandidate> = {}): PlatformCandidate => ({ platform, name: platform, baseWeight: 1, bestFormats: ["image"], needsPixel: false, needsApp: false, reason: "Good for this.", connection: connected, ...more });
  const input = { audiences: [{ ageMin: 18, ageMax: 30 }], formats: ["image" as const], hasApp: false };
  it("ranks by fit and leaves weights that add up to one", () => {
    const r = choosePlatforms({ ...input, candidates: [c("x", { baseWeight: 0.2 }), c("meta"), c("tiktok", { baseWeight: 0.9, ages: [18, 34] }), c("snapchat", { ages: [45, 65] }), c("reddit", { bestFormats: ["video"], baseWeight: 0.6 })] });
    expect(r[0]!.platform).toBe("meta");
    expect(r.filter((p) => p.chosen).map((p) => p.platform)).toEqual(["meta", "tiktok"]);
    expect(r.find((p) => p.platform === "snapchat")!.reason).toContain("outside the ages");
    expect(r.find((p) => p.platform === "reddit")!.reason).toContain("works best with video ads");
    expect(r.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1, 10);
    expect(r.find((p) => p.platform === "x")).toMatchObject({ chosen: false, weight: 0 });
    expect(r.every((p) => p.reason.length > 0)).toBe(true);
  });
  it("explains what is missing", () => {
    const r = choosePlatforms({ ...input, candidates: [c("meta", { connection: null }), c("x", { needsPixel: true, connection: { status: "connected", pixelId: null } }), c("tiktok", { needsApp: true }), c("reddit", { connection: { status: "expired", pixelId: null } })] });
    expect(Object.fromEntries(r.map((p) => [p.platform, p.blocker?.code]))).toEqual({ meta: "not_connected", x: "needs_pixel", tiktok: "needs_app", reddit: "not_connected" });
    expect(r.every((p) => !p.chosen && p.weight === 0)).toBe(true);
  });
  it("takes what the user asked for, and learns from the brand's own results", () => {
    expect(choosePlatforms({ ...input, requested: ["x"], candidates: [c("meta"), c("x", { baseWeight: 0.1 })] }).filter((p) => p.chosen).map((p) => p.platform)).toEqual(["x"]);
    const r = choosePlatforms({ ...input, candidates: [c("meta", { historyIndex: 0.7 }), c("x", { historyIndex: 1.4 })] });
    expect(r[0]!.platform).toBe("x");
    expect(r[0]!.reason).toContain("Your own ads have done well here");
  });
});
