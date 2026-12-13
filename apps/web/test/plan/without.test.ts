import { describe, expect, it } from "vitest";
import { computePlan } from "@/server/plan/compute.ts";
import { planWithout } from "@/server/plan/without.ts";
import { draft, inputs, pick } from "./fixtures.ts";

describe("a plan that loses a platform after it was sent", () => {
  const world = inputs(), { plan, days } = computePlan(draft({ platforms: [pick("meta"), pick("snapchat"), pick("tiktok")], totalBudget: 3000 }), world);
  const daily = (p: typeof plan) => p.platforms.reduce((n, x) => n + x.dailyBudget, 0);

  it("keeps the proportions of the others and expects less", () => {
    const of = (p: typeof plan, name: string) => p.platforms.find((x) => x.platform === name)!.dailyBudget;
    const after = planWithout(plan, ["meta"], 1200, world);
    expect(after.platforms.map((p) => p.platform).sort()).toEqual(["snapchat", "tiktok"]);
    expect(daily(after) * days).toBeCloseTo(1200);
    expect(of(after, "snapchat") / of(after, "tiktok")).toBeCloseTo(of(plan, "snapchat") / of(plan, "tiktok"));
    expect(after.totalBudget).toBe(1200);
    expect(after.expect.resultsHigh).toBeLessThan(plan.expect.resultsHigh);
    expect(after.successTarget).toEqual(plan.successTarget);
  });
  it("drops what it said about the old split", () => {
    const line = { lesson: "The budget follows what a sale cost you before.", evidence: "So far", change: "More for Snapchat (39% instead of 35%), less for Meta (61% instead of 65%)" }, other = { lesson: "Prices help", evidence: "19% cheaper", change: "More ads with a price" };
    expect(planWithout({ ...plan, learned: [line, other] }, ["meta"], 1200, world).learned).toEqual([other]);
  });
  it("shares the same money between the others when only the platform goes", () => {
    expect(daily(planWithout(plan, ["meta"], 3000, world)) * days).toBeCloseTo(3000);
  });
  it("stays as it was when nothing would be left, or nothing goes", () => {
    expect(planWithout(plan, ["meta", "snapchat", "tiktok"], 10, world)).toBe(plan);
    expect(planWithout(plan, ["reddit"], 10, world)).toBe(plan);
  });
});
