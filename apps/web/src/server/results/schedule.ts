import "server-only";
import { addDays, dateInZone, type Platform } from "@marketone/core";
import { workspaceNow } from "@/server/clock.ts";
import { connectionsFor } from "@/server/connectors.ts";
import { must, serviceDb } from "@/server/db.ts";
import { planPull, type PullKind, type PullTask } from "./pull.ts";
import { platformRows } from "./reference.ts";
import { resultsRpc } from "./rpc.ts";

export interface PullRequest { workspaceId: string; platform: Platform | null; kind: PullKind; since: string; until: string; [key: string]: unknown }

/** Wide enough to hold yesterday and today in every time zone; each account trims it to its own days. */
const recent = (now: Date) => ({ since: dateInZone(new Date(now.getTime() - 36 * 3_600_000), "UTC"), until: dateInZone(new Date(now.getTime() + 14 * 3_600_000), "UTC") });

export async function hourlyWork(workspaceId: string): Promise<PullRequest[]> {
  if (!(await hasLiveWork(workspaceId))) return [];
  const range = recent(await workspaceNow(workspaceId));
  return (["status", "daily", "hourly"] as const).map((kind) => ({ workspaceId, platform: null, kind, ...range }));
}

export async function nightlyWork(workspaceId: string): Promise<PullRequest[]> {
  const [now, connections, platforms] = await Promise.all([workspaceNow(workspaceId), connectionsFor(workspaceId), platformRows()]);
  const { until } = recent(now);
  const days = (back: number) => ({ since: addDays(until, -(back + 1)), until });
  return connections.flatMap((c) => {
    const window = platforms.find((p) => p.key === c.platform)?.correction_window_days ?? 7;
    const base = { workspaceId, platform: c.platform };
    return [{ ...base, kind: "daily" as const, ...days(window) }, { ...base, kind: "breakdown" as const, ...days(7) }, { ...base, kind: "reach" as const, ...days(1) }];
  });
}

/** Something that can still spend, or that stopped recently enough for late results to arrive. */
async function hasLiveWork(workspaceId: string): Promise<boolean> {
  const since = new Date((await workspaceNow(workspaceId)).getTime() - 2 * 86_400_000).toISOString();
  const rows = must(await serviceDb().from("campaigns").select("id").eq("workspace_id", workspaceId).not("launched_at", "is", null).or(`status.in.(live,paused),ended_at.gte.${since}`).limit(1));
  return rows.length > 0;
}

/** Reach calls for the campaigns whose numbers changed since reach was last asked for. */
export async function reachDue(workspaceId: string): Promise<PullTask[]> {
  const db = serviceDb();
  const last = must(await db.from("metric_pulls").select("started_at").eq("workspace_id", workspaceId).eq("kind", "reach").eq("status", "done").order("started_at", { ascending: false }).limit(1));
  const changed = await resultsRpc(db, "campaigns_changed_since", { p_workspace: workspaceId, p_since: last[0]?.started_at ?? new Date(0).toISOString() });
  if (changed.length === 0) return [];
  const today = dateInZone(await workspaceNow(workspaceId), "UTC");
  return (await Promise.all(changed.map((campaignId) => planPull({ workspaceId, campaignId, kind: "reach", since: today, until: today })))).flat();
}
