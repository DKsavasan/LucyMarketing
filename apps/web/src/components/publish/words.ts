import type { Platform } from "@marketone/core";
import { money, number, PLATFORM_NAMES, type Dates } from "@marketone/ui";
import type { CostWithout, PublishView, Rejection } from "@/server/publish/types.ts";

export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const listOf = (items: readonly string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
export const namesOf = (platforms: readonly Platform[]) => listOf(platforms.map((p) => PLATFORM_NAMES[p]));

/** The launch this campaign has had, or null while it has only been checked. */
export const launchOf = (view: PublishView) => (view.run && view.run.status !== "preflight" && view.run.status !== "needs_answer" ? view.run : null);
/** Something can still change without the person doing anything. */
export const isMoving = (view: PublishView) =>
  launchOf(view)?.status === "publishing" || view.campaign.status === "publishing" || view.platforms.some((p) => p.status === "publishing" || p.status === "in_review") || view.rejections.some((r) => r.status === "replacing" || isWriting(r));
/** A rejection without a spare ad: a new text is on its way. */
export const isWriting = (r: Rejection) => r.status === "open" && r.offer.kind === "none" && /rewriting/i.test(r.offer.text);

/** "Runs from 12 Dec to 26 Dec for $500 a day" */
export function whenLine(campaign: PublishView["campaign"], daily: number, currency: string, dates: Dates): string {
  const { startsOn, endsOn } = campaign;
  const when = startsOn && endsOn ? `Runs from ${dates.day(startsOn)} to ${dates.day(endsOn)}` : startsOn ? `Starts ${dates.day(startsOn)} and runs until you stop it` : endsOn ? `Runs until ${dates.day(endsOn)}` : "Runs until you stop it";
  return daily > 0 ? `${when}, for ${money(daily, currency)} a day.` : `${when}.`;
}
/** "About £100 in all by 25 Dec." Empty when there is no last day. */
export function totalLine({ startsOn, endsOn }: Pick<PublishView["campaign"], "startsOn" | "endsOn">, daily: number, currency: string, dates: Dates, today = new Date().toISOString().slice(0, 10)): string {
  if (!endsOn || daily <= 0) return "";
  const from = startsOn && startsOn > today ? startsOn : today, days = Math.round((Date.parse(endsOn) - Date.parse(from)) / 86_400_000) + 1, total = daily * days;
  return days > 1 ? `About ${money(total >= 20 ? Math.round(total) : total, currency)} in all by ${dates.day(endsOn)}.` : "";
}
/** "£122", or with cents while an amount is small. */
const round = (amount: number, currency: string) => money(amount >= 20 ? Math.round(amount) : amount, currency);
/** What leaving a platform out does to the money. Nobody should find out afterwards that less is spent, or that nothing more is. */
export function leaveLine(left: Platform, others: readonly Platform[], cost: CostWithout, currency: string, hasRun: boolean): string {
  const freed = cost.perDayNow - cost.perDay, less = cost.total !== null && cost.totalNow !== null && cost.total < cost.totalNow;
  const spent = cost.perDay > 0 ? `${namesOf(others)} ${others.length === 1 ? "goes" : "go"} on with ${money(cost.perDay, currency)} a day${less ? `, about ${round(cost.total!, currency)} in all instead of ${round(cost.totalNow!, currency)}` : ""}.` : "";
  return [freed > 0 && `The ${money(freed, currency)} a day for ${PLATFORM_NAMES[left]} is not spent anywhere else.`, spent, hasRun ? `${PLATFORM_NAMES[left]} cannot be added back to this campaign, but you can raise the budget in Results.` : ""].filter(Boolean).join(" ");
}
/** Said once it is done. */
export const leftLine = (left: Platform, cost: CostWithout | null, currency: string): string =>
  `${PLATFORM_NAMES[left]} is left out.${cost && cost.total !== null && cost.totalNow !== null && cost.total < cost.totalNow ? ` This campaign now costs about ${round(cost.total, currency)} in all.` : ""}`;
export const OFFLINE = "That did not go through. Check your connection and try again.";
