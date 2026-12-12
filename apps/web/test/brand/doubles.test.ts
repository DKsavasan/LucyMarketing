import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { must } from "@/server/db.ts";
import { plainSteps } from "@/server/brand/runners.ts";
import { scanBrand } from "@/server/brand/scan.ts";
import { mapMarket } from "@/server/brand/market.ts";
import { admin, hasLocalDb, makePerson, type Person } from "../support/db.ts";
import { removeAll } from "./cleanup.ts";

/** The same doubles the development app uses. Their answers are made up, so this checks that nothing breaks on strange ones. */
describe.skipIf(!hasLocalDb || !process.env.INTEGRATION_DOUBLES)("with made-up model answers", () => {
  let me: Person;
  beforeAll(async () => { me = await makePerson("brand-doubles"); });
  afterAll(() => removeAll(me?.workspaceId));

  it("still ends with a brand, a market and buyers", async () => {
    const brandId = must(await admin.from("brands").insert({ workspace_id: me.workspaceId, url: "https://oak-and-ember.com" }).select("id").single()).id;
    const b = { workspaceId: me.workspaceId, brandId };
    const steps = plainSteps({ pauseMs: 5 });
    const scan = await scanBrand({ ...b, url: "https://oak-and-ember.com", refresh: false }, steps);
    const market = await mapMarket(b, steps);
    const brand = must(await admin.from("brands").select("status, scan_error, card, positioning, design_profile, market_map").eq("id", brandId).single());
    expect(["ready", "partial"]).toContain(scan.status);
    expect(brand.card).toBeTruthy();
    expect(brand.positioning).toBeTruthy();
    expect(scan.products).toBeGreaterThan(0);
    expect(market.personas).toBeGreaterThan(0);
    const failed = must(await admin.from("progress_events").select("step, label").eq("subject_id", brandId).eq("status", "failed"));
    expect(failed.length).toBeLessThan(3);
  });
});
