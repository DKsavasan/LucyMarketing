import type { Row } from "@marketone/core/db";

/** What was found when a product's own page was last read for photos. Kept in products.meta.photos. */
export type PhotoSearch = { state: "found" | "none" | "failed"; at: string; from: string | null };
type Product = Pick<Row<"products">, "id" | "kind" | "name" | "category" | "meta">;
type Asset = Pick<Row<"brand_assets">, "product_id" | "kind" | "usable" | "consent" | "storage_path" | "width" | "height" | "meta">;

/** Things sold online that nobody can photograph. Looked for at the end of a name, so a "golf course towel" is still a towel. */
const NOT_A_THING = /\b(courses?|masterclass(es)?|class(es)?|workshops?|webinars?|lessons?|coaching|consultations?|appointments?|bookings?|sessions?|tuition|e-?books?|audiobooks?|downloads?|pdfs?|presets?|printables?|templates?|plug-?ins?|software|apps?|licen[cs]es?|memberships?|vouchers?|gift ?cards?|tickets?)$/i;
const isDigital = (text: string | null) => (text ?? "").split(/[:()[\]|,/–—]|\s-\s/).some((part) => NOT_A_THING.test(part.trim().replace(/[.!"'“”]+$/, "")));
const metaOf = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as { photos?: PhotoSearch; uploadedBy?: string; businessModel?: string };

/** Whether this is a thing someone can hold, so a picture of it has to be a picture of the real one. */
export function isPhysical(p: Pick<Product, "kind" | "name" | "category">, positioning: unknown): boolean {
  return p.kind === "product" && !["software", "app"].includes(metaOf(positioning).businessModel ?? "") && !isDigital(p.name) && !isDigital(p.category);
}

/** Smaller ones are no use to a picture model. */
export const SMALLEST_PHOTO = 400;
const KINDS = new Set(["product_photo", "product_cutout", "photo", "upload"]);
const usable = (a: Asset) => a.usable && a.consent && a.storage_path !== null && KINDS.has(a.kind) && (a.width === null || Math.min(a.width, a.height ?? 0) >= SMALLEST_PHOTO);
export const photoSearch = (p: Pick<Product, "meta">): PhotoSearch | null => metaOf(p.meta).photos ?? null;

/**
 * The photos that show this product. Someone with one product, or without a website, uploads photos of their work without saying
 * which product each shows; those count until a closer look finds that none of them shows it.
 */
export function photosOf<A extends Asset>(p: Product, assets: readonly A[], brand: { onlyOne: boolean; described: boolean }): A[] {
  const own = assets.filter((a) => a.product_id === p.id && usable(a));
  return own.length || !(brand.onlyOne || brand.described) || photoSearch(p)?.state === "none" ? own : assets.filter((a) => a.product_id === null && isUpload(a) && usable(a));
}
export const isUpload = (a: Pick<Asset, "meta">): boolean => typeof metaOf(a.meta).uploadedBy === "string";
