import type { Metadata } from "next";
import type { Platform } from "@marketone/core";
import type { Accounts } from "@/components/publish/connect.tsx";
import { NO_PICTURES, type LaunchPictures, picturesOf } from "@/components/publish/pictures.ts";
import { PublishScreen } from "@/components/publish/publish-screen.tsx";
import { requireCampaign } from "@/server/access.ts";
import { loadConnections, loadSetupGuides } from "@/server/brand/loaders.ts";
import { workspaceNow } from "@/server/clock.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { loadGallery } from "@/server/generation/loaders.ts";
import { loadPublish } from "@/server/publish/load.ts";
import { CAN_PUBLISH } from "@/server/publish/preflight.ts";
import { reportError } from "@/server/report.ts";

export const metadata: Metadata = { title: "Publish" };

/** The ads as each platform shows them. Publishing works without them, so a picture that cannot be read never stops it. */
async function pictures(campaignId: string): Promise<LaunchPictures> {
  const gallery = await loadGallery(campaignId);
  const rows = ok(await serviceDb().from("campaign_platforms").select("platform, formats").eq("campaign_id", campaignId)) ?? [];
  return picturesOf(gallery, Object.fromEntries(rows.map((r) => [r.platform as Platform, r.formats])));
}

/** What a missing ad account needs to be connected right here. Once a launch is on its way nobody needs it. */
async function accountsFor(campaignId: string): Promise<Accounts | null> {
  const { campaign, workspace } = await requireCampaign(campaignId);
  if (!CAN_PUBLISH.includes(campaign.status)) return null;
  const [{ cards, canManage }, guides, brand] = await Promise.all([loadConnections(), loadSetupGuides(), serviceDb().from("brands").select("name").eq("id", campaign.brand_id).maybeSingle().then(ok)]);
  return { cards, canManage, brandName: brand?.name || workspace.name, permissions: Object.fromEntries(guides.map((g) => [g.platform, g.permissions])) };
}

export default async function PublishPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [view, { workspace }, shown, accounts] = await Promise.all([
    loadPublish(id), requireCampaign(id), pictures(id).catch((e: unknown) => { reportError(e, "publish pictures"); return NO_PICTURES; }), accountsFor(id).catch((e: unknown) => { reportError(e, "publish accounts"); return null; }),
  ]);
  const today = (await workspaceNow(workspace.id)).toISOString().slice(0, 10);
  return <PublishScreen key={id} initial={view} pictures={shown} accounts={accounts} serverNow={Date.now()} today={today} />;
}
