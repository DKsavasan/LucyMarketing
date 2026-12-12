import "server-only";
import type { Row } from "@marketone/core/db";
import { ok, userDb } from "@/server/db.ts";
import { signedUrl } from "@/server/media.ts";

/** The brand's own logo for the ad preview, or null when there is none. */
export async function logoOf(brand: Row<"brands"> | null): Promise<string | null> {
  if (!brand) return null;
  const rows = ok(await (await userDb()).from("brand_assets").select("id, storage_path").eq("brand_id", brand.id).in("kind", ["logo", "logo_light"]).eq("usable", true).not("storage_path", "is", null).limit(10)) ?? [];
  const chosen = (brand.card as { logoAssetId?: string | null } | null)?.logoAssetId, path = (rows.find((r) => r.id === chosen) ?? rows[0])?.storage_path;
  return path ? await signedUrl(path).catch(() => null) : null;
}
