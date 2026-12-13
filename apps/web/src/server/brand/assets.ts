import "server-only";
import type { Insert, Json, Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { putMedia } from "@/server/media.ts";
import { cleanLogo, cleanPhoto, cleanScreenshot, downloadImage, largestImageUrl, looksSame, type CleanImage, type CleanLogo } from "./images.ts";
import { correctionsOf } from "./corrections.ts";
import { addressesOf } from "./product-shots.ts";
import { asJson, patchBrand } from "./store.ts";

export interface BrandRef { workspaceId: string; brandId: string }
type Asset = Row<"brand_assets">;
const ids = (b: BrandRef) => ({ workspace_id: b.workspaceId, brand_id: b.brandId });
const metaOf = (a: Pick<Asset, "meta">) => (a.meta && typeof a.meta === "object" && !Array.isArray(a.meta) ? a.meta : {}) as { look?: string; tone?: string };

async function save(b: BrandRef, image: CleanImage, folder: string, row: Omit<Insert<"brand_assets">, "workspace_id" | "brand_id" | "storage_path">): Promise<Asset> {
  const { path } = await putMedia({ ...b, folder, bytes: image.bytes, mime: image.mime, name: image.key });
  // The same photo can show two products, such as two colours with a page each. Each then has its own row
  const saved = serviceDb().from("brand_assets").select("*").eq("brand_id", b.brandId).eq("storage_path", path).eq("kind", row.kind);
  const again = ok(await (row.product_id ? saved.eq("product_id", row.product_id) : saved).limit(1).maybeSingle());
  if (again) return again;
  return must(await serviceDb().from("brand_assets").insert({ ...row, ...ids(b), storage_path: path, mime: image.mime, width: image.width, height: image.height, meta: asJson({ ...(row.meta as object | undefined), look: image.look }) }).select("*").single());
}

/** Stores the logo and its white version, and puts it on the card unless the person already chose another one. */
export async function saveLogo(b: BrandRef, logo: CleanLogo, o: { sourceUrl: string | null; chosen?: boolean }): Promise<Asset> {
  const meta = { tone: logo.tone, transparent: logo.transparent, small: logo.small };
  const asset = await save(b, logo, "logo", { kind: "logo", source_url: o.sourceUrl, description: "Logo", meta });
  if (logo.light) await save(b, logo.light, "logo", { kind: "logo_light", source_url: o.sourceUrl, description: "Logo in white", meta: { ...meta, tone: "light", of: asset.id } });
  if (!o.chosen) {
    await patchBrand(b.workspaceId, b.brandId, (brand) => {
      const card = (brand.card ?? {}) as { [k: string]: Json | undefined };
      return correctionsOf(brand)["card.logoAssetId"] || card.logoAssetId === asset.id ? null : { card: { ...card, logoAssetId: asset.id } };
    });
  }
  return asset;
}

/** Tries each address in turn and keeps the first one that is a usable logo. */
export async function saveLogoFrom(b: BrandRef, urls: string[]): Promise<Asset | null> {
  const known = ok(await serviceDb().from("brand_assets").select("*").eq("brand_id", b.brandId).eq("kind", "logo")) ?? [];
  let fallback: { logo: CleanLogo; url: string } | null = null;
  for (const url of urls) {
    const key = sourceKey(url);
    const had = known.find((a) => a.source_url === key);
    if (had) return had;
    const logo = await downloadImage(url).then(cleanLogo).catch(() => null);
    if (!logo) continue;
    if (!logo.small) return saveLogo(b, logo, { sourceUrl: key });
    fallback ??= { logo, url: key };
  }
  return fallback ? saveLogo(b, fallback.logo, { sourceUrl: fallback.url }) : null;
}
/** Logos drawn inside the page have no address of their own, and the drawing is too long to store as one. */
const sourceKey = (url: string) => (url.startsWith("data:") ? `inline:${url.length}:${url.slice(-40)}` : url);

export async function saveScreenshot(b: BrandRef, url: string): Promise<{ path: string } | null> {
  const shot = await cleanScreenshot(await downloadImage(url, 25_000));
  const { path } = await putMedia({ ...b, folder: "screenshots", bytes: shot.bytes, mime: shot.mime, name: shot.key });
  return { path };
}

export interface PhotoCandidate { url: string; productId: string | null; alt: string | null }

/** The largest copy of a picture that opens. */
export async function openPhoto(url: string): Promise<CleanImage | null> {
  for (const address of addressesOf(url)) {
    const bytes = await downloadImage(address).catch(() => null);
    // A copy that opened but is too small will not be larger under another address
    if (bytes) return cleanPhoto(bytes).catch(() => null);
  }
  return null;
}
export const savePhoto = (b: BrandRef, image: CleanImage, c: PhotoCandidate): Promise<Asset> =>
  save(b, image, "photos", { kind: c.productId ? "product_photo" : "photo", product_id: c.productId, source_url: c.url, description: c.alt?.trim().slice(0, 300) || null });

/**
 * Saves photos in the order they come in, two for every product before any gets more, then the ones that show no product in
 * particular. Broken, tiny and repeated pictures are left out, and the largest copy wins. Two products may look alike, so only
 * photos of the same product are compared.
 */
export async function savePhotos(b: BrandRef, candidates: PhotoCandidate[], o: { perProduct?: number; loose?: number; total?: number } = {}): Promise<{ saved: number }> {
  const { perProduct = 4, loose = 10, total = 48 } = o;
  const existing = ok(await serviceDb().from("brand_assets").select("*").eq("brand_id", b.brandId).in("kind", ["product_photo", "photo"])) ?? [];
  const groupOf = (id: string | null) => id ?? "", seen = new Set(existing.map((a) => `${groupOf(a.product_id)} ${a.source_url}`)), count = new Map<string, number>();
  const picked: PhotoCandidate[] = [];
  for (const a of existing) count.set(groupOf(a.product_id), (count.get(groupOf(a.product_id)) ?? 0) + 1);
  const usual = candidates.flatMap((c) => { const url = c.url.startsWith("data:") ? null : largestImageUrl(c.url); return url && !/\.svg(\?|$)/i.test(url) ? [{ ...c, url }] : []; });
  const take = (list: PhotoCandidate[], each: number, most: number) => {
    for (const c of list) {
      const group = groupOf(c.productId), key = `${group} ${c.url}`;
      if (picked.length >= most || seen.has(key) || (count.get(group) ?? 0) >= each) continue;
      seen.add(key); count.set(group, (count.get(group) ?? 0) + 1); picked.push(c);
    }
  };
  const ofProducts = usual.filter((c) => c.productId);
  take(ofProducts, Math.min(2, perProduct), total);
  take(ofProducts, perProduct, total);
  take(usual.filter((c) => !c.productId), loose, total + loose);

  const looks = existing.map((a) => ({ group: groupOf(a.product_id), look: metaOf(a).look })).filter((l): l is { group: string; look: string } => !!l.look);
  const ready = (await inBatches(picked, 6, async (c) => { const image = await openPhoto(c.url); return image ? { c, image } : null; }))
    .filter((r) => r !== null).sort((x, y) => Number(x.c.productId === null) - Number(y.c.productId === null) || y.image.width * y.image.height - x.image.width * x.image.height);
  const keep = ready.filter(({ c, image }) => {
    const group = groupOf(c.productId);
    if (looks.some((l) => (group === "" || l.group === group) && looksSame(l.look, image.look))) return false;
    looks.push({ group, look: image.look }); return true;
  });
  await inBatches(keep, 4, ({ c, image }) => savePhoto(b, image, c));
  return { saved: keep.length };
}

export async function inBatches<T, R>(items: T[], size: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await run(items[i]!, i); } }));
  return out;
}
