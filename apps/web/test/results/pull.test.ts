import { PLATFORMS, addDays, type Platform } from "@marketone/core";
import { must } from "@marketone/core/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { READY } from "./ready.ts";
import { backend, makeCampaign, platformWorld, rowsOf, today, total, type Made } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
const { pullMetrics } = await import("@/server/results/pull.ts");

describe.skipIf(!hasLocalDb)("pulling results", () => {
  let c: Made;
  const days = 3, ads = 4;
  const range = () => ({ since: addDays(today(), -(days - 1)), until: today() });
  beforeAll(async () => { c = await makeCampaign({ label: "pull", daysLive: 5, platforms: READY }); });
  afterEach(() => { platformWorld.per = () => ({}); platformWorld.calls = []; sent.length = 0; });
  afterAll(async () => { await removePeople(); });

  it("has a connector for every platform", () => { expect(READY).toEqual([...PLATFORMS]); });

  it.each(READY)("brings %s's own report format back to the same numbers in the dashboard totals", async (platform: Platform) => {
    const { rows } = await pullMetrics({ workspaceId: c.workspaceId, campaignId: c.campaignId, platform, kind: "daily", ...range() });
    expect(rows).toBe(ads * days);
    const own = (await rowsOf("metrics_rollup_daily", c.workspaceId)).filter((r) => r.platform === platform);
    expect(own).toHaveLength(ads * days);
    expect({ spend: total(own, "spend"), impressions: total(own, "impressions"), link_clicks: total(own, "link_clicks"), results: total(own, "results"), p50: total(own, "video_p50"), p100: total(own, "video_p100") })
      .toEqual({ spend: 12.5 * 12, impressions: 24_000, link_clicks: 480, results: 48, p50: 3600, p100: 1440 });
    const daily = (await rowsOf("metrics_daily", c.workspaceId)).filter((r) => r.platform === platform);
    expect(daily.every((r) => r.currency === "GBP" && Number(r.fx_rate) === 1 && typeof r.attribution === "string" && r.attribution !== "")).toBe(true);
    const raw = (await rowsOf("metrics_raw", c.workspaceId)).filter((r) => r.platform === platform);
    expect(raw.length).toBeGreaterThan(0);
    expect((await rowsOf("metric_pulls", c.workspaceId)).filter((p) => p.platform === platform).every((p) => p.status === "done" && p.shown_at)).toBe(true);
    expect(sent).toEqual([{ name: "metrics/updated", data: { workspaceId: c.workspaceId, campaignIds: [c.campaignId], ...range() } }]);
  });

  it("replaces a day that is pulled again and never adds to it", async () => {
    platformWorld.per = () => ({ spend: 20, results: 7 });
    await pullMetrics({ workspaceId: c.workspaceId, kind: "daily", ...range() });
    await pullMetrics({ workspaceId: c.workspaceId, kind: "daily", ...range() });
    const rollup = await rowsOf("metrics_rollup_daily", c.workspaceId), daily = await rowsOf("metrics_daily", c.workspaceId);
    expect(rollup).toHaveLength(ads * days * READY.length);
    expect(daily).toHaveLength(ads * days * READY.length);
    expect(total(rollup, "spend")).toBe(20 * ads * days * READY.length);
    expect(total(rollup, "results")).toBe(7 * ads * days * READY.length);
  });

  it("stores people reached per period and object, as the platform said it, without adding days or ads", async () => {
    platformWorld.reach = (id, n) => (id === c.entity("meta", "campaign") ? 5000 + n : 1000 + n);
    await pullMetrics({ workspaceId: c.workspaceId, platform: "meta", kind: "reach", since: today(), until: today() });
    const rows = (await rowsOf("metric_reach", c.workspaceId)).filter((r) => r.platform === "meta");
    const { data: entity } = await admin.from("platform_entities").select("id").eq("external_id", c.entity("meta", "campaign")).eq("workspace_id", c.workspaceId).single();
    const whole = new Map(rows.filter((r) => r.entity_id === entity!.id).map((r) => [r.range_key, Number(r.reach)]));
    expect(whole.get("today")).toBe(5001);
    expect(whole.get("lifetime")).toBeGreaterThan(5004);
    // Seven objects: the campaign, two audiences and four ads, each with every period
    expect(new Set(rows.map((r) => r.entity_id)).size).toBe(7);
    expect(new Set(rows.map((r) => r.range_key))).toEqual(new Set(["today", "yesterday", "7d", "14d", "30d", "90d", "month", "lifetime"]));
  });

  it.each(READY)("gets people reached for the whole campaign from %s", async (platform) => {
    platformWorld.reach = () => 4321;
    await pullMetrics({ workspaceId: c.workspaceId, platform, kind: "reach", since: today(), until: today() });
    const entity = must(await admin.from("platform_entities").select("id").eq("external_id", c.entity(platform, "campaign")).eq("workspace_id", c.workspaceId).single());
    const rows = (await rowsOf("metric_reach", c.workspaceId)).filter((r) => r.entity_id === entity.id);
    expect(new Set(rows.map((r) => r.range_key)).size).toBe(8);
    expect(rows.every((r) => Number(r.reach) === 4321)).toBe(true);
  });

  it("keeps hours and slices in their own tables and leaves the totals alone", async () => {
    const before = total(await rowsOf("metrics_rollup_daily", c.workspaceId), "spend");
    await pullMetrics({ workspaceId: c.workspaceId, platform: "meta", kind: "hourly", ...range() });
    await pullMetrics({ workspaceId: c.workspaceId, platform: "meta", kind: "breakdown", ...range() });
    const hours = await rowsOf("metrics_hourly", c.workspaceId), slices = (await rowsOf("metric_breakdowns_daily", c.workspaceId)).filter((r) => r.breakdown === "age");
    expect(total(hours, "spend_ws")).toBe(12.5 * ads * days);
    expect(total(slices, "spend_ws")).toBe(12.5 * ads * days);
    expect(total(slices.filter((r) => r.value === "25-34"), "results")).toBe(3 * ads * days);
    expect(total(await rowsOf("metrics_rollup_daily", c.workspaceId), "spend")).toBe(before);
    expect(sent).toEqual([]);
  });

  it("updates where each ad stands and says once when one is rejected", async () => {
    const adId = c.ads[0]!.id;
    platformWorld.status.set(c.entity("meta", "ad", adId), { phase: "rejected", reason: "Text covers too much of the picture" });
    for (let n = 0; n < 2; n++) await pullMetrics({ workspaceId: c.workspaceId, platform: "meta", kind: "status", ...range() });
    const { data: row } = await admin.from("platform_entities").select("plain_status, review_reason").eq("workspace_id", c.workspaceId).eq("external_id", c.entity("meta", "ad", adId)).single();
    expect(row).toEqual({ plain_status: "rejected", review_reason: "Text covers too much of the picture" });
    const { data: told } = await admin.from("notifications").select("title").eq("workspace_id", c.workspaceId).eq("kind", "ad_rejected");
    expect(told).toHaveLength(1);
  });

  it("logs a failed call and leaves the numbers as they were", async () => {
    const before = await rowsOf("metrics_rollup_daily", c.workspaceId);
    const spy = vi.spyOn(backend, "performance").mockRejectedValue(new Error("report service is down"));
    await expect(pullMetrics({ workspaceId: c.workspaceId, platform: "meta", kind: "daily", ...range() })).rejects.toThrow();
    spy.mockRestore();
    expect((await rowsOf("metric_pulls", c.workspaceId)).filter((p) => p.status === "failed")).toHaveLength(1);
    expect(total(await rowsOf("metrics_rollup_daily", c.workspaceId), "spend")).toBe(total(before, "spend"));
  });
});
