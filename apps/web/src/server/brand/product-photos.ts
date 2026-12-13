import "server-only";
import sharp from "sharp";
import type { Row } from "@marketone/core/db";
import type { ImageInput, ScrapedPage } from "@marketone/integrations";
import { must, ok, serviceDb } from "@/server/db.ts";
import { doubled } from "@/server/demo/doubles.ts";
import { shortName } from "@/server/generation/labels.ts";
import { rateLimit } from "@/server/limits.ts";
import { getMedia } from "@/server/media.ts";
import { progress } from "@/server/progress.ts";
import { reportError } from "@/server/report.ts";
import { inBatches, openPhoto, savePhoto, type BrandRef, type PhotoCandidate } from "./assets.ts";
import { describedOf, isOwnPage } from "./described.ts";
import { looksSame, type CleanImage } from "./images.ts";
import { productMeta } from "./offers.ts";
import { openProductPage, storePage } from "./pages.ts";
import { ENOUGH, know, settled, type Asset, type Known, type PhotosJob } from "./photo-state.ts";
import { isUpload, SMALLEST_PHOTO, type PhotoSearch } from "./physical.ts";
import { pageNamed, pictureKey, shotsOf, type Shot } from "./product-shots.ts";
import { ask } from "./prompts.ts";
import { readFacts, readOffers } from "./read-brand.ts";
import { asJson } from "./store.ts";
import { cleanUrl } from "./urls.ts";

/** More than five views of a product add nothing. */
const MOST = 5;
const LOCK_SECONDS = 60, LIMIT_MS = 45_000, PATIENCE_MS = 30_000, SCAN_PATIENCE_MS = 12_000, POLL_MS = 700;

export interface PhotosResult { /** False for services and other things nobody can photograph. */ physical: boolean; photos: number }

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const lookOf = (a: Pick<Asset, "meta">): string | null => { const look = (a.meta as { look?: unknown } | null)?.look; return typeof look === "string" ? look : null; };

/**
 * Makes sure the photos of a product are there before anything is drawn from them: the ones the scan is saving, then the ones the
 * website listed for it, then its own page. Never throws, because ads can also be made without showing the product. Asked twice at
 * the same time, the second one waits for the first.
 */
export async function ensureProductPhotos(job: PhotosJob, o: { patienceMs?: number } = {}): Promise<PhotosResult> {
  try {
    const until = Date.now() + (o.patienceMs ?? PATIENCE_MS), key = `product-photos:${job.productId}`;
    for (;;) {
      const now = await know(job);
      if (!now?.physical) return { physical: false, photos: 0 };
      if (settled(now)) return { physical: true, photos: now.own.length };
      if ((await rateLimit(key, 1, LOCK_SECONDS)).allowed) {
        // Work that takes longer goes on and saves what it finds, but nobody waits for it
        try { return { physical: true, photos: (await Promise.race([find(job, now), pause(LIMIT_MS).then(() => null)])) ?? now.own.length }; } finally { ok(await serviceDb().from("rate_limits").delete().eq("key", key)); }
      }
      if (Date.now() > until) return { physical: true, photos: now.own.length };
      await pause(POLL_MS);
    }
  } catch (e) {
    reportError(e, "product photos");
    await remember(job.productId, { state: "failed", from: null }).catch(() => undefined);
    return { physical: true, photos: 0 };
  }
}
async function remember(productId: string, search: Omit<PhotoSearch, "at">): Promise<void> {
  const db = serviceDb(), now = must(await db.from("products").select("meta").eq("id", productId).single());
  ok(await db.from("products").update({ meta: asJson({ ...productMeta(now), photos: { ...search, at: new Date().toISOString() } }) }).eq("id", productId));
}

async function find(job: PhotosJob, first: Known): Promise<number> {
  const name = shortName(first.product.name), page = await pageOf(job, first);
  const say = async (label: string, status: "running" | "done", more: { found?: number } = {}) => { if (job.campaignId) await progress({ workspaceId: job.workspaceId, subject: { type: "campaign", id: job.campaignId }, step: "photos", label, status, detail: { productId: job.productId, ...more } }); };
  await say(page ? `Getting photos of ${name} from your website` : `Looking for photos of ${name}`, "running");
  let now = first, failed = false, doubted = new Set<string>();
  const sure = () => now.own.filter((a) => !doubted.has(a.id)), again = async () => { now = (await know(job)) ?? now; };
  const add = async (shots: Shot[]) => { const r = await take(job, { ...now, own: sure() }, shots); await again(); return r.broken; };

  if ((await scanAt(job.brandId)) === "photos") { await waitForScan(job.brandId, "photos"); await again(); }
  if (first.search === null && now.own.length) { doubted = await lookThrough(job, now); await again(); }
  const listed = (productMeta(now.product).images ?? []).map((url): Shot => ({ url, alt: name, sure: true }));
  if (sure().length < ENOUGH && listed.length) await add(listed);
  const unread = page !== null && !(await wasRead(job, page));
  let learned: Promise<void> | null = null;
  if (page && (sure().length < ENOUGH || unread)) {
    try {
      const read = await openProductPage(job, page);
      if (read && unread) learned = learn(job, read, now.brand.url ?? page);
      const others = now.products.filter((p) => p.id !== job.productId && p.kind === "product").map((p) => p.name);
      if (read && sure().length < ENOUGH) failed = await add(shotsOf(read, { name: now.product.name, url: page, brandName: cardName(now.brand), others }));
    } catch (e) { failed = true; reportError(e, "product photos page"); }
  }
  // The photos the owner or the website gave without saying what they show may be of this product
  if (now.own.length === 0) { if (!(await claimLoose(job, now))) failed = true; await again(); }
  if (now.own.length === 0 && (await waitForScan(job.brandId, "any"))) await again();
  if (doubted.size && sure().length) { await putAway([...doubted]); await again(); }

  await learned;
  const found = now.own.length;
  await remember(job.productId, { state: found ? "found" : failed ? "failed" : "none", from: first.product.url });
  await say(found === 0 ? `No photo of ${name} found, so the ads will not show it` : found === 1 ? `Saved a photo of ${name}` : `Saved ${found} photos of ${name}`, "done", { found });
  return found;
}
const wasRead = async (b: BrandRef, url: string): Promise<boolean> => !!ok(await serviceDb().from("web_pages").select("id").eq("brand_id", b.brandId).is("competitor_id", null).eq("url", cleanUrl(url) ?? url).limit(1).maybeSingle());
/** The scan reads a part of a large shop. What is about to be advertised must have its price and its facts, so its own page is read for those as well. */
async function learn(job: PhotosJob, read: ScrapedPage, siteUrl: string): Promise<void> {
  try {
    const stored = await storePage(job, read, "product", null);
    await readOffers(job, siteUrl, [stored]);
    await readFacts(job, [stored]);
  } catch (e) { reportError(e, "product page facts"); }
}
const putAway = async (ids: string[]) => { if (ids.length) ok(await serviceDb().from("brand_assets").update({ usable: false }).in("id", ids)); };
/** The product's own page. Several products listed on one page share its address, so then a page named after this one is better. */
async function pageOf(b: BrandRef, k: Known): Promise<string | null> {
  if (describedOf(k.brand)) return null;
  const url = k.product.url && isOwnPage(k.product.url, k.brand) ? k.product.url : null;
  if (url && !k.products.some((p) => p.id !== k.product.id && p.url === url)) return url;
  const pages = must(await serviceDb().from("web_pages").select("url").eq("brand_id", b.brandId).is("competitor_id", null).limit(200));
  return pageNamed(k.product.name, pages.map((p) => p.url)) ?? url;
}
const cardName = (brand: Row<"brands">): string | null => { const n = (brand.card as { name?: unknown } | null)?.name; return typeof n === "string" ? n : brand.name; };

/** Opens the pictures, leaves out repeats and the ones that show something else, and saves the best of the rest for this product. */
async function take(job: PhotosJob, now: Known, shots: Shot[]): Promise<{ broken: boolean }> {
  const mine = now.assets.filter((a) => a.product_id === job.productId), had = new Set(mine.flatMap((a) => (a.source_url ? [pictureKey(a.source_url)] : [])));
  const fresh = shots.filter((s) => !had.has(pictureKey(s.url))).slice(0, 8), looks = mine.map(lookOf).filter((l): l is string => l !== null);
  const opened = (await inBatches(fresh, 4, async (shot) => { const image = await openPhoto(shot.url); return image ? { shot, image } : null; })).filter((x) => x !== null);
  const different = opened.filter(({ image }) => { if (looks.some((l) => looksSame(l, image.look))) return false; looks.push(image.look); return true; });
  const verdicts = await check(job, now.product, different.map((x) => x.image.bytes));
  const keep = different.filter((x, i) => (x.shot.sure ? (verdicts?.get(i) ?? "pass") === "pass" : verdicts?.get(i) === "pass")).slice(0, MOST - now.own.length);
  // One at a time, so the first picture on the page stays the first one here
  for (const { shot, image } of keep) await keepPhoto(job, now, image, { url: shot.url, productId: job.productId, alt: shot.alt ?? shortName(now.product.name) });
  return { broken: fresh.length > 0 && opened.length === 0 };
}
/** A photo we already have without knowing what it shows becomes this product's, instead of being kept twice. */
async function keepPhoto(b: BrandRef, now: Known, image: CleanImage, c: PhotoCandidate): Promise<void> {
  const same = now.assets.find((a) => a.product_id === null && a.usable && a.kind === "photo" && a.storage_path?.includes(image.key));
  if (same) ok(await serviceDb().from("brand_assets").update({ product_id: c.productId, kind: "product_photo", description: same.description ?? c.alt }).eq("id", same.id).is("product_id", null));
  else await savePhoto(b, image, c);
}

/**
 * A shop's own list of photos can hold size charts and pictures of other things, so the ones the scan saved are looked at once.
 * Those that do not show the product stay out of ads. When none seems to show it, they are only doubted until something better is found.
 */
async function lookThrough(job: PhotosJob, now: Known): Promise<Set<string>> {
  const saved = await openSaved(now.own.filter((a) => !isUpload(a))), verdicts = await check(job, now.product, saved.map((x) => x.bytes));
  const wrong = saved.filter((_, i) => (verdicts?.get(i) ?? "pass") !== "pass").map((x) => x.a.id);
  if (wrong.length === saved.length) return new Set(wrong);
  await putAway(wrong);
  return new Set();
}
const openSaved = async (assets: Asset[]) => (await inBatches(assets.slice(0, 8), 4, async (a) => { const file = await getMedia(a.storage_path!).catch(() => null); return file ? { a, bytes: file.bytes } : null; })).filter((x) => x !== null);

/** Asks the small picture model what each picture shows. Null when it cannot be asked, and then the rules about the page decide. */
async function check(job: PhotosJob, product: Pick<Row<"products">, "name" | "description">, pictures: Uint8Array[]): Promise<Map<number, string> | null> {
  if (!pictures.length) return new Map();
  // A stand-in has not seen the pictures
  if (doubled("llm")) return null;
  try {
    const images = await Promise.all(pictures.map(async (bytes): Promise<ImageInput> => ({ data: await sharp(bytes).resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer(), mediaType: "image/jpeg" })));
    const { pictures: seen } = await ask.productPhotos(job, { product: [product.name, product.description?.slice(0, 400)].filter(Boolean).join("\n"), images });
    return new Map(seen.map((p) => [p.number - 1, p.verdict]));
  } catch (e) { reportError(e, "product photos check"); return null; }
}

/** False when there were photos to look at but nobody to ask. */
async function claimLoose(job: PhotosJob, now: Known): Promise<boolean> {
  const opened = await openSaved(now.assets.filter((a) => a.product_id === null && a.usable && a.consent && ["photo", "upload"].includes(a.kind) && Math.min(a.width ?? 0, a.height ?? 0) >= SMALLEST_PHOTO));
  const verdicts = await check(job, now.product, opened.map((x) => x.bytes));
  // Photos the owner added are of their own work, so they count unless the look says otherwise. The website's may show anything
  const told = describedOf(now.brand) !== null, ids = opened.filter(({ a }, i) => (verdicts ? (verdicts.get(i) ?? (told && isUpload(a) ? "pass" : null)) === "pass" : false)).map((x) => x.a.id).slice(0, MOST);
  if (ids.length) ok(await serviceDb().from("brand_assets").update({ product_id: job.productId }).in("id", ids).is("product_id", null));
  return verdicts !== null;
}

/* ---------- The scan may still be at work ---------- */

/** What the website scan is doing: saving photos, something else, or nothing. One that went silent long ago counts as nothing. */
async function scanAt(brandId: string): Promise<"photos" | "other" | null> {
  const lines = must(await serviceDb().from("progress_events").select("step, status, created_at").eq("subject_type", "brand").eq("subject_id", brandId).in("step", ["scan", "photos"]).order("id", { ascending: false }).limit(10));
  const scan = lines.find((l) => l.step === "scan"), photos = lines.find((l) => l.step === "photos");
  if (scan?.status !== "running" || Date.now() - Date.parse(scan.created_at) > 10 * 60_000) return null;
  return photos?.status === "running" && photos.created_at >= scan.created_at ? "photos" : "other";
}
async function waitForScan(brandId: string, what: "photos" | "any"): Promise<boolean> {
  const until = Date.now() + SCAN_PATIENCE_MS;
  let waited = false;
  for (let at = await scanAt(brandId); at && (what === "any" || at === "photos") && Date.now() < until; at = await scanAt(brandId)) { waited = true; await pause(POLL_MS); }
  return waited;
}
