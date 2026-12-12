"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { Button, EmptyState, type LineupFrame, toast } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { startPublish } from "@/server/publish/actions.ts";
import type { PreflightResult, PublishView } from "@/server/publish/types.ts";
import { Check } from "./check.tsx";
import { Launch } from "./launch.tsx";
import { useLive } from "./use-live.ts";
import { isMoving, launchOf, OFFLINE } from "./words.ts";

const CAN_CHECK = new Set(["review", "failed"]);

/** Before, during and after a launch. Which one shows comes from what is saved, so opening the page again never plays it twice. */
export function PublishScreen({ initial, frames }: { initial: PublishView; frames: LineupFrame[] }) {
  const [started, setStarted] = useState<PreflightResult | null>(null);
  const [checking, setChecking] = useState(false);
  const { view, reload, offline } = useLive(initial, useCallback((v: PublishView) => isMoving(v) || started !== null, [started]));
  const launch = launchOf(view), canCheck = CAN_CHECK.has(view.campaign.status);
  // The launch was asked for and the saved state has not caught up yet
  const starting = started !== null && launch?.id !== started.runId;

  const publish = async (result: PreflightResult): Promise<void> => {
    setStarted(result);
    window.scrollTo({ top: 0 });
    const answer = await startPublish({ campaignId: view.campaign.id }).catch(() => null);
    if (!answer?.ok) { setStarted(null); toast.bad(answer ? answer.error.message : OFFLINE, { id: "publish" }); }
    await reload();
  };

  if (starting || (launch && !(checking && canCheck))) {
    return <Launch view={view} plan={starting ? started : (view.preflight ?? started)} starting={starting} offline={offline} reload={reload} onCheckAgain={canCheck ? () => setChecking(true) : null} />;
  }
  if (canCheck) return <Check view={view} frames={frames} onPublish={publish} />;
  if (view.campaign.status === "publishing") return <Launch view={view} plan={view.preflight} starting offline={offline} reload={reload} onCheckAgain={null} />;
  const making = view.campaign.status === "generating";
  return (
    <EmptyState
      title={making ? "The ads are still being made" : "Nothing to publish yet"}
      action={<Button asChild variant="primary"><Link href={routes.campaign(view.campaign.id)}>{making ? "See the ads" : "Go to the campaign"}</Link></Button>}
    >
      {making ? "As soon as they are ready you can check them and publish from here." : "Finish the plan and approve the ads you like. Then you can check everything here and publish it."}
    </EmptyState>
  );
}
