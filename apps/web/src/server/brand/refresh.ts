import "server-only";
import { must, serviceDb } from "@/server/db.ts";
import type { BrandRef } from "./assets.ts";
import { patchBrand } from "./store.ts";

const WEEK_MS = 7 * 86_400_000;

/** Moves each due brand a week ahead while claiming it, so two runs never read the same site. */
export async function claimDueRefreshes(now: Date): Promise<(BrandRef & { url: string })[]> {
  const rows = must(await serviceDb().from("brands").update({ next_scan_at: new Date(now.getTime() + WEEK_MS).toISOString() })
    .lte("next_scan_at", now.toISOString()).in("status", ["ready", "partial"]).not("url", "is", null).select("id, workspace_id, url, created_at"));
  // Only the brand a workspace uses now: the newest one
  const newest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) { const had = newest.get(r.workspace_id); if (!had || had.created_at < r.created_at) newest.set(r.workspace_id, r); }
  return [...newest.values()].flatMap((r) => (r.url ? [{ workspaceId: r.workspace_id, brandId: r.id, url: r.url }] : []));
}

/** A scan that stopped halfway keeps what it found. Only a brand with nothing to show counts as failed. */
export async function markScanFailed(d: BrandRef, message: string): Promise<void> {
  await patchBrand(d.workspaceId, d.brandId, (brand) => ({ status: brand.card ? "partial" : "failed", scan_error: message, next_scan_at: brand.last_scanned_at ? new Date(Date.now() + WEEK_MS).toISOString() : null }));
}
