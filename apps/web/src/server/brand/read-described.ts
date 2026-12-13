import "server-only";
import { isVerbatim, type BrandColor } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import { getMedia } from "@/server/media.ts";
import { progress } from "@/server/progress.ts";
import type { BrandRef } from "./assets.ts";
import type { Described } from "./described.ts";
import { embedMissing } from "./embeddings.ts";
import type { FirstLook } from "./first-look.ts";
import { mainColors } from "./images.ts";
import { productMeta } from "./offers.ts";
import { storePage, type ReadPage } from "./pages.ts";
import { readFacts, readOffers, saveBlankCard, saveFirstLook, writeCard, writeDesign, writePositioning } from "./read-brand.ts";
import { attempt, createProblems, type Steps } from "./steps.ts";
import { loadBrand, patchBrand } from "./store.ts";
import { many } from "./text.ts";

const NOTE = "There is no website. The page is everything the owner wrote about their own work. Leave out whatever it does not say.";
const REFRESH_EVERY_MS = 7 * 86_400_000, COLORS = 4;

const photosOf = async (b: BrandRef) => must(await serviceDb().from("brand_assets").select("storage_path").match({ workspace_id: b.workspaceId, brand_id: b.brandId, usable: true }).in("kind", ["photo", "product_photo"]).not("storage_path", "is", null).order("created_at").limit(5)).map((a) => a.storage_path!);

/** The strongest colours in the person's own photos, so the card and the ads start out looking like them. */
async function lookOf(b: BrandRef, told: Described): Promise<FirstLook> {
  const found = (await Promise.all((await photosOf(b)).slice(0, 3).map((path) => getMedia(path).then((m) => mainColors(m.bytes)).catch(() => [])))).flat();
  const hexes = [...new Set(found.sort((x, y) => y.weight - x.weight).map((c) => c.hex))].slice(0, COLORS);
  const roles: BrandColor["role"][] = ["primary", "secondary", "accent", "other"];
  return { name: told.name, colors: hexes.map((hex, i) => ({ hex, role: roles[i]!, name: null })), fonts: [], logoUrls: [], tone: null, note: NOTE };
}

/**
 * New words replace the old ones, so every fact they no longer hold word for word goes until it is read again. One that an ad
 * already uses is put away instead of deleted, so that ad can still show what it was built on: those ids are returned.
 * Anything the person typed into the card themselves stays.
 */
export async function forgetTold(b: BrandRef, next: Pick<Described, "name" | "offer">): Promise<string[]> {
  const db = serviceDb(), mine = { workspace_id: b.workspaceId, brand_id: b.brandId }, words = `${next.name}\n${next.offer}`;
  const [ads, facts, products] = await Promise.all([db.from("ads").select("fact_ids").match(mine).then(must), db.from("facts").select("id, text").match({ ...mine, source: "website", active: true }).then(must), db.from("products").select("id, meta").match({ ...mine, active: true }).then(must)]);
  const used = new Set(ads.flatMap((a) => a.fact_ids)), gone = facts.filter((f) => !isVerbatim(f.text, words)).map((f) => f.id);
  const free = gone.filter((id) => !used.has(id)), kept = gone.filter((id) => used.has(id));
  const sold = products.filter((p) => { const m = productMeta(p); return m.siteName && !m.edited?.length && !isVerbatim(m.siteName, words); }).map((p) => p.id);
  if (free.length) ok(await db.from("facts").delete().in("id", free).select("id"));
  if (kept.length) ok(await db.from("facts").update({ active: false }).in("id", kept).select("id"));
  if (sold.length) ok(await db.from("products").update({ active: false }).in("id", sold).select("id"));
  return kept;
}

/** These facts came from the person, not from a page, so no page is shown as their source. */
const withoutPage = async <T>(b: BrandRef, value: T): Promise<T> => { ok(await serviceDb().from("facts").update({ source_url: null }).match({ workspace_id: b.workspaceId, brand_id: b.brandId, source: "website" }).not("source_url", "is", null).select("id")); return value; };

export interface ToldResult { status: "ready" | "partial" | "failed"; reason: string | null; pages: number; products: number; facts: number }

/** The same brand card a website gives, written from the person's own words and photos. Nothing is looked up and nothing is guessed. */
export async function readDescribed(i: BrandRef & { url: string; refresh: boolean }, told: Described, s: Steps, o: { market?: boolean } = {}): Promise<ToldResult> {
  const b: BrandRef = { workspaceId: i.workspaceId, brandId: i.brandId }, problems = createProblems();
  if (i.refresh) {
    // Their words do not change by themselves, the market does
    if (o.market !== false) await s.send("start-market", "brand/market.requested", b);
  } else {
    await s.sideBySide(async () => {
      const looking = attempt(s, b, { id: "look", label: "Finding your colours", done: (l) => (l.colors.length ? `Found ${many(l.colors.length, "colour")} in your photos` : "Your words are in") }, async () => { const look = await lookOf(b, told); await saveFirstLook(b, look, i.url, null); return look; });
      const reading = s.run("words", () => storePage(b, { url: i.url, title: told.name, description: null, markdown: `# ${told.name}\n\n${told.offer}`, screenshotUrl: null, images: [], links: [], branding: null, products: [], json: null, language: null, statusCode: 200 }, "about", told.name)).then((p): ReadPage[] => [p]);
      const design = looking.then(async (look) => look && attempt(s, b, { id: "design", label: "Studying how your photos look", done: "Look and feel described" }, async () => writeDesign(b, look, (await photosOf(b))[0] ?? null)));
      const card = Promise.all([looking, reading]).then(([look, pages]) => attempt(s, b, { id: "card", label: "Writing your brand card", done: "Brand card ready", problems, instead: "We could not write the brand card. You can fill it in yourself or try again." }, () =>
        writeCard(b, { siteUrl: i.url, look: look ?? { name: told.name, colors: [], fonts: [], logoUrls: [], tone: null, note: NOTE }, pages, screenshot: null, name: told.name })));
      const offers = Promise.all([card, reading]).then(([, pages]) => attempt(s, b, { id: "offers-told-1", label: "Listing what you sell", done: (r) => (r.products ? `Found ${many(r.products, "thing")} you sell` : "No products named yet") }, () => readOffers(b, i.url, pages).then((r) => withoutPage(b, r))));
      const facts = Promise.all([offers, reading]).then(([, pages]) => attempt(s, b, { id: "facts-told-1", label: "Collecting proof you can use in ads", done: (r) => (r.facts ? `Saved ${many(r.facts, "fact")} from what you wrote` : "No facts to use yet") }, async () => {
        const read = await readFacts(b, pages);
        if (told.away.length && read.texts.length) ok(await serviceDb().from("facts").update({ active: true }).eq("brand_id", b.brandId).in("id", told.away).in("text", read.texts).select("id"));
        return withoutPage(b, read);
      }));
      const positioning = Promise.all([card, reading]).then(async ([written, pages]) => {
        const r = written && (await attempt(s, b, { id: "positioning", label: "Working out what sets you apart", done: "Positioning ready" }, () => writePositioning(b, pages)));
        if (o.market !== false) await s.send("start-market", "brand/market.requested", b);
        return r;
      });
      await Promise.all([design, card, offers, facts, positioning]);
    });
    await attempt(s, b, { id: "meaning", label: "Sorting facts by meaning", quiet: true }, () => embedMissing(b, "facts"));
  }
  return s.run("finish", async () => {
    const db = serviceDb(), count = async (table: "products" | "facts") => { const c = await db.from(table).select("id", { count: "exact", head: true }).eq("brand_id", b.brandId).eq("active", true); ok(c); return c.count ?? 0; };
    const [products, facts] = [await count("products"), await count("facts")], reason = problems.list().slice(0, 2).join(" ") || null;
    if (!(await loadBrand(b.workspaceId, b.brandId)).card) await saveBlankCard(b, i.url);
    const brand = await patchBrand(b.workspaceId, b.brandId, () => ({ status: reason ? "partial" : "ready", scan_error: reason, last_scanned_at: new Date().toISOString(), next_scan_at: new Date(Date.now() + REFRESH_EVERY_MS).toISOString() }));
    await progress({ workspaceId: b.workspaceId, subject: { type: "brand", id: b.brandId }, step: "scan", status: "done", label: "Read what you told us", detail: { pages: 1, products, facts } });
    return { status: brand.status as ToldResult["status"], reason, pages: 1, products, facts };
  });
}
