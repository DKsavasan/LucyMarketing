import { redirect } from "next/navigation";
import { campaignRedirect } from "@/server/plan/loaders.ts";

/** Sends people on to the step this campaign is at. */
export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(await campaignRedirect((await params).id));
}
