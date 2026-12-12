import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createMemory } from "../src/memory.ts";
import { webConfig, webDeps } from "./support/deps.ts";

type Call = { method: string; url: URL; body: Record<string, unknown> | null; auth: string | undefined };
let calls: Call[];
let answer: (c: Call) => { status?: number; body: unknown };
let memoryUrl: string;
let stop: () => void;

beforeEach(async () => {
  calls = [];
  const http = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => { text += c; }).on("end", () => {
      const call = { method: req.method!, url: new URL(req.url!, "http://x"), body: text ? JSON.parse(text) : null, auth: req.headers.authorization };
      calls.push(call);
      const { status = 200, body } = answer(call);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  memoryUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}/`;
  stop = () => { http.closeAllConnections(); http.close(); };
});
afterEach(() => stop());

const client = (over = {}) => createMemory(webConfig({ memoryUrl, ...over }), webDeps());
const message = { idempotencyKey: "k1", workspaceId: "ws1", source: "simulated" as const, payload: { a: 1 }, occurredAt: "2026-12-12T10:00:00.000Z" };

it("sends each kind to its own address with the same envelope", async () => {
  answer = () => ({ body: { applied: true, commit: "abc" } });
  const m = client();
  for (const kind of ["lineage", "platform_ads", "brand", "outcome", "brox_run", "insight", "edit"]) expect(await m.send({ ...message, kind })).toEqual({ applied: true, commit: "abc" });
  expect(calls.map((c) => c.url.pathname)).toEqual(["/lineage", "/platform-ads", "/brand", "/outcome", "/brox-run", "/insight", "/edit"]);
  expect(calls[0]).toMatchObject({ method: "POST", auth: "Bearer memory-token", body: message });
  expect(Object.keys(calls[0]!.body!).sort()).toEqual(["idempotencyKey", "occurredAt", "payload", "source", "workspaceId"]);
  await expect(m.send({ ...message, kind: "other" })).rejects.toMatchObject({ kind: "invalid_input" });
});

it("recalls with a query string and checks the answer", async () => {
  const body = { branch: "demo", adsSeen: 2, winning: [], losing: [], untried: [], insights: [], objections: ["price"], phrases: [], topAds: [] };
  answer = () => ({ body });
  expect(await client().recall({ workspaceId: "ws1", brandId: "b1", audience: "Cyclists", platforms: ["meta", "x"], goal: "sales" })).toEqual(body);
  expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ workspace_id: "ws1", brand_id: "b1", audience: "Cyclists", platforms: "meta,x", goal: "sales" });
  answer = () => ({ body: { branch: "demo" } });
  await expect(client().recall({ workspaceId: "ws1", brandId: "b1", platforms: [] })).rejects.toMatchObject({ kind: "invalid_output" });
});

it("returns null for an ad with no lineage and passes other errors on", async () => {
  answer = () => ({ status: 404, body: { detail: "No such ad" } });
  expect(await client().lineage("ws1", "ad/1")).toBeNull();
  expect(calls[0]!.url.href).toBe("http://x/lineage/ad%2F1?workspace_id=ws1");
  answer = () => ({ status: 409, body: { detail: "Refusing on main" } });
  await expect(client().resetDemo("ws1")).rejects.toMatchObject({ kind: "invalid_input", retryable: false });
  answer = () => ({ status: 401, body: {} });
  await expect(client().setMode("ws1", "main")).rejects.toMatchObject({ kind: "auth" });
});

it("grades, embeds in batches and reports health", async () => {
  const grade = { scope: { sector: "skincare", platform: "meta", round: 2 }, comparisons: 4, matchRate: 0.75, weight: 0.6 };
  answer = (c) => ({ body: c.url.pathname === "/embed" ? { vectors: (c.body!.texts as string[]).map((t) => [t.length, 0]) } : c.url.pathname === "/health" ? { ok: true, turingdb: true, detail: "" } : [grade] });
  const m = client();
  expect(await m.gradeJudge({ workspaceId: "ws1", sector: "skincare", campaignId: "c1" })).toEqual([grade]);
  const vectors = await m.embed(Array.from({ length: 70 }, (_, i) => "x".repeat(i)));
  expect(vectors).toHaveLength(70);
  expect(vectors[69]).toEqual([69, 0]);
  expect(calls.filter((c) => c.url.pathname === "/embed")).toHaveLength(2);
  expect(await m.embed([])).toEqual([]);
  expect(await m.health()).toEqual({ ok: true, turingdb: true, detail: "" });
  expect(await client({ memoryUrl: "http://127.0.0.1:1" }).health()).toMatchObject({ ok: false });
  await expect(client({ memoryToken: "" }).embed(["a"])).rejects.toMatchObject({ kind: "not_configured" });
});
