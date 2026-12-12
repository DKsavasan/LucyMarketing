"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { Row } from "@marketone/core/db";
import { Button, ErrorState, toast } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { makeMissingAds } from "@/server/generation/actions.ts";
import type { GalleryView } from "@/server/generation/loaders.ts";
import { useCampaignLive } from "./live.ts";
import type { AdBrand, Audience } from "./load.ts";
import { Making } from "./making.tsx";
import { Review } from "./review.tsx";
import { OFFLINE } from "./words.ts";

/** The ads step of a campaign: being made, could not be made, or ready to look at. */
export function AdsScreen({ view, events, audience, brand }: { view: GalleryView; events: Row<"progress_events">[]; audience: Audience; brand: AdBrand }) {
  const router = useRouter(), making = view.campaign.status === "generating";
  const lines = useCampaignLive(view.campaign.id, events, making || view.counts.generating > 0);
  const [busy, start] = useTransition();
  const again = () => start(async () => {
    const result = await makeMissingAds({ campaignId: view.campaign.id }).catch(() => null);
    if (result?.ok) router.refresh(); else toast.bad(result ? result.error.message : OFFLINE);
  });
  if (making) return <Making view={view} events={lines} audience={audience} />;
  if (view.groups.some((g) => g.picked.length || g.runnerUps.length || g.inProgress.length || g.setAside.length)) return <Review view={view} brand={brand} audience={audience} />;
  return (
    <ErrorState title="The ads could not be made" action={view.canEdit && <Button variant="primary" loading={busy} onClick={again}>Make the ads again</Button>} secondary={<Button asChild><Link href={routes.plan(view.campaign.id)}>Back to the plan</Link></Button>}>
      {view.campaign.error ?? "Something went wrong on our side. Your plan is saved."}
    </ErrorState>
  );
}
