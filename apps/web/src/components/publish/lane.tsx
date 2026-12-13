"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, cn, money, PLATFORM_NAMES, platformColor, PlatformMark, ToneShape, useIsMobile, WorkingMark } from "@marketone/ui";
import type { LaneAd, LaneModel } from "./lanes.ts";
import { Picture, stepOf, type Standing } from "./picture.tsx";
import { type LaunchPictures, pictureOf } from "./pictures.ts";
import { plural } from "./words.ts";

/** Where review starts, as a share of the lane before the live side. */
export const REVIEW = 0.4;
const LANE = "(100cqw - var(--col))", MOVE = "transform 560ms cubic-bezier(.5,0,.15,1)";

export type Busy = "fix" | "retry" | "leave";
interface Props {
  lane: LaneModel; stages: Record<string, number>; currency: string; pictures: LaunchPictures; canEdit: boolean; showRequests: boolean;
  busy: Busy | null; onFix: () => void; onRetry: () => void; onLook: () => void;
  /** Goes on without this platform. Null while it is the only one. */
  onLeave: (() => void) | null;
  /** The rejected ad's own page, for when there is no ready fix. */
  adHref: string | null;
}

/** One platform from left to right: created, in review, live. Each ad crosses its lane once and gets its colour back when it lands. */
export function LaneRow({ lane, stages, currency, pictures, canEdit, showRequests, busy, onFix, onRetry, onLook, onLeave, adHref }: Props) {
  const { platform, state, ads, rejection: r } = lane, name = PLATFORM_NAMES[platform], compact = useIsMobile(), color = platformColor(platform);
  const at = (ad: LaneAd) => stages[ad.adId] ?? 0;
  const zones = [0, 1, 2].map((z) => ads.filter((a) => at(a) === z).map((a): Standing & { ad: LaneAd } => ({ key: a.adId, ad: a, picture: pictureOf(pictures, a.adId, platform, a.name) })));
  const pad = compact ? 12 : 28;
  const starts = ["0px", `${LANE} * ${REVIEW}`, `100cqw - var(--col) + ${pad}px`], rooms = [`${LANE} * ${REVIEW} - 16px`, `${LANE} * ${1 - REVIEW} - 16px`, `var(--col) - ${pad * 2 - 8}px`];
  const landed = zones[2]!.filter((s) => s.ad.on).length, reached = ads.length ? Math.max(...ads.map(at)) : 0;
  const line = reached === 2 ? "0%" : reached === 1 ? `calc(-100% + ${LANE} * ${REVIEW} + var(--H) * .6)` : `calc(-100% + (${LANE} * ${REVIEW}) * ${Math.max(0.04, lane.made).toFixed(3)})`;
  const more = (showRequests ? lane.view.steps.length : lane.view.ads.length) === 0 ? null : showRequests ? "View API requests" : "See the ads";
  const title = <><PlatformMark platform={platform} size={26} decorative /><span className="type-heading">{name}</span></>;
  const message = messageOf(lane, { canEdit, busy, onFix, onRetry, onLeave, compact, adHref });

  return (
    <li className="group grid pl-4 md:grid-cols-[190px_1fr] md:items-end md:pl-8 xl:pl-10">
      <div className="flex items-center gap-x-3 gap-y-1 pb-2 pr-3 max-md:w-[calc(100%-var(--col))] max-md:flex-wrap md:block md:pb-0">
        {/* A phone has no room for the link, so there the name opens the same thing */}
        {compact && more
          ? <button type="button" onClick={onLook} aria-label={`${name}, ${more.toLowerCase()}`} className="flex items-center gap-2.5 rounded-[4px]">{title}</button>
          : <p className="flex items-center gap-2.5">{title}</p>}
        {statusOf(lane, landed, currency).map((line, n) => <p key={n} className="type-label flex items-center gap-2 md:mt-2 md:[p+&]:mt-1">{line}</p>)}
        {more && <button type="button" onClick={onLook} className="type-note mt-1.5 rounded-[4px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink max-md:hidden">{more}</button>}
      </div>
      <div className="relative flex min-h-[calc(var(--H)+2px)] flex-col justify-end [container-type:inline-size]">
        {message && !compact && <div key={`${state}-${r?.adId ?? ""}`} className="launch-fade relative z-10 flex flex-col items-start justify-center self-start pb-3" style={{ minHeight: "calc(var(--H) - 6px)", ...(zones[0]!.length ? { marginLeft: `calc(${LANE} * ${REVIEW})`, width: `calc(${LANE} * ${1 - REVIEW} - 28px)` } : { width: `calc(${LANE} * ${REVIEW} - 28px)` }) }}>{message}</div>}
        {/* The lane, and how far it has come */}
        <span aria-hidden className="absolute bottom-0 left-0 right-[var(--col)] h-[2px] bg-line-strong" />
        <span aria-hidden className="absolute bottom-0 left-0 right-[var(--col)] h-[3px] overflow-hidden"><span className="absolute inset-0" style={{ background: color, transform: `translateX(${line})`, transition: MOVE }} /></span>
        <span aria-hidden className="absolute bottom-0 right-0 h-[3px] w-[var(--col)] bg-on-accent transition-opacity duration-220" style={{ opacity: landed ? 1 : 0.3 }} />
        {zones.flatMap((zone, z) => zone.map((s, i) => (
          <span key={s.key} className="absolute bottom-[2px] left-0" style={{ transform: `translateX(calc(${starts[z]} + ${i} * ${stepOf(zone, rooms[z]!)}))`, transition: MOVE, zIndex: z }}>
            <Picture picture={s.picture} name={`ad-${platform}-${s.key}`} dim={z < 2 || !s.ad.on} bad={s.ad.bad && z === s.ad.stage} className={z === 2 && s.ad.on ? "launch-land" : undefined} />
          </span>
        )))}
      </div>
      {message && compact && <div key={`${state}-${r?.adId ?? ""}`} className="launch-fade flex flex-col items-start pb-1 pr-4 pt-3" style={{ width: "calc(100% - var(--col))" }}>{message}</div>}
    </li>
  );
}

const working = (text: ReactNode, quiet?: boolean) => <><WorkingMark className={cn("text-[11px]", quiet ? "text-ink-3" : "text-accent-ink")} />{text}</>;
/** What the platform is doing, one thing a line. When one ad was turned down and another runs, both are true. */
function statusOf(lane: LaneModel, landed: number, currency: string): ReactNode[] {
  const { state, ads, daily, rejection } = lane, perDay = daily > 0 ? `, ${money(daily, currency)} a day` : "";
  const running = landed > 0 && lane.isLive && (state !== "live" || rejection !== null), down = <><ToneShape tone="bad" /><span className="text-bad-ink">{plural(lane.more + 1, "ad")} turned down</span></>;
  if (running) return [<><ToneShape tone="good" /><span className="tabular">{landed === ads.length ? "Live" : `${landed} of ${ads.length} live`}{perDay}</span></>, state === "down" || state === "live" ? down : stateOf(lane, landed, perDay, down)];
  return [stateOf(lane, landed, perDay, down)];
}
function stateOf(lane: LaneModel, landed: number, perDay: string, down: ReactNode): ReactNode {
  const { state, ads } = lane, count = plural(ads.length, "ad");
  switch (state) {
    case "creating": return lane.made === 1 ? working("Sending for review") : working(ads.length ? `Creating ${count}` : "Getting ready");
    case "review": return working(landed ? `${landed} of ${ads.length} live` : lane.rejection ? "In review again" : "In review", !lane.rejection);
    case "down": return down;
    case "writing": return working("Writing a fix");
    case "fixing": return working("Fixing 1 ad");
    case "failed": return <><ToneShape tone="bad" /><span className="text-bad-ink">Not published</span></>;
    case "paused": return "Paused";
    case "ended": return "Ended";
    // It is only called live once its ads have landed on this screen
    case "live": return landed ? <><ToneShape tone="good" /><span className="tabular">Live{perDay}</span></> : working("In review", true);
  }
}

/** What the platform said and the one thing to do about it. */
function messageOf(lane: LaneModel, o: { canEdit: boolean; busy: Busy | null; onFix: () => void; onRetry: () => void; onLeave: (() => void) | null; compact: boolean; adHref: string | null }): ReactNode {
  const { state, rejection: r, view } = lane, text = "text-balance md:text-lg md:font-[600] md:leading-[1.25]", size = o.compact ? "sm" : "md";
  // Only where nothing runs, so it never stops an ad that does
  const leave = o.canEdit && o.onLeave && view.status === "failed" && (state === "failed" || state === "down")
    ? <Button size="sm" variant="ghost" loading={o.busy === "leave"} loadingLabel="Leaving it out" disabled={o.busy !== null && o.busy !== "leave"} onClick={o.onLeave}>Leave {PLATFORM_NAMES[lane.platform]} out</Button> : null;
  const actions = (first: ReactNode, second: ReactNode = null) => <>{first && <div className="mt-2.5">{first}</div>}{(second || leave) && <div className="-ml-3 mt-1 flex flex-wrap items-center gap-x-1">{second}{leave}</div>}</>;
  if (state === "failed") {
    return (
      <>
        <p className={text}>{view.error ?? `${PLATFORM_NAMES[lane.platform]} did not take the ads. Nothing is spending there.`}</p>
        {actions(view.canRetry && o.canEdit && <Button size={size} variant="primary" loading={o.busy === "retry"} loadingLabel="Trying again" disabled={o.busy === "leave"} onClick={o.onRetry}>Try again</Button>)}
      </>
    );
  }
  if (!r || (state !== "down" && state !== "writing" && state !== "fixing" && state !== "live")) return null;
  const { offer } = r;
  return (
    <>
      <p className={cn(text, "line-clamp-4")}>{r.error ?? r.reason}</p>
      {offer.kind === "fixed_text" && offer.after && state === "down" && <p className="type-note mt-1 line-clamp-2 text-ink-2">New text: {offer.after}</p>}
      {offer.kind === "runner_up" && offer.replacementName && state === "down" && <p className="type-note mt-1 line-clamp-2 text-ink-2">Lucy has another ad ready: {offer.replacementName}</p>}
      {(state === "live" || (offer.kind === "none" && state === "down")) && <p className="type-note mt-1 text-ink-2">{offer.text}</p>}
      {!o.canEdit ? state === "down" && <p className="type-note mt-1 text-ink-2">An editor can fix this.</p>
        : state === "fixing" ? actions(<Button size={size} variant="primary" loading loadingLabel="Sending it again">Fix and send again</Button>)
          : offer.replacementAdId && state !== "live" ? actions(
            <Button size={size} variant="primary" loading={o.busy === "fix"} loadingLabel="Fixing it" disabled={o.busy === "leave"} onClick={o.onFix}>Fix and send again</Button>,
            o.adHref && <Button asChild size="sm" variant="ghost"><Link href={o.adHref}>Change it myself</Link></Button>,
          ) : offer.kind === "none" && state !== "writing" && o.adHref ? actions(<Button asChild size={size} variant={state === "down" ? "primary" : "quiet"}><Link href={o.adHref}>Change this ad</Link></Button>) : null}
    </>
  );
}
