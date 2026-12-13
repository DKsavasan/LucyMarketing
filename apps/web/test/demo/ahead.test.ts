import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { browser } from "../support/session.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { DAY, demoNow, launch, makeShop, removeShops, setClock, useFigures, type Launched, type Shop } from "./fixture.ts";

const queue = vi.hoisted(() => ({ sent: [] as { name: string; data: Record<string, unknown> }[], down: false }));
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { if (queue.down) throw new Error("queue down"); if (!name.startsWith("memory/")) queue.sent.push({ name, data }); } }));
vi.mock("@/server/demo/learning.ts", () => ({ scoreOutcomes: async () => undefined }));
const { seeNextDays, startDemoClock } = await import("@/server/demo/actions.ts");
const { aheadOffer } = await import("@/server/demo/ahead.ts");
const { playTick, startClock, stopClock, ticksFor } = await import("@/server/demo/clock.ts");
const { requireWorkspace } = await import("@/server/access.ts");
const { loadResults } = await import("@/server/results/load.ts");
const { parseResults } = await import("@/lib/results-params.ts");

describe.skipIf(!hasLocalDb)("moving a demo ahead from the results page", () => {
  let shop: Shop, campaign: Launched;
  beforeAll(async () => {
    shop = await makeShop("demo-ahead", { platforms: ["meta"] });
    await browser.signIn(shop.person);
  }, 60_000);
  beforeEach(async () => { queue.sent.length = 0; queue.down = false; useFigures(); await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", `once:demo.ahead:${shop.workspaceId}%`); });
  afterAll(async () => { await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", `once:demo.ahead:${shop.workspaceId}%`); await removeShops(); });
  const offer = async (campaignId: string | null = null) => aheadOffer(await requireWorkspace(), campaignId);
  const message = (r: { ok: boolean }) => (r as unknown as { error?: { message: string } }).error?.message;
  const workspace = (values: object) => admin.from("workspaces").update(values).eq("id", shop.workspaceId).then(ok);

  it("has nothing to offer before something runs", async () => {
    expect(await offer()).toBeNull();
    expect(message(await seeNextDays({ days: 3 }))).toContain("Publish one first");
    expect(queue.sent).toEqual([]);
    await setClock(shop.workspaceId, new Date(), 1);
    campaign = await launch(shop, { platforms: ["meta"] });
    expect(await offer()).toEqual({ workspaceId: shop.workspaceId, state: "ready", day: 0, days: 0 });
    expect(await offer(campaign.campaignId)).toMatchObject({ state: "ready" });
    expect(await offer(randomUUID())).toBeNull();
    ok(await admin.from("campaigns").update({ status: "paused" }).eq("id", campaign.campaignId));
    expect(await offer()).toBeNull();
    // Late sales may still come in for a campaign that is over, but there are no next days to see
    ok(await admin.from("campaigns").update({ status: "ended", ended_at: (await demoNow(shop.workspaceId)).toISOString() }).eq("id", campaign.campaignId));
    expect(await offer()).toBeNull();
    expect(await offer(campaign.campaignId)).toBeNull();
    expect(message(await seeNextDays({ days: 3 }))).toContain("Publish one first");
    ok(await admin.from("campaigns").update({ status: "live", ended_at: null, is_history: true }).eq("id", campaign.campaignId));
    expect(await offer()).toBeNull();
    ok(await admin.from("campaigns").update({ is_history: false }).eq("id", campaign.campaignId));
  }, 60_000);

  it("is for the owner and admins of the workspace, who do not have to run the site", async () => {
    for (const role of ["editor", "viewer"]) {
      ok(await admin.from("workspace_members").update({ role }).eq("user_id", shop.person.id));
      expect(await offer()).toBeNull();
      expect(message(await seeNextDays({ days: 3 }))).toContain("admin access");
    }
    ok(await admin.from("workspace_members").update({ role: "owner" }).eq("user_id", shop.person.id));
    // The full demo controls stay with the people who run the site
    expect(message(await startDemoClock({ days: 3, realSeconds: 20 }))).toContain("people who run this site");
    expect(queue.sent).toEqual([]);
  });

  it("never appears or works next to a real ad account, and a run that is waiting stops too", async () => {
    const real = { id: randomUUID(), workspace_id: shop.workspaceId, platform: "reddit", mode: "live", external_account_id: "real-1", account_name: "Real", currency: "GBP", timezone: "Europe/London" };
    const refused = async () => { expect(await offer()).toBeNull(); expect(message(await seeNextDays({ days: 3 }))).toContain("real ad accounts"); expect(await startClock({ workspaceId: shop.workspaceId, runId: randomUUID(), days: 3, realSeconds: 20, campaignId: null })).toBeNull(); };
    for (const [on, off] of [[{ ads_mode: "live" }, { ads_mode: "demo" }], [{ platform_modes: { x: "live" } }, { platform_modes: {} }]]) { await workspace(on!); await refused(); await workspace(off!); }
    ok(await admin.from("ad_connections").insert(real));
    await refused();
    ok(await admin.from("ad_connections").delete().eq("id", real.id));

    const runId = randomUUID(), before = await demoNow(shop.workspaceId);
    expect(await startClock({ workspaceId: shop.workspaceId, runId, days: 3, realSeconds: 20, campaignId: null })).not.toBeNull();
    ok(await admin.from("ad_connections").insert(real));
    expect(await playTick({ workspaceId: shop.workspaceId, runId, tick: 1 })).toBeNull();
    expect((await demoNow(shop.workspaceId)).getTime() - before.getTime()).toBeLessThan(60_000);
    ok(await admin.from("ad_connections").delete().eq("id", real.id));
    expect(await offer()).toMatchObject({ state: "failed" });
    expect(queue.sent).toEqual([]);
  }, 60_000);

  it("only takes the two steps the page shows", async () => {
    expect(message(await seeNextDays({ days: 60 as 7 }))).toBe("Pick 3 days or a week.");
  });

  it("starts once for a double click, and again after a start that did not go through", async () => {
    queue.down = true;
    expect((await seeNextDays({ days: 3 })).ok).toBe(false);
    expect((await offer())?.state).not.toBe("starting");
    queue.down = false;
    await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", `once:demo.ahead:${shop.workspaceId}%`);
    const both = await Promise.all([seeNextDays({ days: 7 }), seeNextDays({ days: 7 })]);
    expect(both.map((r) => r.ok)).toEqual([true, true]);
    expect(queue.sent).toEqual([{ name: "demo/clock.started", data: { workspaceId: shop.workspaceId, campaignId: null, days: 7, realSeconds: 49 } }]);
    // What a reload shows
    expect(await offer()).toMatchObject({ state: "starting", days: 7 });
    expect(await seeNextDays({ days: 3 })).toMatchObject({ ok: true, data: { days: 7 } });
    expect(queue.sent).toHaveLength(1);
  });

  it("brings results, shows how far it is, and can go on from there", async () => {
    const runId = randomUUID(), from = await demoNow(shop.workspaceId);
    await startClock({ workspaceId: shop.workspaceId, runId, days: 3, realSeconds: 1, campaignId: null });
    for (let tick = 1; tick <= ticksFor(3); tick++) {
      await playTick({ workspaceId: shop.workspaceId, runId, tick });
      if (tick === 3) { expect(await offer()).toMatchObject({ state: "playing", day: 2, days: 3 });
        // A campaign that ends on the way is still followed to the last of the days that were asked for
        ok(await admin.from("campaigns").update({ status: "ended", ended_at: (await demoNow(shop.workspaceId)).toISOString() }).eq("id", campaign.campaignId));
        expect(await offer(campaign.campaignId)).toMatchObject({ state: "playing", days: 3 });
        ok(await admin.from("campaigns").update({ status: "live", ended_at: null }).eq("id", campaign.campaignId));
        expect(await seeNextDays({ days: 3 })).toMatchObject({ ok: true, data: { days: 3 } }); expect(queue.sent).toEqual([]); }
    }
    await stopClock(shop.workspaceId, "done", runId);
    expect((await demoNow(shop.workspaceId)).getTime() - from.getTime()).toBeGreaterThanOrEqual(3 * DAY);
    const view = await loadResults({ workspace: must(await admin.from("workspaces").select("*").eq("id", shop.workspaceId).single()), db: shop.person.db, state: parseResults(new URLSearchParams()), thumbnails: false });
    expect(view.empty).toBeNull();
    expect(view.totals.spend).toBeGreaterThan(0);
    expect(await offer()).toMatchObject({ state: "ready" });
  }, 90_000);

  it("stops a year ahead of the real date", async () => {
    await setClock(shop.workspaceId, new Date(Date.now() + 366 * DAY), 1);
    ok(await admin.from("campaigns").update({ ends_on: new Date(Date.now() + 380 * DAY).toISOString().slice(0, 10) }).eq("id", campaign.campaignId));
    expect(await offer()).toMatchObject({ state: "far" });
    expect(message(await seeNextDays({ days: 3 }))).toContain("a year ahead");
    expect(queue.sent).toEqual([]);
  });
});
