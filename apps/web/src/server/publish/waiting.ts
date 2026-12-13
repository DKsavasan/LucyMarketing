import "server-only";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { CAN_PUBLISH } from "./preflight.ts";

/** The campaign somebody was publishing when an account turned out to be missing, so they can go back to it. Null for anybody else's. */
export async function waitingLaunch(campaignId: string): Promise<{ name: string; href: string } | null> {
  const { workspace } = await requireWorkspace();
  if (!/^[0-9a-f-]{36}$/i.test(campaignId)) return null;
  const campaign = ok(await serviceDb().from("campaigns").select("id, name").eq("id", campaignId).eq("workspace_id", workspace.id).in("status", CAN_PUBLISH).maybeSingle());
  return campaign && { name: campaign.name, href: routes.publish(campaign.id) };
}
