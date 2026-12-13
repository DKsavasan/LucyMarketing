import { createHash, createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "./support/session.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";

const sent: { name: string; data: Record<string, unknown>; id?: string }[] = [];
let sendFails = false;
vi.mock("@/inngest/client.ts", () => ({ send: async (name: string, data: Record<string, unknown>, o?: { id?: string }) => { if (sendFails) throw new Error("queue down"); sent.push({ name, data, ...o }); } }));
const site = vi.hoisted(() => ({ admins: [] as string[] }));
vi.mock("@/env.ts", async (load) => { const real = await load<typeof import("@/env.ts")>(); return { ...real, serverEnv: () => ({ ...real.serverEnv(), ADMIN_EMAILS: site.admins }) }; });
vi.mock("@/server/report.ts", () => ({ reportError: () => {} }));

const SECRET = `test-${randomUUID()}`;
const run = randomUUID();
vi.stubEnv("FIRECRAWL_WEBHOOK_SECRET", SECRET);
vi.stubEnv("INTEGRATION_DOUBLES", "1");

describe.skipIf(!hasLocalDb)("routes", () => {
  let person: Person;
  beforeAll(async () => { person = await makePerson("routes"); });
  beforeEach(() => { sent.length = 0; sendFails = false; browser.clear(); });
  afterAll(async () => {
    await admin.from("webhook_events").delete().like("event_id", `%${run}%`);
    await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", `%${person.id}%`);
    const { data } = await admin.storage.from("media").list(`${person.workspaceId}`, { limit: 100 });
    for (const folder of data ?? []) {
      const uploads = await admin.storage.from("media").list(`${person.workspaceId}/${folder.name}/uploads`);
      await admin.storage.from("media").remove((uploads.data ?? []).map((f) => `${person.workspaceId}/${folder.name}/uploads/${f.name}`));
    }
    await removePeople();
  });

  describe("firecrawl webhook", () => {
    const post = async (body: string, signature?: string) => {
      const { POST } = await import("@/app/api/webhooks/firecrawl/route.ts");
      const r = await POST(new Request("http://localhost/x", { method: "POST", body, headers: signature ? { "x-firecrawl-signature": signature } : {} }));
      return [r.status, await r.json()] as const;
    };
    const sign = (body: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    const body = JSON.stringify({ id: run, type: "crawl.page", success: true, metadata: { brandId: "b1" } });
    const stored = async () => (await admin.from("webhook_events").select("event_id").like("event_id", `${run}%`)).data!.length;

    it("turns away a missing, wrong or altered signature and keeps nothing", async () => {
      expect((await post(body))[0]).toBe(401);
      expect((await post(body, sign(body, "another secret")))[0]).toBe(401);
      expect((await post(body.replace("true", "false"), sign(body)))[0]).toBe(401);
      expect(sent).toEqual([]);
      expect(await stored()).toBe(0);
    });

    it("gives a delivery back when the queue is down, then takes it once", async () => {
      sendFails = true;
      expect((await post(body, sign(body)))[0]).toBe(503);
      expect(await stored()).toBe(0);
      sendFails = false;
      expect(await post(body, sign(body))).toEqual([200, { ok: true }]);
      expect(await post(body, sign(body))).toEqual([200, { duplicate: true }]);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ name: "firecrawl/webhook.received", data: { jobId: run, type: "crawl.page", success: true, metadata: { brandId: "b1" } } });
    });

    it("answers 400 to a signed body it cannot read", async () => {
      expect((await post("{", sign("{")))[0]).toBe(400);
    });
  });

  it("turns away a fal webhook without a valid signature", async () => {
    const { POST } = await import("@/app/api/webhooks/fal/route.ts");
    const body = JSON.stringify({ request_id: run, status: "OK", payload: {} });
    const post = async (headers: Record<string, string>) => (await POST(new Request("http://localhost/x", { method: "POST", body, headers }))).status;
    expect(await post({})).toBe(401);
    expect(await post({ "x-fal-webhook-request-id": run, "x-fal-webhook-user-id": "u", "x-fal-webhook-timestamp": String(Math.floor(Date.now() / 1000)), "x-fal-webhook-signature": createHash("sha256").update(body).digest("hex") })).toBe(401);
    expect(sent).toEqual([]);
  });

  describe("picture upload", () => {
    const upload = async (file: Blob | null, fields: Record<string, string> = {}) => {
      const { POST } = await import("@/app/api/media/route.ts");
      const form = new FormData();
      if (file) form.set("file", file, "photo.png");
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      const r = await POST(new Request("http://localhost/api/media", { method: "POST", body: form }));
      return [r.status, (await r.json()) as Record<string, unknown>] as const;
    };
    const picture = async () => new Blob([new Uint8Array(await sharp({ create: { width: 64, height: 48, channels: 3, background: "#336699" } }).png().toBuffer())], { type: "image/png" });

    it("needs a signed-in person with a brand, a real picture and their own product", async () => {
      expect((await upload(await picture()))[0]).toBe(401);
      await browser.signIn(person);
      expect((await upload(await picture()))[0]).toBe(400);
      await admin.from("brands").insert({ workspace_id: person.workspaceId, name: "Test" });
      expect((await upload(null))[1]).toMatchObject({ error: { field: "file" } });
      expect((await upload(new Blob(["<script>"], { type: "image/png" })))[1]).toMatchObject({ error: { field: "file" } });
      expect((await upload(await picture(), { productId: randomUUID() }))[1]).toMatchObject({ error: { field: "productId" } });
    });

    it("stores the picture and gives back a link that opens", async () => {
      await browser.signIn(person);
      const [status, made] = await upload(await picture(), { kind: "person" });
      expect(status).toBe(200);
      expect(made).toMatchObject({ mime: "image/jpeg", width: 64, height: 48, kind: "person" });
      expect((await fetch(String(made.url))).status).toBe(200);
      const { data } = await admin.from("brand_assets").select("consent, storage_path").eq("id", String(made.id)).single();
      expect(data).toEqual({ consent: false, storage_path: made.path });
    });
  });

  it("keeps the fal proxy to uploads by the people who run the site", async () => {
    const { POST } = await import("@/app/api/fal/proxy/route.ts");
    const call = async (target: string) => (await POST(new NextRequest("http://localhost/api/fal/proxy", { method: "POST", body: "{}", headers: { "x-fal-target-url": target, "content-type": "application/json" } }))).status;
    const http = vi.spyOn(globalThis, "fetch");
    expect(await call("https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3")).toBe(401);
    await browser.signIn(person);
    expect(await call("https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3")).toBe(404);
    expect(http.mock.calls.filter(([u]) => /fal/.test(String(u)))).toEqual([]);
    site.admins = [person.email.toLowerCase()];
    for (const target of ["https://fal.run/fal-ai/some-model", "https://queue.fal.run/fal-ai/some-model", "https://evil.example/storage/upload/initiate?storage_type=fal-cdn-v3"]) {
      http.mockClear();
      expect(await call(target), target).toBeGreaterThanOrEqual(400);
      expect(http.mock.calls.filter(([u]) => /fal|evil/.test(String(u))), target).toEqual([]);
    }
    http.mockRestore();
    site.admins = [];
  });

  it("stops reading a body that is too large, even when the sender does not say how large it is", async () => {
    const endless = (max: number) => { let sentBytes = 0; const piece = new Uint8Array(1024 * 1024); return { sent: () => sentBytes, body: new ReadableStream<Uint8Array>({ pull(c) { if (sentBytes > max) { c.close(); return; } sentBytes += piece.byteLength; c.enqueue(piece); } }) }; };
    const post = async (path: string, handle: (r: Request) => Promise<Response>, headers: Record<string, string>) => {
      const source = endless(60 * 1024 * 1024);
      const r = await handle(new Request(`http://localhost${path}`, { method: "POST", body: source.body, headers, duplex: "half" } as RequestInit));
      return { status: r.status, mb: source.sent() / 1024 / 1024, text: await r.text() };
    };
    const hook = await post("/api/webhooks/firecrawl", (await import("@/app/api/webhooks/firecrawl/route.ts")).POST, {});
    expect(hook.status).toBe(413);
    expect(hook.mb).toBeLessThan(14);
    await browser.signIn(person);
    const picture = await post("/api/media", (await import("@/app/api/media/route.ts")).POST, { "content-type": "multipart/form-data; boundary=x" });
    expect(picture.status).toBe(400);
    expect(picture.text).toContain("larger than");
    expect(picture.mb).toBeLessThan(20);
  });

  it("reports health without showing any value", async () => {
    const { GET } = await import("@/app/api/health/route.ts");
    const r = await GET();
    const text = await r.text();
    expect(r.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ checks: { database: { ok: true } }, missingKeys: [] });
    expect(text).not.toContain(process.env.SUPABASE_SERVICE_ROLE_KEY!);
  });
});
