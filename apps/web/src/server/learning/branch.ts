import "server-only";
import type { Platform } from "@marketone/core";
import { sourceFor } from "@/server/clock.ts";
import { must, serviceDb } from "@/server/db.ts";
import { learningDb } from "./tables.ts";

/**
 * Simulated and real results are remembered on two branches that never meet. Which one counts follows from where the workspace's results come
 * from, so nobody can switch to real accounts and go on planning from made-up numbers.
 */
export const branchOf = (source: "demo" | "live"): "demo" | "main" => (source === "live" ? "main" : "demo");

/** Platforms whose own lesson somebody switched off. Their past results no longer pull the budget one way or the other. */
export async function platformsSetAside(workspaceId: string, brandId: string): Promise<Set<Platform>> {
  const rows = must(await learningDb(serviceDb()).from("lessons").select("platform, enabled").eq("workspace_id", workspaceId).eq("brand_id", brandId).eq("branch", branchOf(await sourceFor(workspaceId)))
    .is("trait", null).is("audience", null).is("retired_at", null).not("platform", "is", null).limit(200));
  const on = new Set(rows.filter((r) => r.enabled).map((r) => r.platform));
  return new Set(rows.filter((r) => !r.enabled && !on.has(r.platform)).map((r) => r.platform as Platform));
}
