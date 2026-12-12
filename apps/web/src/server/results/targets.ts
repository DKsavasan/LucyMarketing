import "server-only";
import type { EntityLevel, Goal, Platform } from "@marketone/core";
import type { Connection } from "@marketone/connectors";
import type { Row } from "@marketone/core/db";
import { connectionsFor } from "@/server/connectors.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { chunk, pages } from "./rpc.ts";

const ENTITY = "id, campaign_id, platform, connection_id, level, external_id, parent_external_id, group_id, ad_id, platform_status, plain_status, review_reason, daily_budget, created_at" as const;
export type EntityRow = Pick<Row<"platform_entities">, "id" | "campaign_id" | "platform" | "connection_id" | "level" | "external_id" | "parent_external_id" | "group_id" | "ad_id" | "platform_status" | "plain_status" | "review_reason" | "daily_budget" | "created_at">;
const CAMPAIGN = "id, brand_id, name, goal, status, currency, total_budget, target_cost, starts_on, ends_on, launched_at, ended_at, is_history, created_at" as const;
export type CampaignRow = Pick<Row<"campaigns">, "id" | "brand_id" | "name" | "goal" | "status" | "currency" | "total_budget" | "target_cost" | "starts_on" | "ends_on" | "launched_at" | "ended_at" | "is_history" | "created_at">;

export interface Target {
  platform: Platform; connection: Connection;
  campaigns: { row: CampaignRow; goal: Goal; firstDay: string; lastDay: string | null }[];
}

/** Every object the app created on the platforms for these campaigns. */
export async function entitiesFor(i: { connectionId?: string; campaignIds: string[]; levels?: EntityLevel[] }): Promise<EntityRow[]> {
  const db = serviceDb(), out: EntityRow[] = [];
  for (const ids of chunk(i.campaignIds, 100)) {
    out.push(...(await pages<EntityRow>((from, to) => {
      let q = db.from("platform_entities").select(ENTITY).in("campaign_id", ids);
      if (i.connectionId) q = q.eq("connection_id", i.connectionId);
      if (i.levels) q = q.in("level", i.levels);
      return q.order("id").range(from, to);
    })));
  }
  return out;
}

/** The accounts and campaigns a pull covers: everything that has been published and is not a platform left out. */
export async function targetsFor(i: { workspaceId: string; campaignId?: string | null; platform?: Platform | null; now: Date }): Promise<Target[]> {
  const db = serviceDb();
  const connections = (await connectionsFor(i.workspaceId)).filter((c) => !i.platform || c.platform === i.platform);
  if (connections.length === 0) return [];
  const campaigns = await pages<CampaignRow>((from, to) => {
    let q = db.from("campaigns").select(CAMPAIGN).eq("workspace_id", i.workspaceId).in("status", ["publishing", "live", "paused", "ended"]);
    if (i.campaignId) q = q.eq("id", i.campaignId);
    return q.order("created_at").order("id").range(from, to);
  });
  if (campaigns.length === 0) return [];
  const used = await pages<{ connection_id: string; campaign_id: string }>((from, to) => {
    let q = db.from("platform_entities").select("connection_id, campaign_id").eq("workspace_id", i.workspaceId).eq("level", "campaign");
    if (i.campaignId) q = q.eq("campaign_id", i.campaignId);
    return q.order("id").range(from, to);
  });
  const pairs = new Set(used.map((u) => `${u.connection_id}|${u.campaign_id}`));
  const today = i.now.toISOString().slice(0, 10);
  return connections.flatMap((connection) => {
    const own = campaigns.filter((c) => pairs.has(`${connection.id}|${c.id}`)).map((row) => ({ row, goal: row.goal as Goal, firstDay: firstDay(row, today), lastDay: row.ended_at ? row.ended_at.slice(0, 10) : null }));
    return own.length ? [{ platform: connection.platform, connection, campaigns: own }] : [];
  });
}

/** One day early, because the day an ad started depends on the account's time zone. */
function firstDay(c: CampaignRow, today: string): string {
  const launched = c.launched_at ?? c.starts_on ?? c.created_at;
  const day = new Date(Date.parse(launched) - 86_400_000).toISOString().slice(0, 10);
  return day < today ? day : today;
}

/** Workspaces with ads that can still spend or whose numbers can still change. */
export async function activeWorkspaces(): Promise<string[]> {
  const db = serviceDb();
  const rows = await pages<{ id: string; workspace_id: string }>((from, to) =>
    db.from("campaigns").select("id, workspace_id").in("status", ["live", "paused", "ended"]).not("launched_at", "is", null).order("id").range(from, to));
  return [...new Set(rows.map((r) => r.workspace_id))];
}

export async function campaignRow(workspaceId: string, campaignId: string): Promise<CampaignRow | null> {
  return ok(await serviceDb().from("campaigns").select(CAMPAIGN).eq("workspace_id", workspaceId).eq("id", campaignId).maybeSingle());
}
