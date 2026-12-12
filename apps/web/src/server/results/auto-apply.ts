import "server-only";
import { AutopilotSettings, dateInZone } from "@marketone/core";
import { send } from "@/inngest/client.ts";
import { workspaceNow } from "@/server/clock.ts";
import { must, serviceDb } from "@/server/db.ts";
import { addUse, autopilotRefusal, usedToday } from "./autopilot.ts";
import { workspaceRow } from "./reference.ts";
import { readPayload } from "./store.ts";

/** Hands over what Autopilot may do by itself right now, the most money at stake first. The limits are checked again when each one is applied. */
export async function runAutopilot(i: { workspaceId: string; campaignIds?: string[] }): Promise<{ started: number }> {
  const db = serviceDb(), workspace = await workspaceRow(db, i.workspaceId), settings = AutopilotSettings.parse(workspace.autopilot);
  if (!settings.enabled) return { started: 0 };
  let q = db.from("suggested_actions").select("id, payload, campaign_id, insights!inner(status, money_at_stake), campaigns!inner(status)").eq("workspace_id", i.workspaceId).eq("status", "proposed").eq("insights.status", "open").eq("campaigns.status", "live");
  if (i.campaignIds) q = q.in("campaign_id", i.campaignIds);
  const rows = must(await q.limit(200)).sort((a, b) => Number(b.insights.money_at_stake ?? 0) - Number(a.insights.money_at_stake ?? 0));
  const now = await workspaceNow(i.workspaceId), today = dateInZone(now, workspace.timezone);
  let used = await usedToday(workspace, now), started = 0;
  for (const row of rows) {
    const payload = readPayload(row.payload);
    if (!payload || autopilotRefusal(settings, payload, used) !== null) continue;
    used = addUse(used, payload);
    await send("action/apply.requested", { workspaceId: i.workspaceId, actionId: row.id, by: "autopilot" }, { id: `autopilot-${row.id}-${today}` });
    started++;
  }
  return { started };
}
