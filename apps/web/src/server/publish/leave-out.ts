import "server-only";
import type { Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { audit } from "@/server/audit.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { dropFromPlan } from "@/server/plan/without.ts";
import { asObject } from "@/server/results/util.ts";
import { switchCampaign } from "./entities.ts";
import { settleCampaign } from "./follow.ts";
import { platformRows } from "./launch.ts";
import { rejectionsOf } from "./rejection.ts";
import { costWithout } from "./running.ts";
import type { CostWithout } from "./types.ts";

/**
 * Takes a platform where nothing runs out of a campaign that was sent. Its budget goes to nobody, so the campaign costs less from then on: the total goes down
 * with it and the spending plan counts from here, or Results would call the campaign behind on money nobody can spend.
 */
export async function leaveOut(i: { workspaceId: string; campaignId: string; platform: Platform; actorId?: string | null }): Promise<{ leftOut: Platform; /** Null when it was out already. */ cost: CostWithout | null }> {
  const db = serviceDb();
  const [campaign, rows, runs, known] = await Promise.all([
    db.from("campaigns").select("status, currency, advanced").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle().then(ok),
    db.from("campaign_platforms").select("platform, status").eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).then(must),
    db.from("publish_runs").select("rejection").eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).not("rejection", "is", null).then(must), platformRows(),
  ]);
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  const name = known.find((p) => p.key === i.platform)?.name ?? i.platform, own = rows.find((r) => r.platform === i.platform);
  if (own?.status === "excluded") return { leftOut: i.platform, cost: null };
  if (!own || !["publishing", "failed", "live", "paused"].includes(campaign.status) || own.status !== "failed") throw new UserError(`${name} can only be left out while none of its ads run.`);
  if (!rows.some((r) => r.platform !== i.platform && r.status !== "excluded")) throw new UserError(`${name} is the only platform in this campaign. Stop the campaign instead.`);
  if (runs.flatMap(rejectionsOf).some((r) => r.platform === i.platform && r.status === "replacing")) throw new UserError(`An ad is being sent to ${name} right now. Wait a moment, then try again.`);

  const { running, ...cost } = await costWithout(i.workspaceId, i.campaignId, i.platform);
  const { failed } = await switchCampaign(i, true);
  if (failed[0]) throw new UserError(`${failed[0].message} ${name} is still part of the campaign.`);
  const moved = must(await db.from("campaign_platforms").update({ status: "excluded", error: null, updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).eq("platform", i.platform).eq("status", "failed").select("platform"));
  if (!moved.length) throw new UserError(`${name} has just changed. Refresh the page and look again.`);
  ok(await db.from("budget_allocations").update({ daily_budget: 0, updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).eq("platform", i.platform));
  const advanced = asObject(campaign.advanced), before = asObject(advanced.leftOut);
  ok(await db.from("campaigns").update({
    total_budget: cost.total,
    advanced: {
      ...advanced, ...(running ? { budgetFrom: running } : {}),
      leftOut: { platforms: [...(Array.isArray(before.platforms) ? before.platforms : []), i.platform], planned: typeof before.planned === "number" ? before.planned : cost.totalNow },
    } as NonNullable<Json>,
  }).eq("id", i.campaignId).eq("workspace_id", i.workspaceId));
  if (cost.total !== null) await dropFromPlan({ workspaceId: i.workspaceId, campaignId: i.campaignId, platforms: [i.platform], total: cost.total });
  await settleCampaign(i.workspaceId, i.campaignId);
  await audit({ workspaceId: i.workspaceId, actorId: i.actorId, action: "publish.platform_left_out", targetType: "campaign", targetId: i.campaignId, detail: { platform: i.platform, currency: campaign.currency, from: cost.totalNow, to: cost.total, perDay: cost.perDay } });
  return { leftOut: i.platform, cost };
}
