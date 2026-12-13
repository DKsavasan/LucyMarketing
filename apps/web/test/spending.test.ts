import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "./support/session.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";

/** `cap` stands in for the daily limit for this file alone: the row itself is shared with everyone who uses this database. */
const site = vi.hoisted(() => ({ cap: null as number | null, doubles: false }));
vi.mock("@/env.ts", async (load) => { const real = await load<typeof import("@/env.ts")>(); return { ...real, serverEnv: () => ({ ...real.serverEnv(), INTEGRATION_DOUBLES: site.doubles }) }; });
vi.mock("@/server/rpc.ts", async (load) => {
  const real = await load<typeof import("@/server/rpc.ts")>();
  return { ...real, rpc: async (name: "site_spending", args: Record<string, never>) => { const r = await real.rpc(name, args); return name === "site_spending" && site.cap !== null ? r.map((x) => ({ ...x, daily_cap: site.cap! })) : r; } };
});
const reported = vi.hoisted(() => [] as string[]);
const sent: string[] = [];
vi.mock("@/inngest/client.ts", () => ({ send: async (name: string) => { sent.push(name); } }));
vi.mock("@/server/report.ts", () => ({ reportError: (e: unknown) => { reported.push(String(e)); } }));

const { createDeps } = await import("@/server/deps.ts");
const { DAY_REACHED, siteSpending, unitPrice } = await import("@/server/spending.ts");
const { rpc } = await import("@/server/rpc.ts");
const sql = (query: string): string => execFileSync("docker", ["exec", "-i", "supabase_db_marketone", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-AtXq"], { input: query, encoding: "utf8" }).trim();

describe.skipIf(!hasLocalDb)("what the site may spend", () => {
  let person: Person;
  const spend = (workspaceId: string | null, costUsd: number) => createDeps(workspaceId).recordUsage({ workspaceId, vendor: "llm", task: "copy", modelId: "m", units: {}, costUsd, latencyMs: 1, cached: false, ok: true });
  const check = (workspaceId: string | null) => createDeps(workspaceId).assertBudget!({ workspaceId }).then(() => "open", (e: { kind: string; plain: string }) => `${e.kind}: ${e.plain}`);
  const month = async (workspaceId: string) => Number((await rpc("generation_spend", { p_workspace: workspaceId, p_campaign: null }))[0]!.workspace_month);
  beforeAll(async () => { person = await makePerson("spend"); });
  beforeEach(() => { site.cap = null; site.doubles = false; sent.length = 0; browser.clear(); });
  afterAll(removePeople);

  it("starts a new workspace with the limit from the table", async () => {
    const { newWorkspaceMonth, maxWorkspaceMonth, dailyCap } = await siteSpending();
    expect(dailyCap).toBeGreaterThan(0);
    expect(newWorkspaceMonth).toBeLessThanOrEqual(maxWorkspaceMonth);
    const { data } = await admin.from("workspaces").select("monthly_generation_cap_usd").eq("id", person.workspaceId).single();
    expect(Number(data!.monthly_generation_cap_usd)).toBe(newWorkspaceMonth);
  });

  it("stops every paid call once the day's limit is reached, for work without a workspace too, and says so once to whoever runs the site", async () => {
    const before = (await siteSpending()).spentToday;
    await spend(person.workspaceId, 1.25);
    expect((await siteSpending()).spentToday).toBeGreaterThanOrEqual(before + 1.25);
    expect(await check(person.workspaceId)).toBe("open");
    site.cap = 1;
    expect(await check(person.workspaceId)).toBe(`budget: ${DAY_REACHED}`);
    expect(await check(null)).toBe(`budget: ${DAY_REACHED}`);
    expect(reported.filter((r) => r.includes("daily limit"))).toHaveLength(1);
    // Free stand-ins are never held back by it
    site.doubles = true;
    expect(await check(person.workspaceId)).toBe("open");
  });

  it("tells people at once when they press a button that would start paid work", async () => {
    await browser.signIn(person);
    site.cap = 0;
    const brand = await import("@/server/brand/actions.ts");
    expect(await brand.startScan({ url: "https://example.com" })).toMatchObject({ ok: false, error: { message: DAY_REACHED } });
    const { data: shop } = await admin.from("brands").insert({ workspace_id: person.workspaceId, name: "Test", url: "https://example.com" }).select("id").single();
    expect(await brand.rescanBrand({})).toMatchObject({ ok: false, error: { message: DAY_REACHED } });
    expect(await brand.refreshMarket({})).toMatchObject({ ok: false, error: { message: DAY_REACHED } });
    const { startCampaign } = await import("@/server/plan/pipeline.ts");
    await expect(startCampaign({ workspaceId: person.workspaceId, brandId: shop!.id, request: "Sell more cups" })).rejects.toThrow(DAY_REACHED);
    expect(sent).toEqual([]);
    expect((await admin.from("campaigns").select("id").eq("workspace_id", person.workspaceId)).data).toEqual([]);
  });

  it("never lets a workspace spend more in a month than the table allows, whatever its own limit says", async () => {
    const other = await makePerson("cap"), { maxWorkspaceMonth } = await siteSpending();
    await admin.from("workspaces").update({ monthly_generation_cap_usd: 99_000 }).eq("id", other.workspaceId);
    await spend(other.workspaceId, maxWorkspaceMonth);
    site.cap = 1_000_000;
    expect(await check(other.workspaceId)).toContain("It starts again on the 1st.");
    await admin.from("workspaces").update({ monthly_generation_cap_usd: 5 }).eq("id", other.workspaceId);
    expect(await check(other.workspaceId)).toContain("An owner or admin can raise it in Settings.");
  });

  it("does not start a new budget when someone deletes their workspace and makes another", async () => {
    const other = await makePerson("again");
    await spend(other.workspaceId, 7);
    const today = (await siteSpending()).spentToday;
    await admin.from("workspaces").delete().eq("id", other.workspaceId);
    expect((await siteSpending()).spentToday).toBeGreaterThanOrEqual(today);
    const next = await rpc("create_first_workspace", { p_user: other.id, p_name: "Again", p_currency: "USD", p_timezone: "UTC", p_settings: {} });
    expect(next).not.toBe(other.workspaceId);
    expect(await month(next)).toBe(7);
    expect(await month(person.workspaceId)).toBe(1.25);
    sql(`delete from public.spending_days where workspace_id = '${other.workspaceId}'`);
  });

  it("still counts what a job cost when the ad or the workspace is deleted while it runs", async () => {
    const other = await makePerson("gone"), gone = "00000000-0000-4000-8000-000000000001", before = (await siteSpending()).spentToday, task = `test-gone-${other.id}`;
    const record = (workspaceId: string) => createDeps(workspaceId).recordUsage({ workspaceId, campaignId: gone, adId: gone, vendor: "fal", task, modelId: "m", units: {}, costUsd: 0.5, latencyMs: 1, cached: false, ok: true });
    await record(other.workspaceId);
    expect(await month(other.workspaceId)).toBe(0.5);
    await record(gone);
    expect((await siteSpending()).spentToday).toBeGreaterThanOrEqual(before + 1);
    sql(`delete from public.usage_costs where task = '${task}'; update public.spending_days set cost_usd = cost_usd - 0.5 where workspace_id = '00000000-0000-0000-0000-000000000000' and day = (now() at time zone 'UTC')::date`);
  });

  it("puts a price on website reading, and none on what has no row", async () => {
    expect(await unitPrice("firecrawl", "credits")).toBeGreaterThan(0);
    expect(await unitPrice("firecrawl", "results")).toBeNull();
    expect(await unitPrice("memory", "credits")).toBeNull();
  });

  it("counts a missing settings row as a limit of nothing", () => {
    expect(sql("begin; delete from public.spending_limits; select daily_cap, max_workspace_month, new_workspace_month from public.site_spending(); rollback;")).toBe("0|0|0");
  });
});
