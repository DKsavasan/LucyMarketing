import { browser } from "../support/session.ts";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";

type Row = Record<string, unknown>;
/**
 * The admin tables are shared by everyone who uses this database, so no test may write to them. While `memory.on` is set, reads and
 * writes of the tables named in it go to these lists instead; everything else still reaches the real database.
 */
const memory = vi.hoisted(() => ({ on: false, tables: {} as Record<string, Record<string, unknown>[]>, listed: [] as string[] }));

function fake(table: string) {
  const rows = () => (memory.tables[table] ??= []);
  let run: () => Row[] = rows, from = 0, to = Infinity;
  const tests: ((r: Row) => boolean)[] = [], hit = (r: Row) => tests.every((t) => t(r));
  const q = {
    select: () => q, order: () => q, limit: (n: number) => { to = n - 1; return q; }, range: (a: number, b: number) => { from = a; to = b; return q; },
    eq: (c: string, v: unknown) => { tests.push((r) => r[c] === v); return q; }, is: (c: string, v: null) => { tests.push((r) => (r[c] ?? null) === v); return q; }, in: (c: string, v: unknown[]) => { tests.push((r) => v.includes(r[c])); return q; },
    insert: (v: Row) => { run = () => { const row = { id: table === "audit_log" ? rows().length + 1 : randomUUID(), created_at: new Date().toISOString(), ...v }; rows().push(row); return [row]; }; return q; },
    update: (v: Row) => { run = () => rows().filter(hit).map((r) => Object.assign(r, v)); return q; },
    delete: () => { run = () => { const gone = rows().filter(hit); memory.tables[table] = rows().filter((r) => !hit(r)); return gone; }; return q; },
    maybeSingle: async () => ({ data: run().filter(hit)[0] ?? null, error: null }),
    then: (done: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: structuredClone(run().filter(hit).slice(from, to + 1)), error: null }).then(done),
  };
  return q;
}
vi.mock("@/server/db.ts", async (original) => {
  const real = await original<typeof import("@/server/db.ts")>();
  return { ...real, serviceDb: () => { const db = real.serviceDb(); return memory.on ? new Proxy(db, { get: (t, k) => (k === "from" ? (name: string) => (name in memory.tables ? fake(name) : t.from(name as "ads")) : Reflect.get(t, k)) }) : db; } };
});
vi.mock("@/env.ts", async (original) => {
  const real = await original<typeof import("@/env.ts")>();
  return { ...real, serverEnv: () => ({ ...real.serverEnv(), ADMIN_EMAILS: memory.listed }) };
});

const act = await import("@/server/admin/actions.ts");
const load = await import("@/server/admin/loaders.ts");
const { restoreRow, rowHistory, saveRow } = await import("@/server/admin/edit.ts");
const { placeholdersOf, promptList } = await import("@/server/admin/prompts.ts");
const { checkRow } = await import("@/server/admin/tables.ts");
const { sumBy } = await import("@/server/admin/sum.ts");

const rule = { platform: "meta", api_version: "v27.0", rule_key: "headline_length", level: "ad", goal: null, kind: "max_length", field: "copy.headline", params: { max: 40 }, fix: "shorten", severity: "block", message: "Too long.", question: null, effective_from: null, verified: true, source_url: null, checked_at: "2026-12-01", enabled: true };
const benchmark = { platform: "meta", industry: "all", goal: null, country: "all", metric: "ctr", low: 0.01, mid: 0.012, high: 0.02, unit: "percent", currency: null, derived: false, derivation: null, source: "A report", source_url: "https://example.com", published_on: "2026-01-01", checked_at: "2026-12-01" };
const wrong = (name: Parameters<typeof checkRow>[0], row: Row) => { const c = checkRow(name, row); return c.ok ? null : c.issues[0]!.path; };

describe("what an admin row may hold", () => {
  it("checks the numbers inside a platform limit against its kind", () => {
    expect(wrong("platform_rules", rule)).toBeNull();
    expect(wrong("platform_rules", { ...rule, params: { min: 4 } })).toBe("params.max");
    expect(wrong("platform_rules", { ...rule, kind: "made_up" })).toBe("kind");
    expect(wrong("platform_rules", { ...rule, kind: "forbid_pattern", params: { pattern: "([", what: "brackets" } })).toBe("params.pattern");
    expect(wrong("platform_rules", { ...rule, id: "x" })).toBe("id");
  });
  it("catches benchmarks in the wrong unit or order", () => {
    expect(wrong("benchmarks", benchmark)).toBeNull();
    expect(wrong("benchmarks", { ...benchmark, low: 0.5 })).toBe("low");
    expect(wrong("benchmarks", { ...benchmark, low: 1, mid: 1.2, high: 2 })).toBe("mid");
    expect(wrong("benchmarks", { ...benchmark, currency: "USD" })).toBe("currency");
  });
  it("checks metric names, models and patterns", () => {
    const map = { platform: "meta", api_version: "v27.0", goal: null, source_field: "spend", target_field: "spend", divisor: 1, verified: true, note: null, source_url: null, checked_at: null };
    expect(wrong("metric_map", map)).toBeNull();
    expect(wrong("metric_map", { ...map, target_field: "money" })).toBe("target_field");
    expect(wrong("metric_map", { ...map, divisor: 0 })).toBe("divisor");
    expect(wrong("banned_phrases", { phrase: "(", kind: "pattern", scope: "generic", reason: null })).toBe("phrase");
    const model = { task: "copy", provider: "anthropic", model_id: "m", params: {}, price: { unit: "tokens", input: 1, output: 2 }, fallback_provider: "openai", fallback_model_id: null, fallback_params: null, enabled: true, checked_at: "2026-12-01" };
    expect(wrong("model_registry", model)).toBe("fallback_model_id");
  });
  it("finds placeholders the way the app fills them in", () => {
    expect(placeholdersOf("For {{brand}} and {{ goal }}", "{{brand}} {single}")).toEqual(["brand", "goal"]);
  });
  it("adds usage up and averages waiting time over calls that really happened", () => {
    const line = { workspace_id: null, campaign_id: null, day: null, vendor: "llm", task: "copy", model_id: "a", calls: 2, failed: 0, cached: 0, cost_usd: 0.5, avg_latency_ms: 1000 };
    const [sum] = sumBy([line, { ...line, model_id: "b", calls: 4, cached: 2, failed: 1, cost_usd: 0.25, avg_latency_ms: 3000 }] as never, (r) => r.task!);
    expect(sum).toMatchObject({ key: "copy", calls: 6, failed: 1, cached: 2, costUsd: 0.75, avgMs: 2000 });
  });
});

describe.skipIf(!hasLocalDb)("admin", () => {
  let boss: Person, other: Person;
  beforeAll(async () => { boss = await makePerson("admin"); other = await makePerson("not-admin"); });
  beforeEach(() => { memory.listed = [boss.email]; memory.on = false; memory.tables = {}; });
  afterAll(async () => { memory.on = false; await removePeople(); });

  it("does not exist for anyone who is not listed, even the owner of a workspace", async () => {
    await browser.signIn(other);
    memory.tables = { platform_rules: [], audit_log: [], prompt_templates: [] }; memory.on = true;
    expect(await act.saveAdminRow({ table: "platform_rules", id: null, values: rule })).toMatchObject({ ok: false, error: { message: expect.stringContaining("could not be found") } });
    expect(await act.savePrompt({ key: "copy", system: "x".repeat(30), template: "y".repeat(30), activate: true })).toMatchObject({ ok: false });
    expect(await act.retryMemory({ workspaceId: boss.workspaceId })).toMatchObject({ ok: false });
    expect(await act.rebuildWorkspaceMemory({ workspaceId: boss.workspaceId })).toMatchObject({ ok: false });
    for (const run of [() => load.adminHome(), () => load.adminTable("platform_rules"), () => load.adminPrompts(), () => load.adminPrompt("copy"), () => load.adminUsage(), () => load.adminOutbox(), () => load.adminRuns(), () => load.adminRun("campaign", randomUUID())]) await expect(run()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(memory.tables).toEqual({ platform_rules: [], audit_log: [], prompt_templates: [] });
  });

  it("adds, changes, removes and puts back a row, with a record of each step", async () => {
    await browser.signIn(boss);
    memory.tables = { platform_rules: [], audit_log: [] }; memory.on = true;
    expect(await act.saveAdminRow({ table: "platform_rules", id: null, values: { ...rule, params: { max: "forty" } } })).toMatchObject({ ok: false, error: { field: "params.max" } });
    expect(memory.tables.platform_rules).toEqual([]);
    const made = await act.saveAdminRow({ table: "platform_rules", id: null, values: rule });
    if (!made.ok) throw new Error(made.error.message);
    expect(await act.saveAdminRow({ table: "platform_rules", id: made.data.id, values: { ...rule, params: { max: 60 } } })).toMatchObject({ ok: true, data: { values: { params: { max: 60 } } } });
    const [changed] = (await rowHistory({ table: "platform_rules" })).filter((h) => h.kind === "changed");
    expect(changed).toMatchObject({ by: boss.email, fields: ["params"], canRestore: true });
    expect(await act.restoreAdminRow({ changeId: changed!.id })).toEqual({ ok: true, data: { table: "platform_rules" } });
    expect(memory.tables.platform_rules).toMatchObject([{ params: { max: 40 } }]);
    expect(await act.removeAdminRow({ table: "platform_rules", id: made.data.id })).toMatchObject({ ok: true });
    expect(memory.tables.platform_rules).toEqual([]);
    const removed = (await rowHistory({ table: "platform_rules" })).find((h) => h.kind === "removed")!;
    expect(await act.restoreAdminRow({ changeId: removed.id })).toMatchObject({ ok: true });
    expect(memory.tables.platform_rules).toHaveLength(1);
  });

  it("raises the version of a framework, keeps its key, and refuses to delete it", async () => {
    const framework = { key: "my_way", name: "My way", description: "d", when_to_use: "w", slots: [{ key: "offer", ask: "What", source: "fact", required: true }], hook_types: ["question"], best_goals: ["sales"], best_platforms: ["meta"], example: null, enabled: true }, by = { userId: boss.id, workspaceId: boss.workspaceId };
    memory.tables = { frameworks: [{ ...framework, version: 3 }], audit_log: [] }; memory.on = true;
    await saveRow("frameworks", { key: "my_way" }, { ...framework, name: "Better" }, by);
    expect(memory.tables.frameworks).toMatchObject([{ name: "Better", version: 4 }]);
    await expect(saveRow("frameworks", { key: "my_way" }, { ...framework, key: "new_key" }, by)).rejects.toThrow("cannot change");
    await browser.signIn(boss);
    expect(await act.removeAdminRow({ table: "frameworks", id: { key: "my_way" } })).toMatchObject({ ok: false });
    await expect(restoreRow(999, by)).rejects.toThrow("no earlier version");
  });

  it("never edits a phrase that belongs to one workspace", async () => {
    const id = randomUUID(), mine = { id, workspace_id: other.workspaceId, phrase: "theirs", kind: "phrase", scope: "generic", reason: null };
    memory.tables = { banned_phrases: [mine], audit_log: [] }; memory.on = true;
    await browser.signIn(boss);
    expect(await act.saveAdminRow({ table: "banned_phrases", id: { id }, values: { phrase: "x", kind: "phrase", scope: "generic", reason: null } })).toMatchObject({ ok: false });
    expect(await act.removeAdminRow({ table: "banned_phrases", id: { id } })).toMatchObject({ ok: false });
    expect(memory.tables.banned_phrases).toEqual([mine]);
  });

  it("refuses a prompt that lost a placeholder or asks for a new one", async () => {
    await browser.signIn(boss);
    const version = { id: randomUUID(), key: "copy", version: 1, task: "copy", system: "You write for {{brand}}, plainly.", template: "Write about {{offer}}.", active: true, notes: null, created_at: new Date().toISOString() };
    memory.tables = { prompt_templates: [version], audit_log: [] }; memory.on = true;
    const save = (system: string, template: string) => act.savePrompt({ key: "copy", system, template, activate: true });
    expect(await save("You write for the brand, plainly.", version.template)).toMatchObject({ ok: false, error: { message: expect.stringContaining("{{brand}}") } });
    expect(await save(version.system, "Write about {{offer}} and {{weather}}.")).toMatchObject({ ok: false, error: { message: expect.stringContaining("{{weather}}") } });
    expect(await save(version.system, version.template)).toMatchObject({ ok: false, error: { message: expect.stringContaining("Nothing changed") } });
    expect(await act.activatePrompt({ key: "copy", version: 9 })).toMatchObject({ ok: false });
  });

  it("shows costs, runs and memory, and queues failed memory rows again", async () => {
    await browser.signIn(boss);
    const ws = boss.workspaceId, brand = randomUUID(), at = (s: number) => new Date(Date.now() - s * 1000).toISOString();
    ok(await admin.from("brands").insert({ id: brand, workspace_id: ws, name: "Tidewell", url: "https://example.com", status: "ready" } as never));
    ok(await admin.from("progress_events").insert([["read", "Reading your website", "running", 60], ["read", "Read 12 pages", "done", 40], ["card", "Writing the summary", "running", 39], ["card", "We could not finish the summary", "failed", 30]].map(([step, label, status, ago]) => ({ workspace_id: ws, subject_type: "brand", subject_id: brand, step, label, status, created_at: at(ago as number) })) as never));
    ok(await admin.from("memory_outbox").insert({ workspace_id: ws, source: "simulated", kind: "insight", idempotency_key: `t:${randomUUID()}`, payload: {}, status: "failed", attempts: 9, error: "No answer" } as never));

    const run = (await load.adminRuns({ days: 1, workspaceId: ws }))[0]!;
    expect(run).toMatchObject({ type: "brand", id: brand, name: "Tidewell", failed: 1 });
    expect((await load.adminRun("brand", brand))!.steps).toMatchObject([{ step: "read", label: "Read 12 pages", status: "done" }, { step: "card", status: "failed" }]);
    expect(await load.adminRun("brand", "nonsense")).toBeNull();

    expect((await load.adminOutbox()).workspaces.find((w) => w.workspaceId === ws)).toMatchObject({ failed: 1, lastError: "No answer" });
    expect(await act.retryMemory({ workspaceId: ws })).toMatchObject({ ok: true, data: { queued: 1 } });
    expect(must(await admin.from("memory_outbox").select("status").eq("workspace_id", ws))).not.toContainEqual({ status: "failed" });

    const home = await load.adminHome();
    expect(home.tables.every((t) => t.rows > 0)).toBe(true);
    expect(home.prompts).toBe((await promptList()).length);
    expect(home.usage.byVendor.reduce((s, v) => s + v.costUsd, 0)).toBeCloseTo(home.usage.totalUsd);
    expect(await load.adminTable("ad_connections")).toBeNull();
    expect((await load.adminTable("frameworks"))!.rates).not.toBeNull();
  });
});
