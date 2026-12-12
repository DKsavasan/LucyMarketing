import { randomUUID } from "node:crypto";
import { InngestTestEngine } from "@inngest/test";
import { addDays, type Platform } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { backend, makeCampaign, rowsOf, today, total, type Made } from "./fixture.ts";
import { READY } from "./ready.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
vi.mock("@/server/integrations.ts", () => ({ integrationsFor: async () => { throw new Error("No model in this test"); } }));
const { functions } = await import("@/inngest/functions/results.ts");
const { hourlyWork, nightlyWork, reachDue } = await import("@/server/results/schedule.ts");

describe.skipIf(!hasLocalDb)("the background jobs", () => {
  let c: Made;
  const job = (id: string) => functions.find((f) => f.id() === id)!;
  const run = async (id: string, name: string, data: object, steps: { id: string; handler: () => unknown }[] = []) => {
    const { result, error } = await new InngestTestEngine({ function: job(id), events: [{ name, data }] as never }).execute({ steps });
    if (error) throw error;
    return JSON.parse(JSON.stringify(result)) as Record<string, unknown>;
  };
  beforeAll(async () => { c = await makeCampaign({ label: "jobs", platforms: READY, daysLive: 40 }); });
  afterAll(async () => { await removePeople(); });

  it("asks every hour for today and yesterday, and every night for each platform's own correction window", async () => {
    const hourly = await hourlyWork(c.workspaceId);
    expect(new Set(hourly.map((h) => h.kind))).toEqual(new Set(["daily", "hourly", "status"]));
    for (const h of hourly.filter((x) => x.kind === "daily")) expect(h.since <= addDays(today(), -1) && h.until >= today()).toBe(true);
    const windows = new Map(must(await admin.from("platforms").select("key, correction_window_days")).map((p) => [p.key, p.correction_window_days])), nightly = await nightlyWork(c.workspaceId);
    for (const platform of READY) {
      const daily = nightly.find((n) => n.kind === "daily" && n.platform === platform)!;
      expect(daily.since <= addDays(today(), -windows.get(platform)!)).toBe(true);
      expect(daily.since >= addDays(today(), -windows.get(platform)! - 2)).toBe(true);
    }
    expect(nightly.some((n) => n.kind === "breakdown")).toBe(true);
    expect(windows.get("meta")).toBe(28);
  });

  it("pulls every platform side by side, tells the rest of the app once, and keeps going when one platform fails", async () => {
    const event = { workspaceId: c.workspaceId, campaignId: null, platform: null, kind: "daily", since: addDays(today(), -1), until: today() };
    const { planPull } = await import("@/server/results/pull.ts"), tasks = await planPull(event as never);
    let told: unknown = null;
    const platforms = [...new Set(tasks.map((t) => t.platform))], broken = platforms[0]!;
    const steps = platforms.map((platform) => ({ id: `pull-${platform}`, handler: async () => { if (platform === broken) return { outcomes: [], failed: ["It did not answer"] }; return run("results-pull-platform", "inngest/function.invoked", { workspaceId: c.workspaceId, platform, tasks: tasks.filter((t) => t.platform === platform) }); } }));
    const result = await run("results-pull", "metrics/pull.requested", event, [...steps, { id: "tell", handler: () => { told = true; return { ids: [] }; } }]);
    expect(result).toMatchObject({ platforms, failed: [broken] });
    expect(told).toBe(true);
    const rollup = await rowsOf("metrics_rollup_daily", c.workspaceId);
    expect(total(rollup, "spend")).toBe(12.5 * 4 * 2 * (platforms.length - 1));
    expect(rollup.some((r) => r.platform === broken)).toBe(false);
  });

  it("asks for reach again only when the last answer is old", async () => {
    expect((await reachDue(c.workspaceId)).length).toBeGreaterThan(0);
    const { runPull } = await import("@/server/results/pull.ts");
    for (const t of await reachDue(c.workspaceId)) await runPull(t);
    expect(await reachDue(c.workspaceId)).toHaveLength(0);
  });

  it("turns new numbers into findings and lets Autopilot act on them", async () => {
    ok(await admin.from("workspaces").update({ autopilot: { enabled: true, maxDailyMovePerPlatform: 20, canPauseAds: true, canMoveBudget: true } }).eq("id", c.workspaceId));
    const result = await run("results-insights", "metrics/updated", { workspaceId: c.workspaceId, campaignIds: [c.campaignId], since: today(), until: today() });
    expect(result).toMatchObject({ campaigns: 1, failed: 0, autopilot: { started: expect.any(Number) } });
    ok(await admin.from("workspaces").update({ autopilot: { enabled: false, maxDailyMovePerPlatform: 20, canPauseAds: true, canMoveBudget: true } }).eq("id", c.workspaceId));
  });

  it("applies and undoes a suggestion, and reports a failure instead of retrying it forever", async () => {
    const add = async (payload: object) => { const id = randomUUID(); ok(await admin.from("suggested_actions").insert({ id, workspace_id: c.workspaceId, campaign_id: c.campaignId, payload: payload as never, label: "Pause it" })); return id; };
    const id = await add({ type: "pause_ad", adId: c.ads[2]!.id, platforms: null }), data = { workspaceId: c.workspaceId, actionId: id };
    const states = async () => new Set(must(await admin.from("platform_entities").select("plain_status").eq("ad_id", c.ads[2]!.id)).map((e) => e.plain_status));
    expect(await run("results-action-apply", "action/apply.requested", { ...data, by: "user" })).toMatchObject({ status: "applied" });
    expect(await states()).toEqual(new Set(["paused"]));
    expect(await run("results-action-undo", "action/undo.requested", data)).toMatchObject({ status: "applied" });
    expect(await states()).toEqual(new Set(["live"]));
    const hopeless = await add({ type: "move_budget", from: { platform: READY[0] as Platform, groupId: null }, to: { platform: READY[1] as Platform, groupId: null }, amountPerDay: 5000 });
    expect(await run("results-action-apply", "action/apply.requested", { workspaceId: c.workspaceId, actionId: hopeless, by: "user" })).toMatchObject({ status: "failed", message: expect.stringMatching(/can no longer be moved/) });
  });

  it("closes a campaign after its last day, once", async () => {
    const { closeEndedCampaigns } = await import("@/server/results/status.ts");
    ok(await admin.from("campaigns").update({ ends_on: addDays(today(), -1) }).eq("id", c.campaignId));
    sent.length = 0;
    await closeEndedCampaigns(c.workspaceId); await closeEndedCampaigns(c.workspaceId);
    expect(sent.filter((s) => s.name === "campaign/ended")).toHaveLength(1);
    expect(must(await admin.from("campaigns").select("status").eq("id", c.campaignId).single()).status).toBe("ended");
  });
});
