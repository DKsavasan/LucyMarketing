import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, CampaignPlan, dateInZone } from "@marketone/core";
import { demoExternalId } from "@marketone/connectors";
import { must, ok } from "@marketone/core/db";
import { historyToSim, simulate } from "@marketone/simulator";
import { createDemoBackend } from "@/server/demo-backend.ts";
import type { HistoryPlan } from "@/server/demo/history-plan.ts";
import { demoSettings } from "@/server/demo/settings.ts";
import { benchmarkRows } from "@/server/results/reference.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { rowsOf } from "../results/fixture.ts";
import { READY } from "../results/ready.ts";
import { connect, launch, makeShop, useFigures, type Shop, removeShops } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown>; id?: string }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>, o?: { id?: string }) => { sent.push({ name, data, id: o?.id }); } }));
const scored: string[] = [];
vi.mock("@/server/demo/learning.ts", () => ({ scoreOutcomes: async (i: { campaignId: string }) => { scored.push(i.campaignId); } }));
const { seedHistory, readyForHistory } = await import("@/server/demo/history.ts");

const later = READY.find((p) => p !== "meta" && p !== "tiktok")!;

describe.skipIf(!hasLocalDb)("the past of an established account", () => {
  let shop: Shop, seconds = 0;
  const campaigns = async () => must(await admin.from("campaigns").select("*").eq("workspace_id", shop.workspaceId).order("launched_at"));
  beforeAll(async () => {
    shop = await makeShop("demo-history", { platforms: ["meta", "tiktok"], photo: true });
    const started = Date.now();
    await seedHistory(shop);
    seconds = (Date.now() - started) / 1000;
  }, 120_000);
  afterAll(removeShops);

  it("makes two or three finished campaigns in under a minute", async () => {
    const rows = await campaigns();
    expect(seconds).toBeLessThan(60);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.length).toBeLessThanOrEqual(3);
    const today = dateInZone(new Date(), "Europe/London");
    for (const c of rows) {
      expect(c).toMatchObject({ is_history: true, status: "ended", source: "demo" });
      expect(CampaignPlan.safeParse(c.plan).success).toBe(true);
      expect(c.ends_on! < today && c.starts_on! > addDays(today, -91)).toBe(true);
    }
  });

  it("writes the ads from the shop's own facts and sets them on its own photo", async () => {
    const ads = must(await admin.from("ads").select("*").eq("workspace_id", shop.workspaceId)), facts = new Set(must(await admin.from("facts").select("id").eq("brand_id", shop.brandId)).map((f) => f.id));
    expect(ads.length).toBeGreaterThanOrEqual(12);
    expect(ads.every((a) => a.fact_ids.every((f) => facts.has(f)))).toBe(true);
    const files = must(await admin.from("assets").select("ad_id, kind, cost_usd, storage_path").eq("workspace_id", shop.workspaceId));
    for (const a of ads) expect(files.some((f) => f.ad_id === a.id && f.kind !== "raw_image"), a.format).toBe(true);
    expect(files.every((f) => Number(f.cost_usd) === 0 && f.storage_path)).toBe(true);
    // The app running on this machine may already have sent the recipes to the memory, which costs nothing
    expect(must(await admin.from("usage_costs").select("vendor, task").eq("workspace_id", shop.workspaceId).neq("vendor", "memory"))).toEqual([]);
  });

  it("has results for every ad, pulled the normal way and final", async () => {
    const daily = await rowsOf("metrics_daily", shop.workspaceId), ads = must(await admin.from("ads").select("id").eq("workspace_id", shop.workspaceId));
    expect(new Set(daily.map((r) => r.ad_id)).size).toBe(ads.length);
    expect(daily.every((r) => r.source === "demo")).toBe(true);
    expect(daily.reduce((n, r) => n + Number(r.results ?? 0), 0)).toBeGreaterThan(100);
    const rollup = await rowsOf("metrics_rollup_daily", shop.workspaceId);
    expect(rollup.length).toBeGreaterThan(100);
    expect(new Set(scored)).toEqual(new Set((await campaigns()).map((c) => c.id)));
    expect(sent.filter((s) => s.name === "campaign/ended")).toHaveLength((await campaigns()).length);
  });

  it("plays back the planned campaign exactly, rebuilt from the rows", async () => {
    const plan = (await demoSettings(shop.workspaceId)).historyPlan as HistoryPlan, c = plan.campaigns.at(-1)!, now = new Date();
    const id = (platform: (typeof c.platforms)[number], level: "campaign" | "group" | "ad", key: string) => demoExternalId(platform, level, `${plan.id}|${key}`);
    const req = { level: "ad" as const, externalIds: c.groups.flatMap((g) => g.ads.map((a) => id("meta", "ad", a.key))), since: c.startsOn, until: c.endsOn, granularity: "day" as const, goal: c.goal };
    const planned = simulate(historyToSim({ ...c, platforms: ["meta"] }, (i) => id(i.platform, i.level, i.key)), { profile: { ...plan.profile, timezone: "Europe/London" }, benchmarks: await benchmarkRows(), seed: plan.seed, now, fx: plan.profile.fx }).performance(req);
    const played = await createDemoBackend().performance(shop.workspaceId, "meta", req);
    const key = (r: { externalId: string; date: string }) => `${r.externalId}${r.date}`, flat = (rows: typeof planned) => rows.map((r) => [key(r), r.spend, r.impressions, r.results]).sort();
    expect(played.length).toBeGreaterThan(20);
    expect(flat(played)).toEqual(flat(planned));
  });

  it("writes nothing twice, and adds the same past to an account connected later", async () => {
    const before = await campaigns(), daily = (await rowsOf("metrics_daily", shop.workspaceId)).length;
    expect(await seedHistory(shop)).toBeNull();
    useFigures();
    await connect(shop, later);
    expect(await readyForHistory(shop.workspaceId, shop.brandId)).toMatchObject({ ready: true });
    const work = await seedHistory(shop);
    expect(work!.platforms).toEqual([later]);
    expect((await campaigns()).map((c) => c.id)).toEqual(before.map((c) => c.id));
    expect((await rowsOf("metrics_daily", shop.workspaceId)).length).toBeGreaterThan(daily);
    const events = must(await admin.from("platform_entities").select("external_id").eq("workspace_id", shop.workspaceId));
    expect(new Set(events.map((e) => e.external_id)).size).toBe(events.length);
  }, 90_000);

  it("gives a new account no past", async () => {
    const other = await makeShop("demo-new", { platforms: ["meta"] });
    ok(await admin.from("demo_settings").update({ account_profile: { age: "new" } }).eq("workspace_id", other.workspaceId));
    expect(await readyForHistory(other.workspaceId, other.brandId)).toBeNull();
    expect(await seedHistory(other)).toBeNull();
    expect(must(await admin.from("campaigns").select("id").eq("workspace_id", other.workspaceId))).toEqual([]);
  });

  it("lets the next campaign run next to the past without changing it", async () => {
    const past = await rowsOf("metrics_daily", shop.workspaceId);
    await launch(shop, { platforms: ["meta"] });
    const c = (await campaigns()).find((x) => x.is_history)!, ids = must(await admin.from("platform_entities").select("external_id, id").eq("campaign_id", c.id).eq("platform", "meta").eq("level", "ad"));
    const rows = await createDemoBackend().performance(shop.workspaceId, "meta", { level: "ad", externalIds: ids.map((e) => e.external_id), since: c.starts_on!, until: c.ends_on!, granularity: "day", goal: c.goal as "sales" });
    const spend = (id: string, date: string) => Number(past.find((r) => r.entity_id === id && r.date === date)?.spend ?? 0);
    for (const r of rows.slice(0, 20)) expect(r.spend).toBeCloseTo(spend(ids.find((e) => e.external_id === r.externalId)!.id, r.date), 1);
  });
});
