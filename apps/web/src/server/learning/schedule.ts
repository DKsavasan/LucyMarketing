import "server-only";
import { ok, serviceDb } from "@/server/db.ts";
import { workspaceNow } from "@/server/clock.ts";
import { pages } from "@/server/results/rpc.ts";
import { recheckLessons } from "./lessons.ts";
import { scoreDueOutcomes } from "./outcomes.ts";

/** Long enough for the last checkpoint and the slowest platform's corrections. */
const WATCH_DAYS = 60;
export interface DayWork { scored: number; ended: string[] }

/** Once a day per workspace: scores that can still change, lessons whose numbers moved, and finished campaigns nobody has looked back at yet. */
export async function dailyWork(workspaceId: string): Promise<DayWork> {
  const db = serviceDb(), now = await workspaceNow(workspaceId), from = new Date(now.getTime() - WATCH_DAYS * 86_400_000).toISOString();
  const campaigns = await pages<{ id: string; status: string; graded_at: string | null; ended_at: string | null }>((a, b) =>
    db.from("campaigns").select("id, status, graded_at, ended_at").eq("workspace_id", workspaceId).in("status", ["live", "paused", "ended"]).not("launched_at", "is", null).or(`ended_at.is.null,ended_at.gte.${from}`).order("id").range(a, b));
  let scored = 0;
  for (const c of campaigns) {
    const moved = (await scoreDueOutcomes({ workspaceId, campaignId: c.id, now })).scored;
    scored += moved;
    if (moved && c.graded_at) await recheckLessons({ workspaceId, campaignId: c.id, now });
  }
  // A day's grace, so a campaign that ended a minute ago is left to its own event
  return { scored, ended: campaigns.filter((c) => c.status === "ended" && !c.graded_at && c.ended_at && now.getTime() - Date.parse(c.ended_at) > 86_400_000).map((c) => c.id) };
}

/** Right after new numbers arrive. */
export async function scoreCampaigns(i: { workspaceId: string; campaignIds: string[] }): Promise<{ scored: number; rechecked: number }> {
  if (i.campaignIds.length === 0) return { scored: 0, rechecked: 0 };
  const now = await workspaceNow(i.workspaceId), graded = new Set((ok(await serviceDb().from("campaigns").select("id").eq("workspace_id", i.workspaceId).in("id", i.campaignIds).not("graded_at", "is", null)) ?? []).map((c) => c.id));
  let scored = 0, rechecked = 0;
  for (const campaignId of i.campaignIds) {
    const moved = (await scoreDueOutcomes({ workspaceId: i.workspaceId, campaignId, now })).scored;
    scored += moved;
    if (moved && graded.has(campaignId)) { await recheckLessons({ workspaceId: i.workspaceId, campaignId, now }); rechecked++; }
  }
  return { scored, rechecked };
}
