import "server-only";
import { dateInZone, type PlainStatus } from "@marketone/core";
import type { AdConnector, Connection } from "@marketone/connectors";
import { send } from "@/inngest/client.ts";
import { routes } from "@/lib/routes.ts";
import { audit } from "@/server/audit.ts";
import { workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { notify } from "@/server/notify.ts";
import { platformRows } from "./reference.ts";
import { chunk } from "./rpc.ts";
import { entitiesFor, type EntityRow } from "./targets.ts";
import type { PullTask } from "./pull.ts";
import { asJson } from "./util.ts";

/** Asks one platform where every object stands now, keeps its own words next to ours, and says so when an ad has been refused. */
export async function syncStatuses(i: { task: PullTask; connection: Connection; connector: AdConnector }): Promise<number> {
  const { task, connection, connector } = i;
  const db = serviceDb();
  const entities = await entitiesFor({ connectionId: connection.id, campaignIds: task.campaignIds });
  if (entities.length === 0) return 0;
  const known = new Map(entities.map((e) => [e.external_id, e]));
  const statuses = await connector.syncStatus(connection, entities.map((e) => ({ level: e.level as "campaign" | "group" | "ad", externalId: e.external_id })));
  const last_synced_at = new Date().toISOString();
  const changed: { entity: EntityRow; status: PlainStatus; reason: string | null }[] = [];
  const same: string[] = [];
  await Promise.all(statuses.map(async (s) => {
    const entity = known.get(s.externalId);
    if (!entity) return;
    if (entity.plain_status === s.plainStatus && entity.review_reason === s.reviewReason) { same.push(entity.id); return; }
    changed.push({ entity, status: s.plainStatus, reason: s.reviewReason });
    ok(await db.from("platform_entities").update({ platform_status: asJson(s.platformStatus), plain_status: s.plainStatus, review_reason: s.reviewReason, last_synced_at }).eq("id", entity.id));
  }));
  for (const ids of chunk(same, 200)) ok(await db.from("platform_entities").update({ last_synced_at }).in("id", ids));

  for (const { entity, status, reason } of changed) if (status === "rejected" && entity.level === "ad" && entity.ad_id) await tellRejected(task.workspaceId, entity, reason);
  return statuses.length;
}

async function tellRejected(workspaceId: string, entity: EntityRow, reason: string | null) {
  const [ad, platforms] = await Promise.all([serviceDb().from("ads").select("name").eq("id", entity.ad_id!).maybeSingle().then(ok), platformRows()]);
  const platform = platforms.find((p) => p.key === entity.platform)?.name ?? entity.platform;
  await notify({
    workspaceId, kind: "ad_rejected", title: `${platform} rejected "${ad?.name ?? "an ad"}"`, body: reason ?? "The platform gave no reason.",
    // The publish step sends the same key, so the person hears about it once
    href: routes.ad(entity.campaign_id, entity.ad_id!), dedupeKey: `rejected:${entity.ad_id}:${entity.platform}`,
  });
}

/** Closes campaigns whose last day is over and starts the end-of-campaign work, once. */
export async function closeEndedCampaigns(workspaceId: string, campaignIds?: string[]): Promise<string[]> {
  const db = serviceDb(), now = await workspaceNow(workspaceId);
  const workspace = ok(await db.from("workspaces").select("timezone").eq("id", workspaceId).maybeSingle());
  const today = dateInZone(now, workspace?.timezone ?? "UTC");
  let q = db.from("campaigns").select("id, name, status, ends_on").eq("workspace_id", workspaceId).in("status", ["live", "paused"]).not("launched_at", "is", null).lt("ends_on", today);
  if (campaignIds) q = q.in("id", campaignIds);
  const over = must(await q);
  const closed: string[] = [];
  for (const c of over) {
    const won = must(await db.from("campaigns").update({ status: "ended", ended_at: now.toISOString() }).eq("id", c.id).in("status", ["live", "paused"]).select("id"));
    if (won.length === 0) continue;
    try { await send("campaign/ended", { workspaceId, campaignId: c.id }, { id: `campaign-ended-${c.id}` }); }
    catch (e) {
      // Without this event nobody learns from the campaign, so the next run has to find it open again
      ok(await db.from("campaigns").update({ status: c.status, ended_at: null }).eq("id", c.id));
      throw e;
    }
    ok(await db.from("campaign_platforms").update({ status: "ended", updated_at: new Date().toISOString() }).eq("campaign_id", c.id).in("status", ["live", "in_review", "paused"]));
    await audit({ workspaceId, action: "campaign.ended", targetType: "campaign", targetId: c.id, detail: { endsOn: c.ends_on } });
    await notify({ workspaceId, kind: "campaign_ended", title: `${c.name} has finished`, body: "The final numbers can still change for a few days.", href: routes.campaignResults(c.id), dedupeKey: `ended:${c.id}` });
    closed.push(c.id);
  }
  return closed;
}
