import type { Metadata } from "next";
import { after } from "next/server";
import { PlanBoard } from "@/components/plan/plan-board.tsx";
import { PlanFailed, Planning } from "@/components/plan/planning.tsx";
import { routes } from "@/lib/routes.ts";
import { requireCampaign } from "@/server/access.ts";
import { askForPhotos } from "@/server/brand/photo-state.ts";
import { must, serviceDb } from "@/server/db.ts";
import { campaignRedirect, planScreen } from "@/server/plan/loaders.ts";

export const metadata: Metadata = { title: "Campaign plan" };

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { campaign: row, workspace } = await requireCampaign(id);
  const screen = await planScreen(row.id);
  if (!screen.plan) {
    if (screen.campaign.status !== "planning" && screen.campaign.status !== "draft") return <PlanFailed campaign={screen.campaign} />;
    const steps = must(await serviceDb().from("progress_events").select("*").eq("workspace_id", workspace.id).eq("subject_type", "campaign").eq("subject_id", row.id).order("created_at").limit(50));
    return <Planning campaign={screen.campaign} row={row} steps={steps} />;
  }
  // A copied plan, or one from before photos were looked up, has not asked for them yet
  if (screen.photos?.state === "reading") { const { productId } = screen.photos; after(() => askForPhotos({ workspaceId: workspace.id, brandId: row.brand_id, campaignId: row.id, productId })); }
  const next = await campaignRedirect(row.id);
  return <PlanBoard screen={{ ...screen, plan: screen.plan }} next={next === routes.plan(row.id) ? null : next} />;
}
