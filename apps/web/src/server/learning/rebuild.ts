import "server-only";
import { send } from "@/inngest/client.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";

/**
 * Fills a workspace's memory graph again from the saved facts, in their first order.
 * The sample half is emptied first. The half with real results is never emptied: facts it already has are skipped, so only missing ones are added.
 */
export async function rebuildMemory(workspaceId: string): Promise<{ queued: number; emptied: boolean }> {
  const db = serviceDb(), workspace = must(await db.from("workspaces").select("id, memory_branch").eq("id", workspaceId).maybeSingle()), demo = workspace.memory_branch !== "main";
  const { memory } = await integrationsFor(workspaceId);
  await memory.setMode(workspaceId, demo ? "demo" : "main");
  if (demo) await memory.resetDemo(workspaceId);
  ok(await db.from("memory_outbox").update({ status: "pending", attempts: 0, next_attempt_at: new Date().toISOString(), error: null, sent_at: null }).eq("workspace_id", workspaceId).eq("source", demo ? "simulated" : "real"));
  const { count, error } = await db.from("memory_outbox").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "pending");
  if (error) throw new Error(error.message);
  if (count) await send("memory/outbox.added", { workspaceId });
  return { queued: count ?? 0, emptied: demo };
}
