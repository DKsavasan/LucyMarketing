import "server-only";
import { workspaceNow } from "@/server/clock.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { runningCampaign } from "@/server/publish/running.ts";
import { asJson, asObject } from "./util.ts";

async function advancedOf(workspaceId: string, campaignId: string): Promise<Record<string, unknown> | null> {
  const row = ok(await serviceDb().from("campaigns").select("advanced").eq("workspace_id", workspaceId).eq("id", campaignId).maybeSingle());
  return row ? asObject(row.advanced) : null;
}
const write = async (workspaceId: string, campaignId: string, advanced: object) => { ok(await serviceDb().from("campaigns").update({ advanced: asJson(advanced) }).eq("workspace_id", workspaceId).eq("id", campaignId)); };

/** A daily budget that was changed to catch up starts a new spending plan from here, so the days before it are not held against it. Doing it twice for one change counts from the first time. */
export async function startSpendingPlan(i: { workspaceId: string; campaignId: string; changeId: string }): Promise<void> {
  const [advanced, running, now] = await Promise.all([advancedOf(i.workspaceId, i.campaignId), runningCampaign(i.workspaceId, i.campaignId), workspaceNow(i.workspaceId)]), from = asObject(advanced?.budgetFrom);
  if (!advanced || !running || from.by === i.changeId) return;
  await write(i.workspaceId, i.campaignId, { ...advanced, budgetFrom: { at: now.toISOString(), spent: running.spent, by: i.changeId, before: advanced.budgetFrom ?? null } });
}

/** Undoing that change brings the plan before it back, unless the budget was changed again since. */
export async function dropSpendingPlan(i: { workspaceId: string; campaignId: string; changeId: string }): Promise<void> {
  const advanced = await advancedOf(i.workspaceId, i.campaignId), from = asObject(advanced?.budgetFrom);
  if (!advanced || from.by !== i.changeId) return;
  const { budgetFrom: _now, ...rest } = advanced;
  await write(i.workspaceId, i.campaignId, from.before ? { ...rest, budgetFrom: from.before } : rest);
}
