import "server-only";
import { AdCopy, type Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { audit } from "@/server/audit.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { reportError } from "@/server/report.ts";
import { decide, type Makers } from "./decide.ts";
import { loadLaunch } from "./launch.ts";
import { makersFor } from "./makers.ts";
import { adIdsOf } from "./preflight.ts";
import { allDown, replaceRejected, settleReplaced } from "./rejection.ts";
import type { PreflightState } from "./types.ts";

/**
 * Adds one finished ad to a campaign that is already running, inside the audience it belongs to. Budgets stay as they are. A platform that turned
 * down every ad takes it too, because a changed ad is how such a campaign gets going.
 * Platforms it cannot run on are skipped, with the reason in `skipped`. Calling it twice for the same ad starts one launch.
 */
export async function publishAddedAd(i: { workspaceId: string; campaignId: string; adId: string; actor: "user" | "autopilot" | "system"; actorId?: string | null; makers?: Makers }): Promise<{ runId: string; platforms: Platform[]; skipped: { platform: Platform; why: string }[] }> {
  const db = serviceDb();
  const [campaign, ad, placed, refused] = await Promise.all([
    db.from("campaigns").select("status, name").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle().then(ok),
    db.from("ads").select("id, name, status, copy, group_id, approved_at, based_on_ad_id").eq("id", i.adId).eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle().then(ok),
    db.from("campaign_platforms").select("platform, status").eq("campaign_id", i.campaignId).in("status", ["live", "in_review", "paused", "failed"]).then(must),
    db.from("platform_entities").select("platform").eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).eq("level", "ad").eq("plain_status", "rejected").then(must),
  ]);
  if (!campaign || !ad) throw new UserError("That ad could not be found. It may have been removed.");
  const down = placed.filter((p) => p.status === "failed" && refused.some((r) => r.platform === p.platform)).map((p) => p.platform);
  if (campaign.status !== "live" && campaign.status !== "publishing" && !(campaign.status === "failed" && down.length)) throw new UserError("Ads can only be added while the campaign is live.");
  if (!["ready", "approved", "runner_up"].includes(ad.status) || !AdCopy.safeParse(ad.copy).success) throw new UserError("That ad is not finished yet.");
  const earlier = ok(await db.from("publish_runs").select("id, platforms").eq("campaign_id", i.campaignId).contains("ad_ids", [i.adId]).not("status", "in", "(preflight,needs_answer,failed)").order("started_at", { ascending: false }).limit(1).maybeSingle());
  if (earlier) return { runId: earlier.id, platforms: earlier.platforms as Platform[], skipped: [] };

  const all = await loadLaunch(i.workspaceId, i.campaignId, { adIds: [i.adId] }), running = new Set(placed.filter((p) => p.status !== "failed" || down.includes(p.platform)).map((p) => p.platform));
  const data = { ...all, setups: all.setups.filter((s) => running.has(s.platform)) };
  const makers = i.makers ?? (await makersFor(i.workspaceId, data));
  const first = await decide(data, { answers: {}, made: [], kind: "added" }, makers);
  const skipped = first.state.questions.map((q) => ({ platform: q.platform, why: q.text }));
  // Nobody is there to answer, so a platform with an open question is left out of this launch
  const left = skipped.length ? { ...data, setups: data.setups.filter((s) => !skipped.some((k) => k.platform === s.platform)) } : data;
  const fitted = skipped.length ? await decide(left, { answers: {}, made: first.state.made, kind: "added" }, makers) : first;
  const platforms = fitted.state.platforms.map((p) => p.platform);
  if (!platforms.length) throw new UserError(skipped[0]?.why ?? "This ad cannot run on any of the campaign's platforms.");

  const state: PreflightState = fitted.state;
  const run = must(await db.from("publish_runs").insert({ workspace_id: i.workspaceId, campaign_id: i.campaignId, status: "publishing", platforms, ad_ids: adIdsOf(fitted), preflight: JSON.parse(JSON.stringify(state)) as Json, requested_by: i.actorId ?? null }).select("id").single());
  // Two calls at the same moment: the older run keeps the ad
  const same = must(await db.from("publish_runs").select("id, platforms").eq("campaign_id", i.campaignId).contains("ad_ids", [i.adId]).not("status", "in", "(preflight,needs_answer,failed)").order("started_at").order("id"));
  if (same[0] && same[0].id !== run.id) { ok(await db.from("publish_runs").delete().eq("id", run.id)); return { runId: same[0].id, platforms: same[0].platforms as Platform[], skipped }; }
  ok(await db.from("ads").update({ status: "approved", approved_at: ad.approved_at ?? new Date().toISOString(), approved_by: i.actorId ?? null }).eq("id", ad.id));
  const again = platforms.filter((p) => down.includes(p));
  await replaceRejected(i.campaignId, ad, platforms);
  if (again.length) ok(await db.from("campaign_platforms").update({ status: "publishing", error: null, updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).in("platform", again).eq("status", "failed"));
  const woken = must(await db.from("campaigns").update({ status: "publishing", error: null }).eq("id", i.campaignId).eq("status", "failed").select("id")).length > 0;
  try { await send("campaign/publish.requested", { workspaceId: i.workspaceId, campaignId: i.campaignId, runId: run.id }, { id: `publish-${run.id}` }); }
  catch (e) {
    const message = "Sending it could not be started. Try again in a moment.", names = all.setups.filter((s) => down.includes(s.platform)).map((s) => s.name);
    ok(await db.from("publish_runs").update({ status: "failed" }).eq("id", run.id));
    for (const p of platforms) await settleReplaced(i.campaignId, [ad.id], p, message);
    if (again.length) ok(await db.from("campaign_platforms").update({ status: "failed", error: message, updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).in("platform", again).eq("status", "publishing"));
    if (woken) ok(await db.from("campaigns").update({ status: "failed", error: allDown(names) }).eq("id", i.campaignId).eq("status", "publishing"));
    reportError(e, "publish added ad", { runId: run.id });
    throw new UserError(message);
  }
  await audit({ workspaceId: i.workspaceId, actor: i.actor, actorId: i.actorId, action: "publish.ad_added", targetType: "ad", targetId: ad.id, detail: { runId: run.id, platforms, skipped } });
  return { runId: run.id, platforms, skipped };
}
