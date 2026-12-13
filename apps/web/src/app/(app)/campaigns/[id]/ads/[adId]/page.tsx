import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdScreen } from "@/components/ads/ad-detail.tsx";
import { adBrand, loadAudience, loadEvents, loadPlain } from "@/components/ads/load.ts";
import { routes } from "@/lib/routes.ts";
import { requireAd } from "@/server/access.ts";
import { loadAd } from "@/server/generation/loaders.ts";

export const metadata: Metadata = { title: "Ad" };

export default async function AdPage({ params }: { params: Promise<{ id: string; adId: string }> }) {
  const { id, adId } = await params, { ad, workspace, brand } = await requireAd(adId);
  if (ad.campaign_id !== id) redirect(routes.ad(ad.campaign_id, ad.id));
  const [detail, look, events, { reactions }, plain] = await Promise.all([loadAd(ad.id), adBrand(brand), loadEvents(workspace.id, "ad", ad.id), loadAudience(ad.campaign_id), loadPlain(ad.campaign_id)]);
  return <AdScreen key={ad.id} detail={detail} brand={look} events={events} reaction={reactions[ad.id] ?? null} plain={plain} />;
}
