import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { askedToWait } from "../src/lib/call.ts";
import { IntegrationError } from "../src/types.ts";
import { assertPublicHost, assertPublicUrl, createFirecrawl, downloadPublicFile, isPublicUrl } from "../src/firecrawl.ts";
import document from "./fixtures/firecrawl-document.json" with { type: "json" };
import { ctx, webConfig, webDeps } from "./support/deps.ts";

type Call = { method: string; path: string; body: Record<string, unknown>; auth: string | undefined };
let calls: Call[];
let answer: (c: Call) => { status?: number; body: unknown };
let apiUrl: string;
let stop: () => void;

beforeEach(async () => {
  calls = [];
  const http = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => { text += c; }).on("end", () => {
      const call = { method: req.method!, path: req.url!, body: text ? JSON.parse(text) : {}, auth: req.headers.authorization };
      calls.push(call);
      const { status = 200, body } = answer(call);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  apiUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  stop = () => { http.closeAllConnections(); http.close(); };
});
afterEach(() => stop());

const make = (over = {}) => { const deps = webDeps(); return { deps, client: createFirecrawl(webConfig({ firecrawlApiKey: "fc-test", firecrawlWebhookSecret: "hook-secret", ...over }), deps, { apiUrl }) }; };
const page = "https://shop.example.com/products/one";

describe("scrape", () => {
  it("turns a real document into a ScrapedPage", async () => {
    answer = () => ({ body: { success: true, data: document } });
    const { client, deps } = make();
    const r = await client.scrape({ url: page, formats: ["markdown", "branding", "product", "screenshot", "images", "links"], ctx });
    expect(r).toMatchObject({ url: document.metadata.sourceURL, title: document.metadata.title, language: "en-US", statusCode: 200, products: [{ title: document.product.title, brand: "Allbirds" }], json: null });
    expect(r.branding).toMatchObject({ colors: document.branding.colors });
    expect(r.links).toHaveLength(5);
    expect(r.images.length).toBeGreaterThan(0);
    expect(r.screenshotUrl).toMatch(/^https:/);
    expect(calls[0]).toMatchObject({ path: "/v2/scrape", auth: "Bearer fc-test", body: { url: page, onlyMainContent: true, origin: "js-sdk" } });
    expect(calls[0]!.body.formats).toEqual(["markdown", "branding", "product", { type: "screenshot", fullPage: false, viewport: { width: 1280, height: 1600 } }, "images", "links"]);
    expect(deps.usage[0]).toMatchObject({ vendor: "firecrawl", task: "scrape", units: { credits: 1 }, ok: true, workspaceId: "ws1" });
  });

  it("caches by address and formats for a day, or for the age asked for", async () => {
    answer = () => ({ body: { success: true, data: document } });
    const { client, deps } = make();
    await client.scrape({ url: page, formats: ["markdown", "links"], ctx });
    await client.scrape({ url: page, formats: ["links", "markdown"], ctx });
    expect(calls).toHaveLength(1);
    await client.scrape({ url: page, formats: ["markdown"], maxAgeMs: 7 * 86_400_000, ctx });
    expect(calls[1]!.body.maxAge).toBe(604_800_000);
    expect([...deps.store.values()].map((v) => v.ttl)).toEqual([86_400, 604_800]);
    await client.scrape({ url: page, formats: ["markdown"], maxAgeMs: 0, ctx });
    expect(calls).toHaveLength(3);
  });

  it("explains failures in plain words", async () => {
    const { client } = make();
    const kindFor = async (status: number, body: unknown) => { answer = () => ({ status, body }); return client.scrape({ url: page, formats: ["markdown"], ctx }).then(() => "ok", (e) => e); };
    expect(await kindFor(401, { success: false, error: "Unauthorized" })).toMatchObject({ kind: "auth", retryable: false });
    expect(await kindFor(402, { success: false, error: "Insufficient credits" })).toMatchObject({ kind: "quota" });
    expect(await kindFor(403, { success: false, error: "This website is no longer supported" })).toMatchObject({ kind: "refused" });
    expect(await kindFor(400, { success: false, error: "DNS resolution failed", code: "SCRAPE_DNS_RESOLUTION_ERROR" })).toMatchObject({ kind: "invalid_input", plain: "We could not open that website. Check the address." });
    await expect(createFirecrawl(webConfig(), webDeps()).map({ url: page, ctx })).rejects.toMatchObject({ kind: "not_configured" });
  });
});

it("maps a site and drops links that are not public pages", async () => {
  answer = () => ({ body: { success: true, links: [{ url: "https://shop.example.com/", title: " Home ", description: "" }, "https://shop.example.com/about", { url: "http://10.0.0.4/admin" }] } });
  const { client } = make();
  expect(await client.map({ url: "shop.example.com", limit: 50, ctx })).toEqual([{ url: "https://shop.example.com/", title: "Home", description: null }, { url: "https://shop.example.com/about", title: null, description: null }]);
  expect(calls[0]).toMatchObject({ path: "/v2/map", body: { url: "https://shop.example.com/", limit: 50 } });
});

it("starts a batch with a webhook, follows it and keeps the finished result", async () => {
  let status = "scraping";
  answer = (c) => (c.method === "POST" ? { body: { success: true, id: "job1", url: "x" } } : { body: { success: true, status, completed: status === "completed" ? 1 : 0, total: 1, creditsUsed: 2, data: status === "completed" ? [document] : [] } });
  const { client, deps } = make();
  expect(await client.startBatch({ urls: [page, page], formats: ["markdown"], webhookUrl: "https://app.example.com/hook", metadata: { brandId: "b1" }, ctx })).toEqual({ jobId: "job1" });
  expect(calls[0]).toMatchObject({ path: "/v2/batch/scrape", body: { urls: [page], formats: ["markdown"], webhook: { url: "https://app.example.com/hook", metadata: { brandId: "b1" }, events: ["completed", "failed"] } } });
  expect(await client.batchResult("job1")).toEqual({ status: "running", completed: 0, total: 1, pages: [] });
  status = "completed";
  const done = await client.batchResult("job1");
  expect(done).toMatchObject({ status: "done", completed: 1, pages: [{ title: document.metadata.title }] });
  const before = calls.length;
  expect(await client.batchResult("job1")).toEqual(done);
  expect(calls).toHaveLength(before);
  expect(deps.usage.at(-1)!.units).toEqual({ credits: 2 });
});

it("records a batch's credits for whoever asked for it", async () => {
  answer = () => ({ body: { success: true, status: "completed", completed: 1, total: 1, creditsUsed: 5, data: [document] } });
  const { client, deps } = make();
  await client.batchResult("job1", { workspaceId: "ws1", campaignId: "c1" });
  expect(deps.usage).toEqual([expect.objectContaining({ task: "batch_status", workspaceId: "ws1", campaignId: "c1", units: { credits: 5 } })]);
  await client.batchResult("job2");
  expect(deps.usage.at(-1)).toMatchObject({ task: "batch_status", workspaceId: null });
});

it("turns credits into a cost only when the price of one is known", async () => {
  answer = () => ({ body: { success: true, data: { ...document, metadata: { ...document.metadata, creditsUsed: 5 } } } });
  const { client, deps } = make();
  const read = async (path: string) => { await client.scrape({ url: `https://shop.example.com/${path}`, formats: ["markdown"], ctx }); return deps.usage.at(-1); };
  expect(await read("a")).toMatchObject({ units: { credits: 5 }, costUsd: 0 });
  const asked: string[] = [];
  deps.unitPrice = async (vendor, unit) => { asked.push(`${vendor} ${unit}`); return 0.5; };
  expect(await read("b")).toMatchObject({ units: { credits: 5 }, costUsd: 2.5 });
  expect(asked).toEqual(["firecrawl credits"]);
  deps.unitPrice = async () => null;
  expect(await read("c")).toMatchObject({ costUsd: 0, ok: true });
  deps.unitPrice = async () => { throw new Error("the table is gone"); };
  expect(await read("d")).toMatchObject({ costUsd: 0, ok: true });
});

it("searches with domains and recency, and reads both kinds of result", async () => {
  answer = () => ({ body: { success: true, data: { web: [{ url: "https://a.example.com/1", title: "One", description: "Short" }, { markdown: "# Two", metadata: { sourceURL: "https://a.example.com/2", title: "Two", description: "Read" } }] } } });
  const { client } = make();
  expect(await client.search({ query: "leaky bottle", includeDomains: ["https://www.reddit.com/r/x"], recency: "year", country: "us", read: true, ctx })).toEqual([
    { url: "https://a.example.com/1", title: "One", snippet: "Short", markdown: null }, { url: "https://a.example.com/2", title: "Two", snippet: "Read", markdown: "# Two" },
  ]);
  expect(calls[0]!.body).toMatchObject({ includeDomains: ["www.reddit.com"], tbs: "qdr:y", country: "US", scrapeOptions: { formats: ["markdown"] } });
});

it("accepts only a correctly signed webhook", async () => {
  const { client } = make();
  const body = new TextEncoder().encode('{"type":"batch_scrape.completed"}');
  const hex = createHmac("sha256", "hook-secret").update(body).digest("hex");
  expect(await client.verifyWebhook(new Headers({ "X-Firecrawl-Signature": `sha256=${hex}` }), body)).toBe(true);
  expect(await client.verifyWebhook(new Headers({ "X-Firecrawl-Signature": `sha256=${hex.replace(/^./, (c) => (c === "0" ? "1" : "0"))}` }), body)).toBe(false);
  expect(await client.verifyWebhook(new Headers({ "X-Firecrawl-Signature": `sha256=${hex}` }), new TextEncoder().encode("{}"))).toBe(false);
  expect(await client.verifyWebhook(new Headers(), body)).toBe(false);
  expect(await make({ firecrawlWebhookSecret: undefined }).client.verifyWebhook(new Headers({ "X-Firecrawl-Signature": hex }), body)).toBe(false);
});

describe("addresses", () => {
  it.each(["https://example.com", "example.com", "http://example.com:8080/a?b=c", "shop.co.uk/x", "https://8.8.8.8/", "https://[2606:4700::1111]/", "https://xn--bcher-kva.example/", "example.com:8080/a"])("allows %s", (u) => expect(isPublicUrl(u)).toBe(true));
  it.each([
    "", "hello", "ftp://example.com", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "http://localhost", "http://localhost:3000", "http://foo.localhost", "http://127.0.0.1", "http://127.1", "http://0x7f.0.0.1", "http://2130706433", "http://0.0.0.0",
    "http://10.1.2.3", "http://172.16.0.1", "http://172.31.255.1", "http://192.168.1.1", "http://169.254.169.254/latest/meta-data", "http://100.64.0.1", "http://224.0.0.1", "http://[::1]", "http://[::]", "http://[fe80::1]", "http://[fd00::1]", "http://[::ffff:127.0.0.1]", "http://[::ffff:10.0.0.1]", "http://[64:ff9b::7f00:1]", "http://[2002:7f00:1::]",
    "http://printer.local", "http://db.internal", "http://metadata.google.internal", "http://intranet", "http://user:pass@example.com", "http://localhost.",
  ])("refuses %s", (u) => expect(() => assertPublicUrl(u)).toThrow(expect.objectContaining({ kind: "invalid_input" })));

  it("never calls Firecrawl for a refused address", async () => {
    answer = () => ({ body: {} });
    const { client } = make();
    await expect(client.scrape({ url: "http://169.254.169.254/", formats: ["markdown"], ctx })).rejects.toMatchObject({ kind: "invalid_input" });
    await expect(client.startBatch({ urls: [page, "http://10.0.0.1"], formats: ["markdown"], ctx })).rejects.toMatchObject({ kind: "invalid_input" });
    expect(calls).toHaveLength(0);
  });

  it("checks names that resolve to a private address, and reads data URLs in place", async () => {
    await expect(assertPublicHost("http://192.168.0.1/x")).rejects.toMatchObject({ kind: "invalid_input" });
    await expect(downloadPublicFile(`${apiUrl}/logo.png`)).rejects.toMatchObject({ kind: "invalid_input" });
    expect(calls).toHaveLength(0);
    const file = await downloadPublicFile(`data:image/png;base64,${Buffer.from("hello").toString("base64")}`);
    expect(file).toEqual({ bytes: new Uint8Array(Buffer.from("hello")), mediaType: "image/png" });
    await expect(downloadPublicFile(`data:image/png;base64,${Buffer.from("hello").toString("base64")}`, { maxBytes: 2 })).rejects.toMatchObject({ kind: "invalid_input" });
  });
});

describe("a limit on requests per minute", () => {
  const said = (message: string, kind: IntegrationError["kind"] = "rate_limited") => askedToWait(new IntegrationError({ vendor: "firecrawl", kind, message, plain: "" }));
  it("is waited out for as long as the service says, within reason", () => {
    expect(said("Rate limit exceeded. Consumed (req/min): 18, Remaining (req/min): 0. Please retry after 38s, resets at Sat Dec 12 2026")).toBe(38_000);
    expect([said("Try again in 2.5 seconds"), said("retry after 900s"), said("Too many requests"), said("retry after 5s", "unavailable")]).toEqual([2500, null, null, null]);
  });
});
