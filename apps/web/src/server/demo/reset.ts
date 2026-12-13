import "server-only";
import { clearSimulationCache } from "@marketone/simulator";
import { send } from "@/inngest/client.ts";
import { sourceFor } from "@/server/clock.ts";
import { must, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { rebuildMemory } from "@/server/learning/rebuild.ts";
import { reportError } from "@/server/report.ts";
import { leftoversOf, plansWithout, summariesWithout, type Reworked } from "./after-examples.ts";
import { demoSettings } from "./settings.ts";
import { demoRpc } from "./tables.ts";
import { forgetWorld } from "./world.ts";

export interface ResetOptions { keepScan: boolean; keepConnections: boolean }
/** Empties the workspace in one transaction. Files and memory are cleared right after by the "demo/reset.requested" job. */
export async function resetWorkspace(workspaceId: string, o: ResetOptions): Promise<{ campaigns: number; lessons: number }> {
  await demoSettings(workspaceId);
  const gone = await demoRpc(serviceDb(), "demo_reset", { p_workspace: workspaceId, p_keep_scan: o.keepScan, p_keep_connections: o.keepConnections });
  forgetWorld(workspaceId);
  clearSimulationCache();
  return gone;
}

/**
 * Takes the sample campaigns away with their results and what was learned from them, and nothing else. What somebody's own plans and summaries took from
 * them is worked out again right after. The "demo/reset.requested" job clears their files and memory.
 */
export async function removeExamples(workspaceId: string): Promise<{ campaigns: number; lessons: number } & Reworked> {
  const left = await leftoversOf(workspaceId), gone = await demoRpc(serviceDb(), "remove_examples", { p_workspace: workspaceId });
  forgetWorld(workspaceId);
  clearSimulationCache();
  if (gone.campaigns === 0) return { ...gone, plans: 0, targets: 0 };
  // The examples are gone by now, so something that goes wrong here must not read as if they were not. The job tries the plans once more
  const quiet = (what: string) => (e: unknown) => { reportError(e, what, { workspaceId }); return null; };
  const [reworked] = await Promise.all([plansWithout(workspaceId, left.lessons).catch(quiet("plans without the examples")), summariesWithout(workspaceId, left).catch(quiet("summaries without the examples"))]);
  return { ...gone, plans: reworked?.plans ?? 0, targets: reworked?.targets ?? 0 };
}

/** Leaves in the simulated half of the memory only what the database still knows: nothing after a full reset, and somebody's own campaigns after the examples went. */
export async function refreshMemory(workspaceId: string): Promise<void> {
  if ((await sourceFor(workspaceId)) === "demo") await rebuildMemory(workspaceId); else await clearMemory(workspaceId);
}

/** Clears the simulated half of the memory graph. Real results are on the other branch and stay. */
export async function clearMemory(workspaceId: string): Promise<void> {
  const { memory } = await integrationsFor(workspaceId);
  await memory.resetDemo(workspaceId);
}

const BUCKET = "media", PAGE = 1000;
/** Deletes the files of ads that no longer exist. Files of the brand itself are never touched. */
export async function clearFiles(workspaceId: string): Promise<number> {
  const db = serviceDb(), store = db.storage.from(BUCKET);
  const list = async (path: string) => {
    const out: { name: string; id: string | null }[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await store.list(path, { limit: PAGE, offset });
      if (error) throw new Error(`Media: could not list files: ${error.message}`);
      out.push(...data);
      if (data.length < PAGE) return out;
    }
  };
  const brands = must(await db.from("brands").select("id").eq("workspace_id", workspaceId));
  let removed = 0;
  for (const brand of brands) {
    const root = `${workspaceId}/${brand.id}/ads`, folders = (await list(root)).filter((f) => f.id === null).map((f) => f.name);
    for (let i = 0; i < folders.length; i += 100) {
      const part = folders.slice(i, i + 100), kept = new Set(must(await db.from("ads").select("id").eq("workspace_id", workspaceId).in("id", part.filter((x) => /^[0-9a-f-]{36}$/.test(x)))).map((a) => a.id));
      const files = (await Promise.all(part.filter((f) => !kept.has(f)).map(async (f) => (await list(`${root}/${f}`)).map((x) => `${root}/${f}/${x.name}`)))).flat();
      for (let n = 0; n < files.length; n += 500) { const { error } = await store.remove(files.slice(n, n + 500)); if (error) throw new Error(`Media: could not delete files: ${error.message}`); }
      removed += files.length;
    }
  }
  return removed;
}

/** An account whose past was asked for before gets it back after a reset. */
export async function askForHistory(workspaceId: string, runId: string): Promise<boolean> {
  const db = serviceDb(), settings = await demoSettings(workspaceId);
  if (settings.profile.age === "new" || !settings.profile.past || settings.historySeeded) return false;
  const [brand, accounts] = await Promise.all([
    db.from("brands").select("id, status").eq("workspace_id", workspaceId).in("status", ["ready", "partial"]).order("created_at", { ascending: false }).limit(1).then(must), db.from("ad_connections").select("id").eq("workspace_id", workspaceId).eq("mode", "demo").neq("status", "disconnected").limit(1).then(must),
  ]);
  if (!brand[0] || accounts.length === 0) return false;
  await send("demo/history.requested", { workspaceId, brandId: brand[0].id }, { id: `history-${runId}` });
  return true;
}
