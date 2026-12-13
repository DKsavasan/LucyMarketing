import "server-only";
import type { Platform } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import { reportError } from "@/server/report.ts";
import { abandonRun, dropFix, refOf } from "./run.ts";
import { rejectionsOf } from "./rejection.ts";

/** No part of a launch is quiet for this long while its job is alive, waits between retries included. */
const QUIET_MS = 30 * 60_000;
const STOPPED = "This stopped half way. Nothing more is being sent. Try again.";

/**
 * A job can go away with the server it ran on, and then nobody is left to say how the launch ended. What has been quiet for too long is marked as
 * stopped, so the person can try again instead of looking at "Publishing" for ever.
 */
export async function freeStuck(o: { workspaceId?: string; quietMs?: number } = {}): Promise<number> {
  const db = serviceDb(), since = new Date(Date.now() - (o.quietMs ?? QUIET_MS)).toISOString();
  let freed = 0;
  const safely = async (what: string, act: () => Promise<unknown>) => { try { await act(); freed++; } catch (e) { reportError(e, `publish stuck ${what}`); } };

  let going = db.from("publish_runs").select("*").eq("status", "publishing").lt("started_at", since);
  if (o.workspaceId) going = going.eq("workspace_id", o.workspaceId);
  for (const run of must(await going)) {
    const recent = must(await db.from("publish_steps").select("id").eq("run_id", run.id).or(`started_at.gt.${since},finished_at.gt.${since}`).limit(1));
    if (!recent.length) await safely("run", () => abandonRun(refOf(run), STOPPED));
  }

  // One platform that was tried again, after the launch itself was over
  let rows = db.from("campaign_platforms").select("campaign_id, platform, campaigns!inner (is_history)").eq("status", "publishing").lt("updated_at", since).eq("campaigns.is_history", false);
  if (o.workspaceId) rows = rows.eq("workspace_id", o.workspaceId);
  for (const row of must(await rows)) {
    const run = ok(await db.from("publish_runs").select("*").eq("campaign_id", row.campaign_id).contains("platforms", [row.platform]).not("status", "in", "(preflight,needs_answer)").order("started_at", { ascending: false }).limit(1).maybeSingle());
    const recent = run ? must(await db.from("publish_steps").select("id").eq("run_id", run.id).eq("platform", row.platform).or(`started_at.gt.${since},finished_at.gt.${since}`).limit(1)) : [];
    if (run && run.status !== "publishing" && !recent.length) await safely("platform", () => abandonRun(refOf(run), STOPPED));
  }

  let swaps = db.from("publish_runs").select("*").contains("rejection", JSON.stringify([{ status: "replacing" }]));
  if (o.workspaceId) swaps = swaps.eq("workspace_id", o.workspaceId);
  for (const run of must(await swaps)) for (const r of rejectionsOf(run)) {
    const at = r.since ?? run.finished_at ?? run.started_at;
    if (r.status === "replacing" && Date.parse(at) < Date.parse(since)) await safely("swap", () => dropFix(refOf(run), { platform: r.platform as Platform, rejectedAdId: r.adId }, "The swap stopped half way. Try again."));
  }

  // Claimed for a launch that was never handed over
  let claimed = db.from("campaigns").select("id, publish_runs (status)").eq("status", "publishing").eq("is_history", false).lt("updated_at", since);
  if (o.workspaceId) claimed = claimed.eq("workspace_id", o.workspaceId);
  for (const c of must(await claimed)) if (c.publish_runs.every((r) => r.status === "preflight" || r.status === "needs_answer")) await safely("claim", async () => ok(await db.from("campaigns").update({ status: "review" }).eq("id", c.id).eq("status", "publishing").lt("updated_at", since)));
  return freed;
}
