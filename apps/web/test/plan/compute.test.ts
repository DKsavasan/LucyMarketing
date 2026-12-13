import { describe, expect, it } from "vitest";
import { CampaignPlan } from "@marketone/core";
import { applyLimits } from "../../src/server/plan/categories.ts";
import { PlanChange, previewPlan } from "../../src/server/plan/change.ts";
import { budgetGuide, computePlan, daysFor, nowhereToRun, suggestTotal, toDraft } from "../../src/server/plan/compute.ts";
import { stateOf, type SavedPlan } from "../../src/server/plan/save.ts";
import type { PlanState } from "../../src/server/plan/types.ts";
import { draft, group, inputs, pick, platform } from "./fixtures.ts";

describe("a plan that is already running", () => {
  it("keeps adding up after its budgets were changed", () => {
    const made = computePlan(draft(), inputs());
    const saved: SavedPlan = { campaign: { advanced: {} } as SavedPlan["campaign"], plan: made.plan, groupIds: made.groupIds, split: made.split.map((a) => ({ ...a, dailyBudget: a.dailyBudget * 2, total: a.total * 2 })) };
    const shown = stateOf(saved);
    expect(shown.byPlatform.map((b) => b.platform)).toEqual(made.byPlatform.map((b) => b.platform));
    expect(Math.abs(shown.byPlatform.reduce((t, b) => t + b.total, 0) - made.plan.totalBudget)).toBeLessThan(1);
    expect(shown.byPlatform.reduce((t, b) => t + b.share, 0)).toBeCloseTo(1);
  });
});

const codes = (s: PlanState) => s.plan.warnings.map((w) => w.code);
const spend = (s: PlanState) => Math.round(s.split.reduce((t, a) => t + a.total, 0) * 100) / 100;
/** True of every plan, whatever went in. */
function sound(s: PlanState) {
  expect(CampaignPlan.safeParse(s.plan).error).toBeUndefined();
  expect(spend(s)).toBe(s.plan.totalBudget);
  expect(s.groupIds).toHaveLength(s.plan.groups.length);
  expect(s.plan.platforms.reduce((t, p) => t + p.dailyBudget, 0) * s.days).toBeLessThanOrEqual(s.plan.totalBudget + 0.001);
  expect(new Set([...s.plan.platforms.map((p) => p.platform), ...s.leftOut.map((l) => l.platform)]).size).toBe(s.plan.platforms.length + s.leftOut.length);
}

describe("computePlan", () => {
  it("splits the budget over the picked platforms and gives a range to expect", () => {
    const s = computePlan(draft({ platforms: [pick("meta"), pick("reddit")] }), inputs());
    sound(s);
    expect(s.plan.platforms.map((p) => p.platform)).toEqual(["meta", "reddit"]);
    expect(s.plan.platforms[0]!.dailyBudget).toBeGreaterThan(s.plan.platforms[1]!.dailyBudget);
    expect(s.plan.platforms[0]).toMatchObject({ objective: "SALES", reason: "Because meta", formats: ["image", "video"] });
    expect(s.plan.expect.resultsLow).toBeGreaterThan(0);
    expect(s.plan.expect.resultsHigh).toBeGreaterThan(s.plan.expect.resultsLow);
    expect(s.plan.expect.basis).toBe("benchmarks");
    expect(s.plan.expect.note).toContain("not your own results");
    expect(s.plan.successTarget.label).toMatch(/^sales under \$\d/);
    expect(s.leftOut.find((l) => l.platform === "tiktok")).toMatchObject({ code: "not_picked" });
  });

  it("says so when nobody knows where the ads should run, until there is a country", () => {
    const nowhere = group(1, { targeting: { ...group(1).targeting, countries: [] } }), s = computePlan(draft({ groups: [nowhere, group(2)] }), inputs());
    expect(s.plan.warnings.find((w) => w.code === "no_country")?.message).toBe("No country is set for Audience 1 yet, and nobody sees an ad without one. Where are the people you want to reach?");
    const alone = computePlan(draft({ groups: [nowhere] }), inputs());
    expect(alone.plan.warnings.find((w) => w.code === "no_country")?.message).toMatch(/^No country is set for these ads yet/);
    expect(codes(previewPlan(alone, { groups: [{ id: nowhere.id, targeting: { countries: ["GB"] } }] }, inputs()))).not.toContain("no_country");
  });

  it("uses the brand's own costs once there are enough results", () => {
    const s = computePlan(draft({ platforms: [pick("meta")] }), inputs({ history: { sales: { meta: { spend: 500, results: 100 } } } }));
    expect(s.plan.expect.basis).toBe("your_history");
    expect(s.plan.successTarget.value).toBe(5);
  });

  it("keeps one platform and says what to do when the budget is below every minimum", () => {
    const all = inputs({ platforms: ["tiktok", "snapchat", "reddit"].map((p) => platform(p as "tiktok")) });
    const s = computePlan(draft({ totalBudget: 60, platforms: [pick("tiktok"), pick("snapchat"), pick("reddit")] }), all);
    sound(s);
    expect(s.plan.platforms).toHaveLength(1);
    expect(codes(s)).toContain("below_minimum");
    expect(s.leftOut.filter((l) => l.code === "budget")).toHaveLength(2);
    expect(s.leftOut.every((l) => l.reason.length > 10)).toBe(true);
  });

  it("works with a single platform", () => {
    const s = computePlan(draft({ totalBudget: 100, startsOn: "2026-12-12", endsOn: "2026-12-18" }), inputs({ platforms: [platform("meta")] }));
    sound(s);
    expect(s.plan).toMatchObject({ size: "quick_boost", adsPerGroup: 3 });
    expect(s.leftOut).toEqual([]);
  });

  it("still makes a plan with nothing connected, and says so", () => {
    const s = computePlan(draft({ platforms: [pick("meta"), pick("reddit")] }), inputs({ platforms: (["meta", "reddit", "x"] as const).map((p) => platform(p, { connected: false })) }));
    sound(s);
    expect(s.plan.platforms.map((p) => p.platform)).toEqual(["meta", "reddit"]);
    expect(codes(s)).toContain("no_connections");
    expect(s.leftOut[0]).toMatchObject({ platform: "x", code: "not_connected" });
  });

  it("prefers connected platforms, but keeps one the user named", () => {
    const some = inputs({ platforms: [platform("meta"), platform("reddit", { connected: false })] });
    const model = computePlan(draft({ platforms: [pick("reddit"), pick("meta")] }), some);
    expect(model.plan.platforms.map((p) => p.platform)).toEqual(["meta"]);
    expect(model.leftOut[0]).toMatchObject({ platform: "reddit", code: "not_connected" });
    const named = computePlan(draft({ platforms: [pick("reddit", true), pick("meta")] }), some);
    expect(named.plan.platforms.map((p) => p.platform).sort()).toEqual(["meta", "reddit"]);
    expect(named.plan.warnings.find((w) => w.code === "not_connected")).toMatchObject({ platform: "reddit" });
  });

  it("leaves out a platform whose minimum would eat the budget, unless someone asked for it", () => {
    const i = inputs({ platforms: [platform("meta"), platform("tiktok")] }), small = { totalBudget: 750 };
    const picked = computePlan(draft({ ...small, platforms: [pick("meta"), pick("tiktok")] }), i);
    expect(picked.plan.platforms.map((p) => p.platform)).toEqual(["meta"]);
    expect(picked.leftOut[0]).toMatchObject({ code: "budget", reason: "TikTok needs at least $20 a day, which would take more than half of your $25 a day." });
    expect(previewPlan(picked, { totalBudget: 800 }, i).plan.platforms).toHaveLength(1);
    expect(previewPlan(picked, { totalBudget: 1500 }, i).plan.platforms).toHaveLength(2);
    const asked = previewPlan(picked, { platforms: ["meta", "tiktok"] }, i);
    expect(asked.plan.platforms).toHaveLength(2);
    expect(codes(asked)).toContain("minimum_takes_share");
    expect(computePlan(draft({ ...small, platforms: [pick("tiktok")] }), i).plan.platforms.map((p) => p.platform)).toEqual(["tiktok"]);
  });

  it("leaves out a platform that still needs a pixel", () => {
    const s = computePlan(draft(), inputs({ platforms: [platform("meta"), platform("tiktok", { pixel: false })] }));
    expect(s.leftOut).toEqual([expect.objectContaining({ platform: "tiktok", code: "needs_pixel" })]);
  });

  it("writes money in the campaign's own currency", () => {
    const rate = 150, yen = inputs({
      currency: "JPY", platforms: (["meta", "tiktok"] as const).map((p) => platform(p, { rate })), costs: { sales: { meta: { low: 1500, mid: 3000, high: 6000, published: null } } },
    });
    const s = computePlan(draft({ totalBudget: 250_000, platforms: [pick("meta"), pick("tiktok")] }), yen);
    sound(s);
    expect(s.plan.currency).toBe("JPY");
    expect(s.split.every((a) => Number.isInteger(a.dailyBudget))).toBe(true);
    expect(s.plan.successTarget.label).toMatch(/¥3,000/);
    expect(s.plan.platforms.find((p) => p.platform === "tiktok")!.dailyBudget).toBeGreaterThanOrEqual(3000 * 0.999);
    expect(s.plan.warnings.map((w) => w.message).join(" ")).not.toContain("$");
  });

  it("says why when no platform can run the ads at all", () => {
    const s = computePlan(draft({ chosen: { ...draft().chosen, formats: ["image"] } }), inputs({ platforms: [platform("tiktok")] }));
    expect(nowhereToRun(s)).toContain("TikTok only shows videos and carousels.");
    expect(nowhereToRun(computePlan(draft(), inputs()))).toBeNull();
  });

  it("says when a minimum could not be checked", () => {
    expect(codes(computePlan(draft(), inputs({ platforms: [platform("meta", { minimumUnchecked: true })] })))).toContain("minimum_unchecked");
  });

  it("keeps about a fifth for a test audience, and drops it for a new plan when the money is too little", () => {
    const groups = [group(1), group(2, { isTest: true })], meta = inputs({ platforms: [platform("meta"), platform("tiktok")] });
    const s = computePlan(draft({ groups, platforms: [pick("meta")] }), meta);
    sound(s);
    expect(s.plan.groups[1]!.budgetShare).toBeCloseTo(0.18, 2);
    const small = draft({ groups, platforms: [pick("tiktok")], totalBudget: 700 }), kept = computePlan(small, meta), fresh = computePlan(small, meta, { dropUnfunded: true });
    expect(kept.plan.groups.map((g) => g.budgetShare)).toEqual([1, 0]);
    expect(fresh.plan.groups).toHaveLength(1);
    expect(codes(fresh)).toContain("test_group_dropped");
  });

  it("judges awareness by the cost of reaching 1,000 people and counts people", () => {
    const s = computePlan(draft({ goal: "awareness", platforms: [pick("meta")], totalBudget: 800 }), inputs());
    expect(s.plan.successTarget).toMatchObject({ metric: "cpm_reach", value: 8, label: "1,000 people reached for under $8" });
    expect(s.plan.expect.resultsHigh).toBe(200_000);
    expect(codes(s)).not.toContain("slow_learning");
  });

  it("applies special categories without being asked", () => {
    const specialCategories = [{ key: "credit", label: "Credit and finance", description: "", limits: { meta: { allowed: true, age_min: 18, age_max: 65, genders: "all", narrow_interests: false }, tiktok: { allowed: false } } }];
    const s = computePlan(draft({ groups: [group(1, { targeting: { ...group(1).targeting, genders: ["female"] } })] }), inputs({ specialCategories, platforms: [platform("meta"), platform("tiktok")] }));
    expect(s.plan.groups[0]!.targeting).toMatchObject({ ageMin: 18, ageMax: 65, genders: ["all"], broad: true });
    expect(codes(s)).toContain("special_category");
    expect(s.leftOut[0]).toMatchObject({ platform: "tiktok", code: "not_allowed", reason: "TikTok does not run ads about credit and finance." });
    const drink = [{ key: "alcohol", label: "Alcohol", description: "", limits: { meta: { age_min: 18, age_min_by_country: { US: 21 } } } }];
    expect(applyLimits({ ...group(1).targeting, countries: ["US"], ageMin: 18 }, drink, ["meta"])).toMatchObject({ ageMin: 21, ageMax: 45, genders: ["all"] });
  });
});

describe("previewPlan", () => {
  const inp = inputs(), start = computePlan(draft({ groups: [group(1), group(2)], platforms: [pick("meta"), pick("tiktok"), pick("reddit")], totalBudget: 6000 }), inp);

  it("changes nothing when nothing changes", () => {
    expect(previewPlan(start, {}, inp)).toEqual(start);
    expect(computePlan(toDraft(start), inp)).toEqual(start);
  });

  it("drops the planner's reason for the platforms once the person picks them, and keeps the rest", () => {
    const note = (message: string) => ({ code: "assumption" as const, message });
    const said = ["It runs on Meta only, because a short run learns best in one place.", "One platform is enough for a week.", "Ads aim at people who buy for themselves."];
    const s = computePlan(draft({ platforms: [pick("meta")], totalBudget: 6000, notes: said.map(note) }), inp), kept = (x: PlanState) => x.plan.warnings.filter((w) => w.code === "assumption").map((w) => w.message);
    expect(kept(previewPlan(s, { totalBudget: 7000 }, inp))).toEqual(said);
    expect(kept(previewPlan(s, { platforms: ["meta", "reddit"] }, inp))).toEqual([said[2]]);
  });

  it("moves the other platforms in proportion when one slider moves, and goes back again", () => {
    const moved = previewPlan(start, { platformShares: { reddit: 0.5 } }, inp), share = (s: PlanState, p: string) => s.byPlatform.find((b) => b.platform === p)?.share ?? 0;
    sound(moved);
    expect(share(moved, "reddit")).toBeCloseTo(0.5, 2);
    expect(share(moved, "meta") / share(moved, "tiktok")).toBeCloseTo(share(start, "meta") / share(start, "tiktok"), 1);
    expect(previewPlan(moved, { platformShares: null }, inp).byPlatform).toEqual(start.byPlatform);
  });

  it("drops a platform when the budget falls and brings it back when it rises", () => {
    const small = previewPlan(start, { totalBudget: 700 }, inp);
    sound(small);
    expect(small.leftOut.find((l) => l.platform === "tiktok")).toMatchObject({ code: "budget" });
    const back = previewPlan(small, { totalBudget: 6000 }, inp);
    expect(back.plan.platforms.map((p) => p.platform).sort()).toEqual(start.plan.platforms.map((p) => p.platform).sort());
  });

  it("works the dates, formats and target into the numbers", () => {
    const shorter = previewPlan(start, { endsOn: "2026-12-18" }, inp);
    expect(shorter.days).toBe(7);
    expect(shorter.dailyTotal).toBeGreaterThan(start.dailyTotal * 4);
    const pictures = previewPlan(start, { formats: ["image"] }, inp);
    expect(pictures.plan.formats).toEqual(["image"]);
    expect(pictures.leftOut.find((l) => l.platform === "tiktok")).toMatchObject({ code: "wrong_format" });
    expect(previewPlan(start, { targetCost: 12 }, inp).plan.successTarget).toMatchObject({ value: 12, label: "sales under $12 each" });
  });

  it("takes a full list of platforms and swaps objectives with the goal", () => {
    const two = previewPlan(start, { platforms: ["meta", "snapchat"] }, inp);
    expect(two.plan.platforms.map((p) => p.platform).sort()).toEqual(["meta", "snapchat"]);
    const traffic = previewPlan(start, { goal: "traffic" }, inp);
    expect(traffic.plan.platforms.every((p) => p.objective === "TRAFFIC")).toBe(true);
    expect(traffic.plan.successTarget.label).toContain("site visits");
  });

  it("edits an audience by id and gives a group its own share", () => {
    const s = previewPlan(start, { groups: [{ id: start.groupIds[1]!, name: "Weekend brewers", targeting: { ageMin: 30 } }], groupShares: { [start.groupIds[0]!]: 0.8 }, platforms: ["meta"] }, inp);
    expect(s.plan.groups[1]).toMatchObject({ name: "Weekend brewers", targeting: { ageMin: 30, ageMax: 45 } });
    expect(s.plan.groups.map((g) => g.budgetShare)).toEqual([0.8, 0.2]);
  });

  it("refuses values that make no sense", () => {
    expect(PlanChange.safeParse({ totalBudget: 0 }).error?.issues[0]?.message).toBe("Set a budget above zero.");
    expect(PlanChange.safeParse({ startsOn: "2026-02-30" }).success).toBe(false);
    expect(PlanChange.safeParse({ landingUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(PlanChange.safeParse({ platforms: [] }).success).toBe(false);
  });
});

describe("what a budget supports", () => {
  it("gives a small budget one audience", () => {
    expect(budgetGuide(inputs(), "sales", 10)).toMatchObject({ maxGroups: 1 });
    expect(budgetGuide(inputs(), "sales", 600).maxGroups).toBe(3);
  });
  it("suggests the monthly amount, or enough to clear the minimums", () => {
    expect(suggestTotal(inputs({ monthlyBudget: { min: 400, max: 600 } }), "sales", 30)).toBe(500);
    expect(suggestTotal(inputs(), "sales", 30)).toBeGreaterThanOrEqual(21 * 30);
  });
  it("runs a small total for fewer days rather than too thin", () => {
    expect(daysFor(inputs({ platforms: [platform("tiktok")] }), "sales", 200)).toBe(10);
    expect(daysFor(inputs(), "sales", 3000)).toBe(30);
  });
});
