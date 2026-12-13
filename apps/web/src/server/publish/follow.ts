import "server-only";
import type { PlainStatus, Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { routes } from "@/lib/routes.ts";
import { audit } from "@/server/audit.ts";
import { workspaceNow } from "@/server/clock.ts";
import { connectionsFor, connectorFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import { platformRows } from "./launch.ts";
import type { RunRef } from "./ledger.ts";
import { allDown, noteRejection, rejectionsOf } from "./rejection.ts";
import { RUNNING, SETTLED } from "./words.ts";

/** How often a review is looked at, and how many times in one part of the job. */
export const pace = { everyMs: 1_200, looks: 6 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nameOf = async (platform: Platform) => (await platformRows()).find((p) => p.key === platform)?.name ?? platform;

/** Watches a review for a few seconds. True once every ad on the platform has an answer. */
export async function follow(ref: Pick<RunRef, "workspaceId" | "campaignId">, platform: Platform): Promise<boolean> {
  for (let look = 0; ; look++) {
    await syncPlatform(ref.workspaceId, ref.campaignId, platform);
    if (await settlePlatform(ref.workspaceId, ref.campaignId, platform)) return true;
    if (look + 1 >= pace.looks) return false;
    await wait(pace.everyMs);
  }
}

/** Asks the platform where this campaign's objects stand and saves its own words next to ours. Gives back how many changed. */
export async function syncPlatform(workspaceId: string, campaignId: string, platform: Platform): Promise<number> {
  const db = serviceDb();
  const entities = must(await db.from("platform_entities").select("id, connection_id, level, external_id, ad_id, plain_status, review_reason, platform_status").eq("workspace_id", workspaceId).eq("campaign_id", campaignId).eq("platform", platform).neq("plain_status", "created"));
  if (!entities.length) return 0;
  const [connections, connector] = await Promise.all([connectionsFor(workspaceId), connectorFor(workspaceId, platform)]);
  let changed = 0;
  for (const connection of connections.filter((c) => entities.some((e) => e.connection_id === c.id))) {
    const own = new Map(entities.filter((e) => e.connection_id === connection.id).map((e) => [e.external_id, e]));
    const statuses = await connector.syncStatus(connection, [...own.values()].map((e) => ({ level: e.level as "campaign" | "group" | "ad", externalId: e.external_id })));
    const last_synced_at = new Date().toISOString();
    await Promise.all(statuses.map(async (s) => {
      const e = own.get(s.externalId);
      if (!e) return;
      const moved = e.plain_status !== s.plainStatus || e.review_reason !== s.reviewReason;
      // Only over the state that was read: a pause made while the platform was answering must not be undone by an older answer
      const saved = must(await db.from("platform_entities").update({ platform_status: s.platformStatus as Json as NonNullable<Json>, plain_status: s.plainStatus, review_reason: s.reviewReason, last_synced_at }).eq("id", e.id).eq("plain_status", e.plain_status).select("id"));
      if (!moved || !saved.length) return;
      changed++;
      if (s.level === "ad" && e.ad_id && s.plainStatus === "rejected") await noteRejection({ workspaceId, campaignId, platform, adId: e.ad_id, reason: s.reviewReason, word: s.statusWord });
    }));
  }
  return changed;
}

type PlatformStatus = "publishing" | "in_review" | "live" | "paused" | "failed" | "ended";
/** What a platform as a whole is doing, from its ads. An ad that can run wins over one that cannot. */
export function platformStatusFrom(ads: PlainStatus[]): PlatformStatus {
  if (ads.some((s) => RUNNING.has(s))) return "live";
  if (ads.some((s) => s === "submitted" || s === "in_review")) return "in_review";
  if (ads.some((s) => s === "paused")) return "paused";
  if (ads.length && ads.every((s) => s === "ended")) return "ended";
  return ads.some((s) => s === "rejected" || s === "error") ? "failed" : "publishing";
}

/** Brings the platform's and the campaign's own status in line with the ads. True when no ad is waiting for an answer. */
export async function settlePlatform(workspaceId: string, campaignId: string, platform: Platform): Promise<boolean> {
  const db = serviceDb();
  const [ads, row, campaign, name] = await Promise.all([
    db.from("platform_entities").select("plain_status").eq("workspace_id", workspaceId).eq("campaign_id", campaignId).eq("platform", platform).eq("level", "ad").neq("plain_status", "created").then(must),
    db.from("campaign_platforms").select("status").eq("campaign_id", campaignId).eq("platform", platform).maybeSingle().then(ok),
    db.from("campaigns").select("status, name, launched_at").eq("id", campaignId).single().then(must), nameOf(platform),
  ]);
  const words = ads.map((a) => a.plain_status as PlainStatus), settled = words.length > 0 && words.every((s) => SETTLED.has(s));
  if (!row || !words.length || campaign.status === "paused" || campaign.status === "ended" || row.status === "excluded") return settled;
  const status = platformStatusFrom(words);
  if (status !== row.status && status !== "publishing") {
    const error = status === "failed" ? `${name} turned down every ad. Use the suggested fix, or change the ads.` : null;
    const moved = must(await db.from("campaign_platforms").update({ status, error, updated_at: new Date().toISOString() }).eq("campaign_id", campaignId).eq("platform", platform).eq("status", row.status).select("platform"));
    if (moved.length && status !== "in_review") {
      const label = status === "live" ? `Live on ${name}` : status === "paused" ? `Paused on ${name}` : status === "ended" ? `Finished on ${name}` : `${name} turned down every ad`;
      await progress({ workspaceId, subject: { type: "campaign", id: campaignId }, step: `publish.${platform}`, label, status: status === "failed" ? "failed" : "done", detail: { platform, status } });
    }
  }
  if (status === "live" && (campaign.status === "publishing" || campaign.status === "failed")) {
    const launched_at = campaign.launched_at ?? (await workspaceNow(workspaceId)).toISOString();
    const first = must(await db.from("campaigns").update({ status: "live", launched_at, error: null }).eq("id", campaignId).in("status", ["publishing", "failed"]).select("id"));
    if (first.length) {
      await progress({ workspaceId, subject: { type: "campaign", id: campaignId }, step: "live", label: `${campaign.name} is live`, status: "done" });
      await audit({ workspaceId, action: "campaign.live", targetType: "campaign", targetId: campaignId, detail: { platform } });
      await notify({ workspaceId, kind: "campaign_live", title: `${campaign.name} is live`, body: `${name} approved the first ad.`, href: routes.campaignResults(campaignId), dedupeKey: `live:${campaignId}` });
    }
  }
  return settled;
}

const STILL_GOING = ["publishing", "in_review", "live", "paused"];
/**
 * A campaign that nothing runs in, and that nothing is on its way for, does not stay at "publishing": it waits for the person. From there a fixed
 * ad can be sent, a platform left out, or the campaign stopped.
 */
export async function settleCampaign(workspaceId: string, campaignId: string): Promise<void> {
  const db = serviceDb();
  const [campaign, platforms, runs, refused, rows] = await Promise.all([
    db.from("campaigns").select("status").eq("id", campaignId).eq("workspace_id", workspaceId).single().then(must), db.from("campaign_platforms").select("platform, status").eq("campaign_id", campaignId).then(must),
    db.from("publish_runs").select("status, rejection").eq("campaign_id", campaignId).not("status", "in", "(preflight,needs_answer)").then(must),
    db.from("platform_entities").select("platform").eq("campaign_id", campaignId).eq("level", "ad").eq("plain_status", "rejected").then(must), platformRows(),
  ]);
  if (campaign.status !== "publishing" || !runs.length || platforms.some((p) => STILL_GOING.includes(p.status))) return;
  if (runs.some((r) => r.status === "publishing" || rejectionsOf(r).some((x) => x.status === "replacing"))) return;
  const down = rows.filter((r) => platforms.some((p) => p.platform === r.key && p.status === "failed") && refused.some((e) => e.platform === r.key)).map((r) => r.name);
  ok(await db.from("campaigns").update({ status: "failed", error: down.length ? allDown(down) : "No platform accepted the campaign. Nothing is spending." }).eq("id", campaignId).eq("status", "publishing"));
}
