import { describe, expect, it } from "vitest";
import { orderFor } from "../src/ask.ts";
import { matchScore, pickTwins, planTwins, seededShuffle } from "../src/plan.ts";
import { audience, items } from "./helpers.ts";

const positions = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("shuffling", () => {
  it("gives the same order for the same study and person, and leaves the list alone", () => {
    const ads = items(8);
    expect(orderFor(ads, "st_1", "tw_1")).toEqual(orderFor(ads, "st_1", "tw_1"));
    expect(ads.map((i) => i.itemId)).toEqual(items(8).map((i) => i.itemId));
    expect(new Set(orderFor(ads, "st_1", "tw_1").map((i) => i.itemId)).size).toBe(8);
  });
  it("differs between people, and every ad gets its turn at the top", () => {
    const orders = positions(40).map((i) => orderFor(items(8), "st_1", `tw_${i}`).map((a) => a.itemId));
    expect(new Set(orders.map((o) => o.join())).size).toBeGreaterThan(35);
    expect(new Set(orders.map((o) => o[0])).size).toBe(8);
  });
  it("does not move anything in a list of one", () => { expect(seededShuffle(["a"], "x")).toEqual(["a"]); });
});

describe("the plan for a panel", () => {
  it("is fixed by the audience key", () => {
    expect(planTwins(audience(), positions(40))).toEqual(planTwins(audience(), positions(40)));
    expect(planTwins(audience(), [3])[0]).toEqual(planTwins(audience(), positions(40))[3]);
    expect(planTwins(audience({ key: "group-2" }), [3])[0]!.ref).not.toBe(planTwins(audience(), [3])[0]!.ref);
  });
  it("always holds people who do not want the product, for any audience", () => {
    for (const key of ["a", "b", "c", "d", "e"]) {
      const plans = planTwins(audience({ key }), positions(30)).map((t) => t.plan);
      const share = (stance: string) => plans.filter((p) => p.stance === stance).length / plans.length;
      expect(share("looking_now")).toBeLessThanOrEqual(0.2);
      expect(share("not_interested") + share("put_off") + share("happy_with_current")).toBeGreaterThanOrEqual(0.4);
      expect(new Set(plans.map((p) => p.scepticism)).size).toBe(5);
      expect(new Set(plans.map((p) => p.priceSensitivity)).size).toBe(5);
      expect(new Set(plans.map((p) => p.lifeEvent)).size).toBe(30);
      expect(plans.every((p) => p.age >= 25 && p.age <= 44)).toBe(true);
    }
  });
  it("copes with one age, ages the wrong way round, and no countries or interests", () => {
    const plans = planTwins(audience({ ageMin: 40, ageMax: 30, countries: [], interests: [] }), positions(30)).map((t) => t.plan);
    expect(plans.every((p) => p.age >= 30 && p.age <= 40 && p.country === "")).toBe(true);
    expect(planTwins(audience({ ageMin: 30, ageMax: 30 }), [0])[0]!.plan.age).toBe(30);
    expect(matchScore(plans[0]!, audience({ ageMin: 30, ageMax: 40, countries: [], interests: [] }))).toBe(1);
  });
});

describe("matching", () => {
  it("keeps uninterested people in, and puts people outside the age or country last", () => {
    const panel = planTwins(audience(), positions(40));
    const same = pickTwins(panel, audience(), 20);
    expect(same.map((p) => p.twin.plan.position)).toEqual(positions(20));
    expect(same.some((p) => p.twin.plan.stance === "not_interested")).toBe(true);
    const moved = pickTwins(panel, audience({ countries: ["France"] }), 10);
    expect(moved.every((p) => p.twin.plan.country === "France")).toBe(true);
  });
});
