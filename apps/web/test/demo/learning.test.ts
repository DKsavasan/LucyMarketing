import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { must } from "@marketone/core/db";
import { admin, hasLocalDb } from "../support/db.ts";
import { makeShop, type Shop, removeShops } from "./fixture.ts";

vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async () => undefined }));
const { seedHistory } = await import("@/server/demo/history.ts");

/** The only demo test that runs the real learning code, to see that the simulated past teaches it something. */
describe.skipIf(!hasLocalDb)("what the past teaches", () => {
  let shop: Shop;
  beforeAll(async () => { shop = await makeShop("demo-learning", { platforms: ["meta", "tiktok"] }); await seedHistory(shop); }, 120_000);
  afterAll(removeShops);

  it("scores every ad at its checkpoints, as simulated, and tells the memory", async () => {
    const rows = must(await admin.from("outcomes").select("*").eq("workspace_id", shop.workspaceId)), ads = must(await admin.from("ads").select("id").eq("workspace_id", shop.workspaceId));
    expect(new Set(rows.map((r) => r.ad_id)).size).toBe(ads.length);
    expect(new Set(rows.map((r) => r.day))).toEqual(new Set([1, 3, 7, 14]));
    expect(rows.every((r) => r.source === "demo")).toBe(true);
    const last = rows.filter((r) => r.day === 14), scores = last.map((r) => Number(r.quality_index));
    expect(last.filter((r) => r.enough_spend).length).toBeGreaterThan(last.length / 2);
    // Good and bad ads can be told apart
    expect(Math.max(...scores) / Math.min(...scores)).toBeGreaterThan(1.3);
    const told = must(await admin.from("memory_outbox").select("kind, payload").eq("workspace_id", shop.workspaceId));
    expect(told.filter((m) => m.kind === "outcome").length).toBeGreaterThanOrEqual(rows.length);
    expect(told.filter((m) => m.kind === "lineage").length).toBeGreaterThanOrEqual(ads.length);
    expect(JSON.stringify(told)).not.toMatch(/appeal/i);
  });
});
