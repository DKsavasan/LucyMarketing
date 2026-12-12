import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { IntegrationError } from "@marketone/integrations";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";

const sent: { name: string; data: unknown; id?: string }[] = [];
vi.mock("@/inngest/client.ts", () => ({ send: async (name: string, data: unknown, o?: { id?: string }) => { sent.push({ name, data, ...o }); } }));
const sendMemoryRow = vi.fn(async (_: { idempotencyKey: string }) => ({ applied: true, commit: "c1" }));
vi.mock("@/server/integrations.ts", () => ({ integrationsFor: async () => ({ memory: { send: sendMemoryRow } }) }));

describe.skipIf(!hasLocalDb)("server core on the local database", () => {
  let person: Person;
  let ws: string;
  const prefix = `test:${randomUUID()}`;
  beforeAll(async () => { person = await makePerson("core"); ws = person.workspaceId; });
  afterAll(async () => {
    await admin.from("integration_cache").delete().like("key", `${prefix}%`);
    await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", `${prefix}%`);
    await removePeople();
  });

  it("makes one workspace per person, with them as owner", async () => {
    const { rpc } = await import("@/server/rpc.ts");
    const again = await Promise.all([1, 2, 3].map(() => rpc("create_first_workspace", { p_user: person.id, p_name: "x", p_currency: "USD", p_timezone: "UTC", p_settings: {} })));
    expect(new Set(again)).toEqual(new Set([ws]));
    const { data } = await admin.from("workspace_members").select("role, workspace_id").eq("user_id", person.id);
    expect(data).toEqual([{ role: "owner", workspace_id: ws }]);
  });

  it("limits requests per key and says when to come back", async () => {
    const { rateLimit } = await import("@/server/limits.ts");
    const key = `${prefix}:limit`;
    const r = [];
    for (let i = 0; i < 3; i++) r.push(await rateLimit(key, 2, 60));
    expect(r.map((x) => x.allowed)).toEqual([true, true, false]);
    expect(r[2]!.retryAfter).toBeGreaterThan(0);
    expect(r[2]!.retryAfter).toBeLessThanOrEqual(60);
  });

  it("records cost, then stops paid work at the monthly cap and at the campaign cap", async () => {
    const { createDeps } = await import("@/server/deps.ts");
    const deps = createDeps(ws);
    const use = (costUsd: number) => deps.recordUsage({ workspaceId: ws, vendor: "fal", task: "image_draft", modelId: "m", units: { image: 1 }, costUsd, latencyMs: 12.4, cached: false, ok: true });
    await use(3);
    await expect(deps.assertBudget!({ workspaceId: ws })).resolves.toBeUndefined();
    await admin.from("workspaces").update({ monthly_generation_cap_usd: 5 }).eq("id", ws);
    await use(2.5);
    const error = await deps.assertBudget!({ workspaceId: ws }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IntegrationError);
    expect(error).toMatchObject({ kind: "budget", retryable: false });
    expect((error as IntegrationError).plain).toContain("$5");
    await admin.from("workspaces").update({ monthly_generation_cap_usd: 200 }).eq("id", ws);
  });

  it("keeps answers until they expire, and past that in replay mode", async () => {
    const { createDeps } = await import("@/server/deps.ts");
    const { cache } = createDeps(ws);
    await cache.set(`${prefix}:a`, "pano", { hello: 1 }, 60);
    await cache.set(`${prefix}:old`, "pano", ["x"], -5);
    expect(await cache.get(`${prefix}:a`)).toEqual({ hello: 1 });
    expect(await cache.get(`${prefix}:missing`)).toBeNull();
    expect(await cache.get(`${prefix}:old`)).toBeNull();
    const replayer = await makePerson("replay");
    await admin.from("demo_settings").update({ replay_mode: true }).eq("workspace_id", replayer.workspaceId);
    expect(await createDeps(replayer.workspaceId).cache.get(`${prefix}:old`)).toEqual(["x"]);
  });

  it("reads a model row, and explains a missing prompt without naming tables to the user", async () => {
    const { createDeps } = await import("@/server/deps.ts");
    const deps = createDeps(null);
    const { data } = await admin.from("model_registry").select("task").eq("enabled", true).limit(1).maybeSingle();
    if (data) expect((await deps.models.get(data.task as never)).modelId).toBeTruthy();
    const e = (await deps.prompts.get(`${prefix}-none`).catch((x: unknown) => x)) as IntegrationError;
    expect(e).toMatchObject({ kind: "not_configured" });
    expect(e.plain).not.toContain("prompt_templates");
  });

  it("stores media under the workspace, signs links in one go and reuses them", async () => {
    const { putMedia, getMedia, signedUrl, signedUrls } = await import("@/server/media.ts");
    const brandId = randomUUID();
    const bytes = new TextEncoder().encode("a,b\n1,2\n");
    const { path } = await putMedia({ workspaceId: ws, brandId, folder: "reports/../x", bytes, mime: "text/csv; charset=utf-8", name: "My file.csv" });
    expect(path).toBe(`${ws}/${brandId}/reports/file/x/My-file.csv`);
    expect(new TextDecoder().decode((await getMedia(path)).bytes)).toBe("a,b\n1,2\n");
    const links = await signedUrls([path, null, path, `${ws}/nope.png`]);
    expect(Object.keys(links)).toEqual([path]);
    expect(await signedUrl(path)).toBe(links[path]);
    expect((await fetch(links[path]!)).status).toBe(200);
    expect((await fetch(links[path]!.replace(/token=.*/, "token=x"))).ok).toBe(false);
    expect(await signedUrl(null)).toBeNull();
    await expect(putMedia({ workspaceId: ws, brandId, folder: "x", bytes, mime: "text/html" })).rejects.toThrow(/not stored/);
    await admin.storage.from("media").remove([path]);
  });

  it("queues memory rows once per key, marks demo data as simulated and sends them in order", async () => {
    const { enqueueMemory, writeWithMemory } = await import("@/server/outbox.ts");
    const row = (n: number) => ({ workspaceId: ws, kind: "edit" as const, payload: { n }, idempotencyKey: `${prefix}:${n}` });
    await enqueueMemory([row(1), row(2)]);
    await enqueueMemory([row(1)]);
    expect(sent.filter((s) => s.name === "memory/outbox.added")).toHaveLength(2);
    const [changed] = await writeWithMemory([{ table: "workspaces", op: "update", values: { name: "Renamed" }, match: { id: ws } }], [row(3)]);
    expect(changed?.[0]).toMatchObject({ id: ws, name: "Renamed" });
    await expect(writeWithMemory([{ table: "workspaces", op: "update", values: { currency: "nope" }, match: { id: ws } }], [row(4)])).rejects.toThrow();

    const { data } = await admin.from("memory_outbox").select("source, status, idempotency_key").eq("workspace_id", ws).order("seq");
    expect(data).toEqual([1, 2, 3].map((n) => ({ source: "simulated", status: "pending", idempotency_key: `${prefix}:${n}` })));

    const { sendOutboxBatch } = await import("@/server/outbox-sender.ts");
    sendMemoryRow.mockImplementationOnce(async () => ({ applied: true, commit: "c" })).mockImplementationOnce(async () => { throw new Error("memory is down"); });
    await sendOutboxBatch(ws);
    const after = await admin.from("memory_outbox").select("status, attempts, next_attempt_at, error").eq("workspace_id", ws).order("seq");
    expect(after.data?.map((r) => [r.status, r.attempts])).toEqual([["done", 1], ["pending", 1], ["pending", 0]]);
    expect(new Date(after.data![1]!.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 5000);
    sendMemoryRow.mockClear();
    await sendOutboxBatch(ws);
    expect(sendMemoryRow.mock.calls.filter(([c]) => c.idempotencyKey.startsWith(prefix))).toHaveLength(0);
    // Well in the past, because the database's clock can be a little behind this one
    await admin.from("memory_outbox").update({ next_attempt_at: new Date(Date.now() - 60_000).toISOString() }).eq("workspace_id", ws);
    await sendOutboxBatch(ws);
    expect(sendMemoryRow.mock.calls.map(([c]) => c.idempotencyKey).filter((k) => k.startsWith(prefix))).toEqual([`${prefix}:2`, `${prefix}:3`]);
  });

  it("notifies once per key, writes progress and keeps secrets out of the audit log", async () => {
    const { notify } = await import("@/server/notify.ts");
    await notify({ workspaceId: ws, kind: "k", title: "Hello", dedupeKey: "one" });
    await notify({ workspaceId: ws, kind: "k", title: "Hello again", dedupeKey: "one" });
    await notify({ workspaceId: ws, kind: "k", title: "No key" });
    await notify({ workspaceId: ws, kind: "k", title: "No key" });
    const { data } = await admin.from("notifications").select("title").eq("workspace_id", ws);
    expect(data?.map((n) => n.title).sort()).toEqual(["Hello", "No key", "No key"]);

    const { progress } = await import("@/server/progress.ts");
    await progress({ workspaceId: ws, subject: { type: "demo", id: ws }, step: "s", label: "Reading your site" });
    expect((await admin.from("progress_events").select("label, status").eq("workspace_id", ws)).data).toEqual([{ label: "Reading your site", status: "running" }]);

    const { audit } = await import("@/server/audit.ts");
    await audit({ workspaceId: ws, actorId: person.id, action: "x.y", detail: { accessToken: "abc", nested: { password: "p", keep: 1 }, long: "z".repeat(900) } });
    const log = await admin.from("audit_log").select("actor, detail").eq("workspace_id", ws).eq("action", "x.y").single();
    expect(log.data?.actor).toBe("user");
    expect(log.data?.detail).toMatchObject({ accessToken: "[hidden]", nested: { password: "[hidden]", keep: 1 } });
    expect(JSON.stringify(log.data?.detail).length).toBeLessThan(700);
  });

  it("uses the demo clock in demo mode and the real one in live mode", async () => {
    const { sourceFor, workspaceNow } = await import("@/server/clock.ts");
    await admin.from("demo_settings").update({ clock_sim_anchor: "2030-06-01T00:00:00Z", clock_real_anchor: new Date().toISOString() }).eq("workspace_id", ws);
    expect(await sourceFor(ws)).toBe("demo");
    expect((await workspaceNow(ws)).getUTCFullYear()).toBe(2030);
    await admin.from("workspaces").update({ ads_mode: "live" }).eq("id", ws);
    expect(await sourceFor(ws)).toBe("live");
    expect(Math.abs((await workspaceNow(ws)).getTime() - Date.now())).toBeLessThan(5000);
    await admin.from("workspaces").update({ ads_mode: null }).eq("id", ws);
  });
});
