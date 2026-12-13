"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import type { Platform } from "@marketone/core";
import { Breadcrumb, Button, DemoBadge, Dialog, EmptyState, PLATFORM_NAMES, toast, ToneShape } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { acceptFix, finishCampaign, leavePlatformOut, retryPlatform } from "@/server/publish/actions.ts";
import type { PreflightResult, PublishView } from "@/server/publish/types.ts";
import { type Busy, LaneRow, REVIEW } from "./lane.tsx";
import { isComplete, isSettled, lanesOf, type LaneModel, stagesOf, tookSeconds } from "./lanes.ts";
import { useSeconds, usePaced } from "./motion.ts";
import type { LaunchPictures } from "./pictures.ts";
import { leaveLine, leftLine, namesOf, OFFLINE, plural } from "./words.ts";

/** After the last ad lands everything stands still, the lanes fade, then the live side covers the page. */
const STILL = 800, FADE = 240, FLOOD = 500;
/** A number nobody waits for any more is left out. */
const CLOCK_UNTIL = 600;

interface Props {
  view: PublishView; plan: PreflightResult | null; pictures: LaunchPictures; starting: boolean; offline: boolean; serverNow: number; reload: () => Promise<void>;
  onCheckAgain: (() => void) | null; onLook: (platform: Platform) => void; onDone: (seconds: number) => void;
}

/** Every platform at once, one lane each. Everything shown is what is saved, so the page can be left and opened again at any moment. */
export function Launch({ view, plan, pictures, starting, offline, serverNow, reload, onCheckAgain, onLook, onDone }: Props) {
  const { campaign, canEdit, showRequests } = view;
  const [busy, setBusy] = useState<{ platform: Platform; what: Busy } | null>(null), [stopping, setStopping] = useState<"ask" | "busy" | null>(null), [dropping, setDropping] = useState<Platform | null>(null);
  const lanes = lanesOf(view, plan, starting, pictures), shown = usePaced(stagesOf(lanes));
  const landed = (l: LaneModel) => l.ads.filter((a) => a.on && shown[l.platform]?.[a.adId] === 2).length;
  const arrived = lanes.filter((l) => l.isLive && landed(l) === l.ads.filter((a) => a.on).length);

  const ended = campaign.status === "ended", paused = campaign.status === "paused", settled = !starting && isSettled(lanes);
  // With one platform the ads are counted, otherwise the platforms
  const single = lanes.length === 1 ? lanes[0]! : null;
  const now = single ? landed(single) : arrived.length, of = single ? single.ads.length : lanes.length;
  const most = useRef(0);
  most.current = settled ? now : Math.max(most.current, now);

  // A page opened after everything stood still has no launch to time, only repairs
  const [begun] = useState(() => (settled ? null : starting ? 0 : tookSeconds(view, serverNow)));
  const seconds = useSeconds(begun ?? 0, !starting && !settled);
  const complete = !starting && isComplete(lanes) && arrived.length === lanes.length;
  const leaving = useLeaving(complete && busy === null, () => onDone(begun === null ? 0 : seconds));

  const act = async (platform: Platform, what: Busy, run: () => Promise<{ ok: boolean; error?: { message: string } } | null>) => {
    setBusy({ platform, what });
    const answer = await run().catch(() => null);
    if (!answer?.ok) toast.bad(answer?.error?.message ?? OFFLINE, { id: `${what}-${platform}` });
    await reload();
    setBusy(null);
  };
  const retry = (platform: Platform) => act(platform, "retry", () => retryPlatform({ campaignId: campaign.id, platform }));
  const fix = (l: LaneModel) => act(l.platform, "fix", () => acceptFix({ campaignId: campaign.id, runId: view.run!.id, platform: l.platform, adId: l.rejection!.adId }));
  const leave = (platform: Platform) => act(platform, "leave", async () => {
    const answer = await leavePlatformOut({ campaignId: campaign.id, platform });
    if (answer.ok) toast.good(leftLine(platform, answer.data.cost, campaign.currency), { id: `leave-${platform}` });
    setDropping(null);
    return answer;
  });
  const stop = async () => {
    setStopping("busy");
    const answer = await finishCampaign({ campaignId: campaign.id }).catch(() => null);
    if (!answer?.ok) toast.bad(answer?.error.message ?? OFFLINE, { id: "stop" });
    await reload();
    setStopping(null);
  };

  if (!lanes.length) {
    return <EmptyState title="No platform is part of this launch" action={<Button asChild variant="primary"><Link href={routes.plan(campaign.id)}>Change the plan</Link></Button>}>Every platform was left out. Add one back in the plan, then publish again.</EmptyState>;
  }

  const failed = lanes.filter((l) => l.state === "failed"), live = lanes.filter((l) => l.view.status === "live"), down = lanes.filter((l) => l.state === "down"), dropped = lanes.find((l) => l.platform === dropping) ?? null;
  const nothing = settled && !live.length && !ended && !paused;
  // Nothing runs and no job is busy, so it can be called off. A platform that takes days over its review is no reason to wait for it
  const canStop = canEdit && !starting && !live.length && !view.sending && !!view.run?.finishedAt && ["publishing", "failed"].includes(campaign.status);
  const title = ended ? (campaign.hasRun ? "This campaign has ended" : "This campaign was stopped") : paused ? "This campaign is paused" : nothing && !down.length ? "Nothing was published"
    : nothing ? (down.length === lanes.length ? `${namesOf(down.map((l) => l.platform))} turned down your ${lanes.every((l) => l.ads.length === 1) ? "ad" : "ads"}` : "Nothing is running yet") : `${most.current} of ${single ? plural(of, "ad") : of} live`;
  const note = ended ? (campaign.hasRun ? "" : "None of its ads ran, so nothing was spent.") : paused ? "Nothing is spending. You can start it again in Results."
    : down.length ? `${plural(down.reduce((n, l) => n + 1 + l.more, 0), "ad")} ${down.length === 1 && !down[0]!.more ? "needs" : "need"} a fix.${live.length ? " The rest is running." : nothing ? " Nothing is spending until then." : ""}`
      : nothing ? "Nothing is spending. Try a platform again, or change the ads first."
        : failed.length && settled ? `${namesOf(failed.map((l) => l.platform))} ${failed.length === 1 ? "needs" : "need"} another try. The rest is running.`
          : settled && live.some((l) => l.rejection) ? "The other ads are running. Change this one whenever you like."
          : view.run?.finishedAt && !settled && !starting && seconds > 120 ? "Some ads are still in review. That can take a day, and Lucy tells you when they are live."
            : "You can leave this page and it carries on.";
  const clock = !ended && !paused && !starting && begun !== null && seconds < CLOCK_UNTIL;
  const fade: CSSProperties = { opacity: leaving ? 0 : 1, transition: `opacity ${FADE - 30}ms linear` };

  return (
    <div className="relative -mx-4 -mb-6 -mt-5 flex flex-1 flex-col overflow-hidden [--H:68px] [--col:118px] md:-mx-8 md:-mb-10 md:-mt-7 md:min-h-dvh md:[--H:clamp(74px,11.6dvh,134px)] md:[--col:calc(var(--H)*1.26+64px)] xl:-mx-10">
      <div aria-hidden className="absolute inset-y-0 right-0 w-[var(--col)] bg-accent" style={{ viewTransitionName: "live-side" } as CSSProperties} />
      {leaving && <div aria-hidden className="absolute inset-0 bg-accent" style={{ transform: leaving === "flood" ? "none" : "translateX(calc(100% - var(--col)))", transition: `transform ${FLOOD}ms cubic-bezier(.5,0,.15,1)` }} />}
      <header style={fade} className="relative flex items-start justify-between pl-4 pr-[calc(var(--col)+16px)] pt-5 md:pl-8 md:pt-7 xl:pl-10">
        <div className="min-w-0">
          <Crumbs campaign={campaign} />
          <h1 aria-live="polite" className={title.length > 18 ? "type-verdict mt-3" : "type-display mt-3 tabular"}>{title}</h1>
          {lanes.every((l) => l.view.mode === "demo") && <p className="mt-3"><DemoBadge title="These are simulated ad accounts, so nothing is really spent" /></p>}
        </div>
        {clock && (
          <p className="absolute right-0 top-5 flex w-[var(--col)] flex-col items-start pl-4 text-on-accent md:top-7 md:pl-7">
            <span className="type-figure tabular text-[40px] md:text-[64px]">{seconds < 120 ? seconds : Math.round(seconds / 60)}</span>
            <span className="type-label mt-1 md:mt-1.5">{seconds < 120 ? (seconds === 1 ? "second" : "seconds") : "minutes"}</span>
          </p>
        )}
      </header>

      <div aria-hidden style={fade} className="relative mt-auto grid pl-4 pt-8 md:grid-cols-[190px_1fr] md:pl-8 xl:pl-10">
        <div className="type-label relative h-5 text-ink-2 md:col-start-2">
          <span className="absolute left-0">Created</span><span className="absolute" style={{ left: `calc((100% - var(--col)) * ${REVIEW})` }}>In review</span><span className="absolute pl-4 text-on-accent md:pl-7" style={{ left: "calc(100% - var(--col))" }}>Live</span>
        </div>
      </div>
      <ol style={fade} aria-label="Publishing, platform by platform" className="relative flex flex-col gap-6 pb-2 pt-2 md:flex-1 md:justify-evenly md:gap-4">
        {lanes.map((l) => (
          <LaneRow
            key={l.platform} lane={l} stages={shown[l.platform] ?? {}} currency={plan?.currency ?? campaign.currency} pictures={pictures} canEdit={canEdit} showRequests={showRequests}
            busy={busy?.platform === l.platform ? busy.what : null} onFix={() => void fix(l)} onRetry={() => void retry(l.platform)} onLook={() => onLook(l.platform)} onLeave={lanes.length > 1 ? () => setDropping(l.platform) : null} adHref={l.rejection ? routes.ad(campaign.id, l.rejection.adId) : null}
          />
        ))}
      </ol>

      <footer style={fade} className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pb-6 pl-4 pr-[calc(var(--col)+16px)] pt-5 md:pb-7 md:pl-8 xl:pl-10">
        <p role="status" className="flex min-w-0 flex-1 basis-52 items-start gap-2 text-ink-2">{offline ? <><ToneShape tone="warn" className="mt-[6px]" /><span>We lost the connection. Publishing carries on, and this page catches up by itself.</span></> : note}</p>
        {canStop && <Button size="lg" variant="ghost" className="max-md:-ml-5.5" onClick={() => setStopping("ask")}>Stop this campaign</Button>}
        {ended && !campaign.hasRun ? <Button asChild size="lg"><Link href={routes.campaigns}>See your campaigns</Link></Button> : live.length > 0 || ended || paused
          ? (settled || view.run?.finishedAt) && !complete && <Button asChild size="lg" variant={down.length || failed.length ? "quiet" : "primary"}><Link href={routes.campaignResults(campaign.id)}>See results</Link></Button>
          : settled && !down.length && (onCheckAgain && canEdit ? <Button size="lg" onClick={onCheckAgain}>Check it again</Button> : <Button asChild size="lg"><Link href={routes.campaignAds(campaign.id)}>Go to the ads</Link></Button>)}
      </footer>
      <Dialog open={stopping !== null} onOpenChange={(o) => !o && stopping !== "busy" && setStopping(null)} size="sm" title="Stop this campaign?" description="It is switched off everywhere and cannot be started again. Your plan and your ads stay, and you can copy it later."
        footer={<><Button disabled={stopping === "busy"} onClick={() => setStopping(null)}>Keep it</Button><Button variant="danger" loading={stopping === "busy"} onClick={() => void stop()}>Stop the campaign</Button></>} />
      <Dialog open={dropped !== null} onOpenChange={(o) => !o && busy?.what !== "leave" && setDropping(null)} size="sm" title={dropped ? `Leave ${PLATFORM_NAMES[dropped.platform]} out?` : ""}
        description={dropped?.view.without ? leaveLine(dropped.platform, lanes.filter((l) => l !== dropped).map((l) => l.platform), dropped.view.without, campaign.currency, campaign.hasRun) : "Nothing runs there. The other platforms go on."}
        footer={dropped && <><Button disabled={busy !== null} onClick={() => setDropping(null)}>Keep {PLATFORM_NAMES[dropped.platform]}</Button><Button variant="primary" loading={busy?.what === "leave"} loadingLabel="Leaving it out" onClick={() => void leave(dropped.platform)}>Leave {PLATFORM_NAMES[dropped.platform]} out</Button></>} />
      {/* One line per change for someone who cannot see the lanes */}
      <p role="status" className="sr-only">{down[0]?.rejection ? `${PLATFORM_NAMES[down[0].platform]} turned down an ad. ${down[0].rejection.reason}` : ""}</p>
    </div>
  );
}

export const Crumbs = ({ campaign }: { campaign: PublishView["campaign"] }) => <Breadcrumb Link={Link} items={[{ label: "Campaigns", href: routes.campaigns }, { label: campaign.name, href: routes.campaignAds(campaign.id) }, { label: "Publish" }]} />;

/** Plays the way out once, then hands over. */
function useLeaving(go: boolean, done: () => void): "fade" | "flood" | null {
  const [phase, setPhase] = useState<"fade" | "flood" | null>(null);
  const last = useRef(done);
  last.current = done;
  useEffect(() => {
    if (!go) { setPhase(null); return; }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { const t = setTimeout(() => last.current(), STILL); return () => clearTimeout(t); }
    const timers = [setTimeout(() => setPhase("fade"), STILL), setTimeout(() => setPhase("flood"), STILL + FADE), setTimeout(() => last.current(), STILL + FADE + FLOOD + 40)];
    return () => timers.forEach(clearTimeout);
  }, [go]);
  return phase;
}
