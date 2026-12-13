import "server-only";
import { disconnectAccount } from "@/server/brand/connections.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { forgetRecordings } from "@/server/demo/replay.ts";
import { UserError } from "@/server/errors.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { learningRpc } from "@/server/learning/tables.ts";
import { reportError } from "@/server/report.ts";

/** Deletes a workspace with everything in it: rows, files, saved sign-ins to ad accounts and the sample memory graph. There is no way back. */
export async function deleteWorkspace(workspaceId: string): Promise<{ files: number }> {
  const db = serviceDb();
  // Ads on a real account would go on spending with nobody watching them here
  const running = must(await db.from("platform_entities").select("id").eq("workspace_id", workspaceId).eq("is_demo", false).eq("level", "campaign").in("plain_status", ["live", "learning", "in_review", "submitted"]).limit(1));
  if (running.length) throw new UserError("You have campaigns running on a real ad account. End them first, so they do not keep spending.");
  for (const a of must(await db.from("ad_connections").select("*").eq("workspace_id", workspaceId))) await disconnectAccount(a);
  // While the row still exists, because the client belongs to the workspace
  await integrationsFor(workspaceId).then(({ memory }) => memory.resetDemo(workspaceId)).catch((e: unknown) => reportError(e, "delete workspace memory", { workspaceId }));
  // By far the largest table, so it goes in a step of its own
  ok(await db.from("metrics_raw").delete().eq("workspace_id", workspaceId));
  ok(await db.from("workspaces").delete().eq("id", workspaceId));
  // These hold the id inside a key, so the database cannot take them along. The sums in spending_days stay on purpose: a deleted workspace must not bring back a spent daily limit
  await forgetRecordings(workspaceId).catch((e: unknown) => reportError(e, "delete workspace recordings", { workspaceId }));
  const limits = await db.from("rate_limits").delete().like("key", `%${workspaceId}%`);
  if (limits.error) reportError(limits.error, "delete workspace limits", { workspaceId });
  return { files: await removeFiles(workspaceId).catch((e: unknown) => { reportError(e, "delete workspace files", { workspaceId }); return 0; }) };
}

/** The list comes in parts of at most a thousand. Read after the workspace is gone, so a file saved during the deletion goes too. */
async function removeFiles(workspaceId: string): Promise<number> {
  const db = serviceDb(), store = db.storage.from("media");
  let removed = 0;
  for (;;) {
    const files = await learningRpc(db, "workspace_files", { p_workspace: workspaceId });
    if (!files.length) return removed;
    let gone = 0;
    for (let n = 0; n < files.length; n += 500) {
      const { data, error } = await store.remove(files.slice(n, n + 500));
      if (error) throw new Error(`Files of a deleted workspace stayed behind: ${error.message}`);
      gone += data.length;
    }
    if (!gone) throw new Error(`${files.length} files of a deleted workspace could not be removed`);
    removed += gone;
  }
}
