import { describe, expect, it } from "vitest";
import type { Platform } from "@marketone/core";
import { applyLessons } from "../../src/server/learning/apply.ts";
import { previewPlan } from "../../src/server/plan/change.ts";
import { computePlan } from "../../src/server/plan/compute.ts";
import type { PlanDraft, PlanInputs } from "../../src/server/plan/types.ts";
import { draft, inputs, pick, platform } from "./fixtures.ts";

type History = NonNullable<PlanInputs["history"]["sales"]>;
const WEIGHT: Partial<Record<Platform, number>> = { meta: 1.5, tiktok: 1, snapchat: 0.8, reddit: 0.8 };
const on = (p: Platform) => { const made = platform(p); return { ...made, goals: { ...made.goals, sales: { ...made.goals.sales!, weight: WEIGHT[p]! } } }; };
const PLATFORMS = ["meta", "tiktok", "snapchat"] as const;
/** One campaign in: a sale cost £14 on TikTok, £45 on Snapchat and £82 on Meta, 17 sales in all. */
const FIRST: History = { tiktok: { spend: 154, results: 11 }, snapchat: { spend: 134, results: 3 }, meta: { spend: 246, results: 3 } };
const known = (history: History = FIRST, o: Partial<PlanInputs> = {}) => inputs({ currency: "GBP", platforms: PLATFORMS.map(on), history: { sales: history }, historyFrom: "own", ...o });
const next = (perDay: number, o: Partial<PlanDraft> = {}) => draft({ platforms: PLATFORMS.map((p) => pick(p)), totalBudget: perDay * 10, startsOn: "2026-12-12", endsOn: "2026-12-21", ...o });
const plan = (d: PlanDraft, i: PlanInputs, sentence = "Sell more candles") => computePlan(applyLessons(d, { lessons: [], inputs: i, sentence, names: new Map() }), i, { dropUnfunded: true });
const share = (s: ReturnType<typeof plan>, p: Platform) => s.byPlatform.find((b) => b.platform === p)?.share ?? 0;
const largest = (s: ReturnType<typeof plan>) => [...s.byPlatform].sort((a, b) => b.share - a.share)[0]!.platform;

describe("a second campaign uses what the first one cost", () => {
  it("keeps the platform that did clearly best on £35 a day, though its minimum takes more than half", () => {
    const s = plan(next(35), known());
    expect(s.plan.platforms.map((p) => p.platform)).toContain("tiktok");
    expect(largest(s)).toBe("tiktok");
    expect(s.plan.learned[0]).toMatchObject({ change: "TikTok is in, with £20 of your £35 a day" });
    expect(s.plan.learned[0]!.evidence).toBe("So far a sale cost you £14 on TikTok, £44.67 on Snapchat and £82 on Meta, from 17 sales.");
  });
  it("gives the cheapest platform the most on £90 a day, and the dearest never the most", () => {
    const s = plan(next(90), known()), usual = plan(next(90), known({}));
    expect(largest(usual)).toBe("meta");
    expect(largest(s)).toBe("tiktok");
    expect(share(s, "meta")).toBeLessThan(share(usual, "meta"));
    expect(s.plan.learned[0]!.change).toMatch(/^More for TikTok \(\d+% instead of \d+%\), less for Meta \(\d+% instead of \d+%\)$/);
  });
  it("moves the money in proportion to how much there is to go on", () => {
    const at = (n: number) => plan(next(90), known({ tiktok: { spend: 14 * 11 * n, results: 11 * n }, snapchat: { spend: 134 * n, results: 3 * n }, meta: { spend: 246 * n, results: 3 * n } }));
    const shares = [0, 0.25, 0.5, 1, 4].map((n) => share(n ? at(n) : plan(next(90), known({})), "tiktok"));
    expect(shares).toEqual([...shares].sort((x, y) => x - y)); expect(shares[1]!).toBeGreaterThan(shares[0]! + 0.01);
    expect(at(0.25).plan.learned[0]!.evidence).toContain("That is not enough to be sure, so the change is small.");
  });
  it("never gives the dearest platform the most, also when only one other is left or its minimum would push it there", () => {
    const two = known({ tiktok: { spend: 154, results: 11 }, meta: { spend: 330, results: 9 } }, { platforms: (["meta", "tiktok"] as const).map(on) });
    expect(largest(plan(next(90, { platforms: [pick("meta"), pick("tiktok")] }), two))).toBe("tiktok");
    const three = ["reddit", "snapchat", "tiktok"] as const, dear = known({ reddit: { spend: 170, results: 9 }, snapchat: { spend: 160, results: 9 }, tiktok: { spend: 246, results: 2 } }, { platforms: three.map(on) }), s = plan(next(52, { platforms: three.map((p) => pick(p)) }), dear);
    expect(s.plan.platforms.map((p) => p.platform).sort()).toEqual(["reddit", "snapchat"]);
    expect(s.leftOut.find((l) => l.platform === "tiktok")!.reason).toBe("TikTok cost the most for each sale so far, and its minimum would give it the largest share of this budget.");
    // The screen works the saved plan out again and has to come to the same
    const again = previewPlan(s, {}, dear);
    expect([again.byPlatform, again.leftOut, again.plan.expect]).toEqual([s.byPlatform, s.leftOut, s.plan.expect]);
    expect(previewPlan(s, { platforms: ["reddit", "snapchat", "tiktok"] }, dear).plan.platforms).toHaveLength(3);
  });
  it("brings in the best platform when the planner left it out, and drops the dearest to make room", () => {
    const s = plan(next(22, { platforms: [pick("meta"), pick("snapchat")] }), known());
    expect(s.plan.platforms.map((p) => p.platform)).toContain("tiktok");
    expect(plan(next(18, { platforms: [pick("meta"), pick("snapchat")] }), known()).plan.platforms.map((p) => p.platform)).not.toContain("tiktok");
    // All of the money on one platform is a change too, and is called that
    expect(plan(next(22, { platforms: [pick("meta")] }), known()).plan.learned[0]).toEqual({ change: "All of the budget goes to TikTok instead of Meta", lesson: "Its minimum would usually rule it out on this budget, but it brought the cheapest sales last time.", evidence: "So far a sale cost you £14 on TikTok, £44.67 on Snapchat and £82 on Meta, from 17 sales." });
    expect(plan(next(90, { platforms: [pick("meta"), pick("snapchat")] }), known()).plan.learned[0]!.lesson).toBe("It brought the cheapest sales last time.");
  });
  it("leaves the platforms alone that the person named", () => {
    const s = plan(next(90, { platforms: [pick("meta", true), pick("snapchat", true)] }), known(), "Sell candles on Meta and Snapchat");
    expect(s.plan.platforms.map((p) => p.platform).sort()).toEqual(["meta", "snapchat"]);
    expect(previewPlan(s, { platformShares: { meta: 0.8 } }, known()).byPlatform.find((b) => b.platform === "meta")!.share).toBeCloseTo(0.8, 1);
  });
  it("drops numbers that are no longer true once the person changes the plan", () => {
    const s = plan(next(35), known()), [line] = previewPlan(s, { totalBudget: 900 }, known()).plan.learned;
    expect(line).toMatchObject({ change: "TikTok is in", lesson: "It brought the cheapest sales last time." }); expect(line!.evidence).toContain("£14 on TikTok");
    expect(previewPlan(plan(next(90), known()), { totalBudget: 1200 }, known()).plan.learned[0]!.change).toBe("More for TikTok, less for Meta");
    expect(previewPlan(s, { platformShares: { meta: 0.4 } }, known()).plan.learned).toEqual([]); expect(previewPlan(s, { platforms: ["meta"] }, known()).plan.learned).toEqual([]);
    expect(previewPlan(s, { name: "Spring" }, known()).plan.learned).toEqual(s.plan.learned);
  });
  it("stays the same when the saved plan is opened again", () => { const s = plan(next(35), known()); expect(previewPlan(s, {}, known())).toEqual(s); });
});

describe("what the plan says when past results change nothing", () => {
  const note = (history: History, o: Partial<PlanInputs> = {}, d = next(90)) => { const s = plan(d, known(history, o)); expect(s.plan.learned).toEqual([]); return s.plan.warnings.find((w) => w.code === "too_early")?.message; };
  it("names the reason", () => {
    expect(note({ tiktok: { spend: 60, results: 0 }, meta: { spend: 60, results: 0 } })).toBe("Your ads have spent £120 for this goal and brought no sales yet. That is too little to say which platform suits you, so the budget is split the usual way.");
    expect(note({ meta: { spend: 120, results: 6 } })).toBe("Your ads have only run on Meta for this goal, at £20 for a sale. There is no other platform to compare it with yet, so the budget is split the usual way.");
    expect(note({ meta: { spend: 20, results: 1 }, tiktok: { spend: 20, results: 1 }, snapchat: { spend: 20, results: 1 } })).toBe("There have only been 3 sales so far. That is too few to say which platform suits you, so the budget is split the usual way.");
    expect(note({ meta: { spend: 400, results: 20 }, tiktok: { spend: 400, results: 20 }, snapchat: { spend: 400, results: 20 } })).toContain("That is close enough to split the budget the usual way.");
    expect(note({}, { history: { traffic: { meta: { spend: 100, results: 90 } } } })).toBe("Your past campaigns had another goal, so they cannot say yet what a sale costs you. This plan starts from published averages.");
  });
  it("says nothing when nothing ever ran, and keeps the note when the plan is changed", () => {
    expect(note({}, { history: {}, historyFrom: null })).toBeUndefined();
    const i = known({ meta: { spend: 120, results: 6 } }), s = plan(next(90), i);
    expect(previewPlan(s, { totalBudget: 1200 }, i).plan.warnings.map((w) => w.code)).toContain("too_early");
    // Once they choose where the money goes, "split the usual way" is no longer true
    expect(previewPlan(s, { platformShares: { meta: 0.4 } }, i).plan.warnings.map((w) => w.code)).not.toContain("too_early");
  });
  /** 22 sales: cheaper on TikTok, but not by enough to be sure. */
  const UNSURE: History = { tiktok: { spend: 257, results: 10 }, meta: { spend: 488, results: 12 } };
  it("explains why a budget for one platform does not go to the one that looked cheaper", () => {
    const said = note(UNSURE, {}, next(30, { platforms: [pick("meta")] }));
    expect(said).toBe("So far a sale cost you £25.70 on TikTok and £40.67 on Meta, from 22 sales. TikTok looks cheaper, but 22 sales are too few to be sure, so this plan stays with Meta.");
    expect(note({ ...UNSURE, tiktok: { spend: 450, results: 10 } }, {}, next(30, { platforms: [pick("meta")] }))).toContain("The whole budget goes to Meta, which was also the cheapest so far. A sale cost you £40.67 on Meta and £45 on TikTok");
  });
  it("says it again for the new split when the budget changes", () => {
    const i = known(UNSURE), s = plan(next(30, { platforms: [pick("meta")] }), i), both = previewPlan({ ...s, leftOut: s.leftOut.map((l) => (l.platform === "tiktok" ? { ...l, waiting: true } : l)) }, { totalBudget: 900 }, i);
    expect(both.byPlatform.map((b) => b.platform).sort()).toEqual(["meta", "tiktok"]);
    expect(JSON.stringify([both.plan.learned, both.plan.warnings])).not.toContain("stays with Meta");
    expect(both.plan.learned.length + both.plan.warnings.filter((w) => w.code === "too_early").length).toBe(1);
  });
  it("does not forget a platform whose lesson was switched off", () => {
    expect(note({ meta: { spend: 120, results: 6 } }, { setAside: ["tiktok"] })).toBe("You switched off what Lucy learned about TikTok, so those results do not count here and the budget is split the usual way.");
    expect(note({}, { history: {}, setAside: ["tiktok"] })).toContain("You switched off what Lucy learned about TikTok");
  });
});

describe("example campaigns", () => {
  const examples = known({ tiktok: { spend: 1540, results: 110 }, snapchat: { spend: 1340, results: 30 }, meta: { spend: 2460, results: 30 } }, { historyFrom: "examples" });
  it("are never called the brand's own results", () => {
    const s = plan(next(90), examples);
    // They may move the split, which then says so, but a made-up price never sets the forecast
    expect(s.plan.expect.note).toMatch(/^Based on published averages/); expect(s.plan.expect.basis).toBe("benchmarks");
    expect(s.plan.learned[0]).toMatchObject({ lesson: "The budget follows what a sale cost in the example campaigns you added." });
    expect(JSON.stringify(s.plan)).not.toMatch(/your own past|cost you/i);
    expect(plan(next(90), known()).plan.expect.note).toContain("your own past campaigns");
  });
});
