import { describe, expect, it } from "vitest";
import { budgetGuide, computePlan } from "@/server/plan/compute.ts";
import { nothingChosen, type PlanDraft } from "@/server/plan/types.ts";
import { draft, inputs, pick, platform } from "./fixtures.ts";

const at = (perDay: number, o: Parameters<typeof draft>[0] = {}, i = inputs()) => computePlan(draft({ totalBudget: perDay * 30, ...o }), i);
const said = (p: ReturnType<typeof at>) => p.plan.warnings.find((w) => w.code === "small_budget")?.message;

describe("plans for 5 to 20 a day", () => {
  it.each([5, 10, 20])("makes a plan that can run on $%d a day, and says why it leaves platforms out", (perDay) => {
    const p = at(perDay);
    expect(p.plan.platforms.length).toBeGreaterThan(0);
    expect(p.plan.platforms.length).toBeLessThan(5);
    expect(p.split.length).toBeGreaterThan(0);
    // Every platform in it gets what it needs to run at all
    for (const b of p.byPlatform) expect(b.dailyBudget).toBeGreaterThanOrEqual({ meta: 1, tiktok: 20, snapchat: 5, reddit: 5, x: 5 }[b.platform]);
    expect(p.byPlatform.reduce((n, b) => n + b.total, 0)).toBeCloseTo(perDay * 30, 0);
    expect(said(p)).toMatch(new RegExp(`^\\$${perDay} a day is too little to split over all five platforms, so it all goes to Meta`));
    expect(budgetGuide(inputs(), "sales", perDay).maxGroups).toBe(1);
  });
  it("says nothing when the money is enough, when there is only one account, or when the person chose fewer", () => {
    expect(said(at(400))).toBeUndefined();
    expect(said(at(10, {}, inputs({ platforms: [platform("meta"), platform("tiktok", { connected: false })] })))).toBeUndefined();
    expect(said(at(400, { platforms: [pick("meta", true)] }))).toBeUndefined();
  });
  it("counts only the accounts there are", () => {
    expect(said(at(6, {}, inputs({ platforms: [platform("meta"), platform("tiktok"), platform("reddit", { connected: false })] })))).toMatch(/both platforms, so it all goes to Meta/);
  });
  it("moves the money when the picked platform needs more than there is, but never against the person", () => {
    const picked = at(3, { platforms: [pick("tiktok", false)] });
    expect(picked.plan.platforms.map((p) => p.platform)).toEqual(["meta"]);
    expect(picked.plan.warnings.some((w) => w.code === "below_minimum")).toBe(false);
    expect(at(3, { platforms: [pick("tiktok", true)] }).plan.platforms.map((p) => p.platform)).toEqual(["tiktok"]);
    const noMeta = inputs({ platforms: [platform("meta", { connected: false }), platform("snapchat")] });
    expect(at(5, { platforms: [pick("snapchat", false)] }, noMeta).plan.platforms.map((p) => p.platform)).toEqual(["snapchat"]);
  });
});

describe("a product that sells for less than a sale costs", () => {
  const cheap = (o: Partial<PlanDraft> = {}) => at(10, { promoted: { kind: "product", title: "Class", productId: "class", detail: null }, ...o }, inputs({ prices: { class: 12 } }));
  const dear = (p: ReturnType<typeof at>) => p.plan.warnings.find((w) => w.code === "above_price")?.message;
  it("never calls a sale good when it costs more than it brings in, and says so", () => {
    const p = cheap();
    expect(p.plan.successTarget.value).toBe(12);
    expect(dear(p)).toBe("This sells for $12, and winning one sale often costs about $27 in ads. That only pays if people come back and buy more.");
  });
  it("leaves other goals, dearer products and the person's own number alone", () => {
    expect(dear(cheap({ goal: "traffic" }))).toBeUndefined();
    expect(dear(at(10, { promoted: { kind: "product", title: "Course", productId: "course", detail: null } }, inputs({ prices: { course: 90 } })))).toBeUndefined();
    const own = cheap({ chosen: { ...nothingChosen(), targetCost: 25 } });
    expect([own.plan.successTarget.value, dear(own)]).toEqual([25, undefined]);
  });
});
