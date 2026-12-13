import type { PlainStatus, Platform } from "@marketone/core";
import type { PlatformView, PreflightResult, PublishView, Rejection } from "@/server/publish/types.ts";
import type { LaunchPictures } from "./pictures.ts";
import type { Stages } from "./motion.ts";
import { isWriting } from "./words.ts";

/** Where an ad stands in its lane: 0 created, 1 in review, 2 live. */
export interface LaneAd { adId: string; name: string; stage: 0 | 1 | 2; /** Turned down, or refused by the platform. */ bad: boolean; /** Running right now. */ on: boolean }
export type LaneState = "creating" | "review" | "down" | "writing" | "fixing" | "live" | "failed" | "paused" | "ended";
export interface LaneModel { platform: Platform; view: PlatformView; state: LaneState; ads: LaneAd[]; rejection: Rejection | null; /** More turned-down ads after this one. */ more: number; daily: number; /** 0 to 1, how much of this platform has been created. */ made: number; /** Its ads are out and spending, also when another one was turned down. */ isLive: boolean }

const STAGE: Record<PlainStatus, 0 | 1 | 2> = { created: 0, error: 0, submitted: 1, in_review: 1, rejected: 1, live: 2, learning: 2, paused: 2, ended: 2 };
const ON: ReadonlySet<PlainStatus> = new Set<PlainStatus>(["live", "learning"]);
const isDone = (s: PlatformView["steps"][number]) => s.status === "done" || s.status === "skipped";

/** The platforms of this launch as lanes. Everything here is what is saved, so a page opened halfway shows where things really are. */
export function lanesOf(view: PublishView, plan: PreflightResult | null, starting: boolean, pictures: LaunchPictures): LaneModel[] {
  const inPlan = plan ? new Set(plan.platforms.map((p) => p.platform)) : null;
  const shown = view.platforms.filter((p) => p.status !== "excluded" && (p.status !== "planned" || starting || view.campaign.status === "publishing") && (!(starting || p.status === "planned") || !inPlan || inPlan.has(p.platform)));
  return shown.map((p) => {
    const mine = view.rejections.filter((r) => r.platform === p.platform), open = mine.filter((r) => r.status !== "replaced");
    const planned = plan?.platforms.find((x) => x.platform === p.platform);
    const gone = new Set(mine.filter((r) => r.status === "replaced").map((r) => r.adId));
    const ads: LaneAd[] = starting ? [] : p.ads.filter((a) => !gone.has(a.adId)).map((a) => ({ adId: a.adId, name: a.name, stage: STAGE[a.plainStatus], bad: a.plainStatus === "rejected" || a.plainStatus === "error", on: ON.has(a.plainStatus) }));
    // Before the platform has an ad, the ad waits at the start of its lane
    if (starting || p.status === "publishing" || p.status === "planned" || (p.status === "failed" && !ads.length)) {
      const has = new Set([...ads.map((a) => a.adId), ...gone]);
      const coming = (pictures.planned[p.platform] ?? []).slice(0, planned?.ads);
      ads.push(...coming.filter((id) => !has.has(id)).map((adId): LaneAd => ({ adId, name: "", stage: 0, bad: false, on: false })));
    }
    const make = p.steps.filter((s) => s.kind !== "activate");
    const fixing = open.find((r) => r.status === "replacing"), offered = open.find((r) => r.status === "open" && r.offer.replacementAdId), writing = open.find(isWriting);
    const waiting = ads.some((a) => a.stage < 2 && !a.bad);
    const state: LaneState = starting || p.status === "planned" ? "creating"
      : p.status === "paused" ? "paused" : p.status === "ended" ? "ended"
        : fixing ? "fixing" : offered ? "down" : writing ? "writing"
          : p.status === "failed" ? (open.length ? "down" : "failed")
            : p.status === "publishing" ? "creating" : p.status === "live" && !waiting ? "live" : "review";
    // One ad that was turned down does not stop the others: they run and spend the platform's whole budget
    const partly = (state === "down" || state === "writing" || state === "fixing") && ads.some((a) => a.on) && (state === "fixing" || !waiting);
    // A repaired ad in review does not stop the ones that run beside it either
    const mending = state === "review" && gone.size > 0 && ads.some((a) => a.on);
    const rejection = fixing ?? offered ?? writing ?? open[0] ?? null;
    return { platform: p.platform, view: p, state, ads, rejection, more: Math.max(0, open.length - 1), daily: planned?.dailyBudget ?? 0, made: starting || !make.length ? 0 : make.filter(isDone).length / make.length, isLive: state === "live" || partly || mending };
  });
}
export const stagesOf = (lanes: readonly LaneModel[]): Stages => Object.fromEntries(lanes.map((l) => [l.platform, Object.fromEntries(l.ads.map((a) => [a.adId, a.stage]))]));

/** Nothing moves any more and nothing waits for the person. */
export const isComplete = (lanes: readonly LaneModel[]): boolean => lanes.length > 0 && lanes.every((l) => l.isLive && l.state !== "review" && !l.rejection);
const STILL: ReadonlySet<LaneState> = new Set<LaneState>(["live", "failed", "paused", "ended", "down"]);
export const isSettled = (lanes: readonly LaneModel[]): boolean => lanes.length > 0 && lanes.every((l) => STILL.has(l.state));

/** How long the launch took, or has taken so far when `now` is given. 0 when a wait for the person is in between, because then the time says nothing. */
export function tookSeconds(view: PublishView, now: number | null = null): number {
  const { run } = view;
  if (!run || (now === null && (!run.finishedAt || view.rejections.some((r) => r.status !== "open")))) return 0;
  const last = now ?? Math.max(...[run.finishedAt!, ...view.platforms.flatMap((p) => p.steps.flatMap((s) => s.finishedAt ?? []))].map((t) => Date.parse(t)).filter(Number.isFinite));
  return Math.max(0, Math.round((last - Date.parse(run.startedAt)) / 1000));
}
/** "12 seconds", "3 minutes", or null once the time says nothing about the launch any more. */
export function tookWords(seconds: number): string | null {
  if (seconds <= 0 || seconds > 600) return null;
  return seconds < 120 ? `${seconds} ${seconds === 1 ? "second" : "seconds"}` : `${Math.round(seconds / 60)} minutes`;
}
