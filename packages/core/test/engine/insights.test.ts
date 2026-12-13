import { describe, expect, it } from "vitest";
import type { InsightAd, InsightInput, InsightKind, InsightRuleRow } from "../../src/index.ts";
import { INSIGHT_KINDS, InsightDraft, additive, createRandom, detectFatigue, detectInsights, funnel, labelAds, labelPlatforms, pace, parseInsightRules, readiness, sliceLabel, sliceParts, standoutSlices, summarise, verdict } from "../../src/index.ts";

const rules: InsightRuleRow[] = [
  { kind: "winner_found", params: { minSpendMultipleOfTarget: 2, winnerMaxCostRatio: 0.75, minConfidence: 0.8 } },
  { kind: "weak_ad", params: { minSpendMultipleOfTarget: 2, weakMinCostRatio: 1.5, minConfidence: 0.8 } },
  { kind: "ad_tiring", params: { fatigueDays: 3, fatigueCtrDrop: 0.2, fatigueFrequencyRise: 0.1, fatigueMinImpressions: 1000 } },
  { kind: "better_platform", params: { minSpendMultipleOfTarget: 2, platformGapRatio: 0.7, minConfidence: 0.8, maxMoveShare: 0.5 } },
  { kind: "landing_leak", params: { leakMinClicks: 300, leakConversionRatio: 0.5 } },
  { kind: "weak_opening", params: { hookRateFloor: 0.2, hookMinImpressions: 1000 } },
  { kind: "surprise_audience", params: { sliceMinResults: 8, sliceCostRatio: 0.6, sliceMaxPValue: 0.05 } },
  { kind: "stuck_learning", params: { learningResultsPerWeek: 50, learningStuckShare: 0.5, learningMinDays: 5 } },
  { kind: "pacing", params: { paceTolerance: 0.15, paceMinDays: 2 } },
  { kind: "something_broke", params: { expiryWarningDays: 5, pixelSilentHours: 24 } },
  { kind: "market_change", params: { maxAgeDays: 14 } },
];
const day = (date: string, v: Partial<InsightAd["daily"][number]["values"]>, frequency: number | null = 1.5, platform: "tiktok" | "x" = "tiktok") => ({ date, platform, frequency, values: { spend: 10, impressions: 2000, link_clicks: 40, results: 1, ...v } });
const days = ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"];
const ad = (id: string, spend: number, results: number | null, more: Partial<InsightAd> = {}): InsightAd => ({ id, name: `Ad ${id}`, groupId: "g1", format: "image", status: "live", totals: { spend, results, impressions: spend * 200, link_clicks: spend * 4 }, daily: days.map((d) => day(d, { spend: spend / 6 })), ...more });
/** A campaign that is doing fine, so that each test changes one thing. */
const calm = (change: (i: InsightInput) => void = () => {}): InsightInput => {
  const i: InsightInput = {
    now: new Date("2026-12-11T12:00:00Z"), timeZone: "UTC", links: { campaign: "/c/1", connections: "/connections", market: "/market" },
    campaign: { id: "c1", name: "Winter", goal: "sales", currency: "USD", words: { singular: "sign-up", plural: "sign-ups" }, targetCost: 8, totalBudget: 560, startsOn: "2026-12-05", endsOn: "2026-12-18", landingUrl: "https://acme.test" },
    platforms: [{ platform: "tiktok", name: "TikTok", status: "live", totals: { spend: 130, results: 18, link_clicks: 500, impressions: 26_000 }, dailyBudget: 20, minDailyBudget: 5 }, { platform: "x", name: "X", status: "live", totals: { spend: 130, results: 17, link_clicks: 500, impressions: 26_000 }, dailyBudget: 20, minDailyBudget: 5 }],
    groups: [{ id: "g1", name: "Students", isTest: false, daysLive: 6, lastWeek: { spend: 260, results: 35 } }],
    ads: [ad("a", 90, 12), ad("b", 85, 12), ad("c", 85, 11)],
    normal: { conversionRate: 0.035 },
  };
  change(i);
  return i;
};
const kinds = (i: InsightInput, r = rules) => detectInsights(i, r).map((d) => d.kind);
const only = (i: InsightInput, kind: InsightKind) => detectInsights(i, rules).find((d) => d.kind === kind);

describe("rules rows", () => {
  it("reads good rows, skips switched-off ones and reports bad ones", () => {
    const p = parseInsightRules([...rules.slice(0, 2), { kind: "pacing", params: {} }, { kind: "nope", params: {} }, { ...rules[4]!, enabled: false }]);
    expect(Object.keys(p.params)).toEqual(["winner_found", "weak_ad"]);
    expect(p.problems.map((x) => x.kind)).toEqual(["pacing", "nope"]);
  });
  it("covers every kind", () => { expect(Object.keys(parseInsightRules(rules).params).sort()).toEqual([...INSIGHT_KINDS].sort()); });
});

describe("detectInsights", () => {
  it("stays quiet when all is well, and when there are no rules", () => {
    expect(kinds(calm())).toEqual([]);
    expect(detectInsights(calm((i) => { i.ads[0] = ad("a", 90, 40); }), [])).toEqual([]);
  });
  it("finds the winner", () => {
    const d = only(calm((i) => { i.ads = [ad("a", 90, 25), ad("b", 85, 10), ad("c", 85, 9)]; }), "winner_found")!;
    expect(d).toMatchObject({ severity: "good", adId: "a", groupId: "g1", dedupeKey: "winner_found:c1:a", action: { type: "make_variants", count: 3 } });
    expect(d.what).toBe('"Ad a" is your winner in Students: $3.60 per sign-up, against $8.95 for the other ads.');
    // The other two spend 28.33 a day; 59.8% of it is saved at the winner's cost
    expect(d.moneyAtStake).toBeCloseTo((170 / 6) * (1 - 3.6 / (170 / 19)) * 7, 0);
  });
  it("pauses a weak ad, including one with no results at all", () => {
    const weak = only(calm((i) => { i.ads = [ad("a", 90, 14), ad("b", 85, 13), ad("c", 85, 3)]; }), "weak_ad")!;
    expect(weak).toMatchObject({ adId: "c", action: { type: "pause_ad", adId: "c" } });
    const none = only(calm((i) => { i.ads = [ad("a", 90, 14), ad("b", 85, 13), ad("c", 60, 0)]; }), "weak_ad")!;
    expect(none.what).toBe('"Ad c" has spent $60 without bringing any sign-ups.');
  });
  it("does not judge before there is enough spend, or an ad with nothing next to it", () => {
    expect(kinds(calm((i) => { i.ads = [ad("a", 15, 9), ad("b", 85, 12), ad("c", 12, 0)]; }))).toEqual([]);
    expect(kinds(calm((i) => { i.ads = [ad("a", 260, 35)]; }))).toEqual([]);
    expect(kinds(calm((i) => { i.ads = [ad("a", 90, 25, { status: "paused" }), ad("b", 85, 10), ad("c", 85, 9)]; }))).toEqual([]);
  });
  it("sees an ad tiring, on one platform at a time", () => {
    const tired = (frequency: (number | null)[], ctr: number[]) => ad("a", 90, 12, { daily: days.map((d, k) => day(d, { link_clicks: ctr[k], spend: 15 }, frequency[k])) });
    const d = only(calm((i) => { i.ads[0] = tired([1.2, 1.3, 1.4, 1.9, 2.1, 2.4], [40, 41, 39, 30, 26, 22]); }), "ad_tiring")!;
    expect(d).toMatchObject({ adId: "a", platform: "tiktok", action: { type: "refresh_creative" } });
    expect(d.evidence[0]).toEqual({ label: "Click-through rate", value: "2% to 1.3%" });
    expect(d.moneyAtStake).toBeCloseTo(15 * 0.35 * 7, 1);
    const p = parseInsightRules(rules).params.ad_tiring!;
    expect(detectFatigue(tired([1.2, 1.2, 1.2, 1.2, 1.2, 1.2], [40, 40, 40, 20, 20, 20]), p)).toBeNull();
    expect(detectFatigue(tired([1, 1, 1, 2, 2, 2], [40, 40, 40, 41, 42, 4]), p)).toBeNull();
    expect(detectFatigue(tired([null, null, null, null, null, null], [40, 40, 40, 20, 20, 20]), p)).toBeNull();
    expect(detectFatigue({ daily: [] }, p)).toBeNull();
  });
  it("suggests a budget move inside the minimum and the largest step", () => {
    const d = only(calm((i) => { i.platforms[0]!.totals.results = 30; i.platforms[1]!.totals.results = 14; }), "better_platform")!;
    expect(d.action).toEqual({ type: "move_budget", from: { platform: "x", groupId: null }, to: { platform: "tiktok", groupId: null }, amountPerDay: 10 });
    expect(d.what).toBe("TikTok brings sign-ups for half the cost of X.");
    expect(d.actionLabel).toBe("Move $10 a day from X to TikTok");
    const stuck = only(calm((i) => { i.platforms[0]!.totals.results = 30; i.platforms[1]!.totals.results = 14; i.platforms[1]!.minDailyBudget = 20; }), "better_platform")!;
    expect(stuck.action).toEqual({ type: "open", href: "/c/1?platform=x", label: "Look at X" });
    expect(stuck.why).toContain("already at its minimum");
  });
  it("never promises zero more results from a small move", () => {
    const d = only(calm((i) => { i.platforms[0]!.totals.results = 3; i.platforms[1]!.totals.results = 1; i.platforms[1]!.minDailyBudget = 18; }), "better_platform")!;
    expect(d.action).toMatchObject({ type: "move_budget", amountPerDay: 2 });
    expect(d.why).toBe("$2 a day is a small step. It may not bring an extra sign-up over the next 7 days, but so far the same money goes further on TikTok.");
  });
  it("blames the page only when results are counted and the pixel works", () => {
    const leak = (change: (i: InsightInput) => void = () => {}) => calm((i) => { for (const p of i.platforms) p.totals.results = 3; change(i); });
    expect(only(leak(), "landing_leak")).toMatchObject({ what: "1,000 clicks brought only 6 sign-ups.", action: { type: "change_destination", campaignId: "c1", currentUrl: "https://acme.test" } });
    expect(only(leak((i) => { for (const p of i.platforms) p.totals.results = null; }), "landing_leak")).toBeUndefined();
    expect(only(leak((i) => { i.problems = [{ kind: "pixel_silent", platform: "tiktok", silentHours: 40 }, { kind: "pixel_silent", platform: "x", silentHours: 40 }]; }), "landing_leak")).toBeUndefined();
    expect(only(leak((i) => { i.normal = {}; }), "landing_leak")).toBeUndefined();
    expect(only(leak((i) => { i.campaign.goal = "traffic"; }), "landing_leak")).toBeUndefined();
  });
  it("does not say \"only 20%\" where 20% is the usual", () => {
    const near = (views: number) => only(calm((i) => { i.ads[0] = ad("a", 90, 12, { format: "video", totals: { spend: 90, results: 12, impressions: 10_000, link_clicks: 360, video_starts: 10_000, video_views_short: views } }); }), "weak_opening")?.what;
    expect(near(1980)).toBe('Fewer than 20% of people keep watching "Ad a" past the opening.');
    expect(near(1200)).toBe('Only 12% of people keep watching "Ad a" past the opening.');
  });
  it("spots a weak opening on video only", () => {
    const totals = { spend: 90, results: 12, impressions: 18_000, link_clicks: 360, video_starts: 15_000, video_views_short: 1800 };
    expect(only(calm((i) => { i.ads[0] = ad("a", 90, 12, { format: "video", totals }); }), "weak_opening")).toMatchObject({ adId: "a", action: { type: "regenerate_hook" } });
    expect(only(calm((i) => { i.ads[0] = ad("a", 90, 12, { totals }); }), "weak_opening")).toBeUndefined();
  });
  it("gives one ad one complaint, the costliest", () => {
    const i = calm((x) => { x.ads = [ad("a", 90, 14), ad("b", 85, 13), ad("c", 85, 2, { format: "video", totals: { spend: 85, results: 2, impressions: 17_000, link_clicks: 340, video_starts: 9000, video_views_short: 900 } })]; });
    expect(detectInsights(i, rules).filter((d) => d.adId === "c")).toHaveLength(1);
  });
  it("finds a surprise audience and hands over the slice", () => {
    const slices = [["25-34,female", 60, 20], ["25-34,male", 70, 6], ["35-44,female", 65, 5], ["35-44,male", 65, 4]].map(([value, spend, results]) => ({ breakdown: "age,gender", value: String(value), values: { spend: Number(spend), results: Number(results) } }));
    const d = only(calm((i) => { i.slices = slices; }), "surprise_audience")!;
    expect(d.what).toBe("Women 25 to 34 bring sign-ups for 78% less than everyone else.");
    expect(d.action).toEqual({ type: "split_audience", groupId: "g1", slice: { age: "25-34", gender: "female" }, name: "Women 25 to 34" });
  });
  it("notices audiences stuck learning, and leaves the test audience alone", () => {
    const i = calm((x) => { x.groups = [{ id: "g1", name: "Students", isTest: false, daysLive: 6, lastWeek: { spend: 130, results: 9 } }, { id: "g2", name: "Parents", isTest: false, daysLive: 6, lastWeek: { spend: 130, results: 7 } }, { id: "t", name: "Test", isTest: true, daysLive: 6, lastWeek: { spend: 20, results: 1 } }]; });
    expect(only(i, "stuck_learning")).toMatchObject({ action: { type: "merge_groups", groupIds: ["g1", "g2"] }, moneyAtStake: 260 - 16 * 8 });
    expect(only(calm((x) => { x.groups[0]!.lastWeek.results = 5; }), "stuck_learning")).toMatchObject({ action: { type: "open" }, groupId: "g1" });
    expect(only(calm((x) => { x.groups[0]!.lastWeek.results = 5; x.groups[0]!.daysLive = 2; }), "stuck_learning")).toBeUndefined();
  });
  it("catches spend running fast or slow", () => {
    const fast = only(calm((i) => { i.campaign.totalBudget = 400; }), "pacing")!;
    expect(fast.what).toContain("ahead of plan: $260 of $400");
    expect(fast.action).toMatchObject({ type: "set_budget", previous: 20 });
    const slow = only(calm((i) => { i.campaign.totalBudget = 1200; }), "pacing")!;
    expect(slow.what).toContain("behind plan");
    expect(slow.action!.type === "set_budget" && slow.action!.dailyBudget).toBeGreaterThan(20);
    expect(only(calm((i) => { i.campaign.totalBudget = null; }), "pacing")).toBeUndefined();
  });
  it("puts broken things in plain words with a fix", () => {
    const i = calm((x) => { x.problems = [
      { kind: "ad_rejected", platform: "x", adId: "a", adName: "Ad a", reason: "Before-and-after image.", replacementAdId: "r1" }, { kind: "ad_rejected", platform: "tiktok", adId: "b", adName: "Ad b", reason: null },
      { kind: "payment_failed", platform: "x" }, { kind: "pixel_silent", platform: "tiktok", silentHours: 30 }, { kind: "pixel_silent", platform: "x", silentHours: 3 },
      { kind: "connection_expiring", platform: "tiktok", expiresAt: "2026-12-14T12:00:00Z" }, { kind: "connection_expiring", platform: "x", expiresAt: "2027-01-14T12:00:00Z" }, { kind: "connection_lost", platform: "x" },
    ]; });
    const found = detectInsights(i, rules);
    expect(found).toHaveLength(6);
    expect(found.map((d) => d.action!.type).sort()).toEqual(["open", "open", "reconnect", "reconnect", "refresh_creative", "swap_ad"]);
    expect(found.find((d) => d.action!.type === "swap_ad")!.what).toBe('X rejected "Ad a": Before-and-after image.');
    expect(found.find((d) => d.what.includes("ends in"))!.what).toBe("Your TikTok connection ends in 3 days.");
  });
  it("passes on market changes that are still fresh", () => {
    const i = calm((x) => { x.marketChanges = [{ id: "m1", competitor: "Other Boots", what: "cut prices to $39", detectedAt: "2026-12-09T00:00:00Z" }, { id: "m2", competitor: "Old", what: "x", detectedAt: "2026-10-01T00:00:00Z" }]; });
    expect(detectInsights(i, rules)).toMatchObject([{ kind: "market_change", moneyAtStake: null, what: "Other Boots: cut prices to $39" }]);
  });
  it("stops advising once the campaign is over", () => { expect(kinds(calm((i) => { i.now = new Date("2026-12-20T12:00:00Z"); i.ads[0] = ad("a", 90, 40); }))).toEqual([]); });
  it("judges awareness per 1,000 people, with views standing in when nobody counted people", () => {
    const i = calm((x) => { x.campaign.goal = "awareness"; x.campaign.words = { singular: "person reached", plural: "people reached" }; x.campaign.targetCost = 5; x.platforms[0]!.totals = { spend: 130, impressions: 90_000, results: 60_000 }; x.platforms[1]!.totals = { spend: 130, impressions: 20_000, results: null }; });
    expect(only(i, "better_platform")).toMatchObject({ what: "TikTok reaches people for a third of the cost of X.", why: "Moving $10 a day would reach about 21,538 more people over the next 7 days for the same money.", evidence: [{ label: "TikTok", value: "60,000 people reached for $130" }, { label: "X" }] });
  });
  it("always returns valid, ranked, finite insights, whatever the numbers", () => {
    const random = createRandom("insights"), pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!, count = (max: number) => (random() < 0.15 ? null : Math.round(random() ** 2 * max) - (random() < 0.1 ? 3 : 0));
    for (let n = 0; n < 300; n++) {
      const values = () => ({ spend: random() < 0.1 ? 0 : Math.round(random() * 40_000) / 100, results: count(60), impressions: count(60_000), link_clicks: count(2000), video_starts: count(9000), video_views_short: count(5000) });
      const i = calm((x) => {
        x.campaign.goal = pick(["awareness", "traffic", "sales", "leads", "app_installs"] as const); x.campaign.targetCost = random() < 0.2 ? null : random() * 30; x.campaign.totalBudget = random() < 0.1 ? null : random() * 3000; x.campaign.currency = pick(["USD", "JPY", "TRY"]);
        x.platforms = (["meta", "tiktok", "x"] as const).slice(0, Math.floor(random() * 4)).map((platform) => ({ platform, name: platform, status: pick(["live", "learning", "rejected", "paused", "in_review"] as const), totals: values(), dailyBudget: Math.round(random() * 80), minDailyBudget: Math.round(random() * 30) }));
        x.ads = Array.from({ length: Math.floor(random() * 7) }, (_, k) => ad(`a${k}`, 0, 0, { groupId: pick(["g1", "g2"]), format: pick(["image", "video"] as const), status: pick(["live", "live", "learning", "rejected"] as const), totals: values(), daily: days.slice(Math.floor(random() * 6)).map((d) => ({ date: d, platform: pick(["tiktok", "x"] as const), frequency: random() < 0.3 ? null : random() * 5, values: values() })) }));
        x.groups = [{ id: "g1", name: "One", isTest: false, daysLive: random() * 10, lastWeek: values() }, { id: "g2", name: "Two", isTest: random() < 0.5, daysLive: 8, lastWeek: values() }];
        x.slices = ["US", "DE", "TR"].map((value) => ({ breakdown: "country", value, values: values() }));
        x.now = new Date(Date.UTC(2026, 11, 4 + Math.floor(random() * 18), Math.floor(random() * 24)));
      });
      const found = detectInsights(i, rules);
      for (const d of found) {
        expect(InsightDraft.safeParse(d).error, JSON.stringify(d)).toBeUndefined();
        expect(`${d.what} ${d.why} ${d.actionLabel}`).not.toMatch(/NaN|Infinity|undefined|null|No data|—/);
        if (d.moneyAtStake !== null) { expect(Number.isFinite(d.moneyAtStake)).toBe(true); expect(d.moneyAtStake).toBeGreaterThanOrEqual(0); }
      }
      const money = found.map((d) => d.moneyAtStake ?? -1);
      expect(money).toEqual([...money].sort((a, b) => b - a));
      expect(new Set(found.map((d) => d.dedupeKey)).size).toBe(found.length);
      expect(labelAds(i, rules).size).toBe(i.ads.length);
      expect(labelPlatforms(i, rules).size).toBe(i.platforms.length);
    }
  });
});

describe("labels", () => {
  it("names each ad, with one winner per audience and nothing for the average", () => {
    const i = calm((x) => { x.ads = [ad("win", 90, 30), ad("also", 90, 24), ad("bad", 85, 3), ad("new", 9, 2), ad("no", 30, 1, { status: "rejected" }), ad("ok", 90, 13)]; });
    const labels = labelAds(i, rules);
    expect([...labels].map(([id, l]) => [id, l?.label ?? null])).toEqual([["win", "Winner"], ["also", null], ["bad", "Weak"], ["new", "Learning"], ["no", "Rejected"], ["ok", null]]);
    expect(labels.get("new")!.why).toBe("Too early to tell. $9 spent of the $16 needed to judge it.");
  });
  it("names each platform", () => {
    const i = calm((x) => { const p = x.platforms[0]!; x.platforms = [{ ...p, totals: { spend: 100, results: 25 } }, { ...p, platform: "meta", totals: { spend: 100, results: 22 } }, { ...p, platform: "x", totals: { spend: 100, results: 6 } }, { ...p, platform: "reddit", totals: { spend: 5, results: 2 } }, { ...p, platform: "snapchat", totals: { spend: 100, results: 0 } }]; });
    expect([...labelPlatforms(i, rules)].map(([k, l]) => [k, l.label]).sort()).toEqual([["meta", "Fine"], ["reddit", "Learning"], ["snapchat", "Weak"], ["tiktok", "Best"], ["x", "Weak"]]);
  });
  it("does not call a platform best when there is nothing to compare it with", () => {
    expect(labelPlatforms(calm((x) => { x.platforms = [x.platforms[0]!]; }), rules).get("tiktok")!.label).toBe("Fine");
  });
  it("has no opinion without a target or any results", () => { expect(readiness(500, null, 2, "USD").enough).toBe(false); });
});

describe("pace and verdict", () => {
  const going = (spent: number, now = "2026-12-12T00:00:00Z", totalBudget = 500) => pace({ startsOn: "2026-12-05", endsOn: "2026-12-18", totalBudget, spent, now: new Date(now), timeZone: "UTC", tolerance: 0.15 });
  const o = { currency: "USD", words: { singular: "sign-up", plural: "sign-ups" } }, target = { metric: "cost_per_result" as const, value: 8 };
  const say = (spend: number, results: number | null, t: Parameters<typeof verdict>[1] = target, p = going(250)) => verdict(summarise([{ spend, results }]), t, p, o);
  it("knows where spending should be", () => {
    expect(going(250)).toMatchObject({ state: "on_track", expected: 250, elapsedDays: 7, totalDays: 14 });
    expect(going(400).state).toBe("fast");
    expect(going(100).state).toBe("slow");
    expect(going(0, "2026-12-01T00:00:00Z").state).toBe("not_started");
    expect(going(500, "2026-12-19T01:00:00Z").state).toBe("ended");
    expect(going(100, undefined, 0).state).toBe("on_track");
    const evening = pace({ startsOn: "2026-12-05", endsOn: "2026-12-18", totalBudget: 100, spent: 13.3, now: new Date("2026-12-07T20:00:00Z"), timeZone: "UTC", tolerance: 0.15, from: { at: new Date("2026-12-05T20:00:00Z"), spent: 0 } });
    expect(evening).toMatchObject({ state: "on_track", elapsedDays: 2 });
    const raised = (spent: number) => pace({ startsOn: "2026-12-05", endsOn: "2026-12-18", totalBudget: 190, spent, now: new Date("2026-12-14T00:00:00Z"), timeZone: "UTC", tolerance: 0.15, from: { at: new Date("2026-12-12T00:00:00Z"), spent: 50 } });
    expect(raised(90)).toMatchObject({ state: "on_track", expected: 90, elapsedDays: 2, remainingDays: 5, neededPerDay: 20, perDay: 20 });
    expect(raised(50).state).toBe("slow");
  });
  it("gives a new budget time before calling the spending fast or slow", () => {
    const raised = (now: string, spent = 601) => pace({ startsOn: "2026-12-05", endsOn: "2026-12-18", totalBudget: 4000, spent, now: new Date(now), timeZone: "UTC", tolerance: 0.15, minDays: 2, from: { at: new Date("2026-12-12T03:00:00Z"), spent: 600 } }).state;
    expect(raised("2026-12-12T09:00:00Z")).toBe("on_track");
    expect(raised("2026-12-14T02:00:00Z", 4000)).toBe("on_track");
    expect(raised("2026-12-14T04:00:00Z")).toBe("slow");
    expect(raised("2026-12-20T00:00:00Z")).toBe("ended");
  });
  it("says the sentence from the plan", () => {
    expect(say(256.2, 42)).toMatchObject({ state: "good", sentence: "You got 42 sign-ups at $6.10 each, under your $8 target. On track.", number: { text: "$6.10", label: "Cost per sign-up" }, spend: { text: "$256 of $500 spent" } });
  });
  it("covers every other state", () => {
    expect(say(250, 28)).toMatchObject({ state: "close", sentence: "You got 28 sign-ups at $8.93 each, just over your $8 target. Nearly there." });
    expect(say(250, 10)).toMatchObject({ state: "off" });
    expect(say(250, 0)).toMatchObject({ state: "off", sentence: "You spent $250 and got no sign-ups. Your target is $8 each.", number: { text: "No data yet" } });
    expect(say(250, null).sentence).toContain("Check that the pixel");
    expect(say(12, 2)).toMatchObject({ state: "early", sentence: "You got 2 sign-ups for $12 so far. Too early to tell." });
    expect(say(0, 0)).toMatchObject({ state: "early" });
    expect(say(400, 80, target, going(400))).toMatchObject({ state: "close", sentence: "You got 80 sign-ups at $5 each, under your $8 target. Spending is ahead of plan." });
    expect(say(250, 30, null)).toMatchObject({ state: "close" });
    expect(say(-4, -1).state).toBe("early");
    expect(say(20, 1).sentence).toContain("You got 1 sign-up for $20, over your $8 target");
  });
  it("ends with the caller's words when there is more to know than the numbers", () => {
    const end = (spend: number, results: number, p = going(250)) => verdict(summarise([{ spend, results }]), target, p, { ...o, closing: { off: "No change is safe yet." } }).sentence;
    expect(end(250, 10)).toBe("You got 10 sign-ups at $25 each, over your $8 target. No change is safe yet.");
    expect(end(250, 28)).toContain("Nearly there.");
    // The money and the end of the campaign still come first
    expect(end(400, 10, going(400))).toContain("Spending is ahead of plan.");
    expect(end(250, 10, going(500, "2026-12-19T01:00:00Z"))).toContain("The campaign has ended.");
  });
  it("judges by reach or by return when that is the target", () => {
    const reached = verdict(summarise([{ spend: 60, impressions: 20_000 }], { reach: 12_000, impressions: 20_000 }), { metric: "cpm_reach", value: 6 }, null, o);
    expect(reached).toMatchObject({ state: "good", sentence: "You reached 12,000 people at $5 per 1,000, under your $6 target. On track." });
    const made = verdict(summarise([{ spend: 100, results: 12, conversion_value: 320 }]), { metric: "roas", value: 3 }, null, o);
    expect(made).toMatchObject({ state: "good", sentence: "You got 12 sign-ups and made back 3.2 times what you spent, above your target of 3 times. On track." });
    expect(verdict(summarise([{ spend: 100, results: 12 }]), { metric: "roas", value: 3 }, null, o).state).toBe("off");
  });
});

describe("funnel", () => {
  const words = { singular: "sale", plural: "sales" }, totals = { impressions: 100_000, link_clicks: 1500, results: 9 };
  it("names the step furthest below normal, not simply the smallest", () => {
    const f = funnel({ totals, words, reach: { reach: 40_000, impressions: 100_000 }, siteVisits: 1200, normal: { ctr: 0.012, visitRate: 0.8, conversionRate: 0.03 } });
    expect(f.steps.map((s) => [s.label, s.count])).toEqual([["People reached", 40_000], ["Clicks", 1500], ["Site visits", 1200], ["Sales", 9]]);
    expect(f.weakest).toMatchObject({ key: "results" });
    expect(f.weakest!.sentence).toBe("Most people are lost on your page: 0.75% of visits lead to sales. About 3.8% is usual.");
    expect(funnel({ totals: { impressions: 100_000, link_clicks: 200, results: 8 }, words, normal: { ctr: 0.012, conversionRate: 0.03 } }).weakest!.key).toBe("clicks");
  });
  it("fits the goal", () => {
    expect(funnel({ totals, words, goal: "awareness", siteVisits: 900 }).steps.map((s) => s.key)).toEqual(["reached", "clicks", "visits"]);
    expect(funnel({ totals, words, goal: "traffic", siteVisits: 9 }).steps.map((s) => s.key)).toEqual(["reached", "clicks", "results"]);
  });
  it("does not guess without something to compare with, or without results", () => {
    expect(funnel({ totals, words }).weakest).toBeNull();
    expect(funnel({ totals: {}, words, normal: { ctr: 0.01 } })).toMatchObject({ weakest: null });
    expect(funnel({ totals: { impressions: 10, link_clicks: 1, results: null }, words }).steps).toHaveLength(2);
  });
});

describe("breakdowns", () => {
  const p = { sliceMinResults: 8, sliceCostRatio: 0.6, sliceMaxPValue: 0.05 };
  const s = (value: string, spend: number, results: number) => ({ breakdown: "country", value, values: additive({ spend, results }) });
  it("shows a slice only when it clearly differs", () => {
    expect(standoutSlices([s("US", 100, 20), s("DE", 100, 18), s("TR", 100, 22)], p, "sales")).toEqual([]);
    expect(standoutSlices([s("US", 100, 40), s("DE", 100, 10), s("TR", 100, 12)], p, "sales")[0]).toMatchObject({ value: "US", label: "United States", direction: "cheaper" });
    expect(standoutSlices([s("US", 10, 4), s("DE", 100, 10)], p, "sales")).toEqual([]);
    expect(standoutSlices([s("US", 100, 40)], p, "sales")).toEqual([]);
    expect(standoutSlices([s("unknown", 100, 40), s("DE", 100, 10)], p, "sales").map((x) => x.value)).toEqual(["DE"]);
    expect(standoutSlices([], p, "sales")).toEqual([]);
  });
  it("rarely cries wolf when every slice is really the same", () => {
    const random = createRandom(8); let alarms = 0;
    for (let n = 0; n < 400; n++) { const rows = ["A", "B", "C", "D", "E", "F"].map((v) => { let hits = 0; for (let k = 0; k < 120; k++) if (random() < 0.1) hits++; return s(v, 100, hits); }); if (standoutSlices(rows, p, "sales").length) alarms++; }
    expect(alarms / 400).toBeLessThan(0.05);
  });
  it("labels slices in plain words", () => {
    expect(sliceLabel("age", "65+")).toBe("People 65 and over");
    expect(sliceLabel("gender", "male")).toBe("Men");
    expect(sliceLabel("day_of_week", "sunday")).toBe("Sundays");
    expect(sliceLabel("placement", "instagram_stories")).toBe("Instagram stories");
    expect(sliceParts("age", "25-34")).toEqual({ age: "25-34" });
    expect(sliceLabel("age,gender", "65+,female")).toBe("Women 65 and over");
    expect(sliceParts("age+gender", "18-24|male")).toEqual({ age: "18-24", gender: "male" });
  });
});
