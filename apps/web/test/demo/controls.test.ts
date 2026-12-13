import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { browser } from "../support/session.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { launch, makeShop, setClock, useFigures, type Shop, removeShops } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { if (!name.startsWith("memory/")) sent.push({ name, data }); } }));
const site = vi.hoisted(() => ({ admins: [] as string[] }));
vi.mock("@/env.ts", async (load) => { const real = await load<typeof import("@/env.ts")>(); return { ...real, serverEnv: () => ({ ...real.serverEnv(), ADMIN_EMAILS: site.admins }) }; });
vi.mock("@/server/demo/learning.ts", () => ({ scoreOutcomes: async () => undefined }));
const act = await import("@/server/demo/actions.ts");
const { loadDemo } = await import("@/server/demo/load.ts");
const { replayNotice } = await import("@/server/demo/replay.ts");
const { sampleOffer } = await import("@/server/demo/sample.ts");
const { requireWorkspace } = await import("@/server/access.ts");
const { seedHistory } = await import("@/server/demo/history.ts");
const { startClock, playTick } = await import("@/server/demo/clock.ts");
const { demoSettings } = await import("@/server/demo/settings.ts");
const { createDemoBackend } = await import("@/server/demo-backend.ts");

describe.skipIf(!hasLocalDb)("the demo page", () => {
  let shop: Shop;
  beforeAll(async () => {
    shop = await makeShop("demo-controls", { platforms: ["meta"], photo: false });
    site.admins = [shop.person.email.toLowerCase()];
    await browser.signIn(shop.person);
  }, 60_000);
  beforeEach(() => { sent.length = 0; useFigures(); });
  afterAll(removeShops);
  const role = async (r: string) => ok(await admin.from("workspace_members").update({ role: r }).eq("user_id", shop.person.id));
  const view = async () => { const p = await loadDemo(); if (p.state !== "ready") throw new Error(p.reason); return p.view; };
  const offer = async () => sampleOffer(await requireWorkspace());
  const message = (r: { ok: boolean }) => (r as unknown as { error?: { message: string } }).error?.message;

  it("is for admins only", async () => {
    await role("editor");
    expect(await loadDemo()).toMatchObject({ state: "unavailable", reason: expect.stringContaining("Only admins") });
    for (const r of await Promise.all([act.resetDemo({}), act.setSeed({ seed: 5 }), act.startDemoClock({ days: 2, realSeconds: 20 }), act.setReplayMode({ on: true }), act.addHistory({}), act.checkDemoReadiness({})])) expect(message(r)).toContain("admin access");
    expect(sent).toEqual([]);
    await role("owner");
  });

  it("turns away an owner who does not run the site, except for sample results", async () => {
    const { admins } = site;
    site.admins = [];
    for (const r of [await act.resetDemo({}), await act.setSeed({ seed: 5 }), await act.startDemoClock({ days: 2, realSeconds: 20 }), await act.pauseDemoClock({}), await act.setReplayMode({ on: true }), await act.setAccountProfile({ age: "new" }), await act.checkDemoReadiness({})]) expect(message(r)).toContain("people who run this site");
    expect(sent).toEqual([]);
    site.admins = admins;
  });

  it("is refused as soon as one platform uses a real account", async () => {
    for (const change of [{ ads_mode: "live" }, { ads_mode: "demo", platform_modes: { tiktok: "live" } }]) {
      ok(await admin.from("workspaces").update(change).eq("id", shop.workspaceId));
      expect(await loadDemo()).toMatchObject({ state: "unavailable", reason: expect.stringContaining("real ad accounts") });
      expect(message(await act.resetDemo({}))).toContain("real ad accounts");
      expect(message(await act.startDemoClock({ days: 2, realSeconds: 20 }))).toContain("real ad accounts");
    }
    ok(await admin.from("workspaces").update({ ads_mode: "demo", platform_modes: {} }).eq("id", shop.workspaceId));
    expect(sent).toEqual([]);
  });

  it("saves the settings and shows them, with nothing hidden in what the browser gets", async () => {
    expect(await act.setSeed({ seed: 77 })).toMatchObject({ ok: true });
    expect(await act.setAccountProfile({ age: "established", industry: "jewelry", country: "gb", aov: 80 })).toMatchObject({ ok: true });
    expect(message(await act.setAccountProfile({ age: "established", industry: "made_up" }))).toBe("Pick an industry from the list.");
    expect(message(await act.setAccountProfile({ age: "established", country: "England" }))).toContain("two-letter");
    expect(await act.setRejectPlatform({ platform: "meta" })).toMatchObject({ ok: true });
    expect(await act.setShowApiRequests({ show: true })).toMatchObject({ ok: true });
    expect(await replayNotice(shop.workspaceId)).toBeNull();
    expect(await act.setReplayMode({ on: true })).toMatchObject({ ok: true });
    expect(await replayNotice(shop.workspaceId)).toContain("Replay is on");
    await seedHistory(shop);
    const v = await view();
    expect(v).toMatchObject({
      seed: 77, profile: { age: "established", industry: "jewelry", country: "GB", aov: 80, dailyBudget: null }, rejectPlatform: "meta", showApiRequests: true, replay: { on: true, notice: expect.stringContaining("Replay is on") },
      history: { state: "added", canAdd: false }, clock: { state: "idle" }, brand: { name: "Kestrel", ready: true },
    });
    expect(v.contents.campaigns).toBe(v.history.campaigns);
    expect(v.platforms.filter((p) => p.connected).map((p) => p.key)).toEqual(["meta"]);
    expect(message(await act.addHistory({}))).toContain("already have their past campaigns");
    expect(JSON.stringify(v)).not.toMatch(/appeal|historyPlan|judgeAccuracy|"targets"|components/i);
  }, 90_000);

  it("starts, paces, pauses and carries on with the clock", async () => {
    await setClock(shop.workspaceId, new Date(), 1);
    const c = await launch(shop, { platforms: ["meta"] });
    expect(message(await act.startDemoClock({ days: 0, realSeconds: 20 }))).toContain("at least one day");
    expect(message(await act.startDemoClock({ days: 2, realSeconds: 20, campaignId: randomUUID() }))).toContain("has been launched");
    expect(message(await act.pauseDemoClock({}))).toBe("The clock is not running.");
    expect(await act.startDemoClock({ days: 14, realSeconds: 120, campaignId: c.campaignId })).toMatchObject({ ok: true });
    expect(sent).toEqual([{ name: "demo/clock.started", data: { workspaceId: shop.workspaceId, campaignId: c.campaignId, days: 14, realSeconds: 120 } }]);
    const runId = randomUUID();
    await startClock({ workspaceId: shop.workspaceId, runId, days: 14, realSeconds: 120, campaignId: c.campaignId });
    await playTick({ workspaceId: shop.workspaceId, runId, tick: 1 }); await playTick({ workspaceId: shop.workspaceId, runId, tick: 2 });
    expect((await view()).clock).toMatchObject({ state: "playing", day: 1, days: 14, secondsLeft: 111, canResume: false });
    expect(message(await act.startDemoClock({ days: 2, realSeconds: 20 }))).toContain("already running");
    expect(await act.setDemoClockSpeed({ realSeconds: 60 })).toMatchObject({ ok: true });
    expect((await view()).clock.secondsLeft).toBe(56);
    expect(await act.pauseDemoClock({})).toMatchObject({ ok: true });
    expect((await view()).clock).toMatchObject({ state: "paused", canResume: true, daysLeft: 13 });
    sent.length = 0;
    expect(await act.resumeDemoClock({})).toMatchObject({ ok: true, data: { days: 13 } });
    expect(sent[0]!.data).toMatchObject({ days: 13, realSeconds: 56, campaignId: c.campaignId });
    expect(message(await act.setDemoClockSpeed({ realSeconds: 60 }))).toBe("The clock is not running.");
  }, 60_000);

  it("frees a clock whose job died", async () => {
    await startClock({ workspaceId: shop.workspaceId, runId: "gone", days: 3, realSeconds: 30, campaignId: null });
    const { run } = await demoSettings(shop.workspaceId);
    ok(await admin.from("demo_settings").update({ clock_run: { ...run, beatAt: new Date(Date.now() - 4 * 60_000).toISOString() } } as never).eq("workspace_id", shop.workspaceId));
    expect((await view()).clock).toMatchObject({ state: "failed", canResume: true });
    expect(must(await admin.from("demo_settings").select("clock_speed").eq("workspace_id", shop.workspaceId).single()).clock_speed).toBe(1);
  });

  it("checks every service, writes to memory and reads it back", async () => {
    const r = await act.checkDemoReadiness({});
    if (!r.ok) throw new Error(r.error.message);
    const state = Object.fromEntries(r.data.checks.map((c) => [c.key, c.state]));
    expect(state).toMatchObject({ keys: "ready", writing: "ready", media: "ready", reading: "ready", design: "ready", memory: "ready", judge: "ready", figures: "ready" });
    expect(r.data.checks.find((c) => c.key === "memory")!.detail).toMatch(/read it back, \d+ linked parts/);
    for (const c of r.data.checks) expect(`${c.detail} ${c.fix ?? ""}`).not.toMatch(/_KEY|_TOKEN|https?:|undefined/);
  });

  it("starts over, and reads the website again when asked", async () => {
    await createDemoBackend().status(shop.workspaceId, "meta", []);
    const r = await act.resetDemo({});
    expect(r).toMatchObject({ ok: true, data: { campaigns: expect.any(Number) } });
    expect(sent.map((s) => s.name)).toEqual(["demo/reset.requested"]);
    expect((await view()).contents).toEqual({ campaigns: 0, ads: 0, lessons: 0, daysOfResults: 0 });
    expect(await demoSettings(shop.workspaceId)).toMatchObject({ seed: 77, rejectPlatform: "meta", replayMode: true });
    sent.length = 0;
    await act.resetDemo({ keepScan: false, keepConnections: false });
    expect(sent.map((s) => s.name)).toEqual(["brand/scan.requested", "demo/reset.requested"]);
    expect(message(await act.addHistory({}))).toContain("Set up your brand first");
  });

  it("asks for past campaigns only when there is something to make them from", async () => {
    ok(await admin.from("brands").update({ status: "ready" }).eq("id", shop.brandId));
    const accounts = async () => ok(await admin.from("ad_connections").select("platform, mode, status").eq("workspace_id", shop.workspaceId).neq("status", "disconnected"));
    expect(await accounts()).toEqual([]);
    expect(await offer()).toMatchObject({ state: "account" });
    sent.length = 0;
    // The results page offers this to every new account, not only to the people who run the site
    const { admins } = site;
    site.admins = [];
    expect(await act.addHistory({})).toMatchObject({ ok: true });
    site.admins = admins;
    expect(sent.map((s) => s.name)).toEqual(["demo/history.requested"]);
    expect(await offer()).toMatchObject({ state: "adding" });
    // Results belong to an account, so one sample account came along
    expect(await accounts()).toEqual([{ platform: "meta", mode: "demo", status: "connected" }]);
    // It is remembered, so a reset brings them back, and changing the account keeps it
    await act.setAccountProfile({ age: "established" });
    expect((await demoSettings(shop.workspaceId)).profile.past).toBe(true);
    await role("editor");
    expect(await offer()).toBeNull();
    await role("owner");
    await act.setAccountProfile({ age: "new" });
    expect(message(await act.addHistory({}))).toContain("no past");
    expect((await view()).history).toMatchObject({ state: "new_account", canAdd: false });
  });
});
