import type { ActionPayload } from "@marketone/core";
import { routes } from "@/lib/routes.ts";

/** Where an action leads: the page it is finished on, or the page that shows what it started. Null when it is all done in place. */
export function actionHref(payload: ActionPayload, campaignId: string | null): string | null {
  switch (payload.type) {
    case "open": return payload.href.startsWith("/") && !payload.href.startsWith("//") ? payload.href : null;
    case "reconnect": return `${routes.connections}?platform=${payload.platform}`;
    case "change_destination": return routes.plan(payload.campaignId);
    case "make_variants": case "refresh_creative": case "regenerate_hook": return campaignId ? routes.campaignAds(campaignId) : routes.ads;
    case "swap_ad": case "split_audience": return campaignId ? routes.publish(campaignId) : null;
    default: return null;
  }
}
/** These are finished on another page, so tapping them opens it instead of changing anything. */
export const opensPage = (payload: ActionPayload): boolean => payload.type === "open" || payload.type === "reconnect" || payload.type === "change_destination";
export const movesMoney = (payload: ActionPayload): boolean => payload.type === "move_budget" || payload.type === "set_budget";
