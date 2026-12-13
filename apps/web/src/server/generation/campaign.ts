import "server-only";
import { must, ok } from "@marketone/core/db";
import { routes } from "@/lib/routes.ts";
import { ensureProductPhotos } from "@/server/brand/product-photos.ts";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import { forgetContext, loadContext, type GenDeps } from "./context.ts";
import type { GroupResult } from "./group.ts";
import { wantsPhoto } from "./photos.ts";
import { countAds, NO_FILM, shortfallText } from "./shortfall.ts";
import { settleGroups, STOPPED } from "./stalled.ts";
import type { Steps } from "./steps.ts";

export interface CampaignJob { workspaceId: string; campaignId: string }
export interface CampaignResult { ready: number; groups: number; skipped?: boolean }

/** How many minutes one ad and one film may take, so a lost one never holds up its group. */
export interface Minutes { ad: number; film: number }

/** The whole "make my ads" job: every audience group side by side, then one line on how it went. */
export async function makeCampaign(deps: GenDeps, steps: Steps, group: (groupId: string, minutes: Minutes) => Promise<GroupResult>, job: CampaignJob): Promise<CampaignResult> {
  const opened = await steps.run("open", async () => {
    forgetContext(job.campaignId);
    const row = ok(await deps.db.from("campaigns").select("id, status, plan").eq("id", job.campaignId).eq("workspace_id", job.workspaceId).maybeSingle());
    // A campaign that moved on, or was deleted, is left alone
    if (!row?.plan || !["generating", "plan_ready", "review", "failed"].includes(row.status)) return null;
    const ctx = await loadContext(deps, job.campaignId);
    const saved = must(await deps.db.from("campaigns").update({ status: "generating", error: null }).eq("id", row.id).select("updated_at").single());
    await progress({ workspaceId: job.workspaceId, subject: { type: "campaign", id: row.id }, step: "generate", label: `Making ads for ${ctx.groups.length} ${ctx.groups.length === 1 ? "audience" : "audiences"}`, detail: { groups: ctx.groups.length, wanted: ctx.groups.length * ctx.plan.adsPerGroup } });
    const had = ok(await deps.db.from("ads").select("status").eq("campaign_id", row.id)) ?? [];
    return { before: had.length ? had.filter((a) => a.status === "ready" || a.status === "approved").length : null, productId: ctx.product?.id ?? null, groupIds: ctx.groups.map((g) => g.row.id), startedAt: saved.updated_at, minutes: { ad: ctx.settings.adMinutes, film: ctx.settings.filmMinutes } };
  });
  if (!opened) return { ready: 0, groups: 0, skipped: true };
  // Before anything is drawn: with no real photo the pictures leave the product out, and that should not happen for want of looking
  const { productId } = opened;
  if (productId) await steps.run("photos", async () => { const { brand_id: brandId } = (await loadContext(deps, job.campaignId)).campaign; await ensureProductPhotos({ ...job, brandId, productId }); forgetContext(job.campaignId); return null; }).catch(() => null);
  const came = await steps.parallel(opened.groupIds.map((id) => () => group(id, opened.minutes).catch(() => null)));
  // A group whose job broke still shows what it finished, and never leaves an ad "being made" that nobody is making
  const lost = opened.groupIds.filter((_, i) => came[i] === null);
  const saved = lost.length ? await steps.run("rescue", async () => { forgetContext(job.campaignId); return settleGroups(deps, await loadContext(deps, job.campaignId), lost); }).catch((): GroupResult[] => []) : [];
  const results = came.map((r, i): GroupResult => r ?? saved[lost.indexOf(opened.groupIds[i] as string)] ?? { ready: 0, stopped: null, plain: null });
  return steps.run("close", () => closeCampaign(deps, job, results, opened.startedAt, opened.before));
}

/** `before` is how many ads were ready when this try began, or null on the first one. */
export async function closeCampaign(deps: GenDeps, job: CampaignJob, results: GroupResult[], startedAt: string, before: number | null = null): Promise<CampaignResult> {
  const ctx = await loadContext(deps, job.campaignId), groupIds = ctx.groups.map((g) => g.row.id);
  const [all, concepts, campaign] = await Promise.all([
    deps.db.from("ads").select("id, group_id, status, error, based_on_ad_id").eq("campaign_id", job.campaignId).neq("status", "archived").then(must), deps.db.from("concepts").select("group_id, status").eq("campaign_id", job.campaignId).then(must),
    deps.db.from("campaigns").select("name, status").eq("id", job.campaignId).single().then(must),
  ]);
  const ads = all.filter((a) => a.status === "ready" || a.status === "approved");
  const short = shortfallText({
    ...countAds({ adsPerGroup: ctx.plan.adsPerGroup, groupIds, ads: all, concepts, facts: ctx.brand.facts.length }), again: before !== null && before === ads.length,
    stopped: results.find((r) => r.stopped)?.stopped ?? null, plain: results.find((r) => r.plain)?.plain ?? null,
  });
  const message = short ?? (ads.length ? await noFilm(deps, job.campaignId) : null);
  if (campaign.status === "generating") ok(await deps.db.from("campaigns").update({ status: ads.length ? "review" : "failed", error: message }).eq("id", job.campaignId).eq("status", "generating"));
  const label = ads.length ? `${ads.length} ${ads.length === 1 ? "ad is" : "ads are"} ready to look at` : "No ads could be finished";
  await progress({ workspaceId: job.workspaceId, subject: { type: "campaign", id: job.campaignId }, step: "generate", label, status: ads.length ? "done" : "failed", detail: { ready: ads.length, ...(message ? { message } : {}) } });
  await notify({
    workspaceId: job.workspaceId, kind: ads.length ? "ads_ready" : "job_failed", title: ads.length ? `${campaign.name}: ${label}` : `${campaign.name}: ${label.toLowerCase()}`,
    body: message ?? aside(ads.flatMap((a) => a.error ?? [])), href: routes.campaignAds(job.campaignId), dedupeKey: `ads-ready:${job.campaignId}:${startedAt}`,
  });
  return { ready: ads.length, groups: results.length };
}

/** What is worth knowing about the ads before they are opened. */
function aside(notes: string[]): string {
  const bare = notes.filter(wantsPhoto).length, other = notes.length - bare;
  if (bare) return "We have no photo of your product, so the pictures leave it out. Add one on the ads page and we make them again.";
  return other ? `${other} of them ${other === 1 ? "has" : "have"} a note to read before you approve ${other === 1 ? "it" : "them"}.` : "Approve the ones you like, then publish.";
}

/** A film was planned and no ad here is one. Ads that should have had a film and run as a picture carry their own note. */
async function noFilm(deps: GenDeps, campaignId: string): Promise<string | null> {
  const ctx = await loadContext(deps, campaignId);
  if (ctx.settings.videosPerGroup === 0 || !ctx.platforms.some((p) => ctx.platformFormats[p]?.includes("video"))) return null;
  const films = ok(await deps.db.from("ads").select("status, error").eq("campaign_id", campaignId).eq("format", "video").neq("status", "archived").order("updated_at", { ascending: false })) ?? [];
  if (films.some((f) => ["ready", "approved"].includes(f.status))) return null;
  const why = films.some((f) => f.status === "runner_up") ? "Too few people in the audience test understood the one we made, so it waits in reserve." : films.length ? `The one we started was left out. ${films.find((f) => f.error)?.error ?? "It could not be finished."}` : "None of the ideas worked as a video.";
  return `${NO_FILM} ${why} Your other ads are ready, and you can try again for a video.`;
}

/** Called when the job itself broke for good. Ads that are done stay usable; the rest stop pretending to be in progress. */
export async function markGenerationFailed(deps: Pick<GenDeps, "db">, job: CampaignJob, message: string): Promise<void> {
  ok(await deps.db.from("ads").update({ status: "ready" }).eq("campaign_id", job.campaignId).eq("workspace_id", job.workspaceId).eq("status", "generating").not("copy", "is", null).not("traits", "is", null));
  ok(await deps.db.from("ads").update({ status: "failed", error: STOPPED }).eq("campaign_id", job.campaignId).eq("workspace_id", job.workspaceId).eq("status", "generating"));
  const ready = ok(await deps.db.from("ads").select("id").eq("campaign_id", job.campaignId).in("status", ["ready", "approved"]).limit(1)) ?? [];
  ok(await deps.db.from("campaigns").update({ status: ready.length ? "review" : "failed", error: message }).eq("id", job.campaignId).eq("workspace_id", job.workspaceId).eq("status", "generating"));
}
