import "server-only";
import type { WorkspaceAccess } from "@/server/contract.ts";
import { must, serviceDb } from "@/server/db.ts";
import { isLive } from "./guard.ts";
import { historyProgress, TOO_LITTLE } from "./history.ts";
import { demoSettings } from "./settings.ts";

/** `account`: results belong to an account, and there is none yet, so a sample one is connected along with them. `little`: there were no good facts to make ads from. */
export interface SampleOffer { state: "ready" | "account" | "adding" | "failed" | "little"; workspaceId: string }

/** Whether an empty Results page may offer made-up results to look at. Null when it may not: real accounts, no website yet, or a person who cannot add them. */
export async function sampleOffer({ workspace, brand, role }: Pick<WorkspaceAccess, "workspace" | "brand" | "role">): Promise<SampleOffer | null> {
  if ((role !== "admin" && role !== "owner") || (brand?.status !== "ready" && brand?.status !== "partial") || (await isLive(workspace))) return null;
  const [{ profile }, progress, accounts] = await Promise.all([
    demoSettings(workspace.id), historyProgress(workspace.id),
    serviceDb().from("ad_connections").select("id").eq("workspace_id", workspace.id).eq("mode", "demo").neq("status", "disconnected").limit(1).then(must),
  ]);
  if (profile.age === "new") return null;
  return { workspaceId: workspace.id, state: progress.label === TOO_LITTLE ? "little" : progress.state ?? (accounts.length ? "ready" : "account") };
}
