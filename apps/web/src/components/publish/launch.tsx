"use client";
import { Fragment, useState, type ReactNode } from "react";
import Link from "next/link";
import type { PlainStatus, Platform } from "@marketone/core";
import { Breadcrumb, Button, DemoBadge, EmptyState, PageHeader, PLATFORM_NAMES, StickyActionBar, Timeline, type TimelineRow, type TimelineStep, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { acceptFix, retryPlatform } from "@/server/publish/actions.ts";
import type { PlatformView, PreflightResult, PublishView, Rejection } from "@/server/publish/types.ts";
import { PlatformDetails } from "./details.tsx";
import { isWriting, liveAds, namesOf, OFFLINE, platformWordFor, plural, whenLine } from "./words.ts";

interface Props { view: PublishView; plan: PreflightResult | null; starting: boolean; offline: boolean; reload: () => Promise<void>; onCheckAgain: (() => void) | null }
const ON_AIR = new Set<PlatformView["status"]>(["live", "paused", "ended"]);

/** One lane per platform, all moving at once. Everything shown is what is saved, so a finished launch opens finished. */
export function Launch({ view, plan, starting, offline, reload, onCheckAgain }: Props) {
  const { campaign, rejections, canEdit, showRequests } = view;
  const [busy, setBusy] = useState<string | null>(null);
  const [details, setDetails] = useState<{ platform: Platform; tab: "ads" | "requests" } | null>(null);

  // While the launch is being started the plan says which platforms are in it
  const inPlan = plan ? new Set(plan.platforms.map((p) => p.platform)) : null;
  const lanes = view.platforms.filter((p) => p.status !== "excluded" && (p.status !== "planned" || starting || campaign.status === "publishing") && (!starting || !inPlan || inPlan.has(p.platform)));
  const daily = plan?.dailyTotal ?? 0, currency = plan?.currency ?? campaign.currency;
  const live = lanes.filter((p) => p.status === "live"), failed = lanes.filter((p) => p.status === "failed"), settled = !starting && lanes.length > 0 && lanes.every((p) => ON_AIR.has(p.status) || p.status === "failed");
  const toFix = rejections.filter((r) => r.status === "open").length;

  const act = async (key: string, run: () => Promise<{ ok: boolean; error?: { message: string } } | null>) => {
    setBusy(key);
    const answer = await run().catch(() => null);
    if (!answer?.ok) toast.bad(answer?.error?.message ?? OFFLINE, { id: key });
    await reload();
    setBusy(null);
  };
  const retry = (platform: Platform) => act(`retry-${platform}`, () => retryPlatform({ campaignId: campaign.id, platform }));
  // The run that holds the rejection is the one this page shows
  const fix = (r: Rejection) => act(`fix-${r.platform}-${r.adId}`, () => acceptFix({ campaignId: campaign.id, runId: view.run!.id, platform: r.platform, adId: r.adId }));

  if (!lanes.length) {
    return <EmptyState title="No platform is part of this launch" action={<Button asChild variant="primary"><Link href={routes.plan(campaign.id)}>Change the plan</Link></Button>}>Every platform was left out. Add one back in the plan, then publish again.</EmptyState>;
  }

  const ended = campaign.status === "ended", paused = campaign.status === "paused";
  const title = ended ? `${campaign.name} has ended` : paused ? `${campaign.name} is paused`
    : !settled ? `Publishing ${campaign.name}`
      : live.length === 0 ? `${campaign.name} was not published`
        : failed.length ? `${campaign.name} is live on ${namesOf(live.map((p) => p.platform))}`
          : `${campaign.name} is live on ${lanes.length === 1 ? PLATFORM_NAMES[lanes[0]!.platform] : `all ${lanes.length} platforms`}`;
  const description = starting ? "One last check, then everything is created paused."
    : !settled ? "Everything is created paused first, then switched on. You can leave this page and it carries on."
    : live.length === 0 && !ended && !paused ? "Nothing is spending. Try a platform again, or change the ads first."
      : failed.length ? `${namesOf(failed.map((p) => p.platform))} ${failed.length === 1 ? "needs" : "need"} another try. The rest is running.`
        : whenLine(campaign, daily, currency);

  const rows = lanes.map((p): TimelineRow => {
    const mine = rejections.filter((r) => r.platform === p.platform), open = mine.some((r) => r.status === "open" && !isWriting(r));
    const onAir = liveAds(p), ads = p.ads.filter((a) => !mine.some((r) => r.adId === a.adId && r.status !== "open")).length || (plan?.platforms.find((x) => x.platform === p.platform)?.ads ?? 0);
    const look = (tab: "ads" | "requests") => setDetails({ platform: p.platform, tab });
    const shownAds = onAir && onAir < ads ? `${onAir} of ${plural(ads, "ad")}` : plural(ads, "ad");
    return {
      platform: p.platform, ...statusOf(p, starting, open, shownAds), steps: stepsOf(p, starting, showRequests, look),
      message: ((p.status === "failed" && p.error) || mine.length > 0) && (
        <div className="flex flex-col gap-3">
          {p.status === "failed" && p.error && <p>{p.error}</p>}
          {mine.map((r) => <Rejected key={r.adId} rejection={r} canEdit={canEdit} busy={busy === `fix-${r.platform}-${r.adId}`} onFix={() => void fix(r)} />)}
        </div>
      ),
      action: p.canRetry && canEdit && <Button size="sm" loading={busy === `retry-${p.platform}`} loadingLabel="Trying again" onClick={() => void retry(p.platform)}>Retry {PLATFORM_NAMES[p.platform]}</Button>,
    };
  });
  const shown = details && view.platforms.find((p) => p.platform === details.platform);

  return (
    <div className="flex flex-1 flex-col gap-8">
      <div aria-live="polite">
        <PageHeader
          breadcrumb={<Breadcrumb Link={Link} items={[{ label: "Campaigns", href: routes.campaigns }, { label: campaign.name, href: routes.campaignAds(campaign.id) }, { label: "Publish" }]} />}
          title={title} description={description}
          meta={<>{lanes.every((p) => p.mode === "demo") && <DemoBadge title="These are simulated ad accounts, so nothing is really spent" />}{!settled && <WorkingMark className="text-[18px] text-accent-ink" />}</>}
        />
      </div>
      {offline && <p role="status" className="type-note -mt-4 flex items-center gap-2 text-ink-2"><ToneShape tone="warn" />We lost the connection. Publishing carries on, and this page catches up by itself.</p>}
      <Timeline rows={rows} label="Publishing, platform by platform" />
      <div className="flex-1" />
      <StickyActionBar
        action={live.length || ended || paused
          ? <Button asChild size="lg" variant="primary"><Link href={routes.campaignResults(campaign.id)}>See the results</Link></Button>
          : settled && onCheckAgain && canEdit ? <Button size="lg" variant="primary" onClick={onCheckAgain}>Check it again</Button>
            : settled ? <Button asChild size="lg" variant="primary"><Link href={routes.campaignAds(campaign.id)}>Go to the ads</Link></Button>
              : <Button size="lg" variant="primary" disabled>See the results</Button>}
      >
        <p className="type-subheading">{ended ? "This campaign has ended" : `${live.length} of ${plural(lanes.length, "platform")} live`}</p>
        <p className="type-note text-ink-2">{toFix && settled ? `${plural(toFix, "ad")} ${toFix === 1 ? "was" : "were"} turned down. Use the suggested fix above.` : live.length ? "Results fill in as people see the ads." : settled ? "Nothing is spending." : "Nothing spends until an ad is live."}</p>
      </StickyActionBar>
      <PlatformDetails platform={shown ?? null} tab={details?.tab ?? "ads"} showRequests={showRequests} onTab={(tab) => setDetails((d) => d && { ...d, tab })} onClose={() => setDetails(null)} />
    </div>
  );
}

function statusOf(p: PlatformView, starting: boolean, needsFix: boolean, ads: string): { status: PlainStatus; statusDetail?: string } {
  const onAir = liveAds(p);
  if (starting || p.status === "planned") return { status: "created", statusDetail: "nothing yet" };
  switch (p.status) {
    case "publishing": { const make = p.steps.filter((s) => s.kind !== "activate"), done = make.filter(isDone).length; return done === make.length && done > 0 ? { status: "submitted", statusDetail: "for review" } : { status: "created", statusDetail: make.length ? `${done} of ${make.length}` : "nothing yet" }; }
    case "in_review": return { status: "in_review", statusDetail: ads };
    case "failed": return p.ads.length > 0 && p.ads.every((a) => a.plainStatus === "rejected") ? { status: "rejected" } : { status: "error" };
    case "paused": return { status: "paused" };
    case "ended": return { status: "ended" };
    default: return needsFix ? { status: "error", statusDetail: `${onAir} live` } : { status: "live", statusDetail: ads };
  }
}

const isDone = (s: PlatformView["steps"][number]) => s.status === "done" || s.status === "skipped";
/** Platform words are long and joined by underscores, so a narrow column may break after one. */
const word = (text: string | null): ReactNode => text && <span className="[overflow-wrap:anywhere]">{text.split(/(?<=_)/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</span>;

/** Created paused, in review, live. Under each of our words stands the platform's own. */
function stepsOf(p: PlatformView, starting: boolean, showRequests: boolean, look: (tab: "ads" | "requests") => void): TimelineStep[] {
  const make = p.steps.filter((s) => s.kind !== "activate"), made = make.filter(isDone).length, created = make.length > 0 && made === make.length;
  const reached = !starting && (p.status === "in_review" || ON_AIR.has(p.status)), onAir = !starting && ON_AIR.has(p.status), failed = !starting && p.status === "failed";
  const turnedDown = failed && p.ads.some((a) => a.plainStatus === "rejected");
  const first: TimelineStep["state"] = starting ? "active" : reached || created ? "done" : failed ? "failed" : "active";
  const second: TimelineStep["state"] = onAir ? "done" : turnedDown ? "failed" : reached || (created && !failed) ? "active" : failed && created ? "failed" : "waiting";
  const tab = showRequests && make.length ? "requests" : p.ads.length ? "ads" : null;
  const more = tab && <button type="button" onClick={() => look(tab)} className="rounded-[4px] text-left text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink">{tab === "requests" ? "View API requests" : "See the ads"}</button>;
  return [
    { label: "Created, paused", state: first, time: created || reached || failed ? more : make.length && !starting ? `${made} of ${make.length}` : undefined },
    { label: turnedDown ? "Turned down" : "In review", state: second, time: turnedDown ? word(platformWordFor(p, ["rejected"])) : reached && !onAir ? word(platformWordFor(p, ["in_review", "submitted"])) : undefined },
    { label: p.status === "paused" ? "Paused" : p.status === "ended" ? "Ended" : "Live", state: onAir ? "done" : "waiting", time: onAir ? word(platformWordFor(p, p.status === "paused" ? ["paused"] : p.status === "ended" ? ["ended"] : ["live", "learning"])) : undefined },
  ];
}

function Rejected({ rejection: r, canEdit, busy, onFix }: { rejection: Rejection; canEdit: boolean; busy: boolean; onFix: () => void }) {
  const { offer } = r;
  if (r.status === "replaced") return <p className="flex items-start gap-2.5"><ToneShape tone="good" className="mt-[5px]" /><span>“{offer.replacementName ?? "A new ad"}” took the place of “{r.adName}”, which {PLATFORM_NAMES[r.platform]} turned down.</span></p>;
  if (r.status === "replacing") return <p className="flex items-start gap-2.5"><WorkingMark className="mt-[4px] text-[13px] text-accent-ink" /><span>Putting “{offer.replacementName ?? "the new ad"}” in place of “{r.adName}”.</span></p>;
  return (
    <div className="flex items-start gap-2.5">
      <ToneShape tone="bad" className="mt-[5px]" />
      <div className="min-w-0">
        <p><span className="font-[600]">{PLATFORM_NAMES[r.platform]} turned down “{r.adName}”.</span> {r.reason}{r.platformWord && <span className="type-note text-ink-2"> On {PLATFORM_NAMES[r.platform]} it shows as {r.platformWord}.</span>}</p>
        {r.error && <p className="mt-1 text-bad-ink">{r.error}</p>}
        {offer.kind === "fixed_text" && (
          <div className="type-note mt-2 max-w-reading border-l-2 border-line-strong pl-3.5">
            {offer.before && <p className="text-ink-2 line-through decoration-ink-3">{offer.before}</p>}
            {offer.after && <p>{offer.after}</p>}
          </div>
        )}
        {(offer.kind === "none" || !canEdit) && <p className="mt-1 text-ink-2">{offer.text}</p>}
        {offer.replacementAdId && canEdit && <Button size="sm" variant="primary" className="mt-2.5 max-w-full" loading={busy} loadingLabel="Swapping" onClick={onFix}>{offer.kind === "fixed_text" ? "Use the corrected text" : "Swap in the runner-up"}</Button>}
      </div>
    </div>
  );
}
