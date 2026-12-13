import { describe, expect, it } from "vitest";
import { AdCopy, AdTraits, ConceptDraft, PLATFORMS, type AudienceTargeting } from "@marketone/core";
import { historyToSim, phaseAt, planHistory, REVIEW_REASONS, reviewTimeline, simulate, type HistoryInput } from "../src/index.ts";
import { ask, DAY, date, mean, options, sum, TARGETING } from "./fixtures.ts";

describe("reviewTimeline", () => {
  it("finishes in under 20 real seconds at any clock speed", () => {
    for (const platform of PLATFORMS) for (const speed of [1, 10_080]) for (let seed = 0; seed < 100; seed++) {
      const t = reviewTimeline({ platform, seed, speed, adIds: ["a", "b", "c", "d", "e"], rejectAdIds: ["b"] });
      expect(t.doneRealMs).toBeLessThan(20_000);
      for (const [id, events] of Object.entries(t.ads)) {
        expect(events.map((e) => e.phase)).toEqual(id === "b" ? ["submitted", "in_review", "rejected"] : ["submitted", "in_review", "learning", "live"]);
        for (let i = 1; i < events.length; i++) expect(events[i]!.realMs).toBeGreaterThan(events[i - 1]!.realMs);
        for (const e of events) { expect(e.simMs).toBe(Math.round(e.realMs * speed)); expect(e.reason === null).toBe(e.phase !== "rejected"); }
      }
    }
  });
  it("gives a reason the platform would, or one passed in, and repeats itself", () => {
    const i = { platform: "x", seed: 4, speed: 1, adIds: ["a"], rejectAdIds: ["a"] } as const;
    const run = reviewTimeline({ ...i, adIds: ["a"], rejectAdIds: ["a"] });
    expect(REVIEW_REASONS.x).toContainEqual(run.ads.a!.at(-1)!.reason);
    expect(reviewTimeline({ ...i, adIds: ["a"], rejectAdIds: ["a"] })).toEqual(run);
    const own = { code: "mine", text: "Because", field: "copy.body" };
    expect(reviewTimeline({ ...i, adIds: ["a"], rejectAdIds: ["a"], reasons: [own] }).ads.a!.at(-1)!.reason).toEqual(own);
  });
  it("tells where something is right now", () => {
    const t = [{ at: 0, phase: "submitted" }, { at: 100, phase: "live" }];
    expect(phaseAt(t, 50)?.phase).toBe("submitted");
    expect(phaseAt(t, 100)?.phase).toBe("live");
    expect(phaseAt(t, -1)).toBeNull();
  });
});

const persona = (name: string, targeting: Partial<AudienceTargeting> = {}) => ({
  id: null, name, description: `${name} in the city`, targeting: { ...TARGETING, ...targeting },
  brief: { situation: "The old pair gives up after one winter", jobToBeDone: "Stay dry on the way to work", pains: ["Wet socks by noon"], desiredResult: "dry feet all day", objections: ["Do they run small?"], phrases: ["Will these last two winters?"] },
});
const input: HistoryInput = {
  brand: { name: "Northfold", oneLiner: "Waterproof boots for city walkers", whatTheySell: "Boots that keep feet dry", website: "https://www.northfold.example/shop" },
  products: [{ id: "p1", name: "Harbour boot", priceText: "$140", description: "Leather boot with a sealed seam", url: "https://northfold.example/harbour", bestSeller: true }, { id: "p2", name: "Pier shoe", priceText: "$95" }],
  facts: [
    { id: "f1", kind: "guarantee", text: "2 year guarantee" }, { id: "f2", kind: "review", text: "Rated 4.8 by 312 customers" }, { id: "f3", kind: "review", text: "Review from Mara", quote: "Lovely boots, my socks stayed dry in a flooded street.", attribution: "Mara", rating: 5 },
    { id: "f4", kind: "spec", text: "Sealed seams and a 6 mm sole" }, { id: "f5", kind: "delivery", text: "Free delivery over $50" },
    { id: "f6", kind: "benefit", text: "Soles are sewn on by hand" }, { id: "f7", kind: "benefit", text: "Comes with two pairs of laces" }, { id: "f8", kind: "review", text: "Review from Ivo", quote: "Third winter and still going.", attribution: "Ivo", rating: 5 },
  ],
  personas: [persona("Commuters"), persona("Dog walkers", { ageMin: 30, ageMax: 60 })], platforms: ["meta", "tiktok", "reddit"], goals: ["sales", "traffic"],
  dailyBudget: 240, currency: "USD", timezone: "America/New_York", seed: 11, now: "2026-12-12T15:00:00Z", days: 80, judgeAccuracy: 0.85, frameworks: [{ key: "proof_first", hookTypes: ["testimonial", "number"] }, { key: "plain_offer", hookTypes: ["offer"] }],
};

describe("planHistory", () => {
  const { campaigns, taste } = planHistory(input);
  it("plans two or three finished campaigns in the last 60 to 90 days that do not overlap", () => {
    expect(campaigns).toHaveLength(3);
    expect(planHistory({ ...input, days: 60 }).campaigns).toHaveLength(2);
    const now = Date.parse(input.now as string);
    expect((now - Date.parse(campaigns[0]!.launchedAt)) / DAY).toBeGreaterThan(75);
    expect((now - Date.parse(campaigns[0]!.launchedAt)) / DAY).toBeLessThan(81);
    campaigns.forEach((c, n) => { expect(Date.parse(c.endedAt)).toBeLessThan(now); expect(c.startsOn < c.endsOn).toBe(true); if (n > 0) expect(Date.parse(c.launchedAt)).toBeGreaterThanOrEqual(Date.parse(campaigns[n - 1]!.endedAt)); });
    expect(planHistory(input)).toEqual({ campaigns, taste });
  });
  it("is valid data for the app's own tables", () => {
    for (const c of campaigns) for (const g of c.groups) {
      expect(g.ads.length).toBeGreaterThanOrEqual(3);
      for (const a of g.ads) { AdTraits.parse(a.traits); AdCopy.parse(a.copy); expect(Object.keys(a.copy.platforms).sort()).toEqual([...c.platforms].sort()); expect(a.copy.platforms.meta!.headline.length).toBeLessThanOrEqual(60); }
      for (const k of g.concepts) ConceptDraft.omit({ factIds: true }).parse({ ...k, frameworkKey: k.frameworkKey ?? "none", explores: false, slots: {} });
      expect(g.ads.filter((a) => a.judgeRank === 1).length).toBeGreaterThanOrEqual(1);
      expect(new Set(g.ads.map((a) => a.traits.hookType)).size).toBeGreaterThanOrEqual(2);
    }
    expect(campaigns.some((c) => c.groups.some((g) => Object.values(g.budgets).some((b) => b.length > 1)))).toBe(true);
    expect(campaigns.some((c) => c.groups.some((g) => g.ads.some((a) => a.pausedAt)))).toBe(true);
  });
  it("uses only words the brand or its buyers already use", () => {
    const b = input.personas[0]!.brief;
    // A rating is the one thing said in other words: "Rated 4.8 by 312 customers"
    const source = [...[input.brand, ...input.products, ...input.facts, b].flatMap((o) => Object.values(o)).flat().filter((v) => typeof v === "string"), "Rated 4.8 out of 5 from 312 reviews"];
    const known = (line: string): boolean => source.some((s) => s.includes(line) || line.includes(s));
    for (const a of campaigns.flatMap((c) => c.groups.flatMap((g) => g.ads))) for (const line of a.copy.platforms.meta!.body.split(/(?<=\.)\n|\n| (?=Free|2 year|Rated|Leather|Boots|Sealed|Soles|Comes|Waterproof|Mara|Ivo)/)) expect(known(line.replace(/[“”]/g, "").replace(/^(?:Mara|Ivo): /, "").replace(/\.$/, "")), line).toBe(true);
  });
  it("still works for a brand with almost nothing known", () => {
    const bare = planHistory({ ...input, products: [], facts: [], personas: [{ ...persona("Everyone"), brief: { situation: "", jobToBeDone: "", pains: [], desiredResult: "", objections: [], phrases: [] } }], platforms: ["x"], goals: [], days: 60 });
    expect(bare.campaigns[0]!.groups[0]!.ads.length).toBeGreaterThanOrEqual(1);
    expect(bare.campaigns[0]!.goal).toBe("traffic");
  });
  it("leaves patterns in the results that can be learned", () => {
    const lifts: number[] = [];
    for (let seed = 0; seed < 30; seed++) {
      const plan = planHistory({ ...input, seed, dailyBudget: 600 }), ids = (i: { platform: string; level: string; key: string }): string => `${i.platform}-${i.level}-${i.key}`;
      const s = simulate(plan.campaigns.flatMap((c) => historyToSim(c, ids)), options({ seed, now: input.now })), liked = new Set(plan.taste.filter((t) => t.trait === "hookType" && t.effect > 0.5).map((t) => t.value));
      const win: number[] = [], rest: number[] = [];
      for (const c of plan.campaigns) for (const g of c.groups) for (const p of c.platforms) {
        const rows = s.performance(ask({ level: "ad", goal: c.goal, externalIds: g.ads.map((a) => ids({ platform: p, level: "ad", key: a.key })), since: c.startsOn, until: c.endsOn, granularity: "total" }));
        const average = sum(rows, "linkClicks") / sum(rows, "impressions");
        for (const a of g.ads) { const r = rows.find((x) => x.externalId === ids({ platform: p, level: "ad", key: a.key })); if (r) (liked.has(a.traits.hookType) ? win : rest).push(r.linkClicks / r.impressions / average); }
      }
      if (win.length > 0) lifts.push(mean(win) / mean(rest));
    }
    expect(lifts.length).toBeGreaterThan(20);
    expect(lifts.filter((l) => l > 1).length / lifts.length).toBeGreaterThan(0.85);
    expect(mean(lifts)).toBeGreaterThan(1.1);
  });
  it("fills a dashboard with 60 to 90 days of spend close to plan", () => {
    const ids = (i: { platform: string; level: string; key: string }): string => `${i.platform}-${i.level}-${i.key}`;
    const s = simulate(campaigns.flatMap((c) => historyToSim(c, ids)), options({ now: input.now }));
    for (const c of campaigns) {
      const rows = s.performance(ask({ level: "campaign", goal: c.goal, since: c.startsOn, until: date(Date.parse(input.now as string)) })).filter((r) => r.externalId.endsWith(c.key));
      expect(sum(rows, "spend") / c.totalBudget).toBeGreaterThan(0.85);
      expect(sum(rows, "spend") / c.totalBudget).toBeLessThan(1.1);
      expect(sum(rows, "results")).toBeGreaterThan(10);
    }
  });
});
