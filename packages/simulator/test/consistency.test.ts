import { describe, expect, it } from "vitest";
import { clearSimulationCache, simulate, type SimGroupInput } from "../src/index.ts";
import { ad, ask, COUNTS, date, DAY, group, groupBy, HOUR, MONEY, options, START, sum, TARGETING } from "./fixtures.ts";

const rich = { ...TARGETING, countries: ["US", "CA"], communities: ["running", "fitness", "trailrunning"] };
const groups: SimGroupInput[] = [
  group({ id: "1", targeting: rich, ads: [ad("1-1", { appeal: 0.8, isVideo: true }), ad("1-2"), ad("1-3", { appeal: -0.6, isVideo: true, videoSeconds: 30 })] }),
  group({ id: "2", targeting: { ...rich, ageMin: 25, ageMax: 44, genders: ["female"] }, budget: [{ at: START, dailyBudget: 60 }], audienceSize: 60_000, ads: [ad("2-1"), ad("2-2", { isVideo: true })] }),
];
const NOW = START + 20 * DAY;
const sim = simulate(groups, options({ now: NOW }));
const range = { since: "2026-09-01", until: "2026-09-21" };

describe("the numbers agree with each other", () => {
  const day = sim.performance(ask(range));

  it("hours add up to days, and days to the range", () => {
    const hour = sim.performance(ask({ ...range, granularity: "hour" })), total = sim.performance(ask({ ...range, granularity: "total" }));
    const byDay = groupBy(hour, (r) => `${r.externalId}|${r.date}`);
    for (const d of day) {
      const parts = byDay.get(`${d.externalId}|${d.date}`)!;
      for (const k of COUNTS) expect(sum(parts, k)).toBe(d[k]);
      for (const k of MONEY) expect(sum(parts, k)).toBeCloseTo(d[k], 6);
      expect(new Set(parts.map((p) => p.hour)).size).toBe(parts.length);
    }
    for (const t of total) for (const k of COUNTS) expect(sum(day.filter((d) => d.externalId === t.externalId), k)).toBe(t[k]);
  });

  it("ads add up to groups, and groups to the campaign", () => {
    const g = sim.performance(ask({ ...range, level: "group" })), c = sim.performance(ask({ ...range, level: "campaign" }));
    expect(c.length).toBeGreaterThan(19);
    for (const row of c) {
      const inDay = (rows: typeof c) => rows.filter((r) => r.date === row.date);
      for (const k of COUNTS) { expect(sum(inDay(g), k)).toBe(row[k]); expect(sum(inDay(day), k)).toBe(row[k]); }
      expect(sum(inDay(day), "spend")).toBeCloseTo(row.spend, 6);
      expect(row.reach).toBeLessThanOrEqual(sum(inDay(g), "reach"));
      expect(row.reach).toBeGreaterThanOrEqual(Math.max(...inDay(g).map((r) => r.reach)));
    }
    for (const row of g) expect(row.reach).toBeLessThanOrEqual(row.impressions);
  });

  it("every breakdown adds up to its total at every level and granularity", () => {
    for (const breakdown of ["age", "gender", "country", "placement", "device", "region", "community", "something_new"]) for (const level of ["ad", "group", "campaign"] as const) for (const granularity of ["day", "total"] as const) {
      const whole = sim.performance(ask({ ...range, level, granularity })), parts = groupBy(sim.performance(ask({ ...range, level, granularity, breakdown })), (r) => `${r.externalId}|${r.date}`);
      for (const w of whole) {
        const p = parts.get(`${w.externalId}|${w.date}`)!;
        for (const k of COUNTS) expect(sum(p, k), `${breakdown} ${level} ${k}`).toBe(w[k]);
        for (const k of [...MONEY, "reach"] as const) expect(sum(p, k), `${breakdown} ${level} ${k}`).toBeCloseTo(w[k], 6);
        expect(new Set(p.map((r) => r.breakdownValue)).size).toBe(p.length);
      }
    }
    const hourly = sim.performance(ask({ ...range, granularity: "hour", breakdown: "age" })), daily = sim.performance(ask({ ...range, breakdown: "age" }));
    for (const k of COUNTS) expect(sum(hourly, k)).toBe(sum(daily, k));
    const ages = new Set(sim.performance(ask({ ...range, level: "group", externalIds: ["group-2"], breakdown: "age", granularity: "total" })).map((r) => r.breakdownValue));
    expect([...ages].sort()).toEqual(["25-34", "35-44"]);
  });

  it("never reports more of a later step than of the one before it", () => {
    for (const rows of [day, sim.performance(ask({ ...range, granularity: "hour", breakdown: "age" }))]) for (const r of rows) {
      expect(r.reach).toBeLessThanOrEqual(r.impressions);
      expect(r.clicks).toBeLessThanOrEqual(r.impressions);
      expect(r.linkClicks).toBeLessThanOrEqual(r.clicks);
      expect(r.landingPageViews).toBeLessThanOrEqual(r.linkClicks);
      expect(r.resultsFromViews).toBeLessThanOrEqual(r.results);
      expect(r.videoStarts).toBeLessThanOrEqual(r.impressions);
      const views = [r.videoStarts, r.views2s, r.views3s, r.views5s, r.views6s], quarters = [r.videoStarts, r.p25, r.p50, r.p75, r.p100];
      for (const chain of [views, quarters]) for (let i = 1; i < chain.length; i++) expect(chain[i]).toBeLessThanOrEqual(chain[i - 1]!);
      if (!r.isVideo) expect(r.videoStarts + r.watchSeconds).toBe(0);
      for (const k of COUNTS) expect(Number.isInteger(r[k])).toBe(true);
    }
    expect(sum(day, "results")).toBeGreaterThan(20);
    expect(day.some((r) => r.watchSeconds > 0)).toBe(true);
  });

  it("reaches fewer people over a range than the days added together", () => {
    for (const level of ["ad", "group", "campaign"] as const) {
      const days = groupBy(sim.performance(ask({ ...range, level })), (r) => r.externalId);
      for (const t of sim.performance(ask({ ...range, level, granularity: "total" }))) {
        const mine = days.get(t.externalId)!;
        expect(t.reach).toBeLessThan(sum(mine, "reach"));
        expect(t.reach).toBeGreaterThanOrEqual(Math.max(...mine.map((r) => r.reach)));
        expect(t.impressions / t.reach).toBeGreaterThan(1.1);
      }
    }
    const small = sim.performance(ask({ ...range, level: "group", granularity: "total", externalIds: ["group-2"] }))[0]!;
    expect(small.reach).toBeLessThan(60_000);
  });

  it("answers a short window exactly like the same days of a long one", () => {
    const short = sim.performance(ask({ since: "2026-09-07", until: "2026-09-09" }));
    expect(short).toEqual(day.filter((r) => r.date >= "2026-09-07" && r.date <= "2026-09-09"));
    expect(sim.performance(ask({ ...range, externalIds: ["ad-1-2"] }))).toEqual(day.filter((r) => r.externalId === "ad-1-2"));
  });
});

describe("the same demo plays the same way", () => {
  it("repeats itself with or without a warm cache, in any order of questions", () => {
    const first = sim.performance(ask(range)), split = sim.performance(ask({ ...range, breakdown: "age" }));
    clearSimulationCache();
    const again = simulate(structuredClone(groups), options({ now: NOW }));
    expect(again.performance(ask({ ...range, breakdown: "age" }))).toEqual(split);
    expect(again.performance(ask(range))).toEqual(first);
    expect(simulate(groups, options({ now: NOW, seed: 8 })).performance(ask(range))).not.toEqual(first);
  });

  it("gives the same past when the clock is moved forward step by step", () => {
    clearSimulationCache();
    for (let n = 1; n <= 20; n++) simulate(groups, options({ now: START + n * DAY })).performance(ask(range));
    const stepped = simulate(groups, options({ now: NOW })).performance(ask(range));
    clearSimulationCache();
    expect(simulate(groups, options({ now: NOW })).performance(ask(range))).toEqual(stepped);
  });
});

describe("the past cannot be changed", () => {
  const changedAt = START + 8 * DAY + 5.4 * HOUR;
  const hours = (g: SimGroupInput[]) => { const s = simulate(g, options({ now: NOW })); return s.performance(ask({ ...range, granularity: "hour" })); };
  // September in New York is UTC-4
  const at = (r: { date: string; hour: number | null }): number => Date.parse(`${r.date}T${String(r.hour).padStart(2, "0")}:00:00-04:00`);
  const before = hours(groups);
  const check = (changed: SimGroupInput[]): ReturnType<typeof hours> => {
    const after = hours(changed), old = (rows: typeof after) => rows.filter((r) => at(r) < changedAt);
    expect(old(after)).toEqual(old(before));
    expect(after).not.toEqual(before);
    return after.filter((r) => at(r) >= changedAt);
  };

  it("holds for a budget change", () => {
    const later = check([{ ...groups[0]!, budget: [...groups[0]!.budget, { at: changedAt, dailyBudget: 400 }] }, groups[1]!]);
    const mine = later.filter((r) => r.externalId.startsWith("ad-1")), old = before.filter((r) => at(r) >= changedAt && r.externalId.startsWith("ad-1"));
    expect(sum(mine, "spend") / sum(old, "spend")).toBeGreaterThan(1.8);
  });
  it("holds for pausing an ad, and its money goes to the others", () => {
    const g = groups[0]!, paused = { ...g, ads: g.ads.map((a, n) => (n === 2 ? { ...a, timeline: [{ at: START, phase: "live" as const }, { at: changedAt, phase: "paused" as const }] } : a)) };
    const later = check([paused, groups[1]!]);
    expect(later.some((r) => r.externalId === "ad-1-3")).toBe(false);
    const total = (rows: typeof later): number => sum(rows.filter((r) => r.externalId.startsWith("ad-1")), "spend");
    expect(total(later) / total(before.filter((r) => at(r) >= changedAt))).toBeCloseTo(1, 1);
  });
  it("holds for pausing and resuming the whole group", () => {
    const later = check([{ ...groups[0]!, timeline: [{ at: START, phase: "live" }, { at: changedAt, phase: "paused" }, { at: changedAt + 3 * DAY, phase: "live" }] }, groups[1]!]);
    const gap = later.filter((r) => r.externalId.startsWith("ad-1") && at(r) < changedAt + 3 * DAY);
    expect(gap).toHaveLength(0);
    expect(later.some((r) => r.externalId.startsWith("ad-1"))).toBe(true);
  });
  it("holds for adding an ad later", () => { check([{ ...groups[0]!, ads: [...groups[0]!.ads, ad("1-9", { launchedAt: changedAt })] }, groups[1]!]); });
});

describe("late results", () => {
  it("revises earlier days upward for up to a week, and changes nothing else", () => {
    const big = [group({ budget: [{ at: START, dailyBudget: 1500 }] })];
    const look = (now: number) => simulate(big, options({ now })).performance(ask({ since: "2026-09-05", until: "2026-09-05", level: "group" }))[0]!;
    const asked = [1, 2, 3, 5, 7, 9, 12].map((n) => look(Date.parse("2026-09-05T04:00:00Z") + n * DAY));
    const results = asked.map((r) => r.results);
    for (let i = 1; i < results.length; i++) expect(results[i]).toBeGreaterThanOrEqual(results[i - 1]!);
    expect(results[0]! / results.at(-1)!).toBeGreaterThan(0.5);
    expect(results[0]! / results.at(-1)!).toBeLessThan(0.92);
    expect(results.at(-1)).toBe(results.at(-2));
    expect(new Set(asked.map((r) => r.impressions)).size).toBe(1);
    const slices = (now: number) => simulate(big, options({ now })).performance(ask({ since: "2026-09-05", until: "2026-09-05", level: "group", breakdown: "age" }));
    const early = slices(Date.parse("2026-09-06T04:00:00Z")), late = slices(Date.parse("2026-09-14T04:00:00Z"));
    for (const e of early) expect(late.find((l) => l.breakdownValue === e.breakdownValue)!.results).toBeGreaterThanOrEqual(e.results);
  });
  it("leaves out results from views, or later clicks, when the attribution setting says so", () => {
    const g = [group({ budget: [{ at: START, dailyBudget: 1500 }] })], q = ask({ ...range, level: "group", granularity: "total" });
    const s = simulate(g, options({ now: NOW })), all = s.performance(q)[0]!, clicks = s.performance({ ...q, attribution: "7d_click" })[0]!, oneDay = s.performance({ ...q, attribution: "1d_click" })[0]!;
    expect(s.performance({ ...q, attribution: "7d_click_1d_view" })[0]).toEqual(all);
    expect(clicks.results).toBe(all.results - all.resultsFromViews);
    expect(oneDay.results).toBeLessThan(clicks.results);
  });
});

describe("edges", () => {
  it("handles time zones with odd offsets and clock changes", () => {
    for (const timezone of ["Asia/Kolkata", "Australia/Adelaide", "America/New_York"]) {
      const start = Date.parse("2026-10-28T12:20:00Z"), g = [group({ budget: [{ at: start, dailyBudget: 300 }], ads: [ad(1, { launchedAt: start })] })];
      const s = simulate(g, options({ now: start + 10 * DAY, profile: { timezone } })), q = ask({ since: "2026-10-28", until: "2026-11-08" });
      const hour = s.performance({ ...q, granularity: "hour" }), days = s.performance(q);
      for (const d of days) expect(sum(hour.filter((h) => h.date === d.date), "impressions")).toBe(d.impressions);
      expect(hour.every((h) => h.hour! >= 0 && h.hour! <= 23)).toBe(true);
      const first = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(start);
      expect(days[0]!.date).toBe(first);
    }
  });
  it("returns nothing for ads that never ran, no budget, the future, or another goal", () => {
    const q = ask(range), run = (g: SimGroupInput, now = NOW) => simulate([g], options({ now })).performance(q);
    expect(run(group({ ads: [ad(1, { timeline: [{ at: START, phase: "in_review" }, { at: START + HOUR, phase: "rejected" }] })] }))).toEqual([]);
    expect(run(group({ budget: [{ at: START, dailyBudget: 0 }] }))).toEqual([]);
    expect(run(group(), START - DAY)).toEqual([]);
    expect(run(group({ ads: [] }))).toEqual([]);
    expect(run(group({ goal: "leads" }))).toEqual([]);
    expect(simulate([], options()).performance(q)).toEqual([]);
    expect(simulate([group({ goal: "leads" })], options({ now: NOW })).performance({ ...q, externalIds: ["ad-1-1"] }).length).toBeGreaterThan(0);
  });
  it("stops at the end date and counts money in the account's currency", () => {
    const g = group({ endsAt: START + 5 * DAY }), rows = simulate([g], options({ now: NOW })).performance(ask(range));
    expect(rows.at(-1)!.date).toBe(date(START + 5 * DAY));
    const yen = group({ currency: "JPY", budget: [{ at: START, dailyBudget: 30_000 }] });
    expect(() => simulate([yen], options({ now: NOW }))).toThrow(/exchange rate/);
    const s = simulate([yen], options({ now: NOW, fx: { JPY: 150 } })), day = s.performance(ask({ ...range, level: "group" }));
    expect(day.every((r) => Number.isInteger(r.spend))).toBe(true);
    expect((sum(day, "spend") / sum(day, "impressions")) * 1000).toBeGreaterThan(700);
  });
});
