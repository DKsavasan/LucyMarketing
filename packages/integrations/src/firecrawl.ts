import { Firecrawl, type Document, type FormatOption } from "firecrawl";
import { callVendor, hashKey } from "./lib/call.ts";
import { asList, asText, isRecord } from "./lib/mcp.ts";
import { IntegrationError, type CallContext, type FirecrawlClient, type IntegrationConfig, type IntegrationDeps, type ScrapedPage, type SearchHit } from "./types.ts";

type PageFormat = Parameters<FirecrawlClient["scrape"]>[0]["formats"][number];

const DAY = 86_400;
const LONGEST_MAX_AGE_MS = 7 * DAY * 1000;
const TIMEOUT_MS = 60_000;
const RECENCY = { day: "qdr:d", week: "qdr:w", month: "qdr:m", year: "qdr:y" } as const;

export function createFirecrawl(config: IntegrationConfig, deps: IntegrationDeps, options: { apiUrl?: string } = {}): FirecrawlClient {
  let sdk: Firecrawl | null = null;
  const client = () => {
    if (!config.firecrawlApiKey) throw new IntegrationError({ vendor: "firecrawl", kind: "not_configured", message: "FIRECRAWL_API_KEY is not set", plain: "Reading websites is not set up yet. Add a Firecrawl key in settings." });
    // One attempt here because callVendor does the retrying. The origin is set so the SDK does not send our package name.
    return (sdk ??= new Firecrawl({ apiKey: config.firecrawlApiKey, apiUrl: options.apiUrl, timeoutMs: TIMEOUT_MS, maxRetries: 1, origin: "js-sdk" }));
  };
  const ttlFor = (maxAgeMs?: number) => (maxAgeMs === undefined ? DAY : Math.floor(Math.min(maxAgeMs, LONGEST_MAX_AGE_MS) / 1000));
  const cacheFor = async (ttl: number, ...parts: unknown[]) => (ttl > 0 ? { key: await hashKey("firecrawl", ...parts), ttlSeconds: ttl } : undefined);
  const maxAge = (ms?: number) => (ms === undefined ? {} : { maxAge: Math.min(ms, LONGEST_MAX_AGE_MS) });

  return {
    async map({ url, limit = 200, search, ctx }) {
      const site = assertPublicUrl(url).href;
      const { value } = await callVendor(deps, {
        vendor: "firecrawl", task: "map", ctx, timeoutMs: TIMEOUT_MS, toError, cache: await cacheFor(DAY, "map", site, limit, search ?? null),
        run: async () => {
          const r = await client().map(site, { limit, search, sitemap: "include", ignoreQueryParameters: true });
          const pages = r.links.filter((l) => isPublicUrl(l.url)).map((l) => ({ url: l.url, title: l.title?.trim() || null, description: l.description?.trim() || null }));
          return { value: pages, units: { credits: 1 } };
        },
      });
      return value;
    },

    async scrape({ url, formats, maxAgeMs, ctx }) {
      const page = assertPublicUrl(url).href;
      const { value } = await callVendor(deps, {
        vendor: "firecrawl", task: "scrape", ctx, timeoutMs: TIMEOUT_MS, toError, cache: await cacheFor(ttlFor(maxAgeMs), "scrape", page, [...formats].sort()),
        run: async () => {
          const doc = await client().scrape(page, { formats: toFormats(formats), onlyMainContent: !isHome(page), timeout: TIMEOUT_MS - 5_000, autoResume: false, ...maxAge(maxAgeMs) });
          return { value: toPage(doc, page), units: { credits: doc.metadata?.creditsUsed ?? 1 } };
        },
      });
      return value;
    },

    async startBatch({ urls, formats, webhookUrl, metadata, maxAgeMs, ctx }) {
      const pages = [...new Set(urls.map((u) => assertPublicUrl(u).href))];
      if (pages.length === 0) throw invalid("No pages were given.");
      const { value } = await callVendor(deps, {
        vendor: "firecrawl", task: "batch", ctx, timeoutMs: TIMEOUT_MS, toError,
        run: async () => {
          const r = await client().startBatchScrape(pages, {
            options: { formats: toFormats(formats), onlyMainContent: true, ...maxAge(maxAgeMs) }, ignoreInvalidURLs: true,
            webhook: webhookUrl ? { url: webhookUrl, metadata, events: ["completed", "failed"] } : undefined,
          });
          return { value: { jobId: r.id }, units: { pages: pages.length } };
        },
      });
      return value;
    },

    async batchResult(jobId, ctx = NO_CONTEXT) {
      // Finished jobs are kept, because Firecrawl deletes them after a day and a page refresh should not ask again.
      const key = await hashKey("firecrawl", "batch", jobId);
      const done = await deps.cache.get(key);
      if (done) return done as Awaited<ReturnType<FirecrawlClient["batchResult"]>>;
      const { value } = await callVendor(deps, {
        vendor: "firecrawl", task: "batch_status", ctx, timeoutMs: TIMEOUT_MS, toError,
        run: async () => {
          const job = await client().getBatchScrapeStatus(jobId);
          const status = job.status === "scraping" ? "running" as const : job.status === "completed" || job.data.length > 0 ? "done" as const : "failed" as const;
          return {
            value: { status, completed: job.completed, total: job.total, pages: job.data.map((d) => toPage(d, d.metadata?.sourceURL ?? d.metadata?.url ?? "")).filter((p) => p.url) },
            units: { credits: status === "running" ? 0 : (job.creditsUsed ?? job.completed) },
          };
        },
      });
      if (value.status === "done") await deps.cache.set(key, "firecrawl", value, DAY);
      return value;
    },

    async search({ query, limit = 10, includeDomains, recency, country, read, ctx }) {
      const domains = (includeDomains ?? []).map((d) => d.replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase()).filter(Boolean);
      const { value } = await callVendor(deps, {
        vendor: "firecrawl", task: "search", ctx, timeoutMs: TIMEOUT_MS, toError, cache: await cacheFor(DAY, "search", query, limit, domains, recency ?? null, country ?? null, read ?? false),
        run: async () => {
          const r = await client().search(query, {
            limit, sources: ["web"], timeout: TIMEOUT_MS - 5_000, ignoreInvalidURLs: true, enrichment: false,
            includeDomains: domains.length ? domains : undefined, tbs: recency ? RECENCY[recency] : undefined, country: country?.toUpperCase(),
            scrapeOptions: read ? { formats: ["markdown"], onlyMainContent: true } : undefined,
          });
          const hits = (r.web ?? []).map(toHit).filter((h): h is SearchHit => h !== null);
          return { value: hits, units: { searches: 1, results: hits.length, pagesRead: hits.filter((h) => h.markdown).length } };
        },
      });
      return value;
    },

    verifyWebhook: (headers, rawBody) => verifyFirecrawlSignature(config.firecrawlWebhookSecret, headers, rawBody),
  };
}

const NO_CONTEXT: CallContext = { workspaceId: null };

/** A home page keeps its menu, banner and footer, where delivery and returns promises often live. Other pages would only repeat them. */
const isHome = (url: string) => new URL(url).pathname === "/";

/** HMAC-SHA256 of the raw body. crypto.subtle.verify compares in constant time. Without a secret nothing is accepted. */
export async function verifyFirecrawlSignature(secret: string | undefined, headers: Headers, rawBody: Uint8Array): Promise<boolean> {
  const hex = /^(?:sha256=)?([0-9a-f]{64})$/i.exec(headers.get("x-firecrawl-signature")?.trim() ?? "")?.[1];
  if (!secret || !hex) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signature = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
  return crypto.subtle.verify("HMAC", key, signature, new Uint8Array(rawBody));
}

function toFormats(formats: PageFormat[]): FormatOption[] {
  return [...new Set(formats)].map((f) => (f === "screenshot" ? { type: "screenshot", fullPage: false, viewport: { width: 1280, height: 1600 } } : f));
}

export function toPage(doc: Document, requested: string): ScrapedPage {
  const meta = doc.metadata ?? {};
  const one = (v: unknown) => (Array.isArray(v) ? asText(v[0]) : asText(v));
  return {
    url: one(meta.sourceURL) ?? one(meta.url) ?? requested,
    title: one(meta.title) ?? one(meta.ogTitle), description: one(meta.description) ?? one(meta.ogDescription),
    markdown: doc.markdown ?? "", screenshotUrl: doc.screenshot || null,
    images: webUrls(doc.images), links: webUrls(doc.links),
    branding: doc.branding ?? null, products: doc.product ? [doc.product] : [], json: doc.json ?? null,
    language: one(meta.language)?.split(",")[0]?.trim() ?? null, statusCode: typeof meta.statusCode === "number" ? meta.statusCode : null,
  };
}

const webUrls = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u)))];

/** A plain result has url, title and description. With page reading on, the same entry is a full document. */
function toHit(entry: unknown): SearchHit | null {
  if (!isRecord(entry)) return null;
  const meta = isRecord(entry.metadata) ? entry.metadata : {};
  const url = asText(entry.url) ?? asText(meta.sourceURL) ?? asText(meta.url);
  if (!url) return null;
  const title = asText(entry.title) ?? asList(meta.title)[0] ?? url;
  return { url, title, snippet: asText(entry.description) ?? asText(entry.snippet) ?? asText(meta.description) ?? "", markdown: typeof entry.markdown === "string" && entry.markdown ? entry.markdown : null };
}

const invalid = (plain: string, message = plain) => new IntegrationError({ vendor: "firecrawl", kind: "invalid_input", message, plain });

function toError(e: unknown): IntegrationError | null {
  const err = e as { message?: string; code?: string; status?: number };
  const make = (kind: IntegrationError["kind"], plain: string, retryable?: boolean) => new IntegrationError({ vendor: "firecrawl", kind, message: err.message ?? String(e), plain, status: err.status, retryable, cause: e });
  const about = `${err.code ?? ""} ${err.message ?? ""}`;
  if (/ETIMEDOUT|ECONNABORTED|SCRAPE_TIMEOUT|timed? ?out/i.test(about) || err.status === 408 || err.status === 504) return make("timeout", "That page took too long to load. Trying again usually works.");
  if (/DNS_RESOLUTION|SSL_ERROR|SITE_ERROR|ERR_NAME_NOT_RESOLVED/i.test(about)) return make("invalid_input", "We could not open that website. Check the address.");
  // Firecrawl answers 403 for a few sites it does not support. That is about the page, not the key.
  if (err.status === 403 && /(website|site|url).*(not|no longer).*support|blocked/i.test(about)) return make("refused", "That website does not allow its pages to be read.");
  return null;
}

/** Throws for anything that is not an ordinary public web address: other schemes, logins in the URL, and local or private hosts. */
export function assertPublicUrl(input: string): URL {
  const bad = (why: string) => invalid("That does not look like a public website address.", `Refused URL: ${why}`);
  const text = input.trim();
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/:]+\.[^/:]+:\d+/.test(text) ? text : `https://${text}`); } catch { throw bad("not a URL"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw bad("not http or https");
  if (url.username || url.password) throw bad("contains a login");
  // The URL parser has already turned forms such as 0x7f.1 or 2130706433 into plain dotted IPv4.
  const host = url.hostname.replace(/\.$/, "").toLowerCase();
  if (host.startsWith("[")) { if (isPrivateAddress(host.slice(1, -1))) throw bad("private address"); return url; }
  if (/^\d+(\.\d+){3}$/.test(host)) { if (isPrivateAddress(host)) throw bad("private address"); return url; }
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|onion|home\.arpa)$/.test(host)) throw bad("not a public host name");
  return url;
}

export const isPublicUrl = (url: string): boolean => { try { assertPublicUrl(url); return true; } catch { return false; } };

/** assertPublicUrl plus a DNS check. Use it before this server itself downloads a URL that came from a user or a page. */
export async function assertPublicHost(input: string): Promise<URL> {
  const url = assertPublicUrl(input);
  const { lookup } = await import("node:dns/promises");
  const found = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
  if (found.length === 0 || found.some((a) => isPrivateAddress(a.address))) throw invalid("That does not look like a public website address.", "Refused URL: host does not resolve to a public address");
  return url;
}

/** Downloads a file found on a scraped page (a logo, a product photo, a screenshot). Every redirect is checked again, and data: URLs are read in place. */
export async function downloadPublicFile(input: string, o: { maxBytes?: number; timeoutMs?: number } = {}): Promise<{ bytes: Uint8Array; mediaType: string }> {
  const { maxBytes = 15_000_000, timeoutMs = 20_000 } = o;
  const signal = AbortSignal.timeout(timeoutMs);
  const inline = /^data:/i.test(input);
  let at = input;
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(inline ? at : await assertPublicHost(at), { signal, redirect: "manual" });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) { at = new URL(next, at).href; await res.body?.cancel(); continue; }
    if (!res.ok || !res.body) throw new IntegrationError({ vendor: "firecrawl", kind: res.status === 404 ? "not_found" : "unavailable", status: res.status, message: `Download answered ${res.status}`, plain: "We could not download that file." });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > maxBytes) throw invalid("That file is too large.", `Download over ${maxBytes} bytes`);
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const c of chunks) { bytes.set(c, offset); offset += c.byteLength; }
    return { bytes, mediaType: (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim() };
  }
  throw invalid("We could not download that file.", "Too many redirects");
}

export function isPrivateAddress(ip: string): boolean {
  if (!ip.includes(":")) {
    const [a = 0, b = 0, c = 0] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113);
  }
  const groups = expandIpv6(ip);
  if (!groups) return true;
  const [g0 = 0, g1 = 0] = groups;
  const tail4 = () => isPrivateAddress([groups[6]! >> 8, groups[6]! & 255, groups[7]! >> 8, groups[7]! & 255].join("."));
  if (groups.slice(0, 5).every((g) => g === 0)) return groups[5] === 0xffff ? tail4() : true;
  if (g0 === 0x64 && g1 === 0xff9b) return tail4();
  if (g0 === 0x2002) return isPrivateAddress([g1 >> 8, g1 & 255, groups[2]! >> 8, groups[2]! & 255].join("."));
  // Only 2000::/3 is public unicast. 2001:db8:: is documentation space and 2001:0:: is Teredo.
  return (g0 & 0xe000) !== 0x2000 || (g0 === 0x2001 && (g1 === 0xdb8 || g1 === 0));
}

function expandIpv6(ip: string): number[] | null {
  let text = ip.toLowerCase().split("%")[0]!;
  const v4 = /:(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) { const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number]; text = `${text.slice(0, v4.index)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`; }
  const [left = "", right] = text.split("::");
  const part = (s: string) => (s ? s.split(":").map((g) => parseInt(g, 16)) : []);
  const a = part(left);
  const b = right === undefined ? [] : part(right);
  const groups = right === undefined ? a : [...a, ...Array<number>(Math.max(0, 8 - a.length - b.length)).fill(0), ...b];
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}
