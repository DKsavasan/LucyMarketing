import type { PlainStatus, Platform } from "@marketone/core";
import { formatDay, money, number, PLATFORM_NAMES } from "@marketone/ui";
import type { PlatformPlan, PlatformView, PublishView, Rejection } from "@/server/publish/types.ts";

export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const listOf = (items: readonly string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
export const namesOf = (platforms: readonly Platform[]) => listOf(platforms.map((p) => PLATFORM_NAMES[p]));

const LIVE: ReadonlySet<PlainStatus> = new Set<PlainStatus>(["live", "learning"]);
export const liveAds = (p: PlatformView) => p.ads.filter((a) => LIVE.has(a.plainStatus)).length;
export const platformWordFor = (p: PlatformView, among: readonly PlainStatus[]) => p.ads.find((a) => among.includes(a.plainStatus) && a.platformWord)?.platformWord ?? null;

/** The launch this campaign has had, or null while it has only been checked. */
export const launchOf = (view: PublishView) => (view.run && view.run.status !== "preflight" && view.run.status !== "needs_answer" ? view.run : null);
/** Something can still change without the person doing anything. */
export const isMoving = (view: PublishView) =>
  launchOf(view)?.status === "publishing" || view.campaign.status === "publishing" || view.platforms.some((p) => p.status === "publishing" || p.status === "in_review") || view.rejections.some((r) => r.status === "replacing" || isWriting(r));
/** A rejection without a spare ad: a new text is on its way. */
export const isWriting = (r: Rejection) => r.status === "open" && r.offer.kind === "none" && /rewriting/i.test(r.offer.text);

/** "Runs from 12 Dec to 26 Dec for $500 a day" */
export function whenLine(campaign: PublishView["campaign"], daily: number, currency: string): string {
  const { startsOn, endsOn } = campaign;
  const when = startsOn && endsOn ? `Runs from ${formatDay(startsOn)} to ${formatDay(endsOn)}` : startsOn ? `Starts ${formatDay(startsOn)} and runs until you stop it` : endsOn ? `Runs until ${formatDay(endsOn)}` : "Runs until you stop it";
  return daily > 0 ? `${when}, for ${money(daily, currency)} a day.` : `${when}.`;
}
export const planLine = (p: PlatformPlan) => `${plural(p.ads, "ad")} for ${plural(p.groups, "audience")}`;
export const OFFLINE = "That did not go through. Check your connection and try again.";
