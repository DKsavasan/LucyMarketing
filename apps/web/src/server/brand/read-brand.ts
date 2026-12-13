import "server-only";
import { toBrandCard, toDesignProfile, toPositioning, type BrandCard, type PositioningDraft } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import type { ImageInput } from "@marketone/integrations";
import { must, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { getMedia } from "@/server/media.ts";
import { cached } from "@/server/reference.ts";
import type { BrandRef, PhotoCandidate } from "./assets.ts";
import { answersOf, brandContext } from "./context.ts";
import { withScraped, wholeCard } from "./corrections.ts";
import { checkedFacts, checkedTerms, saveFacts } from "./facts.ts";
import { checkedProducts, mergeProducts, saveProducts, structuredProducts, termsAsFacts } from "./offers.ts";
import { ctxOf, pagesById, type HomePage, type ReadPage } from "./pages.ts";
import { nameFromHost, type FirstLook } from "./first-look.ts";
import { ask } from "./prompts.ts";
import { loadBrand, patchBrand } from "./store.ts";
import { asPages, clip, inChunks, readable } from "./text.ts";
import { hostOf } from "./urls.ts";

const CARD_PAGE_CHARS = 9_000;
const CHUNK_CHARS = 36_000;

export const industries = (): Promise<Pick<Row<"industries">, "key" | "label" | "sector" | "default_special_category">[]> =>
  cached("industries", async () => must(await serviceDb().from("industries").select("key, label, sector, default_special_category").order("label")));

/** The card's first lines, from the page's code alone, so the screen has something to show within seconds. */
export async function saveFirstLook(b: BrandRef, look: FirstLook, siteUrl: string, language: string | null): Promise<void> {
  await patchBrand(b.workspaceId, b.brandId, (brand) => {
    const card = wholeCard(brand);
    const languages = language && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(language) ? [language] : [];
    return withScraped(brand, "card", {
      ...card, name: card.name || look.name || nameFromHost(siteUrl), colors: card.oneLiner && card.colors.length ? card.colors : look.colors, fonts: card.oneLiner && card.fonts.length ? card.fonts : look.fonts,
      languages: card.languages.length ? card.languages : languages,
    });
  });
}

/** A card the person can fill in by hand when the website could not be read. */
export async function saveBlankCard(b: BrandRef, siteUrl: string): Promise<void> {
  await patchBrand(b.workspaceId, b.brandId, (brand) => (brand.card ? null : withScraped(brand, "card", { ...wholeCard(brand), name: brand.name || nameFromHost(siteUrl) })));
}

const siteData = (look: FirstLook) => JSON.stringify({ ...(look.note && { note: look.note }), name: look.name, colors: look.colors.map(({ hex, role }) => ({ hex, role })), fonts: look.fonts.map(({ family, role }) => ({ family, role })), tone: look.tone });
const pictures = async (path: string | null): Promise<ImageInput[]> => (path ? [await getMedia(path).then((m) => ({ data: m.bytes, mediaType: m.mime }))] : []);

export async function writeCard(b: BrandRef, i: { siteUrl: string; look: FirstLook; pages: ReadPage[]; screenshot: string | null; /** The name the person gave. It stands, whatever the model makes of it. */ name?: string }): Promise<{ name: string }> {
  const [rows, sectors, images] = await Promise.all([pagesById(b, i.pages.map((p) => p.id)), industries(), pictures(i.screenshot).catch(() => [])]);
  const draft = await ask.brandCard(b, {
    siteUrl: i.siteUrl, siteData: siteData(i.look), industries: sectors.map((s) => `${s.key}: ${s.label}`).join("\n"), images,
    pages: asPages(rows.map((r) => ({ url: r.url, kind: r.kind, title: r.title, text: clip(readable(r.markdown ?? ""), CARD_PAGE_CHARS) }))),
  });
  const industry = sectors.find((s) => s.key === draft.industry.trim()) ?? sectors.find((s) => s.label.toLowerCase() === draft.industry.trim().toLowerCase()) ?? sectors.find((s) => s.key === "other");
  const keyPages = i.pages.slice(0, 12).map((p) => ({ url: p.url, kind: p.kind, title: p.title }));
  const card = toBrandCard({ ...draft, industry: industry?.key ?? draft.industry }, { sector: industry?.sector ?? "", keyPages });
  const toCheck = sectors.length ? draft.toCheck : draft.toCheck.filter((c) => !/industry/i.test(c.line));
  const brand = await patchBrand(b.workspaceId, b.brandId, (now) => {
    const before = wholeCard(now);
    const { logoAssetId: _logo, ...fresh } = card;
    // Someone agreed to appear in ads, or chose not to. Reading the site again must not change that.
    const people = fresh.people.map((p) => ({ ...p, consent: before.people.find((x) => x.name === p.name)?.consent ?? false }));
    return withScraped(now, "card", { ...fresh, ...(i.name && { name: i.name }), people, toCheck, colors: fresh.colors.length ? fresh.colors : i.look.colors, fonts: fresh.fonts.length ? fresh.fonts : i.look.fonts });
  });
  return { name: wholeCard(brand).name };
}

/** Adds the pages read later to the card's list, without asking a model again. */
export async function saveKeyPages(b: BrandRef, pages: ReadPage[]): Promise<void> {
  await patchBrand(b.workspaceId, b.brandId, (brand) => {
    if (!brand.card) return null;
    const card = brand.card as { [k: string]: Json | undefined };
    const known = (Array.isArray(card.keyPages) ? card.keyPages : []) as BrandCard["keyPages"];
    const added = pages.filter((p) => !known.some((k) => k.url === p.url)).map((p) => ({ url: p.url, kind: p.kind as string, title: p.title }));
    return added.length ? { card: { ...card, keyPages: [...known, ...added].slice(0, 30) } } : null;
  });
}

export const answersText = (brand: Row<"brands">): string => {
  const a = answersOf(brand);
  return [
    a.win && `What counts as a win: ${a.win.replaceAll("_", " ")}`, a.locations && `Customers are in: ${[...a.locations.cities, ...a.locations.countries].join(", ")}`,
    a.monthlyBudget && `Monthly budget: ${a.monthlyBudget.min} to ${a.monthlyBudget.max ?? "more"}`, a.has && `Has: ${[a.has.app && "an app", a.has.shop && "an online shop", a.has.booking && "a booking page"].filter(Boolean).join(", ") || "none of app, online shop or booking page"}`,
    a.specialCategories?.length && `Special categories: ${a.specialCategories.join(", ")}`,
  ].filter(Boolean).join("\n");
};

export type MarketSearches = Pick<PositioningDraft, "searchCategory" | "problemSearches">;
export async function writePositioning(b: BrandRef, pages: ReadPage[]): Promise<MarketSearches> {
  const [{ text, brand }, rows] = await Promise.all([brandContext(b.workspaceId, b.brandId), pagesById(b, pages.map((p) => p.id))]);
  const draft = await ask.positioning(b, { brandContext: text, answers: answersText(brand), pages: asPages(rows.map((r) => ({ url: r.url, kind: r.kind, text: clip(readable(r.markdown ?? ""), CARD_PAGE_CHARS) }))) });
  const searches = { searchCategory: draft.searchCategory, problemSearches: draft.problemSearches.slice(0, 5) };
  await patchBrand(b.workspaceId, b.brandId, (now) => withScraped(now, "positioning", { ...toPositioning(draft), ...searches }));
  return searches;
}
/** Kept next to the positioning so a weekly refresh can search the market again without asking a model. */
export const searchesOf = (brand: Row<"brands">): MarketSearches => {
  const p = (brand.positioning ?? {}) as Partial<MarketSearches>;
  return { searchCategory: typeof p.searchCategory === "string" ? p.searchCategory : "", problemSearches: Array.isArray(p.problemSearches) ? p.problemSearches.filter((s): s is string => typeof s === "string") : [] };
};

/** The brand's look in the design library's own words, read from the screenshot. */
export async function writeDesign(b: BrandRef, look: FirstLook, screenshot: string | null): Promise<void> {
  const { pano } = await integrationsFor(b.workspaceId);
  const [facets, images] = await Promise.all([pano.facets(ctxOf(b)), pictures(screenshot)]);
  const draft = await ask.design(b, { facets, siteData: siteData(look), images });
  const profile = toDesignProfile(draft, facets);
  await patchBrand(b.workspaceId, b.brandId, (now) => withScraped(now, "design", profile));
}

/** Pages grouped so that each group is one model call for products and one for facts. */
export function readingGroups(pages: ReadPage[]): ReadPage[][] {
  const useful = pages.filter((p) => p.words >= 25);
  return inChunks(useful.map((p) => ({ ...p, text: "x".repeat(Math.min(p.words * 6, 12_000)) })), CHUNK_CHARS).map((g) => g.map(({ text: _text, ...p }) => p));
}

const PAGE_CHARS = 14_000;
export async function readOffers(b: BrandRef, siteUrl: string, pages: ReadPage[]): Promise<{ products: number; photos: PhotoCandidate[] }> {
  const rows = await pagesById(b, pages.map((p) => p.id));
  const texts = rows.map((r) => ({ url: r.url, kind: r.kind, title: r.title, text: clip(r.markdown ?? "", PAGE_CHARS) }));
  const structured = pages.flatMap((p) => structuredProducts(p.products, p.url));
  const productData = clip(structured.map((p) => JSON.stringify({ name: p.name, price: p.price, currency: p.currency, url: p.url, category: p.category })).join("\n"), 10_000);
  const draft = await ask.offers(b, { siteUrl, productData, pages: asPages(texts) });
  const { saved, photos } = await saveProducts(b, mergeProducts(structured, checkedProducts(draft, texts)));
  const words = rows.map((r) => ({ url: r.url, text: readable(r.markdown ?? "") }));
  await saveFacts(b, checkedTerms(termsAsFacts(draft), words));
  return { products: saved, photos };
}

export async function readFacts(b: BrandRef, pages: ReadPage[]): Promise<{ facts: number; dropped: number; texts: string[] }> {
  const [rows, brand, products] = await Promise.all([
    pagesById(b, pages.map((p) => p.id)), loadBrand(b.workspaceId, b.brandId), serviceDb().from("products").select("name").eq("brand_id", b.brandId).neq("kind", "offer").eq("active", true).order("created_at").limit(60).then(must),
  ]);
  const texts = rows.map((r) => ({ url: r.url, kind: r.kind, title: r.title, text: clip(readable(r.markdown ?? ""), PAGE_CHARS) }));
  const draft = await ask.facts(b, { brandName: wholeCard(brand).name, products: products.map((p) => p.name), pages: asPages(texts) });
  const kept = checkedFacts(draft, texts);
  return { facts: await saveFacts(b, kept), dropped: draft.facts.length - kept.length, texts: kept.map((f) => f.text.trim()) };
}

/** Pictures from the home page and other general pages, used when products have none of their own. */
export const loosePhotos = (pages: ReadPage[]): PhotoCandidate[] =>
  pages.filter((p) => ["home", "about", "collection", "team", "location", "other"].includes(p.kind)).flatMap((p) => p.images.slice(0, 12).map((url) => ({ url, productId: null, alt: null })));

export const siteName = (siteUrl: string) => hostOf(siteUrl);
