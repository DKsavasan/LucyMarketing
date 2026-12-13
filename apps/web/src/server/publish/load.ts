import "server-only";
import type { AdFormat, AdsMode, PlainStatus, Platform } from "@marketone/core";
import { isAdmin, requireCampaign } from "@/server/access.ts";
import { connectionsFor, modeFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { platformRows } from "./launch.ts";
import { mask } from "./mask.ts";
import { CAN_PUBLISH, resultOf, stateOf } from "./preflight.ts";
import { rejectionsOf } from "./rejection.ts";
import { costWithout } from "./running.ts";
import type { AdStatusView, PlatformView, PublishView, StepView } from "./types.ts";
import { plainWord, platformWord } from "./words.ts";

const STEP = "id, run_id, platform, seq, kind, label, status, attempt, platform_status, plain_status, error_plain, ad_id, group_id, started_at, finished_at" as const;

/** Everything the publish screen shows. Requests and answers are only included for people who may see them. */
export async function loadPublish(campaignId: string): Promise<PublishView> {
  const { campaign, workspace, user, role } = await requireCampaign(campaignId);
  return buildPublishView({ campaignId: campaign.id, workspaceId: workspace.id, role, admin: isAdmin(user.email) });
}

export async function buildPublishView(i: { campaignId: string; workspaceId: string; role: string; admin: boolean }): Promise<PublishView> {
  const db = serviceDb();
  const [campaign, workspace, demo, runs, platforms, chosen, entities, connections] = await Promise.all([
    db.from("campaigns").select("*").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).single().then(must), db.from("workspaces").select("*").eq("id", i.workspaceId).single().then(must),
    db.from("demo_settings").select("show_api_requests").eq("workspace_id", i.workspaceId).maybeSingle().then(ok),
    db.from("publish_runs").select("*").eq("campaign_id", i.campaignId).order("started_at", { ascending: false }).order("id").then(must), platformRows(),
    db.from("campaign_platforms").select("*").eq("campaign_id", i.campaignId).then(must),
    db.from("platform_entities").select("platform, ad_id, plain_status, platform_status, review_reason, ads (name, format)").eq("campaign_id", i.campaignId).eq("level", "ad").order("created_at").then(must), connectionsFor(i.workspaceId),
  ]);
  const showRequests = i.admin || demo?.show_api_requests === true;
  const open = runs.find((r) => r.status === "preflight" || r.status === "needs_answer") ?? null;
  const launches = runs.filter((r) => r !== open && r.status !== "preflight" && r.status !== "needs_answer" && stateOf(r)?.kind !== "added");
  const run = (CAN_PUBLISH.includes(campaign.status) ? open : null) ?? launches[0] ?? open;
  const steps = await readSteps(i.campaignId, runs.filter((r) => r.status !== "preflight" && r.status !== "needs_answer").map((r) => r.id).reverse(), showRequests);

  const left = chosen.filter((c) => c.status !== "excluded"), stuck = left.length > 1 ? left.filter((c) => c.status === "failed") : [];
  const without = new Map(await Promise.all(stuck.map(async (c) => { const { running: _, ...cost } = await costWithout(i.workspaceId, i.campaignId, c.platform as Platform); return [c.platform, cost] as const; })));

  const views = platforms.flatMap((p): PlatformView[] => {
    const own = chosen.find((c) => c.platform === p.key), platform = p.key as Platform;
    if (!own) return [];
    const mine = steps.filter((s) => s.platform === platform).map((s) => s.view), done = mine.filter((s) => s.status === "done" || s.status === "skipped").length;
    const ads = entities.filter((e) => e.platform === platform && e.ad_id && e.ads).map((e): AdStatusView => ({
      adId: e.ad_id!, name: e.ads!.name, format: e.ads!.format as AdFormat, platformWord: platformWord(e.platform_status, e.plain_status, p.statuses), plainStatus: e.plain_status as PlainStatus, reason: e.review_reason,
    }));
    const status = own.status as PlatformView["status"];
    return [{
      platform, name: p.name, mode: modeFor(workspace, platform) as AdsMode, accountName: connections.find((c) => c.platform === platform)?.accountName ?? null, status, plain: plainWord(status), error: own.error,
      canRetry: status === "failed" && mine.length > 0 && done < mine.length, steps: mine, ads, done, total: mine.length, without: without.get(p.key) ?? null,
    }];
  });
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, currency: campaign.currency, startsOn: campaign.starts_on, endsOn: campaign.ends_on, hasRun: campaign.launched_at !== null },
    run: run ? { id: run.id, status: run.status, startedAt: run.started_at, finishedAt: run.finished_at } : null,
    preflight: run ? resultOf(run) : null, platforms: views, rejections: runs.flatMap(rejectionsOf), showRequests, canEdit: i.role !== "viewer",
    sending: runs.some((r) => r.status === "publishing" || rejectionsOf(r).some((x) => x.status === "replacing")),
  };
}

async function readSteps(campaignId: string, runIds: string[], withRequests: boolean): Promise<{ platform: string; view: StepView }[]> {
  if (!runIds.length) return [];
  const db = serviceDb();
  // The bodies are only read from the database when this person may see them
  const read = withRequests
    ? must(await db.from("publish_steps").select(`${STEP}, method, url, request, response`).eq("campaign_id", campaignId).in("run_id", runIds).order("seq").limit(2000))
    : must(await db.from("publish_steps").select(STEP).eq("campaign_id", campaignId).in("run_id", runIds).order("seq").limit(2000)).map((s) => ({ ...s, method: null, url: null, request: null, response: null }));
  const at = new Map(runIds.map((id, n) => [id, n]));
  return read.sort((a, b) => at.get(a.run_id)! - at.get(b.run_id)! || a.seq - b.seq).map((s) => ({
    platform: s.platform,
    view: {
      id: s.id, seq: s.seq, kind: s.kind, label: s.label, status: s.status as StepView["status"], attempt: s.attempt, platformStatus: s.platform_status, plainStatus: s.plain_status as PlainStatus | null, error: s.error_plain,
      adId: s.ad_id, groupId: s.group_id, startedAt: s.started_at, finishedAt: s.finished_at, request: s.url ? { method: s.method ?? "POST", url: s.url, body: mask(s.request) } : null, response: mask(s.response),
    },
  }));
}
