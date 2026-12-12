import type { Row } from "@marketone/core/db";
import type { GenContext } from "./context.ts";

type Photo = Row<"brand_assets">;
const SUBJECTS = ["product_photo", "product_cutout", "photo", "screenshot", "upload"];
const size = (p: Photo) => Math.min(p.width ?? 0, p.height ?? 0);
const MIN_SIDE = 400;

/**
 * The brand's own pictures, most useful first: the promoted product, then other products, then the rest.
 * People only appear when the brand allows it.
 */
export function rankPhotos(ctx: Pick<GenContext, "photos" | "product" | "brand">, wanted = ""): Photo[] {
  const words = new Set(wanted.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  const allowed = ctx.photos.filter((p) => (SUBJECTS.includes(p.kind) || (p.kind === "person" && ctx.brand.settings.realPeople)) && (p.mime ?? "").startsWith("image/") && p.mime !== "image/svg+xml" && (p.width === null || size(p) >= MIN_SIDE));
  const score = (p: Photo) => {
    const text = `${p.description ?? ""} ${p.tags.join(" ")}`.toLowerCase();
    const shared = [...words].filter((w) => text.includes(w)).length;
    return (ctx.product && p.product_id === ctx.product.id ? 10 : 0) + (p.kind === "product_photo" ? 4 : p.kind === "product_cutout" ? 3 : p.kind === "photo" || p.kind === "upload" ? 2 : 0) + Math.min(3, shared) + Math.min(1, size(p) / 2000);
  };
  return allowed.map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s || a.p.id.localeCompare(b.p.id)).map((x) => x.p);
}

/** Two or three views of the same subject help the image model keep its shape and label exact. */
export function subjectPhotos(ctx: Pick<GenContext, "photos" | "product" | "brand">, wanted: string, max = 3): Photo[] {
  const ranked = rankPhotos(ctx, wanted);
  const first = ranked[0];
  if (!first) return [];
  return [first, ...ranked.slice(1).filter((p) => first.product_id !== null && p.product_id === first.product_id)].slice(0, max);
}
