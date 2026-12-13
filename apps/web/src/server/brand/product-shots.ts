import type { ScrapedPage } from "@marketone/integrations";
import { largestImageUrl } from "./images.ts";
import { PERSON_NEARBY, structuredProducts } from "./offers.ts";
import { cleanUrl } from "./urls.ts";

/** A picture on a product's page. `sure` when the page itself says it shows this product; the others still need a look. */
export interface Shot { url: string; alt: string | null; sure: boolean }
export interface ShotsOf { name: string; url: string | null; brandName: string | null; /** Names of the other products, so a picture of one of them is never taken. */ others: string[] }
type Page = Pick<ScrapedPage, "url" | "markdown" | "images" | "products" | "socialImage">;

const SMALL = new Set(["the", "a", "an", "of", "and", "or", "with", "for", "in", "by", "to", "on", "our", "your"]);
const EXTENSION = /\.(jpe?g|png|webp|avif|heic|tiff?|html?|php|aspx?)$/i;
export const wordsOf = (s: string): string[] => s.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && (w.length > 1 || /\d/.test(w)) && !SMALL.has(w));
/** Numbers added by the shop's system, such as 0736020 or pe740347, say nothing about what is on sale. */
const isCode = (w: string) => /\d/.test(w) && w.length > 4;
/** The last part of an address that has words in it. */
const lastPart = (url: string): string => {
  try {
    const parts = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean).slice(-2).map((x) => x.replace(EXTENSION, "")).reverse();
    return parts.find((x) => wordsOf(x).some((w) => !isCode(w) && !/^\d+$/.test(w))) ?? parts[0] ?? "";
  } catch { return ""; }
};

const folderOf = (url: string): string => { try { return decodeURIComponent(new URL(url).pathname).split("/").at(-2) ?? ""; } catch { return ""; } };

/** The page named after a product, for one that was only seen in a list. */
export const pageNamed = (name: string, urls: readonly string[]): string | null => {
  const want = new Set(wordsOf(name)), extra = (u: string) => wordsOf(lastPart(u)).filter((w) => !want.has(w) && !isCode(w) && !/^\d{4,}$/.test(w)).length;
  return want.size ? ([...urls].filter((u) => { const has = new Set(wordsOf(lastPart(u))); return [...want].every((w) => has.has(w)); }).sort((a, b) => extra(a) - extra(b) || a.length - b.length)[0] ?? null) : null;
};

/** Things on a product page that are not a photo of the product. A word that is part of the product's own name does not count. */
const NOISE = new Set(["logo", "logos", "icon", "icons", "sprite", "badge", "badges", "seal", "language", "languages", "payment", "payments", "visa", "mastercard", "paypal", "klarna", "flag", "avatar", "placeholder", "spinner", "loader", "banner", "sizechart", "sizeguide", "measurements", "dimensions", "comparison", "compare", "versus", "vs", "chart", "diagram", "infographic", "certificate", "certified", "award", "awards", "press", "swatch", "swatches", "thumbnail", "preview", "video", "review", "reviews", "reviewer", "ugc", "testimonial", "newsletter", "popup", "shipping", "delivery", "guarantee", "warranty", "instructions", "manual", "recipe", "recipes"]);
const NOISE_PAIR = /\b(size|sizing|fit|measuring)[\s_-]*(chart|guide|table)\b/i;
/** Picture services that hold what buyers sent in, which show people and rooms the shop does not own. */
const BUYER_PICTURES = /(\bugc[\d_-]|okendo|yotpo|loox|judge\.?me|stamped|bazaarvoice|reviews?\.io|trustpilot|cdninstagram|fbcdn|pinimg|ytimg)/i;

/** The same picture at another size, or on the shop's second picture server, counts once. */
export const pictureKey = (url: string): string => {
  const path = bigger(url).replace(/^https?:\/\/[^/]*/i, "").split("?")[0]!.toLowerCase(), end = path.split("/").slice(-2).join("/");
  return end.length < 12 ? path : end;
};

/** Shops write the size into the address of a picture. This is the address without it. */
function bigger(url: string): string {
  const full = largestImageUrl(url);
  let u: URL;
  try { u = new URL(full); } catch { return full; }
  u.pathname = u.pathname
    .replace(/_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande)(?:_crop_[a-z]+)?(?:@\dx)?(?=\.\w+$)/i, "")
    .replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, "")
    .replace(/\/v1\/(?:fill|fit|crop)\/[^/]+\/[^/]+$/, "")
    .replace(/\/stencil\/\d+(?:x\d+|w)\//, "/stencil/original/")
    .replace(/\/image\/cache\/(?=catalog\/)/, "/image/")
    .replace(/(\/catalog\/product)\/cache\/[^/]+(?=\/)/, "$1");
  if (/^\d+w$/.test(u.searchParams.get("format") ?? "")) u.searchParams.set("format", "2500w");
  return u.href;
}
/** Every address worth trying for one picture, largest first. */
export const addressesOf = (url: string): string[] => [...new Set([bigger(url), largestImageUrl(url), url])];

const PICTURE = /\.(jpe?g|png|webp|avif)(\?|$)/i;
interface Seen { url: string; alt: string; after: string; /** The page the picture leads to. */ href: string | null; at: number }
/** Pictures in the page's text, each with the link around it. Reads every character once, so a broken page cannot hold it up. */
export function picturesIn(markdown: string): Seen[] {
  const open: { at: number; image: boolean }[] = [], found: (Seen & { end: number })[] = [];
  for (let i = 0; i < markdown.length; i++) {
    const c = markdown[i];
    if (c === "\\") { i++; continue; }
    if (c === "[") { open.push({ at: i, image: markdown[i - 1] === "!" && markdown[i - 2] !== "\\" }); if (open.length > 50) open.shift(); continue; }
    if (c !== "]") continue;
    const start = open.pop();
    if (!start || markdown[i + 1] !== "(") continue;
    const end = markdown.indexOf(")", i + 2);
    if (end < 0) break;
    const target = markdown.slice(i + 2, end).trim().split(/\s/)[0] ?? "";
    if (start.image) found.push({ url: target, alt: markdown.slice(start.at + 1, i).trim(), after: markdown.slice(end + 1, end + 80), href: null, at: start.at, end });
    else for (let n = found.length - 1; n >= 0 && found[n]!.at > start.at; n--) found[n]!.href ??= target;
    i = end;
  }
  return found.map(({ end: _end, ...f }) => f);
}

/**
 * The pictures of one product on its own page, surest first. What the page's code lists for the product comes before what its
 * pictures are called, and a picture that only stands in the right place comes last. Pictures of other products, people, charts,
 * badges and reviews are left out.
 */
export function shotsOf(page: Page, p: ShotsOf, max = 10): Shot[] {
  const home = cleanUrl(page.url), brand = new Set(wordsOf(p.brandName ?? ""));
  const strip = (w: string[]) => { const left = w.filter((x) => !brand.has(x)); return new Set(left.length ? left : w); };
  const name = strip(wordsOf(p.name)), slug = strip(wordsOf(lastPart(page.url)).filter((w) => !isCode(w)));
  const others = p.others.map((o) => strip(wordsOf(o))).filter((o) => o.size > 0 && [...o].some((w) => !name.has(w)));
  const shared = (want: Set<string>, has: Set<string>) => (want.size ? [...want].filter((w) => has.has(w)).length / want.size : 0);
  const all = (has: Set<string>) => shared(name, has) === 1 || shared(slug, has) === 1;
  const own = new Set([...name, ...slug]), hits = (has: Set<string>) => [...has].filter((w) => own.has(w)).length;
  // The product whose whole name is there wins, and the longer name wins over the shorter one inside it
  const isOther = (has: Set<string>) => { const mine = all(has) ? hits(has) : 0; return others.some((o) => shared(o, has) === 1 && o.size > mine); };
  const told = (url: string, alt: string) => new Set([...wordsOf(alt), ...wordsOf(lastPart(url))]);
  /** How well what a picture is called fits this product: 1 exactly, 2 well, 3 unknown, null when it is called something else. */
  const fit = (url: string, alt: string): 1 | 2 | 3 | null => {
    if (isOther(told(url, alt))) return null;
    const file = new Set(wordsOf(lastPart(url)).filter((w) => !isCode(w))), strange = [...file].filter((w) => !own.has(w) && !brand.has(w) && !/\d/.test(w)).length;
    if (hits(file) >= Math.min(2, name.size, slug.size || 2)) return all(file) ? (strange ? 2 : 1) : strange ? null : 2;
    return all(new Set(wordsOf(alt))) ? 2 : 3;
  };
  const junk = (url: string, alt: string) => !/^https?:/i.test(url) || /\.(svg|gif)(\?|$)/i.test(url) || BUYER_PICTURES.test(url) || NOISE_PAIR.test(`${alt} ${lastPart(url)}`)
    || [...told(url, alt), ...wordsOf(url.split("/").slice(3, -1).join(" "))].some((w) => NOISE.has(w) && !name.has(w));

  const picked = new Map<string, Shot & { rank: number }>();
  const add = (url: string, alt: string | null, sure: boolean, rank: number) => {
    const key = pictureKey(url), had = picked.get(key);
    if (!had) picked.set(key, { url, alt: alt || null, sure, rank });
    else { had.alt ??= alt || null; had.sure ||= sure; had.rank = Math.min(had.rank, rank); }
  };

  const listed = structuredProducts(page.products as never, page.url).map((x) => ({ ...x, words: strip(wordsOf(x.name)) }));
  const item = listed.find((x) => shared(name, x.words) === 1 || shared(x.words, name) === 1) ?? (listed.length === 1 && !isOther(listed[0]!.words) ? listed[0] : undefined);
  for (const i of item?.images ?? []) if (!junk(i.url, i.alt ?? "")) add(i.url, i.alt, true, 0);

  // A small picture that opens a larger one stands for the larger one. One that leads to another product's page belongs to that product
  const pictures = picturesIn(page.markdown).map((x) => { let url = x.href && PICTURE.test(x.href) ? x.href : x.url; try { url = new URL(url, page.url).href; } catch { /* left as it is and dropped below */ } return { ...x, url }; });
  const leadsAway = (x: Seen) => { if (!x.href || PICTURE.test(x.href)) return false; const to = cleanUrl(x.href, page.url); return to !== null && to !== home && !all(new Set(wordsOf(lastPart(to)))); };
  const title = page.markdown.search(/^#\s+\S/m), from = title < 0 ? 0 : Math.max(0, title - 4000);
  const until = pictures.find((x) => x.at > Math.max(0, title) && leadsAway(x))?.at ?? Infinity;
  const away = new Set(pictures.filter(leadsAway).map((x) => pictureKey(x.url))), people = new Set(pictures.filter((x) => PERSON_NEARBY.test(`${x.alt} ${x.after}`)).map((x) => pictureKey(x.url)));
  const seen = [...pictures, ...page.images.map((url): Seen => ({ url, alt: "", after: "", href: null, at: Infinity }))];
  for (const x of seen) {
    const key = pictureKey(x.url);
    if (junk(x.url, x.alt) || away.has(key) || people.has(key)) continue;
    const how = fit(x.url, x.alt);
    if (how === null) continue;
    if (how < 3) add(x.url, x.alt, true, how);
    // Some shops number their pictures and name the folder after the product
    else if ((x.at >= from && x.at < until) || hits(new Set(wordsOf(folderOf(x.url)))) > 1) add(x.url, x.alt, false, 4);
  }
  // Shops often use one banner for every page they share, so this one is only sure when it is in the gallery or named like the product
  const social = page.socialImage;
  const how = social && !junk(social, "") && !away.has(pictureKey(social)) ? fit(social, "") : null;
  if (social && how) add(social, null, how < 3, 3);

  // With enough pictures of exactly this one, sets and other versions stay out
  const found = [...picked.values()], exact = found.filter((x) => x.rank < 2);
  return (exact.length > 2 ? exact : found).sort((a, b) => Number(b.sure) - Number(a.sure) || a.rank - b.rank).slice(0, max).map(({ rank: _rank, ...s }) => s);
}
