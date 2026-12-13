import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { pullMetrics } from "@/server/results/pull.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { launch, makeShop, setClock, useFigures, type Shop, removeShops } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("@/server/demo/learning.ts", () => ({ scoreOutcomes: async () => undefined }));
const { seedHistory } = await import("@/server/demo/history.ts");
const { askForHistory, clearFiles, resetWorkspace } = await import("@/server/demo/reset.ts");
const { demoSettings } = await import("@/server/demo/settings.ts");

type Count = { count: number | null; error: { message: string } | null };
const from = (table: string) => (admin.from as unknown as (t: string) => { select: (c: string, o: object) => { eq: (c: string, v: string) => PromiseLike<Count> } })(table);
async function leftovers(workspaceId: string): Promise<Record<string, number>> {
  const tables = ["campaigns", "audience_groups", "campaign_platforms", "campaign_reviews", "breakdown_rollup_daily", "budget_allocations", "concepts", "ads", "assets", "ad_edits", "design_references", "brox_studies", "judge_scores", "platform_entities", "publish_runs", "publish_steps", "metric_pulls", "metrics_raw", "metrics_daily", "metrics_hourly", "metric_breakdowns_daily", "metric_reach", "site_results_daily",
    "metrics_rollup_daily", "insights", "suggested_actions", "outcomes", "lessons", "judge_grades", "digests", "memory_outbox", "sim_ads", "sim_groups", "demo_entity_events", "notifications", "ad_connections", "setup_progress", "products", "facts", "personas", "brand_assets", "brands", "result_labels", "budget_reviews", "phrases", "progress_events", "web_pages", "competitors"];
  const rows = await Promise.all(tables.map(async (t) => { const r = await from(t).select("workspace_id", { count: "exact", head: true }).eq("workspace_id", workspaceId); if (r.error) throw new Error(`${t}: ${r.error.message}`); return [t, r.count ?? 0] as const; }));
  return Object.fromEntries(rows.filter(([, n]) => n > 0));
}

describe.skipIf(!hasLocalDb)("starting over", () => {
  let shop: Shop, other: Shop;
  beforeAll(async () => {
    [shop, other] = [await makeShop("demo-reset", { platforms: ["meta"], photo: true }), await makeShop("demo-reset-other", { platforms: ["meta"] })];
    for (const s of [shop, other]) {
      await setClock(s.workspaceId, new Date(Date.now() + 3 * 86_400_000), 1);
      const c = await launch(s, { platforms: ["meta"], launchedAt: new Date() });
      useFigures();
      await pullMetrics({ workspaceId: s.workspaceId, campaignId: c.campaignId, kind: "daily", since: new Date().toISOString().slice(0, 10), until: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) });
    }
    await seedHistory(shop);
    ok(await admin.from("banned_phrases").insert({ workspace_id: shop.workspaceId, phrase: "demo reset test", kind: "phrase", scope: "generic", reason: "Learned", learned_from: "edit" }));
  }, 120_000);
  afterAll(removeShops);

  it("removes campaigns, results and lessons, and keeps the account and the brand", async () => {
    const before = await leftovers(shop.workspaceId), theirs = await leftovers(other.workspaceId);
    expect(before.metrics_daily).toBeGreaterThan(10);
    const gone = await resetWorkspace(shop.workspaceId, { keepScan: true, keepConnections: true });
    expect(gone.campaigns).toBe(before.campaigns);
    const left = await leftovers(shop.workspaceId);
    expect(Object.keys(left).sort()).toEqual(["ad_connections", "brand_assets", "brands", "facts", "personas", "products", "setup_progress"]);
    for (const t of Object.keys(left)) expect(left[t], t).toBe(before[t]);
    // Nobody else's workspace is touched
    expect(await leftovers(other.workspaceId)).toEqual(theirs);
    expect(must(await admin.from("banned_phrases").select("id").eq("workspace_id", shop.workspaceId))).toEqual([]);
  });

  it("puts the clock back to now, keeps the seed, and can be done twice", async () => {
    const s = await demoSettings(shop.workspaceId);
    expect(s).toMatchObject({ seed: 4711, run: null, historyPlan: null, historySeeded: false, clockSpeed: 1 });
    expect(Math.abs(Date.parse(must(await admin.rpc("demo_now", { p_workspace: shop.workspaceId }))) - Date.now())).toBeLessThan(30_000);
    expect(await resetWorkspace(shop.workspaceId, { keepScan: true, keepConnections: true })).toEqual({ campaigns: 0, lessons: 0 });
  });

  it("deletes the files of ads that are gone and nothing else", async () => {
    const folder = `${shop.workspaceId}/${shop.brandId}`;
    expect(must(await admin.storage.from("media").list(`${folder}/ads`)).length).toBeGreaterThan(5);
    expect(await clearFiles(shop.workspaceId)).toBeGreaterThan(5);
    expect(must(await admin.storage.from("media").list(`${folder}/ads`))).toEqual([]);
    expect(must(await admin.storage.from("media").list(`${folder}/photos`))).toHaveLength(1);
    expect(await clearFiles(shop.workspaceId)).toBe(0);
  });

  it("brings the past back only when somebody had asked for one", async () => {
    sent.length = 0;
    expect(await askForHistory(shop.workspaceId, "run-0")).toBe(false);
    ok(await admin.from("demo_settings").update({ account_profile: { age: "established", past: true } }).eq("workspace_id", shop.workspaceId));
    expect(await askForHistory(shop.workspaceId, "run-1")).toBe(true);
    expect(sent).toEqual([{ name: "demo/history.requested", data: { workspaceId: shop.workspaceId, brandId: shop.brandId } }]);
    ok(await admin.from("demo_settings").update({ account_profile: { age: "new", past: true } }).eq("workspace_id", shop.workspaceId));
    expect(await askForHistory(shop.workspaceId, "run-2")).toBe(false);
  });

  it("can also forget the website and the accounts", async () => {
    await resetWorkspace(shop.workspaceId, { keepScan: false, keepConnections: false });
    expect(Object.keys(await leftovers(shop.workspaceId))).toEqual(["brands"]);
    expect(must(await admin.from("brands").select("status, card, name").eq("id", shop.brandId).single())).toMatchObject({ status: "scanning", card: null });
  });
});
