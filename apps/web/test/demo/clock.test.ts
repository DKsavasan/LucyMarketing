import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { must } from "@marketone/core/db";
import { admin, hasLocalDb } from "../support/db.ts";
import { rowsOf } from "../results/fixture.ts";
import { DAY, demoNow, launch, makeShop, setClock, useFigures, type Launched, type Shop, removeShops } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
const scored: { campaignId: string; now: Date }[] = [];
vi.mock("@/server/demo/learning.ts", () => ({ scoreOutcomes: async (i: { campaignId: string; now: Date }) => { scored.push(i); } }));
const { playTick, setClockPace, startClock, stopClock, ticksFor } = await import("@/server/demo/clock.ts");
const { demoSettings } = await import("@/server/demo/settings.ts");

const START = new Date("2026-10-05T09:20:00Z");

describe.skipIf(!hasLocalDb)("the fast clock", () => {
  let empty: Shop;
  beforeAll(async () => { empty = await makeShop("demo-clock"); });
  afterAll(removeShops);
  const start = (runId: string, days = 4, realSeconds = 60) => startClock({ workspaceId: empty.workspaceId, runId, days, realSeconds, campaignId: null });
  const tick = (runId: string, n: number) => playTick({ workspaceId: empty.workspaceId, runId, tick: n });

  it("never goes back, whatever order ticks, retries, pauses and new runs come in", async () => {
    await setClock(empty.workspaceId, START, 1);
    const seen: number[] = [], look = async () => void seen.push((await demoNow(empty.workspaceId)).getTime());
    await look();
    const a = randomUUID(); await start(a); await look();
    for (const n of [1, 2, 2, 1, 4, 3, 3]) { await tick(a, n); await look(); }
    await stopClock(empty.workspaceId, "paused"); await look();
    const b = randomUUID(); await start(b, 1); await look();
    expect(await tick(a, 5)).toBeNull(); await look();
    await tick(b, 1); await look(); await tick(b, 2); await look();
    await stopClock(empty.workspaceId, "done", b); await look(); await look();
    expect([...seen].sort((x, y) => x - y)).toEqual(seen);
    // Four ticks of the first run are two days, and the second run adds one
    expect(Math.round((seen.at(-1)! - seen[0]!) / 60_000)).toBe(3 * 24 * 60);
  });

  it("lets only one run play at a time, and the same run claim it again", async () => {
    const a = randomUUID(), b = randomUUID();
    const claims = await Promise.all([start(a), start(b)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const winner = claims[0] ? a : b, loser = claims[0] ? b : a;
    expect((await start(winner))!.id).toBe(winner);
    expect(await start(loser)).toBeNull();
    expect(await tick(loser, 1)).toBeNull();
    // Stopping somebody else's run does nothing
    await stopClock(empty.workspaceId, "failed", loser);
    expect((await demoSettings(empty.workspaceId)).run).toMatchObject({ id: winner, status: "playing" });
    await stopClock(empty.workspaceId, "paused");
    expect(await tick(winner, 2)).toBeNull();
  });

  it("stands still inside a tick and passes normally once the run is over", async () => {
    const a = randomUUID(); await start(a, 2);
    const t = await tick(a, 1), one = await demoNow(empty.workspaceId);
    await new Promise((r) => setTimeout(r, 300));
    expect(await demoNow(empty.workspaceId)).toEqual(one);
    expect(one).toEqual(new Date(t!.now));
    await stopClock(empty.workspaceId, "done", a);
    await new Promise((r) => setTimeout(r, 300));
    const gap = (await demoNow(empty.workspaceId)).getTime() - one.getTime();
    expect(gap).toBeGreaterThan(200); expect(gap).toBeLessThan(10_000);
  });

  it("changes its pace without losing the run", async () => {
    const a = randomUUID(); await start(a, 10, 200);
    expect((await tick(a, 1))!.nextInMs).toBeGreaterThan(5_000);
    expect(await setClockPace(empty.workspaceId, 40)).toBe(true);
    expect((await tick(a, 2))!.nextInMs).toBeLessThanOrEqual(2_000);
    await stopClock(empty.workspaceId, "done", a);
    expect(await setClockPace(empty.workspaceId, 60)).toBe(false);
  });

  describe("over a whole campaign", () => {
    let shop: Shop, c: Launched;
    beforeAll(async () => {
      shop = await makeShop("demo-clock-run", { platforms: ["meta", "tiktok"] });
      useFigures();
      await setClock(shop.workspaceId, START);
      c = await launch(shop, { platforms: ["meta", "tiktok"], launchedAt: START, days: 3 });
      const runId = randomUUID(), days = 5;
      await startClock({ workspaceId: shop.workspaceId, runId, days, realSeconds: 10, campaignId: null });
      for (let n = 1; n <= ticksFor(days); n++) await playTick({ workspaceId: shop.workspaceId, runId, tick: n });
      await stopClock(shop.workspaceId, "done", runId);
    }, 120_000);

    it("brings results in day by day, scores them and ends the campaign once, on time", async () => {
      const daily = await rowsOf("metrics_daily", shop.workspaceId), dates = [...new Set(daily.map((r) => String(r.date)))].sort();
      expect(dates).toEqual(["2026-10-05", "2026-10-06", "2026-10-07"]);
      expect(daily.reduce((n, r) => n + Number(r.spend), 0)).toBeGreaterThan(200);
      const campaign = must(await admin.from("campaigns").select("status, ended_at").eq("id", c.campaignId).single());
      expect(campaign.status).toBe("ended");
      expect(Date.parse(campaign.ended_at!) - START.getTime()).toBeLessThan(3.6 * DAY);
      expect(sent.filter((s) => s.name === "campaign/ended" && s.data.campaignId === c.campaignId)).toHaveLength(1);
      expect(scored.filter((s) => s.campaignId === c.campaignId).length).toBeGreaterThanOrEqual(5);
      const entities = must(await admin.from("platform_entities").select("plain_status").eq("campaign_id", c.campaignId));
      expect(new Set(entities.map((e) => e.plain_status))).toEqual(new Set(["ended"]));
    });

    it("shows how far it got in plain words", async () => {
      const lines = must(await admin.from("progress_events").select("label, detail").eq("workspace_id", shop.workspaceId).eq("subject_type", "demo").order("id")).map((p) => p.label);
      expect(lines[0]).toBe("Day 1 of 5"); expect(lines.at(-1)).toBe("Day 5 of 5");
    });

    it("never logs a pause nobody asked for", async () => {
      const { data } = await admin.from("demo_entity_events" as never).select("kind").eq("workspace_id", shop.workspaceId).in("kind", ["paused", "resumed"]);
      expect(data).toEqual([]);
    });
  });
});
