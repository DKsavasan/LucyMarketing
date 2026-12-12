import { randomUUID } from "node:crypto";
import type { ActionPayload } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { backend, makeCampaign, type Made } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown>; id?: string }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>, o?: { id?: string }) => { sent.push({ name, data, ...o }); } }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
const { applyAction, markFailed, undoAction } = await import("@/server/results/apply.ts");
const { runAutopilot } = await import("@/server/results/auto-apply.ts");

describe.skipIf(!hasLocalDb)("applying and undoing suggestions", () => {
  let c: Made;
  const suggest = async (payload: ActionPayload, o: { money?: number } = {}) => {
    const insightId = randomUUID(), id = randomUUID();
    ok(await admin.from("insights").insert({ id: insightId, workspace_id: c.workspaceId, campaign_id: c.campaignId, source: "demo", kind: "better_platform", severity: "info", what: "w", why: "y", money_at_stake: o.money ?? 10, dedupe_key: insightId }));
    ok(await admin.from("suggested_actions").insert({ id, workspace_id: c.workspaceId, campaign_id: c.campaignId, insight_id: insightId, payload: payload as never, label: "Do it", reason: "Because" }));
    return id;
  };
  const budgets = async () => Object.fromEntries(must(await admin.from("budget_allocations").select("group_id, platform, daily_budget").eq("campaign_id", c.campaignId)).map((r) => [`${c.groups.indexOf(r.group_id)}:${r.platform}`, Number(r.daily_budget)]));
  const adState = async (adId: string) => Object.fromEntries(must(await admin.from("platform_entities").select("platform, plain_status").eq("ad_id", adId)).map((r) => [r.platform, r.plain_status]));
  const action = async (id: string) => must(await admin.from("suggested_actions").select("*").eq("id", id).single());
  const settings = (autopilot: Record<string, unknown>) => admin.from("workspaces").update({ autopilot: autopilot as never }).eq("id", c.workspaceId).then(ok);
  const move = (amountPerDay: number): ActionPayload => ({ type: "move_budget", from: { platform: "tiktok", groupId: null }, to: { platform: "meta", groupId: null }, amountPerDay });
  const START = { "0:meta": 40, "0:tiktok": 40, "1:meta": 40, "1:tiktok": 40 };

  beforeAll(async () => { c = await makeCampaign({ label: "apply", platforms: ["meta", "tiktok"], daily: 40 }); });
  beforeEach(async () => {
    sent.length = 0;
    ok(await admin.from("suggested_actions").delete().eq("workspace_id", c.workspaceId));
    ok(await admin.from("budget_allocations").update({ daily_budget: 40 }).eq("campaign_id", c.campaignId));
    ok(await admin.from("platform_entities").update({ plain_status: "live", daily_budget: null }).eq("campaign_id", c.campaignId));
    ok(await admin.from("audience_groups").update({ status: "active" }).eq("campaign_id", c.campaignId));
    ok(await admin.from("ad_connections").update({ status: "connected" }).eq("workspace_id", c.workspaceId));
    await settings({ enabled: false });
  });
  afterAll(async () => { await removePeople(); });

  it("moves budget once however often it runs, keeps the total, and puts it back on undo", async () => {
    const id = await suggest(move(20));
    expect((await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" })).status).toBe("applied");
    expect(await budgets()).toEqual({ "0:meta": 50, "0:tiktok": 30, "1:meta": 50, "1:tiktok": 30 });
    expect((await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" })).status).toBe("skipped");
    expect(await budgets()).toEqual({ "0:meta": 50, "0:tiktok": 30, "1:meta": 50, "1:tiktok": 30 });
    const onPlatform = must(await admin.from("platform_entities").select("platform, daily_budget").eq("campaign_id", c.campaignId).eq("level", "group"));
    expect(onPlatform.filter((e) => e.platform === "meta").map((e) => Number(e.daily_budget))).toEqual([50, 50]);
    expect((await undoAction({ workspaceId: c.workspaceId, actionId: id })).status).toBe("applied");
    expect(await budgets()).toEqual(START);
    expect((await action(id)).status).toBe("undone");
    expect((await undoAction({ workspaceId: c.workspaceId, actionId: id })).status).toBe("skipped");
  });

  it("carries on with the saved plan after a crash, without moving anything twice", async () => {
    const id = await suggest(move(20)), spy = vi.spyOn(await import("@/server/audit.ts"), "audit");
    spy.mockRejectedValueOnce(new Error("connection lost"));
    await expect(applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" })).rejects.toThrow();
    spy.mockRestore();
    expect((await action(id)).status).toBe("applying");
    await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" });
    expect(await budgets()).toEqual({ "0:meta": 50, "0:tiktok": 30, "1:meta": 50, "1:tiktok": 30 });
    await undoAction({ workspaceId: c.workspaceId, actionId: id });
    expect(await budgets()).toEqual(START);
  });

  it("puts back the half that worked when a platform refuses, and says what happened", async () => {
    ok(await admin.from("ad_connections").update({ status: "disconnected" }).eq("workspace_id", c.workspaceId).eq("platform", "meta"));
    const id = await suggest(move(20));
    const error = await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" }).then(() => null, (e: unknown) => e);
    expect(error).toBeTruthy();
    expect((await budgets())["0:tiktok"]).toBe(30);
    await markFailed({ workspaceId: c.workspaceId, actionId: id, by: "user", error });
    expect(await budgets()).toEqual(START);
    const row = await action(id);
    expect(row).toMatchObject({ status: "failed", undo: null });
    expect(row.error).toMatch(/connected/i);
    expect(must(await admin.from("notifications").select("title").eq("workspace_id", c.workspaceId).eq("kind", "action_failed"))).toHaveLength(1);
  });

  it("switches an ad off only where it was on, and undo leaves a rejected one alone", async () => {
    const adId = c.ads[0]!.id;
    ok(await admin.from("platform_entities").update({ plain_status: "rejected" }).eq("ad_id", adId).eq("platform", "tiktok"));
    const id = await suggest({ type: "pause_ad", adId, platforms: null });
    await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" });
    expect(await adState(adId)).toEqual({ meta: "paused", tiktok: "rejected" });
    await undoAction({ workspaceId: c.workspaceId, actionId: id });
    expect(await adState(adId)).toEqual({ meta: "live", tiktok: "rejected" });
  });

  it("merges two audiences into one budget and takes it apart again", async () => {
    const id = await suggest({ type: "merge_groups", groupIds: c.groups });
    await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" });
    const after = await budgets();
    expect(Object.values(after).sort((a, b) => a - b)).toEqual([0, 0, 80, 80]);
    const states = must(await admin.from("audience_groups").select("id, status").eq("campaign_id", c.campaignId));
    const gone = states.find((s) => s.status === "merged")!;
    for (const a of c.ads) expect(new Set(Object.values(await adState(a.id)))).toEqual(new Set([a.groupId === gone.id ? "paused" : "live"]));
    await undoAction({ workspaceId: c.workspaceId, actionId: id });
    expect(await budgets()).toEqual(START);
    expect(must(await admin.from("audience_groups").select("status").eq("campaign_id", c.campaignId)).every((g) => g.status === "active")).toBe(true);
    for (const a of c.ads) expect(new Set(Object.values(await adState(a.id)))).toEqual(new Set(["live"]));
  });

  it("asks for new ads once, under an id made from the action", async () => {
    const id = await suggest({ type: "make_variants", adId: c.ads[0]!.id, count: 3, instruction: "New openings" });
    await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" });
    expect(sent).toEqual([{ name: "ad/variants.requested", id: `action-${id}`, data: { workspaceId: c.workspaceId, campaignId: c.campaignId, adId: c.ads[0]!.id, count: 3, instruction: "New openings" } }]);
    expect((await undoAction({ workspaceId: c.workspaceId, actionId: id })).status).toBe("skipped");
  });

  it("keeps another workspace's actions out of reach", async () => {
    const id = await suggest(move(5));
    await expect(applyAction({ workspaceId: randomUUID(), actionId: id, by: "user" })).rejects.toThrow();
    expect(await budgets()).toEqual(START);
  });

  describe("Autopilot", () => {
    it("does nothing while it is off", async () => {
      const id = await suggest(move(10));
      expect(await runAutopilot({ workspaceId: c.workspaceId })).toEqual({ started: 0 });
      expect((await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "autopilot" })).status).toBe("skipped");
      expect((await action(id)).status).toBe("proposed");
      expect(await budgets()).toEqual(START);
    });

    it("stays within the daily limit per platform, even after an undo", async () => {
      await settings({ enabled: true, maxDailyMovePerPlatform: 20, canPauseAds: true, canMoveBudget: true });
      const first = await suggest(move(12), { money: 30 }), second = await suggest(move(10), { money: 20 }), third = await suggest(move(8), { money: 10 });
      expect(await runAutopilot({ workspaceId: c.workspaceId })).toEqual({ started: 2 });
      expect(sent.map((s) => s.data.actionId)).toEqual([first, third]);
      expect((await applyAction({ workspaceId: c.workspaceId, actionId: first, by: "autopilot" })).status).toBe("applied");
      await undoAction({ workspaceId: c.workspaceId, actionId: first });
      // The limit is checked again at the moment of applying
      expect(await applyAction({ workspaceId: c.workspaceId, actionId: second, by: "autopilot" })).toMatchObject({ status: "skipped", message: expect.stringMatching(/daily limit/) });
      expect((await action(second)).status).toBe("proposed");
      expect((await applyAction({ workspaceId: c.workspaceId, actionId: third, by: "autopilot" })).status).toBe("applied");
      expect((await action(third)).applied_by).toBe("autopilot");
      const told = must(await admin.from("notifications").select("title, body, href").eq("workspace_id", c.workspaceId).eq("kind", "autopilot").like("href", `%${third}%`));
      expect(told).toHaveLength(1);
      expect(told[0]!.body).toMatch(/undo/i);
    });

    it("does only the kinds it is allowed to, and never makes or publishes ads", async () => {
      await settings({ enabled: true, maxDailyMovePerPlatform: 500, canPauseAds: false, canMoveBudget: false });
      await suggest(move(5)); await suggest({ type: "pause_ad", adId: c.ads[0]!.id, platforms: null }); await suggest({ type: "make_variants", adId: c.ads[0]!.id, count: 1, instruction: "x" }); await suggest({ type: "merge_groups", groupIds: c.groups });
      expect(await runAutopilot({ workspaceId: c.workspaceId })).toEqual({ started: 0 });
      await settings({ enabled: true, maxDailyMovePerPlatform: 500, canPauseAds: true, canMoveBudget: true });
      expect(await runAutopilot({ workspaceId: c.workspaceId })).toEqual({ started: 2 });
    });

    it("steps aside when somebody tapped the button first", async () => {
      await settings({ enabled: false });
      const id = await suggest(move(10));
      ok(await admin.from("suggested_actions").update({ status: "applying", applied_by: "user", applied_user: c.person.id }).eq("id", id));
      expect((await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "autopilot" })).status).toBe("skipped");
      expect((await action(id)).status).toBe("applying");
      expect((await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" })).status).toBe("applied");
    });
  });
});
