import "server-only";
import { must, ok } from "@marketone/core/db";
import { routes } from "@/lib/routes.ts";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import { forgetContext, loadContext, type GenDeps } from "./context.ts";
import type { GroupResult } from "./group.ts";
import type { Steps } from "./steps.ts";

export interface CampaignJob { workspaceId: string; campaignId: string }
export interface CampaignResult { ready: number; groups: number; skipped?: boolean }

/** The whole "make my ads" job: every audience group side by side, then one line on how it went. */
export async function makeCampaign(deps: GenDeps, steps: Steps, group: (groupId: string) => Promise<GroupResult>, job: CampaignJob): Promise<CampaignResult> {
  const opened = await steps.run("open", async () => {
    forgetContext(job.campaignId);
    const row = ok(await deps.db.from("campaigns").select("id, status, plan").eq("id", job.campaignId).eq("workspace_id", job.workspaceId).maybeSingle());
    // A campaign that moved on, or was deleted, is left alone
    if (!row?.plan || !["generating", "plan_ready", "review", "failed"].includes(row.status)) return null;
    const ctx = await loadContext(deps, job.campaignId);
    const saved = must(await deps.db.from("campaigns").update({ status: "generating", error: null }).eq("id", row.id).select("updated_at").single());
    await progress({ workspaceId: job.workspaceId, subject: { type: "campaign", id: row.id }, step: "generate", label: `Making ads for ${ctx.groups.length} ${ctx.groups.length === 1 ? "audience" : "audiences"}`, detail: { groups: ctx.groups.length, wanted: ctx.groups.length * ctx.plan.adsPerGroup } });
    return { groupIds: ctx.groups.map((g) => g.row.id), startedAt: saved.updated_at };
  });
  if (!opened) return { ready: 0, groups: 0, skipped: true };
  const results = await steps.parallel(opened.groupIds.map((id) => () => group(id).catch((): GroupResult => ({ ready: 0, stopped: null, plain: null }))));
  return steps.run("close", () => closeCampaign(deps, job, results, opened.startedAt));
}

async function closeCampaign(deps: GenDeps, job: CampaignJob, results: GroupResult[], startedAt: string): Promise<CampaignResult> {
  const ads = must(await deps.db.from("ads").select("id, status, error").eq("campaign_id", job.campaignId).in("status", ["ready", "approved"]));
  const campaign = must(await deps.db.from("campaigns").select("name, status").eq("id", job.campaignId).single());
  const empty = results.filter((r) => r.ready === 0).length;
  const stopped = results.find((r) => r.stopped)?.stopped ?? null;
  const own = ads.filter((a) => a.error).length;
  const why = results.find((r) => r.plain)?.plain;
  const message = ads.length === 0
    ? (stopped ?? `No ads could be finished. ${why ?? "Try again in a few minutes."}`)
    : stopped ?? (empty ? `${empty === 1 ? "One audience has" : `${empty} audiences have`} no finished ads yet. ${why ?? "Try again for the rest."}` : null);
  if (campaign.status === "generating") ok(await deps.db.from("campaigns").update({ status: ads.length ? "review" : "failed", error: message }).eq("id", job.campaignId).eq("status", "generating"));
  const label = ads.length ? `${ads.length} ${ads.length === 1 ? "ad is" : "ads are"} ready to look at` : "No ads could be finished";
  await progress({ workspaceId: job.workspaceId, subject: { type: "campaign", id: job.campaignId }, step: "generate", label, status: ads.length ? "done" : "failed", detail: { ready: ads.length, ...(message ? { message } : {}) } });
  await notify({
    workspaceId: job.workspaceId, kind: ads.length ? "ads_ready" : "job_failed", title: ads.length ? `${campaign.name}: ${label}` : `${campaign.name}: ${label.toLowerCase()}`,
    body: message ?? (own ? `${own} of them ${own === 1 ? "uses" : "use"} your own photos or a still picture. You can retry those later.` : "Approve the ones you like, then publish."), href: routes.campaignAds(job.campaignId), dedupeKey: `ads-ready:${job.campaignId}:${startedAt}`,
  });
  return { ready: ads.length, groups: results.length };
}

/** Called when the job itself broke for good. Ads that are done stay usable; the rest stop pretending to be in progress. */
export async function markGenerationFailed(deps: Pick<GenDeps, "db">, job: CampaignJob, message: string): Promise<void> {
  ok(await deps.db.from("ads").update({ status: "failed", error: "This ad was not finished." }).eq("campaign_id", job.campaignId).eq("workspace_id", job.workspaceId).eq("status", "generating"));
  const ready = ok(await deps.db.from("ads").select("id").eq("campaign_id", job.campaignId).in("status", ["ready", "approved"]).limit(1)) ?? [];
  ok(await deps.db.from("campaigns").update({ status: ready.length ? "review" : "failed", error: message }).eq("id", job.campaignId).eq("workspace_id", job.workspaceId).eq("status", "generating"));
}
