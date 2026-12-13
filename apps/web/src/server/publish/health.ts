import "server-only";
import type { Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { routes } from "@/lib/routes.ts";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { connectionsFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { notify } from "@/server/notify.ts";
import { cached } from "@/server/reference.ts";
import { reportError } from "@/server/report.ts";
import { pixelSilence } from "@/server/results/silence.ts";
import { settleCampaign, settlePlatform, syncPlatform } from "./follow.ts";
import { platformRows } from "./launch.ts";
import { prepareOffers } from "./rejection.ts";
import { platformWord } from "./words.ts";

const asObject = (v: unknown): Record<string, Json> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json>) : {});

/** A platform can still change its mind about the ads of a campaign that failed. */
const WATCHED = ["publishing", "live", "failed"];
/** Workspaces with something on a platform that can still change. */
export async function watchedWorkspaces(): Promise<string[]> {
  const rows = must(await serviceDb().from("campaign_platforms").select("workspace_id, campaigns!inner (status, is_history)").in("status", ["in_review", "live", "failed"]).in("campaigns.status", WATCHED).eq("campaigns.is_history", false));
  return [...new Set(rows.map((r) => r.workspace_id))];
}

/** Where every live object of a workspace stands, campaign by campaign. One platform not answering never stops the rest. */
export async function syncWorkspace(workspaceId: string): Promise<{ checked: number; changed: number }> {
  const rows = must(await serviceDb().from("campaign_platforms").select("campaign_id, platform, campaigns!inner (status, is_history)").eq("workspace_id", workspaceId).in("status", ["in_review", "live", "failed"]).in("campaigns.status", WATCHED).eq("campaigns.is_history", false));
  let changed = 0;
  for (const platform of new Set(rows.map((r) => r.platform as Platform))) {
    for (const { campaign_id } of rows.filter((r) => r.platform === platform)) {
      try {
        changed += await syncPlatform(workspaceId, campaign_id, platform);
        await settlePlatform(workspaceId, campaign_id, platform);
        await prepareOffers(workspaceId, campaign_id, platform);
      } catch (e) { reportError(e, `status sync ${platform}`, { campaignId: campaign_id }); }
    }
  }
  for (const id of new Set(rows.map((r) => r.campaign_id))) await settleCampaign(workspaceId, id).catch((e: unknown) => reportError(e, "status sync campaign", { campaignId: id }));
  return { checked: rows.length, changed };
}

/**
 * Looks for things that break quietly: a connection that has run out, a payment method a platform cannot charge, and a pixel that stopped reporting.
 * What it finds is saved on the connection, where the insights and the connections screen read it.
 */
export async function checkHealth(workspaceId: string): Promise<{ problems: string[] }> {
  const db = serviceDb(), real = new Date();
  const [connections, platforms, limits, source, now] = await Promise.all([
    connectionsFor(workspaceId), platformRows(),
    cached("publish:something-broke", async () => asObject(ok(await db.from("insight_rules").select("params").eq("kind", "something_broke").maybeSingle())?.params)), sourceFor(workspaceId), workspaceNow(workspaceId),
  ]);
  const live = must(await db.from("campaign_platforms").select("platform, campaigns!inner (goal, status, is_history)").eq("workspace_id", workspaceId).eq("status", "live").eq("campaigns.status", "live").eq("campaigns.is_history", false));
  const counting = new Set(live.filter((r) => r.campaigns.goal !== "awareness" && r.campaigns.goal !== "traffic").map((r) => r.platform));
  const watched = connections.filter((c) => c.pixelId && counting.has(c.platform));
  const quiet = new Map((watched.length ? await pixelSilence({ workspaceId, source, platforms: watched.map((c) => c.platform), now }) : []).map((q) => [q.platform, q.hours]));
  const silentFrom = Number(limits.pixelSilentHours ?? Infinity);
  const troubled = must(await db.from("platform_entities").select("platform, connection_id, platform_status").eq("workspace_id", workspaceId).eq("plain_status", "error"));
  const problems: string[] = [];

  for (const c of connections) {
    const name = platforms.find((p) => p.key === c.platform)?.name ?? c.platform, health = asObject(c.row.health);
    const gone = c.connectionExpiresAt !== null && new Date(c.connectionExpiresAt) <= real;
    const hours = quiet.get(c.platform) ?? 0, silent = hours >= silentFrom;
    const rows = platforms.find((p) => p.key === c.platform)?.statuses;
    const unpaid = troubled.some((e) => e.connection_id === c.id && /BILLING|FUNDING|BALANCE|PAYMENT/i.test(platformWord(e.platform_status, "error", rows) ?? ""));
    const was = { silent: c.pixelStatus === "silent", unpaid: health.payment === "failed" };
    ok(await db.from("ad_connections").update({
      last_checked_at: real.toISOString(), health: { ...health, checkedAt: real.toISOString(), pixelSilentHours: watched.includes(c) ? hours : null, payment: unpaid ? "failed" : "ok" },
      ...(gone && c.status !== "expired" ? { status: "expired" } : {}), ...(silent && !was.silent ? { pixel_status: "silent" } : was.silent && watched.includes(c) && !silent ? { pixel_status: "active" } : {}),
    }).eq("id", c.id));
    if (gone) {
      problems.push(`${c.platform}:expired`);
      await notify({ workspaceId, kind: "reconnect", title: `Reconnect ${name} to keep your ads up to date`, body: `The connection to ${c.accountName} has run out. New ads and results for ${name} wait until you reconnect.`, href: routes.connections, dedupeKey: `expired:${c.id}:${c.connectionExpiresAt}`, email: true });
    }
    if (silent) {
      problems.push(`${c.platform}:pixel`);
      if (!was.silent) await notify({ workspaceId, kind: "pixel_silent", title: `The ${name} pixel has gone quiet`, body: `It has not reported a result for ${Math.round(hours)} hours, while people kept clicking your ads. Check that it is still on your site.`, href: routes.connections, dedupeKey: `pixel:${c.id}:${now.toISOString().slice(0, 10)}`, email: true });
    }
    if (unpaid) {
      problems.push(`${c.platform}:payment`);
      if (!was.unpaid) await notify({ workspaceId, kind: "payment_failed", title: `${name} could not charge your payment method`, body: `Ads on ${name} stop until the payment method in your ${name} account works again.`, href: routes.connections, dedupeKey: `payment:${c.id}:${real.toISOString().slice(0, 10)}`, email: true });
    }
  }
  return { problems };
}
