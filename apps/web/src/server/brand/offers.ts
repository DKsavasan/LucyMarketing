import "server-only";
import { isVerbatim, unknownNumbers, type FactDraft, type OfferExtract } from "@marketone/core";
import type { Insert, Json, Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import type { BrandRef, PhotoCandidate } from "./assets.ts";
import type { PhotoSearch } from "./physical.ts";
import { asJson } from "./store.ts";
import { cleanUrl } from "./urls.ts";

/** products.meta. `edited` and `removed` protect the person's own changes from later website reads. */
export interface ProductMeta { features?: string[]; siteName?: string; edited?: string[]; removed?: boolean; code?: string | null; endsOn?: string | null; conditions?: string | null; seenAt?: string; /** Photos the website listed for it, saved or not. */ images?: string[]; photos?: PhotoSearch }
export const productMeta = (p: Pick<Row<"products">, "meta">): ProductMeta => (p.meta && typeof p.meta === "object" && !Array.isArray(p.meta) ? (p.meta as ProductMeta) : {});

export interface ProductDraft { name: string; kind: "product" | "service" | "plan" | "offer" | "event" | "app"; description: string | null; price: number | null; currency: string | null; priceText: string | null; url: string | null; category: string | null; bestSeller: boolean; features: string[]; images: { url: string; alt: string | null }[]; code?: string | null; endsOn?: string | null; conditions?: string | null }

type Loose = { [k: string]: unknown };
const obj = (v: unknown): Loose => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const nameKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Some shops put their product names in quotation marks. They are not part of the name. */
const unquoted = (s: string) => /^["'“”‘’«]([^"“”«»]+)["'“”‘’»]$/.exec(s.trim())?.[1]?.trim() ?? s.trim();
const currencyCode = (v: string | null) => (v && /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : null);

/** The price the way the shop shows it. A reader that only gives "105.00 GBP" gets the sign and loses the empty pence. */
function shownPrice(amount: number, currency: string | null, formatted: string | null): string {
  if (formatted && !(currency && formatted.toUpperCase().includes(currency))) return formatted;
  if (!currency) return formatted ?? String(amount);
  try { return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol", trailingZeroDisplay: "stripIfInteger" }).format(amount); } catch { return formatted ?? `${amount} ${currency}`; }
}

/** Products the page itself describes in structured form: exact prices, stock and photos. */
export function structuredProducts(raw: Json[], pageUrl: string): ProductDraft[] {
  return raw.flatMap((entry) => {
    const p = obj(entry);
    const name = str(p.title) ?? str(p.name);
    if (!name || name.length > 200) return [];
    const variants = list(p.variants).map(obj);
    const prices = variants.map((v) => obj(v.price)).filter((x) => num(x.amount) !== null).sort((a, b) => num(a.amount)! - num(b.amount)!);
    const low = prices[0], high = prices.at(-1);
    const several = low && high && low.amount !== high.amount;
    const shown = low ? shownPrice(num(low.amount)!, currencyCode(str(low.currency)), str(low.formatted)) : null;
    const images = new Map<string, string | null>();
    for (const i of [...list(p.images), ...variants.flatMap((v) => list(v.images))].map((i) => (typeof i === "string" ? { url: i } : obj(i)))) { const u = str((i as Loose).url); if (u && !images.has(u)) images.set(u, str((i as Loose).alt)); }
    return [{
      name: unquoted(name), kind: "product" as const, description: str(p.description)?.slice(0, 1200) ?? null, price: low ? num(low.amount) : null, currency: currencyCode(str(low?.currency)),
      priceText: shown && several ? `from ${shown}` : shown, url: cleanUrl(str(p.url) ?? pageUrl, pageUrl), category: str(p.category), bestSeller: false, features: [],
      images: [...images].slice(0, 6).map(([url, alt]) => ({ url, alt })),
    }];
  });
}

/** Words next to a picture that mean it shows a person, such as the designer. Nobody agreed to be in an ad, so those are never taken. */
export const PERSON_NEARBY = /portrait|headshot|designer|designed by|founder|photographer|author|our team|reviewer|customer photo/i;
/**
 * Some shops describe a product in code without its photos. The photos on its page named like the page's address are its own:
 * "lamp-white__123.jpg" belongs to /p/lamp-white-456, "lamp-white-oak.jpg" is another version. Only photos the page shows with
 * a caption count, so one of a person, or of another size, can be told apart and left out.
 */
export function withPagePhotos(products: Json[], page: { url: string; markdown: string }): Json[] {
  const only = products.length === 1 ? obj(products[0]) : null;
  if (!only || [...list(only.images), ...list(only.variants).flatMap((v) => list(obj(v).images))].length) return products;
  const split = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !/\d|^(jpe?g|png|webp|avif|html?)$/.test(w));
  const parts = (url: string) => { try { return decodeURIComponent(new URL(url, page.url).pathname).split("/").filter(Boolean); } catch { return []; } };
  const bare = (url: string) => url.split("?")[0]!, name = new Set(split(parts(page.url).at(-1) ?? ""));
  if (name.size < 2) return products;
  const own = (part: string) => { const w = split(part); return w.length >= 2 && w.every((x) => name.has(x)) && new Set(w).size >= name.size * 0.75; };
  const numbers = (s: string) => s.match(/\d+/g) ?? [], title = new Set(numbers(str(only.title) ?? str(only.name) ?? ""));
  const found = new Map<string, { url: string; alt: string; person: boolean }>();
  for (const m of page.markdown.matchAll(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g)) {
    const alt = m[1]!.trim(), url = m[2]!, after = page.markdown.slice(m.index + m[0].length, m.index + m[0].length + 80), had = found.get(bare(url));
    if (parts(url).slice(-2).some(own)) found.set(bare(url), { url, alt: had?.alt || alt, person: (had?.person ?? false) || PERSON_NEARBY.test(`${alt} ${after}`) });
  }
  const shown = [...found.values()].filter((p) => p.alt && !p.person && numbers(p.alt).every((n) => title.has(n)));
  const exact = shown.filter((p) => numbers(p.alt).length > 0), photos = exact.length ? exact : shown;
  return photos.length ? [{ ...only, images: photos.map(({ url, alt }) => ({ url, alt })) } as Json] : products;
}

/** A badge drawn inside a heading sticks to the name when the page is read: "Lamp Nnew colour". A name without those few letters is still the name. */
const isNamed = (name: string, text: string): boolean => {
  const parts = name.normalize("NFKC").trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return isVerbatim(name, text) || (parts.length > 1 && new RegExp(parts.join("\\s+\\S{0,3}"), "iu").test(text.normalize("NFKC")));
};

/** Keeps what the pages really show: the name has to be there, and a price that is not on a page is left blank. */
export function checkedProducts(d: OfferExtract, pages: { url: string; text: string }[]): ProductDraft[] {
  const all = pages.map((p) => p.text).join("\n");
  const urls = new Map(pages.map((p) => [cleanUrl(p.url), p.url]));
  const known = new Set([...all.matchAll(/https?:\/\/[^\s)"'<>\]]+/g)].map((m) => m[0]));
  const products = d.products.filter((p) => p.name.trim() && isNamed(p.name, all)).map((p): ProductDraft => {
    const priced = p.price !== null && unknownNumbers(all, String(p.price)).length === 0;
    const url = p.url ? cleanUrl(p.url) : null;
    return {
      name: unquoted(p.name).slice(0, 200), kind: p.kind, description: p.description, price: priced ? p.price : null, currency: priced ? currencyCode(p.currency) : null,
      priceText: p.priceText && isVerbatim(p.priceText, all) ? p.priceText : null, url: url && (urls.has(url) || [...known].some((k) => cleanUrl(k) === url)) ? url : (pages.length === 1 ? pages[0]!.url : null),
      category: p.category, bestSeller: p.bestSeller, features: p.features.filter((f) => unknownNumbers(all, f).length === 0).slice(0, 12), images: p.imageUrls.filter((u) => known.has(u)).slice(0, 6).map((u) => ({ url: u, alt: null })),
    };
  });
  const offers = d.offers.filter((o) => o.title.trim() && urls.has(cleanUrl(o.sourceUrl)) && unknownNumbers(all, `${o.title} ${o.detail}`).length === 0).map((o): ProductDraft => ({
    name: o.title.trim().slice(0, 200), kind: "offer", description: o.detail, price: null, currency: null, priceText: null, url: cleanUrl(o.sourceUrl), category: null, bestSeller: false, features: [], images: [],
    code: o.code && isVerbatim(o.code, all) ? o.code : null, endsOn: o.endsOn && /^\d{4}-\d{2}-\d{2}$/.test(o.endsOn) ? o.endsOn : null, conditions: o.conditions,
  }));
  return [...products, ...offers];
}

const TERM_KIND = { delivery: "delivery", returns: "returns", guarantee: "guarantee", trial: "offer", payment: "other", booking: "other" } as const;
export const termsAsFacts = (d: OfferExtract): FactDraft[] => d.terms.map((t) => ({ kind: TERM_KIND[t.kind], text: t.text, value: null, quote: null, attribution: null, rating: null, sourceUrl: t.sourceUrl, productName: null }));

/** Two readings of the same item become one: exact data from the page's code wins, the model fills in what it lacks. */
export function mergeProducts(structured: ProductDraft[], written: ProductDraft[]): ProductDraft[] {
  const out = new Map<string, ProductDraft>();
  for (const p of [...structured, ...written]) {
    const key = nameKey(p.name);
    if (!key) continue;
    const had = out.get(key) ?? [...out.values()].find((x) => x.kind === "product" && p.kind === "product" && x.url && x.url === p.url && (nameKey(x.name).includes(key) || key.includes(nameKey(x.name))));
    if (!had) { out.set(key, p); continue; }
    out.set(nameKey(had.name), {
      ...had, kind: p.kind === "offer" ? had.kind : p.kind, description: p.description && (!had.description || had.description.length > 400) ? p.description : had.description, price: had.price ?? p.price, currency: had.currency ?? p.currency, priceText: had.priceText ?? p.priceText,
      url: had.url ?? p.url, category: had.category ?? p.category, bestSeller: had.bestSeller || p.bestSeller, features: had.features.length ? had.features : p.features, images: had.images.length ? had.images : p.images,
    });
  }
  return [...out.values()];
}

/** Writes products without touching anything the person edited or removed. Returns the photos to fetch. */
export async function saveProducts(b: BrandRef, drafts: ProductDraft[]): Promise<{ saved: number; photos: PhotoCandidate[] }> {
  const db = serviceDb();
  const existing = ok(await db.from("products").select("*").eq("brand_id", b.brandId)) ?? [];
  const byName = new Map<string, Row<"products">>();
  for (const p of existing) { byName.set(nameKey(p.name), p); const site = productMeta(p).siteName; if (site) byName.set(nameKey(site), p); }
  // A list of products and the product's own page can spell its name differently. Its own address settles that it is the same one
  const bigWords = (s: string) => nameKey(s).split(" ").filter((w) => w.length > 3);
  const onlyOne = <T extends { kind: string; url: string | null }>(all: T[], url: string): T | null => { const at = all.filter((p) => p.kind === "product" && p.url && cleanUrl(p.url) === url); return at.length === 1 ? at[0]! : null; };
  const byAddress = (d: ProductDraft) => {
    const url = d.kind === "product" && d.url ? cleanUrl(d.url) : null, p = url && onlyOne(drafts, url) === d ? onlyOne(existing, url) : null;
    return p && bigWords(p.name).some((w) => bigWords(d.name).includes(w)) ? p : undefined;
  };
  const seenAt = new Date().toISOString();
  const photos: PhotoCandidate[] = [];
  let saved = 0;
  // A price without a currency is in the one the rest of the shop uses
  const currencies = new Set([...drafts.map((d) => d.currency), ...existing.map((p) => p.currency)].filter((c): c is string => !!c));
  const usual = currencies.size === 1 ? [...currencies][0]! : null;
  for (const d of drafts) {
    const had = byName.get(nameKey(d.name)) ?? byAddress(d);
    const meta = had ? productMeta(had) : {};
    if (meta.removed) continue;
    const keep = new Set(meta.edited ?? []);
    const fresh: Omit<Insert<"products">, "workspace_id" | "brand_id" | "name"> = {
      kind: d.kind, description: d.description, price: d.price, currency: d.currency ?? (d.price === null ? null : usual), price_text: d.priceText, url: d.url, category: d.category, best_seller: d.bestSeller, active: true,
    };
    for (const key of Object.keys(fresh) as (keyof typeof fresh)[]) if (keep.has(key) || (had && (fresh[key] === null || fresh[key] === undefined))) delete fresh[key];
    const nextMeta: ProductMeta = { ...meta, siteName: d.name, seenAt, ...(d.features.length && !keep.has("features") ? { features: d.features } : {}), ...(d.images.length ? { images: d.images.map((i) => i.url).filter((u) => u.length < 1000) } : {}), ...(d.kind === "offer" ? { code: d.code ?? null, endsOn: d.endsOn ?? null, conditions: d.conditions ?? null } : {}) };
    const row = had
      ? must(await db.from("products").update({ ...fresh, meta: asJson(nextMeta) }).eq("id", had.id).select("*").single())
      : must(await db.from("products").upsert({ ...fresh, name: d.name, workspace_id: b.workspaceId, brand_id: b.brandId, meta: asJson(nextMeta) }, { onConflict: "brand_id,name" }).select("*").single());
    byName.set(nameKey(d.name), row);
    saved++;
    photos.push(...d.images.map((i) => ({ url: i.url, productId: row.id, alt: i.alt ?? d.name })));
  }
  return { saved, photos };
}

type Rankable = Pick<Row<"products">, "id" | "url" | "best_seller">;
/** The photos of what is most likely to be advertised come first: what a campaign already sells, then best sellers, then what has a page or facts of its own. */
export function likelyFirst(photos: PhotoCandidate[], products: readonly Rankable[], known: { sold: ReadonlySet<string>; proven: ReadonlySet<string>; pages: ReadonlySet<string> }): PhotoCandidate[] {
  const shared = new Map<string, number>();
  for (const p of products) if (p.url) shared.set(p.url, (shared.get(p.url) ?? 0) + 1);
  const score = new Map(products.map((p) => [p.id, (known.sold.has(p.id) ? 8 : 0) + (p.best_seller ? 4 : 0) + (p.url && shared.get(p.url) === 1 && known.pages.has(p.url) ? 2 : 0) + (known.proven.has(p.id) ? 1 : 0)]));
  return photos.map((c, i) => ({ c, i, s: c.productId ? (score.get(c.productId) ?? 0) : -1 })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
}
export async function photosInOrder(b: BrandRef, photos: PhotoCandidate[], pages: readonly string[]): Promise<PhotoCandidate[]> {
  const db = serviceDb(), mine = { workspace_id: b.workspaceId, brand_id: b.brandId };
  const [products, campaigns, facts] = await Promise.all([
    db.from("products").select("id, url, best_seller").match({ ...mine, active: true }).then(must), db.from("campaigns").select("product_id").match(mine).not("product_id", "is", null).limit(500).then(must), db.from("facts").select("product_id").match({ ...mine, active: true }).not("product_id", "is", null).limit(500).then(must),
  ]);
  return likelyFirst(photos, products, { sold: new Set(campaigns.map((c) => c.product_id!)), proven: new Set(facts.map((f) => f.product_id!)), pages: new Set(pages) });
}

/** Promotions with an end date that has passed are put away, so no new ad offers them. */
export async function retireEndedOffers(b: BrandRef, today: string): Promise<void> {
  const rows = ok(await serviceDb().from("products").select("id, meta").eq("brand_id", b.brandId).eq("kind", "offer").eq("active", true)) ?? [];
  const ended = rows.filter((r) => { const { endsOn } = productMeta(r); return !!endsOn && endsOn < today; }).map((r) => r.id);
  if (ended.length) ok(await serviceDb().from("products").update({ active: false }).in("id", ended).select("id"));
}
