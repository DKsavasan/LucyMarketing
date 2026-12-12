import { describe, expect, it } from "vitest";
import type { AdditiveValues, RangePreset } from "../../src/index.ts";
import { RANGE_PRESETS, additive, aggregate, buildUtmUrl, compact, costPerThousandReached, createRandom, dateRange, daysBetween, delta, formatMetric, formatMoney, formatNumber, formatPercent, hasVideo, previousRange, ratios, readUtm, summarise } from "../../src/index.ts";

describe("ratios", () => {
  it("follows the plan's formulas", () => {
    const r = ratios({ spend: 100, impressions: 10_000, link_clicks: 200, clicks: 350, results: 10, conversion_value: 400, video_starts: 5000, video_views_short: 2500, video_p100: 500 }, { reach: 4000, impressions: 10_000 });
    expect(r).toEqual({ ctr: 0.02, cpc: 0.5, cpm: 10, cost_per_result: 10, roas: 4, conversion_rate: 0.05, frequency: 2.5, hook_rate: 0.25, completion_rate: 0.1 });
  });
  it("is null when the bottom is zero, missing or corrected below zero", () => {
    for (const v of [{}, { spend: 10, results: 0, impressions: 0, link_clicks: 0 }, { spend: 10, results: -2, impressions: -5, link_clicks: -1 }, { spend: null, results: null }] as AdditiveValues[]) expect(Object.values(ratios(v)).every((x) => x === null)).toBe(true);
    expect(ratios({ spend: -5, results: 2 }).cost_per_result).toBeNull();
    expect(ratios({ spend: 10, results: 2 }).frequency).toBeNull();
  });
  it("keeps zero results apart from no data, and a still image apart from a bad hook", () => {
    expect(ratios({ link_clicks: 50, results: 0 }).conversion_rate).toBe(0);
    expect(ratios({ impressions: 900, video_starts: 0, video_views_short: 0 }).hook_rate).toBeNull();
    expect(ratios({ impressions: 900, video_starts: 800, video_views_short: 0, video_p25: 3 }).hook_rate).toBe(0);
  });
  it("does not take times shown for a video", () => {
    // Snapchat has no video starts, so its rows carry the times shown there, for a picture too
    const picture = { impressions: 900, video_starts: 900, video_views_short: 0, video_views_long: 0, video_p25: 0, video_p50: 0, video_p75: 0, video_p100: 0 };
    expect(hasVideo(picture)).toBe(false);
    expect(ratios(picture)).toMatchObject({ hook_rate: null, completion_rate: null });
    expect(ratios({ ...picture, video_views_short: 300, video_p25: 200 })).toMatchObject({ hook_rate: 300 / 900, completion_rate: 0 });
    expect(hasVideo({ impressions: 900, video_starts: null })).toBe(false);
  });
});

describe("aggregate", () => {
  it("adds corrections, and leaves what nobody reported as null", () => {
    const t = aggregate([{ spend: 10, results: 5 }, { spend: 5, results: -1 }, { spend: null }]);
    expect(t).toMatchObject({ spend: 15, results: 4, conversion_value: null });
  });
  it("gives the same answer however the rows are grouped", () => {
    const random = createRandom(7);
    const rows = Array.from({ length: 60 }, () => ({ spend: Math.round(random() * 1000), impressions: Math.round(random() * 9000), results: random() < 0.2 ? null : Math.round(random() * 5) }));
    const whole = aggregate(rows), parts = aggregate([aggregate(rows.slice(0, 13)), aggregate(rows.slice(13, 40)), aggregate(rows.slice(40))]);
    expect(parts).toEqual(whole);
  });
  it("refuses reach at compile time and never returns it", () => {
    // @ts-expect-error reach cannot be added up
    aggregate([{ spend: 1, reach: 100 }]);
    expect(additive({ spend: 1, reach: 100 })).toEqual({ spend: 1 });
    expect("reach" in aggregate([{ spend: 1 }])).toBe(false);
    expect(summarise([{ spend: 20 }], { reach: 4000, impressions: 9000 })).toMatchObject({ reach: 4000, ratios: { frequency: 2.25 } });
    expect(costPerThousandReached(20, { reach: 4000, impressions: 9000 })).toBe(5);
    expect(costPerThousandReached(20, null)).toBeNull();
  });
});

describe("formatting", () => {
  it("writes money the way people read it", () => {
    expect(formatMoney(6.1, "USD")).toBe("$6.10");
    expect(formatMoney(8, "USD")).toBe("$8");
    expect(formatMoney(1283.97, "USD")).toBe("$1,284");
    expect(formatMoney(0, "USD")).toBe("$0");
    expect(formatMoney(0.0042, "USD")).toBe("$0.0042");
    expect(formatMoney(1500, "JPY")).toBe("¥1,500");
    expect(formatMoney(12_400, "USD", { compact: true })).toBe("$12.4K");
    expect(formatMoney(null, "USD")).toBe("No data");
    expect(formatMoney(5, "not a currency")).toContain("5");
  });
  it("writes the rest", () => {
    expect(formatNumber(1234)).toBe("1,234");
    expect(formatPercent(0.0123)).toBe("1.2%");
    expect(formatPercent(0.0049)).toBe("0.49%");
    expect(formatPercent(0.25, { sign: true })).toBe("+25%");
    expect(compact(1284)).toBe("1.3K");
    expect(formatMetric(2.4, "ratio", "USD")).toBe("2.4x");
    expect(formatMetric(75, "seconds", "USD")).toBe("1m 15s");
    expect(formatMetric(Number.NaN, "number", "USD")).toBe("No data");
  });
});

describe("delta", () => {
  it("knows which way is better", () => {
    expect(delta(8, 10, "lower")).toMatchObject({ direction: "down", verdict: "better", changeShare: -0.2 });
    expect(delta(8, 10, "higher").verdict).toBe("worse");
    expect(delta(8, 10, "none").verdict).toBe("same");
    expect(delta(10, 10, "higher").direction).toBe("flat");
    expect(delta(5, 0, "higher")).toMatchObject({ changeShare: null, verdict: "better" });
    expect(delta(null, 3, "higher").verdict).toBe("unknown");
  });
});

describe("date ranges", () => {
  const now = new Date("2026-03-01T02:30:00Z");
  it("uses the account's own day", () => {
    expect(dateRange("today", { now, timeZone: "America/Los_Angeles" })).toMatchObject({ since: "2026-02-28", until: "2026-02-28", granularity: "hour" });
    expect(dateRange("today", { now, timeZone: "Europe/Istanbul" }).since).toBe("2026-03-01");
  });
  it("counts both ends", () => {
    const lengths: Partial<Record<RangePreset, number>> = { today: 1, yesterday: 1, last_7: 7, last_14: 14, last_30: 30, last_90: 90, this_month: 1 };
    for (const [preset, days] of Object.entries(lengths)) expect(dateRange(preset as RangePreset, { now, timeZone: "UTC" }).days).toBe(days);
  });
  it("puts a previous period of equal length right before", () => {
    for (const preset of RANGE_PRESETS.filter((p) => p !== "this_month")) {
      const r = dateRange(preset, { now, timeZone: "UTC", custom: { since: "2026-02-20", until: "2026-02-10" } }), before = previousRange(r);
      expect(before.days).toBe(r.days);
      expect(daysBetween(before.until, r.since)).toBe(1);
      expect(daysBetween(r.since, r.until)).toBe(r.days - 1);
    }
  });
  it("compares a month with the same days of the last one, however short", () => {
    expect(previousRange(dateRange("this_month", { now: new Date("2026-03-31T12:00:00Z"), timeZone: "UTC" }))).toMatchObject({ since: "2026-02-01", until: "2026-02-28" });
    expect(previousRange(dateRange("this_month", { now: new Date("2026-01-05T12:00:00Z"), timeZone: "UTC" }))).toMatchObject({ since: "2025-12-01", until: "2025-12-05" });
  });
});

describe("link tags", () => {
  it("keeps the rest of the link and replaces old tags", () => {
    const url = buildUtmUrl("acme.test/p?size=9&utm_source=old&utm_term=x#top", { source: "tiktok", campaign: "Winter sale & more", content: "ad-1" });
    expect(url).toContain("size=9");
    expect(url.endsWith("#top")).toBe(true);
    expect(readUtm(url)).toEqual({ source: "tiktok", medium: "paid_social", campaign: "Winter sale & more", content: "ad-1", term: null });
  });
  it("rejects something that is not a link", () => { expect(() => buildUtmUrl("http://", { source: "x", campaign: "c" })).toThrow(); });
});
