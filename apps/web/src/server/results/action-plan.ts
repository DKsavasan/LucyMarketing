import "server-only";
import type { Platform } from "@marketone/core";
import { must, serviceDb } from "@/server/db.ts";
import type { Allocation } from "./budget-math.ts";
import type { UndoStep } from "./undo.ts";

/** Budgets on a campaign are kept in its own currency; suggestions are written in the workspace currency. */
export interface Ctx { workspaceId: string; currency: string; campaignId: string; campaignCurrency: string; actionId: string }
export interface ActionPlan { forward: UndoStep[]; steps: UndoStep[]; note?: string }

export async function allocationsOf(campaignId: string): Promise<Allocation[]> {
  const rows = must(await serviceDb().from("budget_allocations").select("group_id, platform, daily_budget").eq("campaign_id", campaignId));
  return rows.map((r) => ({ groupId: r.group_id, platform: r.platform as Platform, daily: Number(r.daily_budget) }));
}
