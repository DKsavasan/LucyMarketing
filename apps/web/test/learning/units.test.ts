import { describe, expect, it } from "vitest";
import { claim } from "@/components/learning/words.ts";
import { evidenceWords, savedEvidence, type SavedEvidence } from "@/server/learning/evidence.ts";
import { checkLesson, compare, holds, honest, lessonsFromNumbers, plainLesson, platformLessons, wordingOf, type Draft, type Evidence } from "@/server/learning/lesson-check.ts";
import { panelRecord, weightFrom } from "@/server/learning/judge.ts";
import { withoutSwitchedOff } from "@/server/learning/recall.ts";
import { habitsIn } from "@/server/learning/voice.ts";
import { weekOf } from "@/server/learning/digest.ts";
import { triedGroups } from "@/server/learning/loaders.ts";

const rules = { minAds: 2, margin: 0.1, agreeShare: 0.6, clearAds: 4, minResults: 10, clearResults: 30, sure: 1.28 };
const row = (adId: string, hookType: string, index: number, over: Partial<Evidence> = {}): Evidence => {
  const r = { adId, name: adId, hook: adId, groupId: "g", group: "Parents", platform: "meta", platformName: "Meta", traits: { hookType: hookType as "question", format: "image" }, index, cost: 10 / index, spend: 100, enough: true, final: true, ...over };
  return { ...r, results: over.results ?? (r.cost ? r.spend / r.cost : 0) };
};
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
    expect(c.effect).toBeCloseTo(1); expect(plainLesson(c, new Map(), "Meta").text).toBe("Results cost 50% less on Meta than on the other platforms.");
  });
  it("rewrites a sentence that holds a number nobody gave", () => {
    const r = checkLesson(draft(), good, rules); if (!r.ok) throw new Error("should hold");
    expect(wordingOf(draft({ text: "Questions did 400% better on 9 ads." }), r.comparison, "", new Map()).text).toBe("Ads that open with a question did 80% better than the rest. All 4 did better than the usual ad without it.");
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

describe("a small first campaign", () => {
  const ad = (adId: string, format: string, platform: string, spend: number, results: number, index: number): Evidence => ({ adId, name: adId, hook: adId, groupId: "g", group: "G", platform, platformName: { tiktok: "TikTok", snapchat: "Snapchat", meta: "Meta" }[platform]!, traits: { format: format as "image" }, index, cost: results ? spend / results : null, spend, results, enough: true, final: true });
  /** The video won at about £16 a sale, the pictures cost £44 and £75, and only on Snapchat did both kinds run: 3 sales against 1. */
  const rows = [ad("v", "video", "tiktok", 160, 11, 1.9), ad("v", "video", "snapchat", 53, 1, 0.55), ad("s1", "image", "snapchat", 44, 2, 0.95), ad("s2", "image", "snapchat", 36, 1, 0.8), ad("s1", "image", "meta", 130, 2, 0.6), ad("s2", "image", "meta", 115, 1, 0.5)];
  const about = (trait: string, value: string, adIds: string[], direction: Draft["direction"]) => checkLesson(draft({ trait, value, adIds, direction }), rows, rules);
  it("teaches nothing about pictures from three sales against one", () => {
    expect(lessonsFromNumbers(rows, rules, new Map())).toEqual([]);
    expect(about("format", "image", ["s1", "s2"], "does_better")).toEqual({ ok: false, reason: "too_few_results" });
  });
  it("never keeps a lesson that all the money together contradicts, however many results there are", () => {
    const many = rows.map((r) => ({ ...r, spend: r.spend * 20, results: r.results * 20 }));
    expect(compare(many, { trait: "format", value: "image", platform: null, audience: null })!.effect).toBeGreaterThan(0.5);
    expect(checkLesson(draft({ trait: "format", value: "image", adIds: ["s1", "s2"] }), many, rules)).toEqual({ ok: false, reason: "against_the_total" });
    expect(lessonsFromNumbers(many, rules, new Map())).toEqual([]);
  });
  it("refuses a gap that a few results could show by luck", () => {
    const close = [ad("a", "image", "meta", 100, 8, 1.3), ad("b", "image", "meta", 100, 7, 1.2), ad("c", "video", "meta", 100, 5, 0.9), ad("d", "video", "meta", 100, 5, 0.9)];
    expect(checkLesson(draft({ trait: "format", value: "image", adIds: ["a", "b"] }), close, rules)).toEqual({ ok: false, reason: "could_be_luck" });
    expect(holds(compare(close, { trait: "format", value: "image", platform: null, audience: null }), 0.4, rules)).toBe(false);
  });
  it("says where sales were cheapest and dearest, and that it may also be the kind of ad", () => {
    const [best, worst] = platformLessons(rows, rules, new Map());
    expect(best!.draft).toMatchObject({ platform: "tiktok", direction: "does_better", text: "Results cost 73% less on TikTok than on the other platforms. Only video ads ran there, so it may also be the kind of ad.", nextTime: "Give TikTok more of the budget." });
    expect(worst!.draft).toMatchObject({ platform: "meta", direction: "does_worse", text: "Results cost 4.2 times as much on Meta as on the other platforms. Only still picture ads ran there, so it may also be the kind of ad." });
    expect(best!.checked.confidence).toBe("early");
    // The analyst's own sentence cannot leave that out
    expect(wordingOf({ text: "TikTok sold for less than the others.", nextTime: "Put more on TikTok." }, best!.checked.comparison, "", new Map(), "TikTok").text).toContain("it may also be the kind of ad");
  });
  it("says what a platform cost also when one strong ad carried it, as the plan does", () => {
    const carried = [ad("a", "image", "snapchat", 170, 19, 2), ad("b", "image", "snapchat", 60, 1, 0.5), ad("c", "image", "snapchat", 60, 1, 0.5), ad("d", "image", "meta", 600, 20, 1), ad("e", "image", "meta", 600, 18, 1)];
    expect(compare(carried, { trait: null, value: null, platform: "snapchat", audience: null })!.agree).toBeLessThan(rules.agreeShare);
    expect(platformLessons(carried, rules, new Map())[0]!.draft.text).toBe("Results cost 56% less on Snapchat than on the other platforms.");
  });
  it("counts money that brought nothing against a platform", () => {
    const none = compare([ad("v", "video", "tiktok", 160, 12, 1), ad("s", "image", "meta", 150, 0, 0.3), ad("t", "image", "snapchat", 100, 2, 0.5)], { trait: null, value: null, platform: "tiktok", audience: null })!;
    expect(none.without).toMatchObject({ spend: 250, results: 2, cost: 125 });
  });
});

describe("the proof behind a lesson", () => {
  const side = (ads: number, spend: number, results: number) => ({ ads, index: 1, wins: 0, spend, results, cost: results ? spend / results : null });
  const saved = (o: Partial<SavedEvidence> = {}): SavedEvidence => ({ ads: [], with: side(2, 80, 3), without: side(1, 53.49, 1), agree: 1, currency: "GBP", final: true, goal: "sales", result: "sale", results: "sales", ...o }), trait = { trait: "format", platform: null, audience: null };
  it("says what each side was given and what it brought, which is always possible", () => {
    expect(evidenceWords(saved(), trait)).toEqual({ cost: "A sale cost £26.67 with it and £53.49 without.", facts: "With it, £80 brought 3 sales, £26.67 each. Without it, £53.49 brought 1 sale." });
    expect(evidenceWords(saved({ without: side(1, 53, 0) }), trait)).toEqual({ cost: "", facts: "With it, £80 brought 3 sales, £26.67 each. Without it, £53 brought no sales." });
    expect(evidenceWords(saved({ goal: "awareness", result: "person reached", with: { ...side(2, 80, 16000), cost: 5 }, without: { ...side(2, 80, 8000), cost: 10 } }), trait).facts).toBe("With it, £80 reached 16,000 people, £5 for every 1,000. Without it, £80 reached 8,000 people, £10 for every 1,000.");
    expect(evidenceWords(saved({ counted: false }), trait).facts).toBe("The platforms did not report any sales, so this goes by how often people clicked.");
  });
  it("names the platform or the audience when the lesson is about one", () => {
    expect(evidenceWords(saved(), { trait: null, platform: "tiktok", audience: null }, "TikTok").cost).toBe("A sale cost £26.67 on TikTok and £53.49 on the other platforms.");
    expect(evidenceWords(saved(), { trait: null, platform: null, audience: "Parents" }).facts).toBe("For Parents, £80 brought 3 sales, £26.67 each. For everyone else, £53.49 brought 1 sale.");
  });
  it("keeps ads from both sides, each with all its platforms, and only where both kinds ran", () => {
    const platforms = ["meta", "tiktok", "snapchat", "reddit", "x"], at = (id: string, hook: string, index: number) => platforms.map((p) => row(id, hook, index, { platform: p, spend: 100 }));
    const rows = [...Array.from({ length: 7 }, (_, n) => at(`q${n}`, "question", 1.6 + n / 10)).flat(), ...Array.from({ length: 3 }, (_, n) => at(`s${n}`, "statement", 0.6)).flat(), row("q0", "question", 5, { platform: "pinterest" as "meta" })];
    const c = compare(rows, { trait: "hookType", value: "question", platform: null, audience: null })!, e = { rows, facts: { campaign: { id: "c", goal: "sales" }, currency: "GBP" }, words: { singular: "sale", plural: "sales" } } as unknown as Parameters<typeof savedEvidence>[0];
    const ads = (max: number, which: "with" | "without") => { const own = savedEvidence(e, c, max).ads.filter((a) => a.side === which); return new Map([...new Set(own.map((a) => a.adId))].map((id) => [id, own.filter((a) => a.adId === id)])); };
    expect([ads(60, "with").size, ads(60, "without").size]).toEqual([7, 3]); expect([ads(24, "with").size, ads(24, "without").size]).toEqual([2, 2]);
    for (const max of [24, 60]) for (const list of [...ads(max, "with").values(), ...ads(max, "without").values()]) expect(list.map((a) => a.platform).sort()).toEqual([...platforms].sort());
    // Every ad the sentence calls better also stands above the line
    const kept = savedEvidence(e, c, 60); expect(kept.ads.filter((a) => a.side === "with").every((a) => a.index > kept.without.index)).toBe(true);
  });
  it("works for lessons saved before this, from the ads kept with them", () => {
    const ad = (spend: number, results: number, which: "with" | "without") => ({ adId: "a", campaignId: "c", name: "", hook: "", platform: "meta", index: 1, cost: null, spend, results, side: which }), old = { ads: 1, index: 1, wins: 0 };
    expect(evidenceWords(saved({ ads: [ad(40, 2, "with"), ad(40, 2, "with"), ad(60, 1, "without")], with: { ...old, cost: 20 }, without: { ...old, cost: 60 }, results: undefined }), trait).facts).toBe("With it, £80 brought 4 sales, £20 each. Without it, £60 brought 1 sale.");
  });
  it("shows the claim without its count, for old and new lessons", () => {
    expect(claim("Ads that open with a question did 80% better than the rest. All 4 did better than the usual ad without it.")).toBe("Ads that open with a question did 80% better than the rest.");
    expect(claim("Ads that open with a question did 80% better than the rest, and 4 of 4 beat this brand's average.")).toBe("Ads that open with a question did 80% better than the rest.");
    expect(claim("Results cost 73% less on TikTok than on the other platforms. Only video ads ran there, so it may also be the kind of ad.")).toContain("Only video ads ran there");
  });
});

describe("the audience test's record", () => {
  it("moves its weight slowly", () => { expect(weightFrom([], 10)).toBe(0.5); expect(weightFrom([{ comparisons: 2, matches: 2 }], 10)).toBeCloseTo(7 / 12, 3); expect(weightFrom([{ comparisons: 90, matches: 81 }], 10)).toBeCloseTo(0.86, 3); });
  const g = (comparisons: number, matches: number) => [{ campaign_id: "c", platform: "meta", round: 2, comparisons, matches, created_at: "2026-01-01" }];
  it("says so when it is no better than a coin flip", () => {
    expect(panelRecord(g(10, 6), new Map(), false).verdict).toBe("Too early to say if the test audience is right"); expect(panelRecord(g(100, 75), new Map(), false).verdict).toBe("It picks the better ad most of the time");
    expect(panelRecord(g(100, 30), new Map(), false).verdict).toBe("It has been wrong more often than right"); expect(panelRecord([], new Map(), false).rate).toBeNull(); expect(panelRecord(g(100, 75), new Map(), false).detail).toContain("75 of 100 times (75%)");
  });
  it("never calls simulated results real", () => {
    for (const rows of [g(100, 75), []]) { expect(panelRecord(rows, new Map(), true).detail).toMatch(/did better in the simulated results/); expect(panelRecord(rows, new Map(), true).detail).not.toMatch(/real/); expect(panelRecord(rows, new Map(), false).detail).toContain("did better for real"); }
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
