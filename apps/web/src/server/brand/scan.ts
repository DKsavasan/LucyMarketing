import "server-only";
import type { Json } from "@marketone/core/db";
import { serverEnv } from "@/env.ts";
import { notify } from "@/server/notify.ts";
import { enqueueMemory } from "@/server/outbox.ts";
import { progress } from "@/server/progress.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { routes } from "@/lib/routes.ts";
import { saveLogoFrom, savePhotos, saveScreenshot, type BrandRef, type PhotoCandidate } from "./assets.ts";
import { designOf, positioningOf, wholeCard } from "./corrections.ts";
import { describedOf } from "./described.ts";
import { embedMissing } from "./embeddings.ts";
import { batchesOf, batchStatus, findPages, FIRST_PAGES, hashOf, maxAge, MAX_PAGES, plainPick, readHome, readPage, startBatch, storeBatch, type ReadPage, type SitePage } from "./pages.ts";
import { loosePhotos, readFacts, readingGroups, readOffers, saveBlankCard, saveFirstLook, saveKeyPages, siteName, writeCard, writeDesign, writePositioning } from "./read-brand.ts";
import { readDescribed } from "./read-described.ts";
import { photosInOrder, retireEndedOffers } from "./offers.ts";
import { attempt, createProblems, type Steps } from "./steps.ts";
import { patchBrand } from "./store.ts";
import { many } from "./text.ts";
import { publicOrigin } from "./urls.ts";

export interface ScanRequest extends BrandRef { url: string; refresh: boolean }
export interface ScanResult { status: "ready" | "partial" | "failed"; reason: string | null; pages: number; products: number; facts: number }
export interface ScanOptions { maxPages?: number; market?: boolean }

const BATCH_LIMIT_MS = 90_000;
const REFRESH_EVERY_MS = 7 * 86_400_000;
const THIN_SITE_WORDS = 120;

/**
 * Website to brand card. The home page is opened while the site is still being listed, so the name, colours and logo show
 * first; the card follows from the first five pages, and the rest of the site fills in products, facts and photos behind it.
 */
export async function scanBrand(i: ScanRequest, s: Steps, o: ScanOptions = {}): Promise<ScanResult> {
  const b: BrandRef = { workspaceId: i.workspaceId, brandId: i.brandId };
  const problems = createProblems();
  const host = siteName(i.url);
  const maxPages = Math.min(o.maxPages ?? MAX_PAGES, MAX_PAGES);

  const told = await s.run("begin", async () => {
    const brand = await patchBrand(b.workspaceId, b.brandId, () => ({ status: "scanning", scan_error: null })), described = describedOf(brand);
    await progress({ workspaceId: b.workspaceId, subject: { type: "brand", id: b.brandId }, step: "scan", label: described ? "Reading what you told us" : i.refresh ? `Checking ${host} for changes` : `Reading ${host}` });
    return described;
  });
  // Someone without a website told us about their work, so there is no site to open
  if (told) return readDescribed(i, told, s, o);

  const result = await s.sideBySide(async () => {
    const opening = attempt(s, b, { id: "home", label: "Opening the home page", done: "Home page read" }, () => readHome(b, i.url, i.refresh));
    const looking = opening.then((home) => home && attempt(s, b, { id: "look", label: "Finding your colours and fonts", done: `Found ${many(home.look.colors.length, "colour")} and ${many(home.look.fonts.length, "font")}` }, () => saveFirstLook(b, home.look, i.url, home.language)));
    const listing = attempt(s, b, { id: "pages", label: "Listing the pages", done: (p) => (p.length ? `Picked ${many(p.length, "page")} to read` : "This site is a single page") }, () => findPages(b, i.url, { max: maxPages }));
    const logo = opening.then((home) => home && attempt(s, b, { id: "logo", label: "Saving the logo", done: (a) => (a ? "Logo saved" : "No logo found"), instead: "We could not save the logo. You can upload it." }, async () => (await saveLogoFrom(b, home.look.logoUrls))?.id ?? null));
    const picture = opening.then((home) => (home?.screenshotUrl ? attempt(s, b, { id: "screenshot", label: "Taking a picture of the site", quiet: true }, () => saveScreenshot(b, home.screenshotUrl!)) : null));
    const design = Promise.all([opening, picture]).then(([home, shot]) => home && attempt(s, b, { id: "design", label: "Studying how your brand looks", done: "Look and feel described" }, () => writeDesign(b, home.look, shot?.path ?? null)));

    const chosen: Promise<SitePage[]> = Promise.all([opening, listing]).then(([home, list]) => (list ?? (home ? plainPick(home.links, i.url) : [])).slice(0, maxPages));
    const first = chosen.then((pages) => Promise.all(pages.slice(0, FIRST_PAGES).map((p, n) => attempt(s, b, { id: `page-${n + 1}`, label: `Reading ${p.title ?? p.url}`, quiet: true }, () => readPage(b, p, maxAge(i.refresh))))).then((r) => r.filter((p): p is ReadPage => p !== null)));

    const front: Promise<ReadPage[]> = Promise.all([opening, first]).then(([home, pages]) => [...(home && home.words > 0 ? [slim(home)] : []), ...pages]);
    const card = Promise.all([opening, front, looking, picture]).then(async ([home, pages, , shot]) => {
      if (pages.length === 0 || (i.refresh && !pages.some((p) => p.changed))) return null;
      const look = home?.look ?? { name: null, colors: [], fonts: [], logoUrls: [], tone: null };
      return attempt(s, b, { id: "card", label: "Writing your brand card", done: "Brand card ready", problems, instead: "We could not write the brand card. You can fill it in yourself or try again." }, () => writeCard(b, { siteUrl: i.url, look, pages, screenshot: shot?.path ?? null }));
    });
    const positioning = Promise.all([card, front]).then(async ([written, pages]) => {
      // A refresh that found nothing new on the main pages still looks at the market again
      if (!written && !(i.refresh && pages.length > 0)) return null;
      const r = written ? await attempt(s, b, { id: "positioning", label: "Working out what sets you apart", done: "Positioning ready" }, () => writePositioning(b, pages)) : null;
      if (o.market !== false) await s.send("start-market", "brand/market.requested", b);
      return r;
    });

    const rest = chosen.then((pages) => Promise.all(batchesOf(pages.slice(FIRST_PAGES)).map((g) => readGroup(g))).then((r) => r.flat()));
    async function readGroup(g: ReturnType<typeof batchesOf>[number]): Promise<ReadPage[]> {
      const webhookUrl = webhookAddress();
      const jobId = await attempt(s, b, { id: `${g.id}-start`, label: `Reading ${g.pages.length} more pages`, quiet: true, problems, instead: "Some pages could not be read." }, () => startBatch(b, g.pages, g.formats, { refresh: i.refresh, webhookUrl }));
      if (!jobId) return [];
      const rounds = webhookUrl ? 6 : 30;
      let finished = false;
      for (let n = 1; n <= rounds && !finished; n++) {
        const state = await attempt(s, b, { id: `${g.id}-check-${n}`, label: "Reading more pages", quiet: true }, () => batchStatus(b, jobId));
        finished = state !== null && state.status !== "running";
        if (finished) break;
        if (webhookUrl) await s.batchMessage(`${g.id}-message-${n}`, jobId, BATCH_LIMIT_MS / rounds); else await s.pause(`${g.id}-pause-${n}`, BATCH_LIMIT_MS / rounds);
      }
      if (!finished) problems.add("Some pages took too long to open, so we left them out.");
      return (await attempt(s, b, { id: `${g.id}-store`, label: "Saving pages", quiet: true }, () => storeBatch(b, jobId, g.pages))) ?? [];
    }

    /** Products first, so facts can be tied to them. */
    const study = (name: string, pages: ReadPage[]) => {
      const fresh = i.refresh ? pages.filter((p) => p.changed) : pages;
      const groups = readingGroups(fresh);
      return groups.map((group, n) => {
        const id = `${name}-${n + 1}`;
        const offers = attempt(s, b, { id: `offers-${id}`, label: "Listing what you sell", done: (r) => (r.products ? (r.products === 1 ? "Found one thing you sell" : `Found ${r.products} products and offers`) : "No products on these pages") }, () => readOffers(b, i.url, group));
        const facts = offers.then(() => attempt(s, b, { id: `facts-${id}`, label: "Collecting proof you can use in ads", done: (r) => (r.facts === 1 ? "Saved 1 fact with its source" : `Saved ${r.facts} facts with their source`) }, () => readFacts(b, group)));
        return { offers, facts };
      });
    };
    const studied = Promise.all([card, front.then((p) => study("first", p)), rest.then((p) => study("rest", p))]).then(([, x, y]) => [...x, ...y]);
    const offered = studied.then((groups) => Promise.all(groups.map((g) => g.offers)));
    const photos = Promise.all([opening, first, rest, offered]).then(([home, firstPages, restPages, offers]) => {
      const found: PhotoCandidate[] = [...offers.flatMap((o) => o?.photos ?? []), ...loosePhotos([...(home ? [slim(home)] : []), ...firstPages, ...restPages])];
      return found.length ? attempt(s, b, { id: "photos", label: "Saving your photos", done: (r) => `Saved ${many(r.saved, "photo")}` }, async () => savePhotos(b, await photosInOrder(b, found, [...firstPages, ...restPages].map((p) => p.url)))) : null;
    });

    const [home, frontPages, restPages, groups] = await Promise.all([opening, front, rest, studied, card, positioning, photos, logo, design]);
    const read = await Promise.all(groups.flatMap((g) => [g.offers, g.facts] as Promise<unknown>[]));
    if (read.includes(null)) problems.add("Some pages could not be turned into products and facts.");
    return { opened: home !== null, words: [...frontPages, ...restPages].reduce((n, p) => n + p.words, 0), pages: [...frontPages, ...restPages] };
  });

  if (result.pages.length > 0) await attempt(s, b, { id: "meaning", label: "Sorting facts by meaning", quiet: true }, () => embedMissing(b, "facts"));
  return s.run("finish", () => finishScan(b, i, { ...result, problems: problems.list() }));
}

const slim = ({ look: _look, links: _links, screenshotUrl: _shot, language: _language, description: _description, ...page }: Awaited<ReturnType<typeof readHome>>): ReadPage => page;
const webhookAddress = (): string | null => {
  const env = serverEnv();
  const origin = env.FIRECRAWL_WEBHOOK_SECRET ? publicOrigin(env.NEXT_PUBLIC_APP_URL) : null;
  return origin ? `${origin}/api/webhooks/firecrawl` : null;
};

/** Closes the scan with what there is, and says in plain words what is missing. */
export async function finishScan(b: BrandRef, i: ScanRequest, r: { opened: boolean; words: number; pages: ReadPage[]; problems: string[] }): Promise<ScanResult> {
  const db = serviceDb();
  const host = siteName(i.url);
  const count = async (table: "products" | "facts") => { const c = await db.from(table).select("id", { count: "exact", head: true }).eq("brand_id", b.brandId).eq("active", true); ok(c); return c.count ?? 0; };
  if (r.pages.length) await saveKeyPages(b, r.pages);
  await retireEndedOffers(b, new Date().toISOString().slice(0, 10));
  const [products, facts] = [await count("products"), await count("facts")];
  const reasons = [...r.problems];
  if (r.pages.length === 0) reasons.unshift(`We could not read ${host}. It may block automated visitors or be offline. Fill in the card yourself, or try again later.`);
  else {
    if (r.words < THIN_SITE_WORDS) reasons.push(`There is very little text on ${host}, so check each line and add what is missing.`);
    if (products === 0) reasons.push("We did not find products or prices. Add what you sell so ads can name it.");
  }
  const reason = reasons.slice(0, 3).join(" ") || null;
  if (r.pages.length === 0) await saveBlankCard(b, i.url);
  const brand = await patchBrand(b.workspaceId, b.brandId, (now) => ({
    status: now.card && r.pages.length > 0 && !reason ? "ready" : "partial", scan_error: reason, last_scanned_at: new Date().toISOString(), next_scan_at: new Date(Date.now() + REFRESH_EVERY_MS).toISOString(),
  }));
  const card = wholeCard(brand), design = designOf(brand);
  if (card.name && positioningOf(brand)) {
    const payload = { brandId: b.brandId, name: card.name, industry: card.industry, sector: card.sector, styles: design?.styles ?? [], moods: design?.moods ?? [] };
    await enqueueMemory([{ workspaceId: b.workspaceId, kind: "brand", payload, idempotencyKey: `brand:${b.brandId}:${hashOf(JSON.stringify(payload)).slice(0, 16)}` }]);
  }
  await progress({
    workspaceId: b.workspaceId, subject: { type: "brand", id: b.brandId }, step: "scan", status: "done", detail: { pages: r.pages.length, products, facts } as Json,
    label: r.pages.length === 0 ? `We could not read ${host}` : `Read ${many(r.pages.length, "page")} of ${host}`,
  });
  if (!i.refresh && r.pages.length === 0) await notify({ workspaceId: b.workspaceId, kind: "scan_partial", title: `We could not read ${host}`, body: reason ?? undefined, href: routes.brand, dedupeKey: `scan-partial:${b.brandId}:${new Date().toISOString().slice(0, 10)}` });
  return { status: brand.status as ScanResult["status"], reason, pages: r.pages.length, products, facts };
}
