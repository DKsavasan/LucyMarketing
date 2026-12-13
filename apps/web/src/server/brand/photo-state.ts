import "server-only";
import type { Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { shortName } from "@/server/generation/labels.ts";
import { signedUrls } from "@/server/media.ts";
import { reportError } from "@/server/report.ts";
import type { BrandRef } from "./assets.ts";
import { describedOf } from "./described.ts";
import { isPhysical, isUpload, photoSearch, photosOf, type PhotoSearch } from "./physical.ts";

/* What is known about the photos of a product. The work on the pictures is in product-photos.ts, so the plan does not load it. */

/** With two views of a product a picture model keeps its shape. */
export const ENOUGH = 2;
const AGAIN_MS = 86_400_000;

export interface PhotosJob extends BrandRef { productId: string; campaignId?: string | null }
export type Asset = Row<"brand_assets">;
export interface Known { brand: Row<"brands">; product: Row<"products">; products: Row<"products">[]; assets: Asset[]; own: Asset[]; physical: boolean; search: PhotoSearch | null }

export async function know(job: PhotosJob): Promise<Known | null> {
  const db = serviceDb(), mine = { workspace_id: job.workspaceId, brand_id: job.brandId };
  const [brand, products, assets] = await Promise.all([
    db.from("brands").select("*").eq("id", job.brandId).eq("workspace_id", job.workspaceId).maybeSingle().then(ok),
    db.from("products").select("*").match({ ...mine, active: true }).then(must),
    db.from("brand_assets").select("*").match(mine).not("storage_path", "is", null).order("created_at").then(must),
  ]);
  const product = products.find((p) => p.id === job.productId);
  if (!brand || !product) return null;
  const own = photosOf(product, assets, { onlyOne: false, described: false });
  return { brand, product, products, assets, own, physical: isPhysical(product, brand.positioning), search: photoSearch(product) };
}
/**
 * Whether looking again would find anything new. Photos from the website are looked at once, the owner's own count as they are.
 * A page that could not be opened is tried again, an empty one after a day.
 */
export const settled = ({ own, search, product }: Known): boolean =>
  (own.length >= ENOUGH && (search !== null || own.every(isUpload))) || (search !== null && search.state !== "failed" && search.from === product.url && Date.now() - Date.parse(search.at) < AGAIN_MS);

/** Starts looking in the background when a plan settles on a product. Does nothing when its photos are there or cannot exist. */
export async function askForPhotos(job: PhotosJob): Promise<void> {
  try {
    const now = await know(job);
    // The same id within two minutes is the same wish, however many pages ask for it
    const id = ["product-photos", job.productId, job.campaignId ?? "", Math.floor(Date.now() / 120_000)].join(":");
    if (now?.physical && !settled(now)) await send("product/photos.requested", { workspaceId: job.workspaceId, brandId: job.brandId, productId: job.productId, campaignId: job.campaignId ?? null }, { id });
  } catch (e) { reportError(e, "askForPhotos"); }
}

export interface PlanPhotos { productId: string; name: string; state: "ready" | "reading" | "missing"; /** Whether there is a website to look at. */ website: boolean; pictures: { id: string; url: string }[] }
/** What the plan says about the product's photos. Null when there is nothing to photograph. */
export async function planPhotos(job: PhotosJob): Promise<PlanPhotos | null> {
  const now = await know(job);
  if (!now?.physical) return null;
  const physical = now.products.filter((p) => isPhysical(p, now.brand.positioning));
  const shown = photosOf(now.product, now.assets, { onlyOne: physical.length === 1, described: describedOf(now.brand) !== null }).slice(-6);
  const urls = await signedUrls(shown.map((a) => a.storage_path));
  return {
    productId: job.productId, name: shortName(now.product.name), website: describedOf(now.brand) === null, state: shown.length ? "ready" : now.search && (settled(now) || now.search.state === "failed") ? "missing" : "reading",
    pictures: shown.flatMap((a) => { const url = urls[a.storage_path ?? ""]; return url ? [{ id: a.id, url }] : []; }),
  };
}
