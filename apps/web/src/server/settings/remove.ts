import "server-only";
import { disconnectAccount } from "@/server/brand/connections.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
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
  const [files, accounts] = await Promise.all([learningRpc(db, "workspace_files", { p_workspace: workspaceId }), db.from("ad_connections").select("*").eq("workspace_id", workspaceId).then(must)]);
  for (const a of accounts) await disconnectAccount(a);
  // While the row still exists, because the client belongs to the workspace
  await integrationsFor(workspaceId).then(({ memory }) => memory.resetDemo(workspaceId)).catch((e: unknown) => reportError(e, "delete workspace memory", { workspaceId }));
  ok(await db.from("workspaces").delete().eq("id", workspaceId));
  const store = db.storage.from("media");
  for (let n = 0; n < files.length; n += 500) {
    const { error } = await store.remove(files.slice(n, n + 500));
    if (error) reportError(new Error(`Files of a deleted workspace stayed behind: ${error.message}`), "delete workspace files", { workspaceId });
  }
  return { files: files.length };
}
