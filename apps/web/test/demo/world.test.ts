import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ok } from "@marketone/core/db";
import type { SimRow } from "@marketone/connectors";
import { createDemoBackend } from "@/server/demo-backend.ts";
import { demoSiteResults } from "@/server/demo/site.ts";
import { demoDb } from "@/server/demo/tables.ts";
import { forgetWorld } from "@/server/demo/world.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { DAY, demoNow, launch, makeShop, setClock, type Launched, type Shop, removeShops } from "./fixture.ts";

const backend = createDemoBackend(), START = new Date("2026-10-05T09:20:00Z");
const on = (n: number) => new Date(START.getTime() + n * DAY);
const numbers = (rows: SimRow[]) => [...rows].sort((a, b) => `${a.externalId}${a.date}`.localeCompare(`${b.externalId}${b.date}`)).map((r) => [r.externalId, r.date, r.spend, r.impressions, r.linkClicks, r.results]);

describe.skipIf(!hasLocalDb)("the demo platforms", () => {
  let shop: Shop, c: Launched;
  const ask = async (s: Shop, l: Launched, until: string, since = "2026-10-01") => backend.performance(s.workspaceId, "meta", { level: "ad", externalIds: l.ads.map((a) => l.entity("meta", "ad", a)), since, until, granularity: "day", goal: "sales" });
  const status = async (s: Shop, l: Launched, level: "campaign" | "group" | "ad", id?: string, platform: "meta" | "tiktok" = "meta") => (await backend.status(s.workspaceId, platform, [l.entity(platform, level, id)]))[0]!;
  const set = async (id: string, values: object) => { ok(await admin.from("platform_entities").update(values as never).eq("external_id", id)); forgetWorld(shop.workspaceId); };

  beforeAll(async () => {
    shop = await makeShop("demo-world", { platforms: ["meta", "tiktok"] });
    await setClock(shop.workspaceId, START);
    c = await launch(shop, { platforms: ["meta", "tiktok"], launchedAt: START });
  });
  afterAll(removeShops);

  it("reviews an ad from the moment it was switched on and then lets it run", async () => {
    expect((await status(shop, c, "ad", c.ads[0])).phase).toBe("submitted");
    const seen = new Set<string>();
    for (const s of [1, 3, 5, 8, 12, 20]) { await setClock(shop.workspaceId, START.getTime() + s * 1000 > 0 ? new Date(START.getTime() + s * 1000) : START); seen.add((await status(shop, c, "ad", c.ads[0])).phase); }
    expect([...seen].at(-1)).toBe("live");
    expect(seen.has("in_review")).toBe(true);
    expect((await status(shop, c, "group", c.groups[0])).phase).toBe("learning");
    expect(await backend.status(shop.workspaceId, "meta", ["nothing-like-this"])).toEqual([]);
  });

  it("gives the same answer for the same question and only grows with time", async () => {
    await setClock(shop.workspaceId, on(4));
    const first = await ask(shop, c, "2026-10-09"), again = await ask(shop, c, "2026-10-09");
    expect(first.length).toBeGreaterThan(8);
    expect(numbers(again)).toEqual(numbers(first));
    await setClock(shop.workspaceId, on(6));
    const later = (await ask(shop, c, "2026-10-08")).filter((r) => r.date <= "2026-10-08"), spend = (rows: SimRow[]) => numbers(rows).map(([id, date, s, i]) => [id, date, s, i]);
    expect(spend(later)).toEqual(spend(first.filter((r) => r.date <= "2026-10-08")));
  });

  it("plays the same way in another workspace with the same seed, and differently with another seed", async () => {
    const run = async (label: string, seed: number) => {
      const s = await makeShop(label, { platforms: ["meta"], seed });
      await setClock(s.workspaceId, START);
      const l = await launch(s, { platforms: ["meta"], launchedAt: START, salt: "same" });
      await setClock(s.workspaceId, on(0.01)); await backend.status(s.workspaceId, "meta", [l.entity("meta", "campaign")]);
      await setClock(s.workspaceId, on(5));
      return numbers(await ask(s, l, "2026-10-10"));
    };
    const [a, b, other] = [await run("demo-seed-a", 99), await run("demo-seed-b", 99), await run("demo-seed-c", 100)];
    expect(b).toEqual(a);
    expect(other).not.toEqual(a);
  });

  it("keeps every past day as it was when a budget changes", async () => {
    await setClock(shop.workspaceId, on(6));
    const before = await ask(shop, c, "2026-10-11");
    for (const g of c.groups) await set(c.entity("meta", "group", g), { daily_budget: 240 });
    const same = await ask(shop, c, "2026-10-11");
    expect(numbers(same)).toEqual(numbers(before));
    await setClock(shop.workspaceId, on(9));
    const after = await ask(shop, c, "2026-10-14"), spend = (rows: SimRow[], day: string) => rows.filter((r) => r.date === day).reduce((s, r) => s + r.spend, 0);
    for (const day of ["2026-10-06", "2026-10-08", "2026-10-10"]) expect(spend(after, day)).toBe(spend(before, day));
    expect(spend(after, "2026-10-13")).toBeGreaterThan(spend(before, "2026-10-10") * 2);
  });

  it("does not mistake its own status answers for somebody's pause", async () => {
    const id = c.entity("meta", "ad", c.ads[0]), events = async () => (await demoDb(admin).from("demo_entity_events").select("kind, platform_entities!inner(external_id)").eq("platform_entities.external_id", id).in("kind", ["paused", "resumed"])).data!.map((e) => e.kind);
    for (const phase of ["in_review", "learning", "live"]) await set(id, { plain_status: phase });
    expect(await events()).toEqual([]);
    await set(c.entity("meta", "group", c.groups[0]), { plain_status: "paused" });
    expect((await status(shop, c, "group", c.groups[0])).phase).toBe("paused");
    expect((await status(shop, c, "ad", c.ads[0])).phase).toBe("live");
    await set(c.entity("meta", "group", c.groups[0]), { plain_status: "learning" });
    expect(["learning", "live"]).toContain((await status(shop, c, "group", c.groups[0])).phase);
    await set(id, { plain_status: "paused" });
    expect((await status(shop, c, "ad", c.ads[0])).phase).toBe("paused");
    expect(await events()).toEqual(["paused"]);
  });

  it("stops spending while an ad is off", async () => {
    await setClock(shop.workspaceId, on(12));
    const rows = await ask(shop, c, "2026-10-17", "2026-10-15"), own = c.entity("meta", "ad", c.ads[0]);
    expect(rows.some((r) => r.externalId === c.entity("meta", "ad", c.ads[1]))).toBe(true);
    expect(rows.some((r) => r.externalId === own)).toBe(false);
  });

  it("counts visits and sales on the shop's own site under the app's own ad ids", async () => {
    const rows = await demoSiteResults({ workspaceId: shop.workspaceId, campaignIds: [c.campaignId], since: "2026-10-06", until: "2026-10-10" });
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every((r) => c.ads.includes(r.adId) && r.visits >= 0)).toBe(true);
    expect(new Set(rows.map((r) => `${r.adId}${r.platform}${r.date}`)).size).toBe(rows.length);
  });

  it("ends everything after the last day", async () => {
    await setClock(shop.workspaceId, on(15));
    expect((await status(shop, c, "campaign")).phase).toBe("ended");
    expect((await status(shop, c, "ad", c.ads[2])).phase).toBe("ended");
    const late = await ask(shop, c, "2026-10-20", "2026-10-19");
    expect(late).toEqual([]);
  });

  it("sends one ad back on the chosen platform, says why, and accepts its replacement", async () => {
    const s = await makeShop("demo-reject", { platforms: ["tiktok"] });
    ok(await admin.from("demo_settings").update({ reject_platform: "tiktok" }).eq("workspace_id", s.workspaceId));
    await setClock(s.workspaceId, START);
    const l = await launch(s, { platforms: ["tiktok"], launchedAt: START }), ids = l.ads.map((a) => l.entity("tiktok", "ad", a));
    await backend.status(s.workspaceId, "tiktok", ids);
    await setClock(s.workspaceId, new Date(START.getTime() + 60_000));
    const first = await backend.status(s.workspaceId, "tiktok", ids), sentBack = first.filter((x) => x.phase === "rejected");
    expect(sentBack).toHaveLength(1);
    expect(sentBack[0]!.reason!.length).toBeGreaterThan(20);
    expect(await backend.status(s.workspaceId, "tiktok", ids)).toEqual(first);

    const { data: entity } = await admin.from("platform_entities").select("*").eq("external_id", sentBack[0]!.externalId).single(), fresh = l.entity("tiktok", "group", l.groups[0]).replace(/\d$/, (d) => String((Number(d) + 1) % 10));
    const { id: _i, created_at: _c, updated_at: _u, ...copy } = entity!;
    ok(await admin.from("platform_entities").insert({ ...copy, external_id: fresh, plain_status: "created" }));
    ok(await admin.from("platform_entities").update({ plain_status: "submitted" }).eq("external_id", fresh));
    await backend.status(s.workspaceId, "tiktok", [fresh]);
    await setClock(s.workspaceId, new Date(START.getTime() + 120_000));
    expect((await backend.status(s.workspaceId, "tiktok", [fresh]))[0]!.phase).not.toBe("rejected");
  });

  it("keeps the hidden numbers away from the people who use the workspace", async () => {
    for (const table of ["sim_ads", "sim_groups", "demo_entity_events", "demo_settings"]) {
      const { data, error } = await (shop.person.db.from as unknown as (t: string) => { select: (c: string) => { limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> } })(table).select("*").limit(1);
      expect(error !== null || data?.length === 0, table).toBe(true);
    }
    expect(await demoNow(shop.workspaceId)).toEqual(on(15));
  });
});
