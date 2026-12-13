import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { downloadPublicFile } from "../src/firecrawl.ts";
import { getPublic, publicLookup, type Resolve } from "../src/lib/public-fetch.ts";

let stop: (() => void) | undefined;
afterEach(() => { stop?.(); stop = undefined; });
async function serve(answer: RequestListener): Promise<{ port: number; hits: () => number }> {
  let hits = 0;
  const http = createServer((q, r) => { hits++; answer(q, r); });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  stop = () => http.close();
  return { port: (http.address() as AddressInfo).port, hits: () => hits };
}
const answers = (...rounds: string[][]): Resolve & { calls: number } => {
  const resolve = Object.assign(async () => (rounds[Math.min(resolve.calls++, rounds.length - 1)] ?? []).map((address) => ({ address, family: address.includes(":") ? 6 : 4 })), { calls: 0 });
  return resolve;
};

it("connects to the address it checked, so a name cannot change its answer in between", async () => {
  const site = await serve((_q, r) => r.end("private"));
  const resolve = answers(["8.8.8.8"], ["127.0.0.1"]);
  await expect(downloadPublicFile(`http://shop.example.com:${site.port}/logo.png`, { resolve, timeoutMs: 300 })).rejects.toThrow();
  expect(resolve.calls).toBe(1);
  expect(site.hits()).toBe(0);
});

it("refuses a name with any private address before it connects", async () => {
  const site = await serve((_q, r) => r.end("private"));
  for (const found of [["127.0.0.1"], ["8.8.8.8", "10.0.0.4"], ["::1"], ["::ffff:127.0.0.1"], ["169.254.169.254"], []]) {
    await expect(downloadPublicFile(`http://shop.example.com:${site.port}/logo.png`, { resolve: answers(found), timeoutMs: 1000 })).rejects.toMatchObject({ kind: "invalid_input" });
  }
  expect(site.hits()).toBe(0);
});

it("gives a connection only addresses it has checked", async () => {
  const done = vi.fn();
  publicLookup(answers(["8.8.8.8", "1.1.1.1"]))("shop.example.com", { all: true }, done);
  await vi.waitFor(() => expect(done).toHaveBeenCalledWith(null, [{ address: "8.8.8.8", family: 4 }, { address: "1.1.1.1", family: 4 }]));
  const refused = vi.fn();
  publicLookup(answers(["192.168.1.1"]))("shop.example.com", {}, refused);
  await vi.waitFor(() => expect(refused.mock.calls[0]?.[0]).toBeInstanceOf(Error));
});

it("unpacks what a site sends, and leaves redirects to the caller", async () => {
  const site = await serve((q, r) => (q.url === "/to" ? r.writeHead(302, { location: "/logo" }).end() : r.writeHead(200, { "content-encoding": "gzip", "content-type": "image/svg+xml" }).end(gzipSync("<svg/>"))));
  const get = (path: string) => getPublic(new URL(`http://127.0.0.1:${site.port}${path}`), AbortSignal.timeout(2000));
  expect(await get("/to")).toMatchObject({ status: 302, headers: { location: "/logo" } });
  const res = await get("/logo"), parts: Uint8Array[] = [];
  for await (const part of res.body) parts.push(part as Uint8Array);
  expect(Buffer.concat(parts).toString()).toBe("<svg/>");
});
