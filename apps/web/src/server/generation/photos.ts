import type { Row } from "@marketone/core/db";
import { describedOf } from "@/server/brand/described.ts";
import { isPhysical, isUpload, photosOf } from "@/server/brand/physical.ts";
import type { GenContext } from "./context.ts";
import { shortName } from "./labels.ts";

type Photo = Row<"brand_assets">;

/** The end of every note that only a photo can settle. The pages look for it to offer the upload. */
export const ADD_PHOTO = "Add a photo, then try the picture again.";
export const wantsPhoto = (note: string | null): boolean => note?.endsWith(ADD_PHOTO) ?? false;
const SUBJECTS = ["product_photo", "product_cutout", "photo", "screenshot", "upload"];
const shortSide = (p: Photo) => Math.min(p.width ?? 0, p.height ?? 0);
const MIN_SIDE = 400;

/**
 * The brand's own pictures, most useful first: the promoted product, then other products, then the rest.
 * People only appear when the brand allows it.
 */
export function rankPhotos(ctx: Pick<GenContext, "photos" | "product" | "brand">, wanted = ""): Photo[] {
  const words = new Set(wanted.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  const allowed = ctx.photos.filter((p) => (SUBJECTS.includes(p.kind) || (p.kind === "person" && ctx.brand.settings.realPeople)) && (p.mime ?? "").startsWith("image/") && p.mime !== "image/svg+xml" && (p.width === null || shortSide(p) >= MIN_SIDE));
  const score = (p: Photo) => {
    const text = `${p.description ?? ""} ${p.tags.join(" ")}`.toLowerCase();
    const shared = [...words].filter((w) => text.includes(w)).length;
    return (ctx.product && p.product_id === ctx.product.id ? 10 : 0) + (p.kind === "product_photo" ? 4 : p.kind === "product_cutout" ? 3 : p.kind === "photo" || p.kind === "upload" ? 2 : 0) + Math.min(3, shared) + Math.min(1, shortSide(p) / 2000);
  };
  return allowed.map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s || a.p.id.localeCompare(b.p.id)).map((x) => x.p);
}

type Ctx = Pick<GenContext, "photos" | "product" | "brand">;
/** The photos that really show the product on sale, for a thing somebody can hold. Null for a service, an app or the brand as a whole. */
function realOnes(ctx: Ctx): Set<string> | null {
  const { product, brand } = ctx;
  if (!product || !isPhysical(product, brand.brand.positioning)) return null;
  const things = brand.products.filter((p) => isPhysical(p, brand.brand.positioning)).length;
  return new Set(photosOf(product, ctx.photos, { onlyOne: things === 1, described: describedOf(brand.brand) !== null }).map((p) => p.id));
}

/** The product this campaign sells when no photo of ours shows it. Its pictures are then planned without it, instead of showing a made-up one. */
export function unseenProduct(ctx: Ctx): string | null {
  const real = realOnes(ctx);
  return real && ctx.product && !rankPhotos(ctx).some((p) => real.has(p.id)) ? shortName(ctx.product.name) : null;
}

/** Two or three views of the same subject help the image model keep its shape and label exact. A photo of another product never stands in for the one on sale. */
export function subjectPhotos(ctx: Ctx, wanted: string, max = 3): Photo[] {
  const real = realOnes(ctx), ranked = rankPhotos(ctx, wanted), shown = real ? ranked.filter((p) => real.has(p.id)) : [];
  // Without one, a photo the owner added can still show their place or their work. One from the website may be of anything they sell
  const fitting = shown.length ? shown : ranked.filter((p) => (real ? p.product_id === null && isUpload(p) : !ctx.product || p.product_id === null || p.product_id === ctx.product.id));
  const first = fitting[0];
  if (!first) return [];
  return [first, ...fitting.slice(1).filter((p) => first.product_id !== null && p.product_id === first.product_id)].slice(0, max);
}
