import "server-only";
import type { Json, Row, Update } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";

export type BrandRow = Row<"brands">;
/** Our own checked objects, on their way into a jsonb column. */
export const asJson = (v: unknown) => v as NonNullable<Json>;

export async function loadBrand(workspaceId: string, brandId: string): Promise<BrandRow> {
  return must(await serviceDb().from("brands").select("*").eq("id", brandId).eq("workspace_id", workspaceId).maybeSingle());
}

/**
 * Several steps fill in the same brand at once. Each change is made on a fresh copy and only saved if nobody else
 * saved in between, so no step can wipe out another's part of the card.
 */
export async function patchBrand(workspaceId: string, brandId: string, change: (brand: BrandRow) => Update<"brands"> | null): Promise<BrandRow> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const brand = await loadBrand(workspaceId, brandId);
    const patch = change(brand);
    if (!patch || Object.keys(patch).length === 0) return brand;
    const saved = ok(await serviceDb().from("brands").update(patch).eq("id", brandId).eq("updated_at", brand.updated_at).select("*").maybeSingle());
    if (saved) return saved;
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60 * (attempt + 1)));
  }
  throw new Error("The brand was changed by too many steps at once");
}
