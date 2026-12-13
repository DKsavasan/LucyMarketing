"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import type { Platform } from "@marketone/core";
import { Button, EmptyState, toast } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { startPublish } from "@/server/publish/actions.ts";
import type { PreflightResult, PublishView } from "@/server/publish/types.ts";
import { Check } from "./check.tsx";
import type { Accounts } from "./connect.tsx";
import { PlatformDetails } from "./details.tsx";
import { Launch } from "./launch.tsx";
import { isComplete, lanesOf, tookSeconds } from "./lanes.ts";
import { Live } from "./live.tsx";
import { morph, MOTION_CSS } from "./motion.ts";
import type { LaunchPictures } from "./pictures.ts";
import { useLive } from "./use-live.ts";
import { isMoving, launchOf, OFFLINE } from "./words.ts";

const CAN_CHECK = new Set(["review", "failed"]);

/** Before, during and after a launch. Which one shows comes from what is saved, so opening the page again never plays it twice. */
export function PublishScreen({ initial, pictures, accounts, serverNow, today }: { initial: PublishView; pictures: LaunchPictures; accounts: Accounts | null; serverNow: number; today: string }) {
  const [started, setStarted] = useState<PreflightResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [details, setDetails] = useState<{ platform: Platform; tab: "ads" | "requests" } | null>(null);
  const { view, reload, offline } = useLive(initial, useCallback((v: PublishView) => isMoving(v) || started !== null, [started]));
  const launch = launchOf(view), canCheck = CAN_CHECK.has(view.campaign.status);
  // The launch was asked for and the saved state has not caught up yet
  const starting = (started !== null && launch?.id !== started.runId) || (!launch && view.campaign.status === "publishing");
  const plan = starting ? (started ?? view.preflight) : (view.preflight ?? started);
  const lanes = starting || launch ? lanesOf(view, plan, starting, pictures) : [];
  // The way out of the lanes is only played for someone who was watching
  const [finished, setFinished] = useState<{ play: boolean; seconds: number } | null>(() => (isComplete(lanes) ? { play: false, seconds: tookSeconds(initial) } : null));

  const publish = async (result: PreflightResult): Promise<void> => {
    morph(() => { setFinished(null); setStarted(result); });
    window.scrollTo({ top: 0 });
    const answer = await startPublish({ campaignId: view.campaign.id }).catch(() => null);
    if (!answer?.ok) { setStarted(null); toast.bad(answer ? answer.error.message : OFFLINE, { id: "publish" }); }
    await reload();
  };
  const look = (platform: Platform) => setDetails({ platform, tab: view.showRequests ? "requests" : "ads" });
  const sheet = <PlatformDetails platform={(details && view.platforms.find((p) => p.platform === details.platform)) ?? null} tab={details?.tab ?? "ads"} showRequests={view.showRequests} onTab={(tab) => setDetails((d) => d && { ...d, tab })} onClose={() => setDetails(null)} />;

  if (starting || (launch && !(checking && canCheck))) {
    return (
      <>
        <style>{MOTION_CSS}</style>
        {finished && !starting && isComplete(lanes)
          ? <Live view={view} lanes={lanes} pictures={pictures} seconds={finished.seconds} today={today} play={finished.play} onLook={look} />
          : <Launch view={view} plan={plan} pictures={pictures} starting={starting} offline={offline} serverNow={serverNow} reload={reload} onLook={look} onCheckAgain={canCheck ? () => setChecking(true) : null} onDone={(seconds) => setFinished({ play: true, seconds })} />}
        {sheet}
      </>
    );
  }
  if (canCheck) return <><style>{MOTION_CSS}</style><Check view={view} pictures={pictures} accounts={accounts} onPublish={publish} /></>;
  const making = view.campaign.status === "generating";
  return (
    <EmptyState
      title={making ? "Your ads are still being made" : "Nothing to publish yet"}
      action={<Button asChild variant="primary"><Link href={routes.campaign(view.campaign.id)}>{making ? "See the ads" : "Go to the campaign"}</Link></Button>}
    >
      {making ? "As soon as they are ready you can publish them from here." : "Finish the plan and approve the ads you like. Then you can publish them from here."}
    </EmptyState>
  );
}
