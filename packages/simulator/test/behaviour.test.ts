import { describe, expect, it } from "vitest";
import { PLATFORMS } from "@marketone/core";
import { clearSimulationCache, estimateAudience, simulate, type SimGroupInput } from "../src/index.ts";
import { ad, ask, COST, DAY, group, groupBy, mean, options, START, sum, TARGETING } from "./fixtures.ts";

const SEEDS = Array.from({ length: 60 }, (_, i) => 500 + i);
/** Runs the same setup under many seeds. */
const many = <T>(setup: (seed: number) => SimGroupInput, read: (s: ReturnType<typeof simulate>, g: SimGroupInput) => T | null, o: Parameters<typeof options>[0] = {}, seeds = SEEDS): T[] =>
  seeds.flatMap((seed) => { const g = setup(seed), x = read(simulate([g], options({ ...o, seed })), g); return x === null ? [] : [x]; });
const day = (n: number): string => new Date(START + n * DAY).toISOString().slice(0, 10);
const cost = (s: ReturnType<typeof simulate>, from: number, to: number, goal: "sales" | "leads" = "sales"): { cpm: number; ctr: number; cpr: number; cvr: number; results: number } => {
  const rows = s.performance(ask({ since: day(from), until: day(to), goal })), spend = sum(rows, "spend");
  return { cpm: (spend / sum(rows, "impressions")) * 1000, ctr: sum(rows, "linkClicks") / sum(rows, "impressions"), cpr: spend / Math.max(1, sum(rows, "results")), cvr: sum(rows, "results") / sum(rows, "linkClicks"), results: sum(rows, "results") };
};
const noLeak = <T>(read: (s: ReturnType<typeof simulate>) => T) => (s: ReturnType<typeof simulate>): T | null => (s.hidden()[0]!.landingLeak ? null : read(s));

describe("typical ads land near the benchmarks", () => {
  it("on every goal over a month", () => {
    for (const goal of ["sales", "leads"] as const) {
      const runs = many(() => group({ goal }), noLeak((s) => cost(s, 0, 30, goal))), expected = COST.cpm / 1000 / COST.ctr / COST.rate[goal];
      expect(mean(runs.map((r) => r.cpm)) / COST.cpm).toBeCloseTo(1, 0.9);
      expect(Math.abs(mean(runs.map((r) => r.ctr)) / COST.ctr - 1)).toBeLessThan(0.08);
      expect(Math.abs(mean(runs.map((r) => r.cpr)) / expected - 1)).toBeLessThan(0.12);
    }
  });
  it("on video view rates, order values and every platform", () => {
    for (const platform of PLATFORMS) {
      const runs = many(() => group({ platform, ads: [ad(1, { isVideo: true })] }), (s) => {
        if (s.hidden()[0]!.ads[0]!.weakOpening) return null;
        const r = s.performance(ask({ since: day(0), until: day(30), granularity: "total" }))[0]!, short = platform === "reddit" || platform === "x" ? r.views3s : r.views2s;
        return { hook: short / r.impressions, done: r.p100 / r.videoStarts, order: r.conversionValue / r.results };
      });
      expect(mean(runs.map((r) => r.hook))).toBeGreaterThan(0.25);
      expect(mean(runs.map((r) => r.hook))).toBeLessThan(0.33);
      expect(mean(runs.map((r) => r.done))).toBeGreaterThan(0.08);
      expect(mean(runs.map((r) => r.done))).toBeLessThan(0.12);
      expect(Math.abs(mean(runs.map((r) => r.order)) / 60 - 1)).toBeLessThan(0.05);
    }
  });
});

describe("learning, account age and lateness", () => {
  it("starts dearer and noisier, then settles", () => {
    const runs = many(() => group({ goal: "leads", budget: [{ at: START, dailyBudget: 300 }] }), noLeak((s) => ({ early: cost(s, 0, 2, "leads").cpr, later: cost(s, 10, 20, "leads").cpr })));
    expect(mean(runs.map((r) => r.early)) / mean(runs.map((r) => r.later))).toBeGreaterThan(1.2);
    const spread = (from: number): number => mean(many(() => group({ goal: "leads", budget: [{ at: START, dailyBudget: 2000 }] }), (s) => {
      const ctr = Array.from({ length: 5 }, (_, n) => cost(s, from + n, from + n, "leads").ctr), m = mean(ctr);
      return Math.sqrt(mean(ctr.map((x) => (x / m - 1) ** 2)));
    }));
    expect(spread(0)).toBeGreaterThan(spread(15) * 1.15);
  });
  it("learns sooner with more results a week, and says so", () => {
    const at = (dailyBudget: number, now: number) => simulate([group({ goal: "leads", budget: [{ at: START, dailyBudget }] })], options({ now })).learning("group-1")!;
    expect(at(1000, START + 10 * DAY)).toMatchObject({ done: true, needed: 50 });
    expect(Date.parse(at(1000, START + 10 * DAY).doneAt!)).toBeLessThan(START + 6 * DAY);
    expect(at(1000, START + 0.5 * DAY)).toMatchObject({ done: false, doneAt: null });
    expect(at(25, START + 20 * DAY).done).toBe(false);
  });
  it("a new account is weaker in its first days and steady after a week", () => {
    const ratio = (from: number, to: number): number => {
      const of = (age: "new" | "established") => mean(many(() => group(), (s) => cost(s, from, to).ctr, { profile: { age } }));
      return of("new") / of("established");
    };
    expect(ratio(0, 1)).toBeLessThan(0.88);
    expect(ratio(9, 14)).toBeGreaterThan(0.96);
  });
});

describe("delivery", () => {
  it("spends near the budget, not exactly on it", () => {
    const days = many(() => group(), (s) => s.performance(ask({ level: "group", since: day(1), until: day(20) })).map((r) => r.spend / 200)).flat();
    expect(mean(days)).toBeGreaterThan(0.94);
    expect(mean(days)).toBeLessThan(1.03);
    expect(days.filter((d) => Math.abs(d - 1) < 0.2).length / days.length).toBeGreaterThan(0.97);
    expect(days.filter((d) => Math.abs(d - 1) < 0.002).length / days.length).toBeLessThan(0.1);
  });
  it("follows the hours of the account's own time zone, and the week", () => {
    for (const timezone of ["America/New_York", "Asia/Tokyo"]) {
      const s = simulate([group({ budget: [{ at: START, dailyBudget: 2000 }] })], options({ profile: { timezone } })), hours = groupBy(s.performance(ask({ granularity: "hour", since: day(2), until: day(29) })), (r) => String(r.hour));
      const shown = (h: number): number => sum(hours.get(String(h))!, "impressions");
      expect(shown(20)).toBeGreaterThan(shown(3) * 5);
    }
    const rate = (weekend: boolean): number => mean(many(() => group({ budget: [{ at: START, dailyBudget: 1000 }] }), (s) => {
      const rows = s.performance(ask({ since: day(7), until: day(34) })).filter((r) => (new Date(r.date).getUTCDay() === 0) === weekend);
      return sum(rows, "results") / sum(rows, "linkClicks");
    }));
    expect(rate(true)).toBeGreaterThan(rate(false) * 1.02);
  });
  it("moves the budget in a group towards the better ad as it learns", () => {
    const share = (from: number, to: number): number => mean(many(() => group({ ads: [ad(1, { appeal: 1 }), ad(2, { appeal: -0.5 })] }), (s) => {
      const rows = s.performance(ask({ since: day(from), until: day(to) }));
      return sum(rows.filter((r) => r.externalId === "ad-1"), "spend") / sum(rows, "spend");
    }));
    expect(share(0, 0)).toBeGreaterThan(0.5);
    expect(share(0, 0)).toBeLessThan(0.65);
    expect(share(7, 14)).toBeGreaterThan(0.65);
    expect(share(7, 14)).toBeLessThan(0.85);
  });
  it("gives a better ad cheaper results, most of the time", () => {
    const wins = many(() => group({ goal: "leads", ads: [ad(1, { appeal: 0.7 }), ad(2, { appeal: -0.3 })] }), (s) => {
      const [a, b] = ["ad-1", "ad-2"].map((id) => { const r = s.performance(ask({ goal: "leads", externalIds: [id], since: day(0), until: day(13), granularity: "total" }))[0]!; return r.spend / Math.max(1, r.results); });
      return a! < b! ? 1 : 0;
    });
    expect(mean(wins)).toBeGreaterThan(0.85);
  });
});

describe("tiring and running out", () => {
  const small = group({ audienceSize: 110_000, budget: [{ at: START, dailyBudget: 150 }], ads: [ad(1)] });
  it("loses clicks and pays more as a small audience sees the ad again and again", () => {
    const runs = many(() => small, (s) => {
      const r = s.performance(ask({ level: "group", granularity: "total", since: day(0), until: day(28) }))[0]!;
      return { early: cost(s, 4, 8), late: cost(s, 24, 28), frequency: r.impressions / r.reach };
    });
    expect(mean(runs.map((r) => r.frequency))).toBeGreaterThan(3.3);
    expect(mean(runs.map((r) => r.late.ctr)) / mean(runs.map((r) => r.early.ctr))).toBeLessThan(0.75);
    expect(mean(runs.map((r) => r.late.cpm)) / mean(runs.map((r) => r.early.cpm))).toBeGreaterThan(1.2);
  });
  it("hardly tires with a large audience, at a believable frequency", () => {
    const runs = many(() => group({ audienceSize: 6_000_000 }), (s) => {
      if (s.hidden()[0]!.ads.some((a) => a.tiresFast)) return null;
      const f = (to: number): number => { const r = s.performance(ask({ level: "group", granularity: "total", since: day(0), until: day(to) }))[0]!; return r.impressions / r.reach; };
      return { week: f(6), month: f(29), drop: cost(s, 24, 28).ctr / cost(s, 8, 12).ctr };
    });
    expect(mean(runs.map((r) => r.week))).toBeGreaterThan(1.15);
    expect(mean(runs.map((r) => r.week))).toBeLessThan(1.6);
    expect(mean(runs.map((r) => r.month))).toBeGreaterThan(1.9);
    expect(mean(runs.map((r) => r.month))).toBeLessThan(2.6);
    expect(mean(runs.map((r) => r.drop))).toBeGreaterThan(0.9);
  });
  it("has a few ads that wear out within weeks while their frequency climbs", () => {
    const runs = many(() => group({ budget: [{ at: START, dailyBudget: 400 }] }), (s) => {
      const tired = s.hidden()[0]!.ads.filter((a) => a.tiresFast).map((a) => a.adId);
      const ctr = (from: number, to: number): number => { const r = s.performance(ask({ since: day(from), until: day(to), externalIds: tired })); return sum(r, "linkClicks") / sum(r, "impressions"); };
      return tired.length === 0 ? null : ctr(18, 24) / ctr(1, 6);
    });
    expect(runs.length / SEEDS.length).toBeGreaterThan(0.1);
    expect(runs.length / SEEDS.length).toBeLessThan(0.45);
    expect(mean(runs)).toBeLessThan(0.75);
  });
});

describe("real randomness in whole numbers", () => {
  it("lets a small ad have three clicks one day and none the next", () => {
    const daily = many(() => group({ budget: [{ at: START, dailyBudget: 10 }], ads: [ad(1)] }), (s) => Array.from({ length: 12 }, (_, n) => sum(s.performance(ask({ since: day(10 + n), until: day(10 + n) })), "linkClicks"))).flat();
    const m = mean(daily), variance = mean(daily.map((c) => (c - m) ** 2));
    expect(daily.filter((c) => c >= 3).length).toBeGreaterThan(5);
    expect(daily.every(Number.isInteger)).toBe(true);
    // At least as spread out as a Poisson count
    expect(variance / m).toBeGreaterThan(0.9);
    expect(variance / m).toBeLessThan(3.5);
    const tiny = many(() => group({ budget: [{ at: START, dailyBudget: 2 }], ads: [ad(1)] }), (s) => s.performance(ask({ since: day(5), until: day(25) })).map((r) => r.linkClicks)).flat();
    expect(tiny.filter((c) => c === 0).length).toBeGreaterThan(20);
  });
});

describe("surprises worth finding", () => {
  const wide = { ...TARGETING, countries: ["US", "GB"], communities: ["coffee", "espresso", "barista"] };
  it("has one clearly better slice in some groups, and it shows in the numbers", () => {
    const lifts: number[] = []; let found = 0;
    for (const seed of SEEDS) {
      const s = simulate([group({ targeting: wide, goal: "leads", budget: [{ at: START, dailyBudget: 600 }] })], options({ seed })), st = s.hidden()[0]!.standouts.find((x) => x.breakdown !== "community");
      if (!st) continue;
      found++;
      const rows = s.performance(ask({ goal: "leads", level: "group", granularity: "total", breakdown: st.breakdown, since: day(0), until: day(27) }));
      const per = (r: typeof rows): number => sum(r, "spend") / Math.max(1, sum(r, "results"));
      lifts.push(per(rows.filter((r) => r.breakdownValue !== st.value)) / per(rows.filter((r) => r.breakdownValue === st.value)));
    }
    expect(found / SEEDS.length).toBeGreaterThan(0.25);
    expect(found / SEEDS.length).toBeLessThan(0.7);
    expect(mean(lifts)).toBeGreaterThan(1.8);
    expect(mean(lifts)).toBeLessThan(3.5);
  });
  it("finds the same people on every platform", () => {
    const s = simulate(PLATFORMS.map((platform) => group({ id: platform, key: "same", platform, targeting: { ...wide, communities: [] } })), options({ seed: SEEDS.find((seed) => simulate([group({ key: "same", targeting: wide })], options({ seed })).hidden()[0]!.standouts.some((x) => x.breakdown === "age"))! }));
    expect(new Set(s.hidden().map((h) => JSON.stringify(h.standouts))).size).toBe(1);
  });
  it("sometimes has a slow landing page that loses visits and results on every platform", () => {
    const runs = SEEDS.concat(SEEDS.map((s) => s + 5000)).map((seed) => { const s = simulate([group({ budget: [{ at: START, dailyBudget: 800 }] })], options({ seed })), rows = s.performance(ask({ since: day(0), until: day(20) })); return { leak: s.hidden()[0]!.landingLeak, arrives: sum(rows, "landingPageViews") / sum(rows, "linkClicks"), rate: sum(rows, "results") / sum(rows, "linkClicks") }; });
    const leaks = runs.filter((r) => r.leak), fine = runs.filter((r) => !r.leak);
    expect(leaks.length / runs.length).toBeGreaterThan(0.05);
    expect(leaks.length / runs.length).toBeLessThan(0.25);
    expect(mean(leaks.map((r) => r.arrives))).toBeLessThan(0.6);
    expect(mean(fine.map((r) => r.arrives))).toBeGreaterThan(0.75);
    expect(mean(leaks.map((r) => r.rate)) / mean(fine.map((r) => r.rate))).toBeLessThan(0.65);
  });
  it("sometimes has a video that loses people in its first seconds", () => {
    const runs = SEEDS.concat(SEEDS.map((s) => s + 5000)).map((seed) => { const s = simulate([group({ ads: [ad(1, { isVideo: true })] })], options({ seed })), r = s.performance(ask({ since: day(0), until: day(14), granularity: "total" }))[0]!; return { weak: s.hidden()[0]!.ads[0]!.weakOpening, hook: r.views2s / r.impressions }; });
    const weak = runs.filter((r) => r.weak);
    expect(weak.length / runs.length).toBeGreaterThan(0.06);
    expect(weak.length / runs.length).toBeLessThan(0.27);
    expect(mean(weak.map((r) => r.hook)) / mean(runs.filter((r) => !r.weak).map((r) => r.hook))).toBeLessThan(0.65);
  });
});

describe("the site's own count", () => {
  it("is lower than the platforms claim, differs by day, and has no results for awareness", () => {
    const range = { since: day(0), until: day(40) };
    const ratios = many(() => group({ budget: [{ at: START, dailyBudget: 800 }] }), (s) => {
      const site = s.siteResults(range), claimed = s.performance(ask(range));
      expect(sum(claimed, "landingPageViews")).toBeGreaterThan(site.reduce((a, r) => a + r.visits, 0));
      return site.reduce((a, r) => a + r.results, 0) / sum(claimed, "results");
    });
    expect(mean(ratios)).toBeGreaterThan(0.5);
    expect(mean(ratios)).toBeLessThan(0.75);
    const s = simulate([group({ goal: "awareness" })], options());
    expect(s.siteResults(range).every((r) => r.results === 0 && r.visits > 0)).toBe(true);
    expect(simulate([group({ goal: "app_installs" })], options()).siteResults(range)).toEqual([]);
    expect(simulate([group()], options()).siteResults(range)).toEqual(simulate([group()], options()).siteResults(range));
  });
});

describe("goals that do not ask for an action", () => {
  it("counts visits for traffic and newly reached people for awareness", () => {
    const t = simulate([group({ goal: "traffic" })], options()).performance(ask({ goal: "traffic" }));
    expect(t.every((r) => r.results === r.landingPageViews && r.conversionValue === 0)).toBe(true);
    const s = simulate([group({ goal: "awareness" })], options()), all = s.performance(ask({ goal: "awareness", level: "group", granularity: "total" }))[0]!;
    expect(all.results).toBe(all.reach);
    expect(sum(s.performance(ask({ goal: "awareness" })), "results")).toBe(all.reach);
  });
});

describe("speed", () => {
  it("answers 90 days for 40 ads in well under 300 ms, and a moving clock costs almost nothing", () => {
    const groups = Array.from({ length: 10 }, (_, n) => group({ id: String(n), platform: PLATFORMS[n % 5]!, ads: Array.from({ length: 4 }, (_, k) => ad(`${n}-${k}`, { isVideo: k % 2 === 0, appeal: k * 0.3 - 0.4 })) }));
    // The work this process did, not the time on the wall: on a busy computer the wall clock mostly measures the other programs
    const time = (now: number, req = ask({ since: day(0), until: day(90) })): { ms: number; rows: number } => { const t = process.cpuUsage(), rows = simulate(groups, options({ now })).performance(req).length, { user, system } = process.cpuUsage(t); return { ms: (user + system) / 1000, rows }; };
    time(START + 5 * DAY);
    // The best of a few runs. Slow code is slow every time, a disturbance is not
    const runs = Array.from({ length: 4 }, () => { clearSimulationCache(); return [time(START + 90 * DAY), time(START + 90 * DAY + 3 * 3_600_000), time(START + 91 * DAY, ask({ since: day(84), until: day(90), breakdown: "age" }))]; });
    const [cold, warm, split] = [0, 1, 2].map((k) => runs.map((r) => r[k]!).reduce((a, b) => (b.ms < a.ms ? b : a))) as [(typeof runs)[0][0], (typeof runs)[0][0], (typeof runs)[0][0]];
    console.info(`cold ${cold.ms.toFixed(0)} ms for ${cold.rows} rows, next hours ${warm.ms.toFixed(0)} ms, a week by age ${split.ms.toFixed(0)} ms`);
    expect(cold.rows).toBeGreaterThan(3500);
    expect(cold.ms).toBeLessThan(300);
    expect(warm.ms).toBeLessThan(120);
    expect(split.ms).toBeLessThan(200);
  });
});

describe("audience size", () => {
  it("is smaller for narrower targeting and never zero", () => {
    const size = (o: Partial<typeof TARGETING>) => estimateAudience({ targeting: { ...TARGETING, ...o }, platform: "meta", seed: 1 });
    expect(size({ broad: false, interests: ["coffee"] })).toBeLessThan(size({}));
    expect(size({ genders: ["female"] })).toBeLessThan(size({}));
    expect(size({ cities: ["Leeds"] })).toBeLessThan(size({}));
    expect(size({ cities: ["Leeds"], ageMin: 18, ageMax: 18, broad: false })).toBeGreaterThanOrEqual(8000);
  });
});
