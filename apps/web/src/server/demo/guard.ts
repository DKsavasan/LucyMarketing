import "server-only";
import { PLATFORMS } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { sourceFor } from "@/server/clock.ts";
import { modeFor } from "@/server/connectors.ts";
import { must, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";

export const LIVE_REASON = "This workspace uses real ad accounts, so the demo controls are off.";
/** One platform or account in live mode is enough: a reset would take real campaigns with it. */
export async function isLive(workspace: Row<"workspaces">): Promise<boolean> {
  if ((await sourceFor(workspace.id)) === "live" || PLATFORMS.some((p) => modeFor(workspace, p) === "live")) return true;
  const db = serviceDb();
  const [accounts, entities] = await Promise.all([
    db.from("ad_connections").select("id").eq("workspace_id", workspace.id).eq("mode", "live").limit(1).then(must), db.from("platform_entities").select("id").eq("workspace_id", workspace.id).eq("is_demo", false).limit(1).then(must),
  ]);
  return accounts.length > 0 || entities.length > 0;
}
export async function refuseLive(workspace: Row<"workspaces">): Promise<void> {
  if (await isLive(workspace)) throw new UserError(LIVE_REASON);
}
