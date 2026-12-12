import type { Metadata } from "next";
import Link from "next/link";
import { Button, EmptyState } from "@marketone/ui";
import { AdsScreen } from "@/components/ads/ads-screen.tsx";
import { adBrand, loadAudience, loadEvents } from "@/components/ads/load.ts";
import { routes } from "@/lib/routes.ts";
import { requireCampaign } from "@/server/access.ts";
import { loadGallery } from "@/server/generation/loaders.ts";

export const metadata: Metadata = { title: "Ads" };

export default async function CampaignAdsPage({ params }: { params: Promise<{ id: string }> }) {
  const { campaign, workspace, brand } = await requireCampaign((await params).id);
  if (["draft", "planning", "plan_ready"].includes(campaign.status)) {
    return <EmptyState title="No ads yet" action={<Button asChild variant="primary"><Link href={routes.plan(campaign.id)}>Open the plan</Link></Button>}>Approve the plan for this campaign, and the ads are made from it.</EmptyState>;
  }
  const [view, audience, look, events] = await Promise.all([loadGallery(campaign.id), loadAudience(campaign.id), adBrand(brand), loadEvents(workspace.id, "campaign", campaign.id)]);
  return <AdsScreen view={view} audience={audience} brand={look} events={events} />;
}
