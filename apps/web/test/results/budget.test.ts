import { addDays } from "@marketone/core";
import { ok } from "@marketone/core/db";
import { afterAll, beforeAll, expect, describe, it, vi } from "vitest";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { backend, makeCampaign, platformWorld, today, type Made } from "./fixture.ts";

vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async () => undefined }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
const memory = vi.hoisted(() => ({ recall: null as unknown }));
vi.mock("@/server/learning/recall.ts", () => ({ recallFor: async () => ({ recall: memory.recall, lessons: [], similar: [], text: "" }) }));
const { pullMetrics } = await import("@/server/results/pull.ts");
const { campaignInput } = await import("@/server/results/input.ts");
const { budgetMoves } = await import("@/server/results/budget.ts");
const { minimumBudget } = await import("@/server/results/minimums.ts");

describe.skipIf(!hasLocalDb)("weighing budgets", () => {
  let c: Made;
  const moves = async () => budgetMoves((await campaignInput(c.workspaceId, c.campaignId))!);
  beforeAll(async () => {
    c = await makeCampaign({ label: "budget", platforms: ["meta", "tiktok"], daysLive: 6, target: 5, groups: 1 });
    const cheap = new Set(c.ads.map((a) => c.entity("tiktok", "ad", a.id)));
    platformWorld.per = (id) => ({ results: cheap.has(id) ? 12 : 2 });
    await pullMetrics({ workspaceId: c.workspaceId, kind: "daily", since: addDays(today(), -5), until: today() });
    for (const a of c.ads) ok(await admin.from("ads").update({ traits: { hookType: "question", format: "video" } }).eq("id", a.id));
  });
  afterAll(async () => { await removePeople(); });

  it("gives the same answer for the same evidence on the same day", async () => {
    const [first, again] = [await moves(), await moves()];
    expect(first).toHaveLength(1);
    expect(again).toEqual(first);
    expect(first[0]!.move.action).toMatchObject({ type: "move_budget", from: { platform: "meta" }, to: { platform: "tiktok" } });
  });

  it("starts from what worked for this brand before, without letting it overrule real results", async () => {
    const before = (await moves())[0]!.arms.from.prior!;
    memory.recall = { branch: "demo", adsSeen: 40, winning: [{ trait: "hookType", value: "question", index: 1.8, ads: 20, wins: 16, platforms: ["meta"] }], losing: [], untried: [], insights: [], objections: [] };
    const after = (await moves())[0]!;
    expect(after.arms.from.prior!.costPerResult).toBeLessThan(before.costPerResult);
    expect(after.move.action).toMatchObject({ from: { platform: "meta" }, to: { platform: "tiktok" } });
    memory.recall = null;
  });

  it("goes by the minimum a platform sets for the account's own currency, as publishing does", async () => {
    expect(await minimumBudget("tiktok", "GBP", today())).toBe(20);
    expect(await minimumBudget("tiktok", "JPY", today())).toBe(2000);
    // A dollar account shown in pounds keeps the dollar minimum
    const shown = await minimumBudget("tiktok", "GBP", today(), "USD");
    expect(shown).toBeGreaterThan(10);
    expect(shown).toBeLessThan(20);
  });

  it("warns about a sign-in by the real date, also while the clock is simulated", async () => {
    const day = 86_400_000, found = async () => (await campaignInput(c.workspaceId, c.campaignId))!, left = async () => { const { input } = await found(), p = input.problems?.find((x) => x.kind === "connection_expiring"); return p?.kind === "connection_expiring" ? Math.round((Date.parse(p.expiresAt) - input.now.getTime()) / day) : null; };
    ok(await admin.from("ad_connections").update({ connection_expires_at: new Date(Date.now() + 30 * day).toISOString() }).eq("workspace_id", c.workspaceId).eq("platform", "tiktok"));
    expect(await left()).toBe(30);
    const real = new Date().toISOString();
    ok(await admin.from("demo_settings").upsert({ workspace_id: c.workspaceId, seed: 1, clock_real_anchor: real, clock_sim_anchor: new Date(Date.now() + 2 * day).toISOString() }));
    expect(await left()).toBe(30);
    ok(await admin.from("demo_settings").update({ clock_real_anchor: real, clock_sim_anchor: real }).eq("workspace_id", c.workspaceId));
  });

  it("never moves more than Autopilot may, and leaves a switched-off platform out", async () => {
    ok(await admin.from("workspaces").update({ autopilot: { enabled: true, maxDailyMovePerPlatform: 4, canPauseAds: true, canMoveBudget: true } }).eq("id", c.workspaceId));
    expect((await moves())[0]!.move.action).toMatchObject({ amountPerDay: 4 });
    ok(await admin.from("platform_entities").update({ plain_status: "paused" }).eq("campaign_id", c.campaignId).eq("platform", "tiktok"));
    expect(await moves()).toHaveLength(0);
  });
});
