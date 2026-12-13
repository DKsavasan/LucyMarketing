import "server-only";
import { CampaignPlan } from "@marketone/core";
import { must, ok, type Db, type Row } from "@marketone/core/db";
import { closeCampaign, type CampaignJob } from "./campaign.ts";
import { forgetContext, groupOf, loadContext, type GenContext, type GenDeps } from "./context.ts";
import { finaliseGroup, releaseFilm } from "./finalise.ts";
import type { GroupResult } from "./group.ts";
import { generationSettings } from "./settings.ts";
import { STOPPED } from "./stopped.ts";

/**
 * A job can die between two steps, with nothing left that would go on. These functions find that and end it with what is there:
 * finished ads are ranked and shown, unfinished ones say so, and the campaign can be started again.
 */

const MINUTE = 60_000;
export { STOPPED };

/** When something last happened for this campaign: a line of news, a file, a text or a paid call. */
async function lastSign(db: Db, campaign: Pick<Row<"campaigns">, "id" | "updated_at">): Promise<number> {
  const newest = await Promise.all([
    db.from("ads").select("at:updated_at").eq("campaign_id", campaign.id).order("updated_at", { ascending: false }).limit(1).then(ok),
    db.from("assets").select("at:updated_at").eq("campaign_id", campaign.id).order("updated_at", { ascending: false }).limit(1).then(ok),
    db.from("concepts").select("at:created_at").eq("campaign_id", campaign.id).order("created_at", { ascending: false }).limit(1).then(ok),
    db.from("usage_costs").select("at:created_at").eq("campaign_id", campaign.id).order("created_at", { ascending: false }).limit(1).then(ok),
    db.from("progress_events").select("at:created_at").eq("subject_id", campaign.id).order("id", { ascending: false }).limit(1).then(ok),
  ]);
  return Math.max(Date.parse(campaign.updated_at), ...newest.map((r) => (r?.[0] ? Date.parse(r[0].at) : 0)));
}

const patience = (workspace: Pick<Row<"workspaces">, "settings"> | null, plan: unknown): number =>
  generationSettings(workspace ?? { settings: {} }, CampaignPlan.safeParse(plan).data?.size ?? "standard").stalledMinutes * MINUTE;

/** Whether a campaign says it is being made while nothing has happened for too long. */
export async function isStalled(db: Db, campaign: Pick<Row<"campaigns">, "id" | "status" | "updated_at" | "plan">, workspace: Pick<Row<"workspaces">, "settings"> | null): Promise<boolean> {
  return campaign.status === "generating" && Date.now() - (await lastSign(db, campaign)) > patience(workspace, campaign.plan);
}

export interface Stalled { campaigns: CampaignJob[]; /** Single ads that were being made or changed outside a campaign job. */ adIds: string[] }
export async function findStalled(db: Db): Promise<Stalled> {
  const before = new Date(Date.now() - 11 * MINUTE).toISOString();
  const [open, ads] = await Promise.all([
    db.from("campaigns").select("id, workspace_id, status, updated_at, plan, workspaces (settings)").eq("status", "generating").lt("updated_at", before).order("updated_at").limit(100).then(ok),
    db.from("ads").select("id, updated_at, campaigns!inner (id, status, plan, workspaces (settings))").eq("status", "generating").neq("campaigns.status", "generating").lt("updated_at", before).order("updated_at").limit(200).then(ok),
  ]);
  const campaigns: CampaignJob[] = [], adIds: string[] = [];
  for (const c of open ?? []) if (await isStalled(db, c, c.workspaces)) campaigns.push({ workspaceId: c.workspace_id, campaignId: c.id });
  for (const ad of ads ?? []) {
    const file = ok(await db.from("assets").select("updated_at").eq("ad_id", ad.id).order("updated_at", { ascending: false }).limit(1))?.[0];
    if (Date.now() - Math.max(Date.parse(ad.updated_at), file ? Date.parse(file.updated_at) : 0) > patience(ad.campaigns.workspaces, ad.campaigns.plan)) adIds.push(ad.id);
  }
  return { campaigns, adIds };
}

/** An ad went through its last step, so only the job around it got lost. */
export const isFinished = (ad: Pick<Row<"ads">, "copy" | "traits">): boolean => ad.copy !== null && ad.traits !== null;

/** Ends the groups whose own job never came back: ranks the ads that are finished, and marks the rest as stopped. */
export async function settleGroups(deps: GenDeps, ctx: GenContext, groupIds: string[]): Promise<GroupResult[]> {
  const ads = must(await deps.db.from("ads").select("id, group_id, status, format, copy, traits, judge_rank, based_on_ad_id").eq("campaign_id", ctx.campaign.id).in("group_id", groupIds).neq("status", "archived"));
  const films = new Set((ok(await deps.db.from("assets").select("ad_id").eq("campaign_id", ctx.campaign.id).eq("kind", "video").in("status", ["ready", "failed"])) ?? []).map((f) => f.ad_id));
  const results: GroupResult[] = [];
  for (const groupId of groupIds) {
    groupOf(ctx, groupId);
    const mine = ads.filter((a) => a.group_id === groupId), open = mine.filter((a) => a.status === "generating");
    const lost = open.filter((a) => !isFinished(a)).map((a) => a.id), made = open.filter(isFinished);
    if (lost.length) ok(await deps.db.from("ads").update({ status: "failed", error: STOPPED }).in("id", lost).eq("status", "generating"));
    for (const ad of made) if (ad.format === "video" && !films.has(ad.id)) await releaseFilm(deps, ctx, ad.id, { ok: false, notice: null });
    const ids = [...made, ...mine.filter((a) => a.status === "ready" || a.status === "runner_up")].map((a) => a.id);
    if (made.length) await finaliseGroup(deps, ctx, groupId, ids);
    const ready = (ok(await deps.db.from("ads").select("id").eq("group_id", groupId).in("status", ["ready", "approved"])) ?? []).length;
    results.push({ ready, stopped: lost.length || ready < ctx.plan.adsPerGroup ? "Making your ads stopped before all of them were done. Try again for the rest." : null, plain: null });
  }
  return results;
}

/** Closes a campaign nobody is working on any more. Safe to call for one that has come back to life: then nothing happens. */
export async function closeStalled(deps: GenDeps, job: CampaignJob): Promise<{ closed: boolean }> {
  const campaign = ok(await deps.db.from("campaigns").select("id, status, updated_at, plan, workspaces (settings)").eq("id", job.campaignId).eq("workspace_id", job.workspaceId).maybeSingle());
  if (!campaign || !(await isStalled(deps.db, campaign, campaign.workspaces))) return { closed: false };
  forgetContext(job.campaignId);
  const ctx = await loadContext(deps, job.campaignId);
  const results = await settleGroups(deps, ctx, ctx.groups.map((g) => g.row.id));
  await closeCampaign(deps, job, results, campaign.updated_at);
  return { closed: true };
}

/** One ad on its own: a new version that never got done is put away, and an ad without its film runs as a picture. */
export async function settleStalledAds(db: Db, adIds: string[]): Promise<null> {
  const ads = must(await db.from("ads").select("id, based_on_ad_id, copy, traits, judge_rank").in("id", adIds).eq("status", "generating"));
  for (const ad of ads) {
    const next = ad.based_on_ad_id ? { status: "archived" } : isFinished(ad) ? { status: "ready", ...(ad.judge_rank ? { error: "The video could not be finished, so this ad runs as a picture for now. You can retry it later." } : {}) } : { status: "failed", error: STOPPED };
    ok(await db.from("ads").update(next).eq("id", ad.id).eq("status", "generating"));
  }
  return null;
}
