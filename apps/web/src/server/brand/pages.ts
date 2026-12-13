import "server-only";
import { createHash } from "node:crypto";
import { PageKind, toPages } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import type { CallContext, ScrapedPage } from "@marketone/integrations";
import { must, ok, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";
import type { BrandRef } from "./assets.ts";
import { firstLook, type FirstLook } from "./first-look.ts";
import { withPagePhotos } from "./offers.ts";
import { ask } from "./prompts.ts";
import { tidyMarkdown } from "./text.ts";
import { cleanUrl, pageKey, sameSite } from "./urls.ts";

export type Format = Parameters<Awaited<ReturnType<typeof integrationsFor>>["firecrawl"]["scrape"]>[0]["formats"][number];
export interface SitePage { url: string; kind: PageKind; title: string | null }
/** What later steps need from a page that the stored text does not hold. */
export interface ReadPage extends SitePage { id: string; changed: boolean; words: number; products: Json[]; images: string[] }
export interface HomePage extends ReadPage { look: FirstLook; screenshotUrl: string | null; language: string | null; links: string[]; description: string | null }

const DAY_MS = 86_400_000;
export const MAX_PAGES = 25;
/** Read one by one as soon as they are known, so the card does not wait for the whole site. */
export const FIRST_PAGES = 4;
const MAP_LIMIT = 200;

export const ctxOf = (b: { workspaceId: string }): CallContext => ({ workspaceId: b.workspaceId });
/** A first read can use a recent copy. A weekly refresh wants to see what changed. */
export const maxAge = (refresh: boolean) => (refresh ? 0 : 2 * DAY_MS);

/** Lists the site's pages and picks the ones worth reading, most useful first. The home page is read separately. */
export async function findPages(b: BrandRef, siteUrl: string, o: { max?: number; links?: string[] } = {}): Promise<SitePage[]> {
  const max = o.max ?? MAX_PAGES;
  const { firecrawl } = await integrationsFor(b.workspaceId);
  const listed = o.links ? o.links.map((url) => ({ url, title: null as string | null, description: null as string | null })) : await firecrawl.map({ url: siteUrl, limit: MAP_LIMIT, ctx: ctxOf(b) });
  const home = cleanUrl(siteUrl)!, seen = new Set([pageKey(siteUrl)]);
  const known = new Map<string, { title: string | null; description: string | null }>();
  for (const p of listed) {
    const url = cleanUrl(p.url, siteUrl);
    if (!url || !sameSite(url, siteUrl) || seen.has(pageKey(url)) || /\.(pdf|jpe?g|png|webp|gif|svg|zip|xml|mp4|ics)$/i.test(new URL(url).pathname)) continue;
    seen.add(pageKey(url));
    known.set(url, p);
  }
  if (known.size === 0) return [];
  const urls = [...known.keys()];
  const list = urls.map((u) => { const p = known.get(u)!; return [u, p.title, p.description?.slice(0, 120)].filter(Boolean).join(" | "); }).join("\n");
  const sorted = toPages(await ask.sortPages(b, { siteUrl: home, pages: list, max }), urls, max).filter((p) => pageKey(p.url) !== pageKey(home));
  return sorted.map((p) => ({ url: p.url, kind: p.kind, title: known.get(p.url)?.title ?? null }));
}

/** When sorting fails, the shortest addresses are the closest to the front of the site. */
export const plainPick = (links: string[], siteUrl: string, max = 8): SitePage[] =>
  [...new Set(links.map((l) => cleanUrl(l, siteUrl)).filter((l): l is string => !!l && sameSite(l, siteUrl) && pageKey(l) !== pageKey(siteUrl)))]
    .sort((a, x) => a.length - x.length).slice(0, max).map((url) => ({ url, kind: "other" as const, title: null }));

export const hashOf = (text: string) => createHash("sha256").update(text.replace(/\s+/g, " ").trim()).digest("hex");

export async function storePage(b: BrandRef & { competitorId?: string | null }, page: ScrapedPage, kind: PageKind, title: string | null): Promise<ReadPage> {
  const db = serviceDb();
  const url = cleanUrl(page.url) ?? page.url;
  const named = (page.title ?? title)?.replace(/\s+/g, " ").trim() || null;
  const text = tidyMarkdown(page.markdown);
  const content_hash = hashOf(text);
  const competitor_id = b.competitorId ?? null;
  const before = db.from("web_pages").select("content_hash").eq("brand_id", b.brandId).eq("url", url);
  const old = ok(await (competitor_id ? before.eq("competitor_id", competitor_id) : before.is("competitor_id", null)).maybeSingle());
  const row = must(await db.from("web_pages").upsert({
    workspace_id: b.workspaceId, brand_id: b.brandId, competitor_id, url, kind, title: named, markdown: text, summary: page.description, content_hash, fetched_at: new Date().toISOString(),
  }, { onConflict: "brand_id,competitor_id,url" }).select("id").single());
  return {
    id: row.id, url, kind, title: named, changed: old?.content_hash !== content_hash, words: text.split(/\s+/).length,
    products: withPagePhotos(page.products.slice(0, 40) as Json[], { url, markdown: page.markdown }), images: [...new Set(page.images)].slice(0, 24),
  };
}

/** A page that answered with an error, or with a wall instead of content, counts as not read. */
export const isEmpty = (p: ScrapedPage): boolean => (p.statusCode !== null && p.statusCode >= 400) || p.markdown.replace(/\s+/g, " ").trim().length < 40;

export async function readHome(b: BrandRef, siteUrl: string, refresh: boolean): Promise<HomePage> {
  const { firecrawl } = await integrationsFor(b.workspaceId);
  const page = await firecrawl.scrape({ url: siteUrl, formats: ["markdown", "branding", "screenshot", "images", "links"], maxAgeMs: maxAge(refresh), ctx: ctxOf(b) });
  const stored = await storePage(b, { ...page, url: siteUrl }, "home", page.title);
  return {
    ...stored, words: isEmpty(page) ? 0 : stored.words, look: firstLook(page, siteUrl), screenshotUrl: page.screenshotUrl, language: page.language,
    links: [...new Set(page.links)].slice(0, 150), description: page.description,
  };
}

const formatsFor = (kind: PageKind): Format[] => (kind === "product" || kind === "collection" || kind === "pricing" ? ["markdown", "product", "images"] : ["markdown", "images"]);

export async function readPage(b: BrandRef & { competitorId?: string | null }, page: SitePage, maxAgeMs: number): Promise<ReadPage | null> {
  const { firecrawl } = await integrationsFor(b.workspaceId);
  const read = await firecrawl.scrape({ url: page.url, formats: b.competitorId ? ["markdown"] : formatsFor(page.kind), maxAgeMs, ctx: ctxOf(b) });
  return isEmpty(read) ? null : storePage(b, { ...read, url: page.url }, page.kind, page.title);
}

/** One product's page as the reader gives it, with every picture on it. The same copy the scan made is used when there is one. */
export async function openProductPage(b: BrandRef, url: string): Promise<ScrapedPage | null> {
  const { firecrawl } = await integrationsFor(b.workspaceId);
  const read = await firecrawl.scrape({ url, formats: formatsFor("product"), maxAgeMs: maxAge(false), ctx: ctxOf(b) });
  return isEmpty(read) ? null : { ...read, url };
}

/** The rest of the site goes in groups that need the same kind of reading. */
export function batchesOf(pages: SitePage[]): { id: string; formats: Format[]; pages: SitePage[] }[] {
  const shop = pages.filter((p) => formatsFor(p.kind).includes("product"));
  const rest = pages.filter((p) => !formatsFor(p.kind).includes("product"));
  return [{ id: "shop-pages", formats: formatsFor("product"), pages: shop }, { id: "other-pages", formats: formatsFor("other"), pages: rest }].filter((g) => g.pages.length > 0);
}

export async function startBatch(b: BrandRef, pages: SitePage[], formats: Format[], o: { refresh: boolean; webhookUrl: string | null }): Promise<string> {
  const { firecrawl } = await integrationsFor(b.workspaceId);
  const { jobId } = await firecrawl.startBatch({
    urls: pages.map((p) => p.url), formats, maxAgeMs: maxAge(o.refresh), ctx: ctxOf(b),
    ...(o.webhookUrl ? { webhookUrl: o.webhookUrl, metadata: { workspaceId: b.workspaceId, brandId: b.brandId } } : {}),
  });
  return jobId;
}

export async function batchStatus(b: BrandRef, jobId: string): Promise<{ status: "running" | "done" | "failed"; completed: number; total: number }> {
  const { status, completed, total } = await (await integrationsFor(b.workspaceId)).firecrawl.batchResult(jobId, ctxOf(b));
  return { status, completed, total };
}

/** Saves whatever the batch has read so far, finished or not. */
export async function storeBatch(b: BrandRef, jobId: string, asked: SitePage[]): Promise<ReadPage[]> {
  const { pages } = await (await integrationsFor(b.workspaceId)).firecrawl.batchResult(jobId, ctxOf(b));
  const byUrl = new Map(asked.map((p) => [cleanUrl(p.url), p]));
  const out: ReadPage[] = [];
  for (const page of pages) {
    const was = byUrl.get(cleanUrl(page.url));
    if (!isEmpty(page)) out.push(await storePage(b, { ...page, url: was?.url ?? page.url }, was?.kind ?? "other", was?.title ?? null));
  }
  return out;
}

export async function pagesById(b: BrandRef, ids: string[]): Promise<Row<"web_pages">[]> {
  if (ids.length === 0) return [];
  const rows = ok(await serviceDb().from("web_pages").select("*").eq("brand_id", b.brandId).in("id", ids)) ?? [];
  return ids.flatMap((id) => rows.find((r) => r.id === id) ?? []);
}
