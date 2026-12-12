import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { join, relative } from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { GOALS, PLATFORMS } from "@marketone/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createConnector, definitions } from "../src/index.ts";
import { backend, launch, publish, request, silent, simRow } from "./fixtures.ts";

/** The hosts the five ad platforms answer on. Nothing in this repo may call them while ads run in demo mode. */
const HOSTS = [...new Set([
  "graph.facebook.com", "graph-video.facebook.com", "rupload.facebook.com", "mcp.facebook.com", "graph.instagram.com", "business-api.tiktok.com", "sandbox-ads.tiktok.com", "open-api.tiktok.com",
  "adsapi.snapchat.com", "accounts.snapchat.com", "businessapi.snapchat.com", "ads-api.reddit.com", "oauth.reddit.com", "ads-api.x.com", "ads-api-sandbox.x.com", "api.x.com", "upload.x.com", "ads-api.twitter.com", "api.twitter.com", "upload.twitter.com",
  ...Object.values(definitions).flatMap((d) => d.config.apiHosts),
])];

const attempts: string[] = [];
const refuse = (how: string) => (...args: unknown[]): never => {
  const first = args[0];
  const target = typeof first === "string" || first instanceof URL ? String(first) : JSON.stringify(first ?? null);
  attempts.push(`${how} ${target}`);
  throw new Error(`A connection was opened during a demo test: ${how} ${target}`);
};

describe("demo connectors", () => {
  beforeAll(() => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => refuse("fetch")(input instanceof Request ? input.url : input));
    for (const [name, module] of [["http", http], ["https", https]] as const) for (const method of ["request", "get"] as const) vi.spyOn(module, method).mockImplementation(refuse(`${name}.${method}`) as never);
    vi.spyOn(net, "connect").mockImplementation(refuse("net.connect") as never);
    vi.spyOn(net, "createConnection").mockImplementation(refuse("net.createConnection") as never);
    vi.spyOn(tls, "connect").mockImplementation(refuse("tls.connect") as never);
    vi.spyOn(net.Socket.prototype, "connect").mockImplementation(refuse("socket.connect") as never);
  });
  afterAll(() => { vi.restoreAllMocks(); });

  it("would notice a connection", async () => {
    await expect(fetch("https://blocked.invalid")).rejects.toThrow(/connection was opened/);
    expect(() => https.request("https://blocked.invalid")).toThrow(/connection was opened/);
    expect(() => new net.Socket().connect(443, "blocked.invalid")).toThrow(/connection was opened/);
    expect(() => tls.connect(443, "blocked.invalid")).toThrow(/connection was opened/);
    expect(attempts.splice(0)).toHaveLength(4);
  });

  it.each(PLATFORMS.filter((p) => definitions[p]))("%s signs in, publishes, changes, checks and reports without one", async (platform) => {
    const rows = [simRow()];
    const c = createConnector(platform, "demo", { ...silent, backend: backend({ performance: async () => rows, status: async (_w, _p, ids) => ids.map((externalId) => ({ externalId, level: "ad", phase: "rejected", reason: "No" })) }) });
    for (const goal of GOALS) {
      const spec = await launch(platform, goal);
      const { refs } = await publish(c, spec);
      const entity = { level: "ad" as const, externalId: refs["ad:ad-1"] ?? "", parentExternalId: refs["group:g-1"] ?? null };
      rows[0]!.externalId = entity.externalId;
      await c.activate(spec, [entity]);
      await c.pause(spec.connection, entity);
      await c.resume(spec.connection, entity);
      await c.update(spec.connection, entity, { name: "New name" });
      await c.refreshToken(spec.connection);
      await c.listAccounts(spec.connection);
      await c.syncStatus(spec.connection, [entity]);
      for (const granularity of ["day", "total"] as const) expect((await c.report(spec.connection, request({ externalIds: [entity.externalId], granularity, goal }))).length).toBeGreaterThan(0);
    }
    const live = createConnector(platform, "live");
    await expect(live.report((await launch(platform, "sales")).connection, request())).rejects.toThrow(/not enabled/);
    expect(attempts).toEqual([]);
  });
});

describe("source code", () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const SKIP = new Set(["node_modules", "dist", "build", "coverage", "test", "tests", "__tests__", "e2e", "public"]);
  function* sources(dir: string): Generator<string> {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (!SKIP.has(entry.name) && !entry.name.startsWith(".")) yield* sources(join(dir, entry.name)); }
      else if (/\.(ts|tsx|mts|js|mjs|cjs|jsx|py)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name)) yield join(dir, entry.name);
    }
  }
  const NETWORK = /\bfetch\s*\(|\bhttps?\.(?:request|get)\s*\(|\b(?:net|tls)\.(?:connect|createConnection)\s*\(|from\s+["'](?:node:)?(?:https?|http2|net|tls|undici|axios|got|ky|ws)["']|new\s+(?:WebSocket|EventSource|XMLHttpRequest)\b|\b(?:axios|got|ky)[.(]|\bnavigator\.sendBeacon/;
  const PYTHON = /^\s*(?:import|from)\s+(?:requests|httpx|aiohttp|urllib3?|http\.client|socket)\b/m;
  const callsOut = (f: { path: string; code: string }): boolean => (f.path.endsWith(".py") ? PYTHON : NETWORK).test(f.code);
  const files = ["apps", "packages"].flatMap((d) => [...sources(join(root, d))]).map((path) => ({ path: relative(root, path), code: readFileSync(path, "utf8") }));

  it("finds the source", () => expect(files.length).toBeGreaterThan(20));
  it("has no network code in the connectors package at all", () => {
    expect(files.filter((f) => f.path.startsWith("packages/connectors/src/") && callsOut(f)).map((f) => f.path)).toEqual([]);
  });
  it("has no file elsewhere that both names an ad platform's API and makes network calls", () => {
    const named = HOSTS.filter((h) => !h.startsWith("www.") && h !== "ads.tiktok.com");
    expect(files.filter((f) => !f.path.startsWith("packages/connectors/src/") && named.some((h) => f.code.includes(h)) && callsOut(f)).map((f) => f.path)).toEqual([]);
  });
  it("never sends a planned request from outside the connectors", () => {
    expect(files.filter((f) => /\bfetch\s*\(\s*(?:step|planned|plannedRequest|sent|sentRequest)\b/.test(f.code)).map((f) => f.path)).toEqual([]);
  });
});
