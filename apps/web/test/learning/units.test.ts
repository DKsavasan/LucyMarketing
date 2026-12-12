import { describe, expect, it } from "vitest";
import { checkLesson, compare, honest, lessonsFromNumbers, plainLesson, wordingOf, type Draft, type Evidence } from "@/server/learning/lesson-check.ts";
import { panelRecord, weightFrom } from "@/server/learning/judge.ts";
import { withoutSwitchedOff } from "@/server/learning/recall.ts";
import { habitsIn } from "@/server/learning/voice.ts";
import { weekOf } from "@/server/learning/digest.ts";
import { triedGroups } from "@/server/learning/loaders.ts";

const rules = { minAds: 2, margin: 0.1, agreeShare: 0.6, clearAds: 4 };
const row = (adId: string, hookType: string, index: number, over: Partial<Evidence> = {}): Evidence => ({ adId, name: adId, hook: adId, groupId: "g", group: "Parents", platform: "meta", platformName: "Meta", traits: { hookType: hookType as "question", format: "image" }, index, cost: 10 / index, spend: 100, results: 10, enough: true, final: true, ...over });
const good = [row("a", "question", 1.4), row("b", "question", 1.3), row("c", "question", 1.2), row("d", "question", 1.5), row("e", "statement", 0.8), row("f", "statement", 0.7)];
const draft = (over: Partial<Draft> = {}): Draft => ({ adIds: ["a", "b", "c", "d"], trait: "hookType", value: "question", platform: null, audience: null, direction: "does_better", confidence: "clear", text: "Ads that open with a question did better.", nextTime: "Open with a question.", ...over });

describe("a lesson is checked against the numbers", () => {
  it("keeps one that holds", () => { const r = checkLesson(draft(), good, rules); expect(r).toMatchObject({ ok: true, confidence: "clear" }); if (r.ok) expect(r.comparison.effect).toBeCloseTo(1.35 / 0.75 - 1); });
  it.each<[string, Partial<Draft>, string]>([
    ["the wrong way round", { direction: "does_worse" }, "wrong_direction"], ["about ads that do not exist", { adIds: ["a", "zz"] }, "unknown_ads"], ["about a made-up trait", { trait: "luck", value: "good" }, "unknown_subject"],
    ["about a value no ad has", { value: "story" }, "nothing_to_compare"], ["resting on one ad", { adIds: ["a"] }, "not_enough_ads"], ["about nothing", { trait: null, value: null }, "unknown_subject"],
  ])("refuses one %s", (_, over, reason) => expect(checkLesson(draft(over), good, rules)).toEqual({ ok: false, reason }));
  it("ignores ads that spent too little, however good they look", () => {
    const thin = good.map((r) => (["a", "b", "c"].includes(r.adId) ? { ...r, enough: false } : r));
    expect(checkLesson(draft(), thin, rules)).toEqual({ ok: false, reason: "not_enough_ads" });
  });
  it("refuses a small difference and one the ads do not agree on", () => {
    expect(checkLesson(draft({ adIds: ["a", "b"] }), [row("a", "question", 1.03), row("b", "question", 1.02), row("e", "statement", 1)], rules)).toEqual({ ok: false, reason: "no_difference" });
    expect(checkLesson(draft({ adIds: ["a", "b", "c"] }), [row("a", "question", 3), row("b", "question", 0.7), row("c", "question", 0.8), row("e", "statement", 1)], rules)).toEqual({ ok: false, reason: "ads_disagree" });
  });
  it("cannot tell a trait from a platform when they never overlap", () => {
    expect(compare([row("a", "question", 1.4, { platform: "tiktok" }), row("b", "question", 1.3, { platform: "tiktok" }), row("e", "statement", 0.8)], { trait: "hookType", value: "question", platform: null, audience: null })).toBeNull();
  });
  it("compares platforms by what a result cost", () => {
    const both = ["a", "b"].flatMap((id) => [row(id, "question", 1, { cost: 5 }), row(id, "question", 1, { platform: "x", platformName: "X", cost: 10 })]);
    const c = compare(both, { trait: null, value: null, platform: "meta", audience: null })!;
    expect(c.effect).toBeCloseTo(1); expect(plainLesson(c, new Map(), "Meta").text).toBe("Results cost 50% less on Meta than on the other platforms, across 2 ads.");
  });
  it("rewrites a sentence that holds a number nobody gave", () => {
    const r = checkLesson(draft(), good, rules); if (!r.ok) throw new Error("should hold");
    expect(wordingOf(draft({ text: "Questions did 400% better on 9 ads." }), r.comparison, "", new Map()).text).toBe("Ads that open with a question did 80% better than the rest, and 4 of 4 beat this brand's average.");
    expect(wordingOf(draft(), r.comparison, "", new Map()).text).toBe("Ads that open with a question did better.");
  });
  it("does not take digits inside an id for numbers", () => {
    const id = "99c0a111-1111-4111-8111-111111111111";
    expect(honest("Statements cost 99 pounds each.", `- [${id}] spent 10`)).toBe(false); expect(honest(`Ad ${id} did better.`, id)).toBe(false); expect(honest("Statements cost 10 pounds each.", `- [${id}] spent 10`)).toBe(true);
  });
  it("finds the same lesson from the numbers alone, once", () => {
    const found = lessonsFromNumbers(good, rules, new Map());
    expect(found.map((f) => [f.draft.trait, f.draft.value, f.draft.direction])).toEqual([["hookType", "question", "does_better"], ["hookType", "statement", "does_worse"]]);
  });
});

describe("the audience test's record", () => {
  it("moves its weight slowly", () => { expect(weightFrom([], 10)).toBe(0.5); expect(weightFrom([{ comparisons: 2, matches: 2 }], 10)).toBeCloseTo(7 / 12, 3); expect(weightFrom([{ comparisons: 90, matches: 81 }], 10)).toBeCloseTo(0.86, 3); });
  const g = (comparisons: number, matches: number) => [{ campaign_id: "c", platform: "meta", round: 2, comparisons, matches, created_at: "2026-01-01" }];
  it("says so when it is no better than a coin flip", () => {
    expect(panelRecord(g(10, 6), new Map()).verdict).toBe("Too early to tell from a coin flip"); expect(panelRecord(g(100, 75), new Map()).verdict).toBe("It picks the better ad most of the time");
    expect(panelRecord(g(100, 30), new Map()).verdict).toBe("It has been wrong more often than right"); expect(panelRecord([], new Map()).rate).toBeNull(); expect(panelRecord(g(100, 75), new Map()).detail).toContain("75 of 100 times (75%)");
  });
});

it("takes switched-off lessons out of what the graph says", () => {
  const trait = (value: string) => ({ trait: "hookType", value, ads: 3, wins: 2, index: 1.2, platforms: [] });
  const recall = { branch: "demo" as const, adsSeen: 6, winning: [trait("question"), trait("offer")], losing: [], untried: [], insights: [{ id: "l1", text: "x", evidence: [], createdAt: "" }], objections: [], phrases: [], topAds: [] };
  const r = withoutSwitchedOff(recall, [{ id: "l1", trait: "hookType", value: "question", enabled: false }]);
  expect(r.winning.map((w) => w.value)).toEqual(["offer"]); expect(r.insights).toEqual([]);
});

describe("habits in the owner's edits", () => {
  const e = (adId: string, before: string, after: string) => ({ adId, before, after });
  it("learns a word that keeps being taken out", () => expect(habitsIn([e("1", "Amazing bags for work", "Bags for work"), e("2", "An amazing price today", "A good price today"), e("3", "Amazing colours this week", "New colours this week")], 3).map((h) => h.rule)).toEqual(['Avoid the word "amazing". The owner keeps taking it out.']));
  it("needs enough ads, not enough edits", () => expect(habitsIn([e("1", "Amazing bags", "Bags"), e("1", "Amazing price", "Price"), e("1", "Amazing offer", "Offer")], 3)).toEqual([]));
  it("forgets a habit the owner breaks", () => expect(habitsIn([e("1", "Now open!", "Now open"), e("2", "Come in!", "Come in"), e("3", "See you!", "See you"), e("4", "Hello", "Hello!")], 3)).toEqual([]));
});

it("files a week under its Monday", () => expect(weekOf(new Date("2026-12-14T09:00:00Z"), "Europe/London")).toEqual({ since: "2026-12-07", until: "2026-12-13", weekStart: "2026-12-07" }));

it("lists what was never tried next to what was", () => {
  const groups = triedGroups([{ id: "a", traits: { hookType: "question", format: "image" } }], [{ ad_id: "a", platform: "meta", day: 7, quality_index: 1.3, enough_spend: true, source: "demo" }, { ad_id: "a", platform: "meta", day: 3, quality_index: 0.5, enough_spend: true, source: "demo" }], [{ key: "meta", label: "Meta" }, { key: "x", label: "X" }], []);
  expect(groups.find((g) => g.key === "hookType")!.tried).toEqual([{ key: "question", label: "Ads that open with a question", ads: 1, judged: 1, wins: 1, index: 1.3 }]);
  expect(groups.find((g) => g.key === "platform")!.never).toEqual([{ key: "x", label: "X" }]);
});
