import { describe, expect, it } from "vitest";
import type { PlatformCandidate, SplitInput } from "../../src/index.ts";
import { PLATFORMS, choosePlatforms, costGap, createRandom, currencyDigits, forecast, ownCost, splitBudget, splitWithFloors } from "../../src/index.ts";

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

describe("a few results of their own", () => {
  const words = { singular: "sale", plural: "sales" }, usual = { platform: "meta" as const, low: 20, mid: 30, high: 45, published: "2025" }, ask = { spend: [{ platform: "meta" as const, name: "Meta", amount: 300 }], benchmarks: [usual], currency: "GBP", words };
  const after = (spend: number, results: number, historyFrom: "own" | "examples" = "own") => forecast({ ...ask, history: [{ platform: "meta", spend, results }], historyFrom })!;
  it("move the cost in proportion to how many there are, and stand alone from twenty", () => {
    expect(ownCost(null, 30)).toEqual({ cost: 30, own: 0 });
    const at = [1, 5, 11, 20].map((n) => ownCost({ spend: n * 15, results: n }, 30).cost!);
    expect(at).toEqual([...at].sort((a, b) => b - a)); expect(at[0]).toBeGreaterThan(26); expect(at[2]).toBeLessThan(18); expect(at[3]).toBe(15);
    // Money that brought nothing makes a platform dearer, not unknown
    expect(ownCost({ spend: 90, results: 0 }, 30).cost).toBe(48);
    expect(ownCost({ spend: 90, results: 0 }, null).cost).toBeNull();
  });
  it("are named in the estimate for what they are", () => {
    expect(forecast(ask)!.note).toContain("Based on published averages for businesses like yours (2025), not your own results");
    expect(after(30, 2)).toMatchObject({ basis: "benchmarks" }); expect(after(30, 2).note).toContain("and a little on your own past campaigns, so treat it as a rough range.");
    expect(after(165, 11).note).toContain("Based mostly on your own past campaigns, with published averages where they say too little.");
    expect(after(600, 40).note).toContain("Based on your own past campaigns.");
    expect(after(600, 40, "examples").note).toContain("Based on the example campaigns you added, not on ads you ran."); expect(after(600, 40, "examples").note).not.toContain("your own");
    expect(after(165, 11).costPerResultHigh).toBeLessThan(forecast(ask)!.costPerResultHigh);
  });
  it("say how sure a gap is, also when one side brought nothing", () => {
    expect(costGap({ spend: 154, results: 11 }, { spend: 380, results: 6 })!.sure).toBeGreaterThan(2);
    expect(Math.abs(costGap({ spend: 53, results: 1 }, { spend: 80, results: 3 })!.sure)).toBeLessThan(0.6);
    expect(costGap({ spend: 150, results: 0 }, { spend: 154, results: 11 })!.sure).toBeLessThan(-1.9);
    expect(costGap({ spend: 0, results: 0 }, { spend: 10, results: 1 })).toBeNull();
  });
});

it("keeps a platform that must stay whenever its minimum fits, and drops others for it", () => {
  const platforms = [{ platform: "meta" as const, name: "Meta", weight: 0.4, minPerGroup: 1 }, { platform: "tiktok" as const, name: "TikTok", weight: 0.35, minPerGroup: 20 }, { platform: "snapchat" as const, name: "Snapchat", weight: 0.25, minPerGroup: 5 }];
  const on = (daily: number, keep: boolean) => splitBudget({ total: daily * 10, currency: "GBP", start: "2026-12-12", end: "2026-12-21", groups: [{ id: "a", name: "A", share: 1 }], platforms: platforms.map((p) => ({ ...p, keep: keep && p.platform === "tiktok" })) }).byPlatform.map((b) => b.platform);
  expect(on(20, false)).toEqual(["meta", "snapchat"]); expect(on(20, true)).toEqual(["tiktok"]); expect(on(22, true)).toEqual(["meta", "tiktok"]); expect(on(18, true)).toEqual(["meta", "snapchat"]);
});
