import { slug } from "@marketone/connectors";
import type { Platform } from "@marketone/core";

/**
 * The landing page with the app's own tags, so a visit can be matched back to the ad that sent it. Anything already in the address stays.
 * Connectors set the first four to the same values when they build a request; utm_id and utm_term add the campaign and audience.
 */
export function taggedLink(url: string, i: { platform: Platform; campaignId: string; campaignName: string; groupId: string; adId: string }): string {
  const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
  if (u.protocol === "http:") u.protocol = "https:";
  const tags: Record<string, string> = { utm_source: i.platform, utm_medium: "paid", utm_campaign: slug(i.campaignName) || i.campaignId, utm_content: i.adId, utm_id: i.campaignId, utm_term: i.groupId };
  for (const [k, v] of Object.entries(tags)) u.searchParams.set(k, v);
  return u.toString();
}

/** Store listings found in the brand's own addresses, so app campaigns know where to send people. */
export function appIdsIn(urls: (string | null | undefined)[]): { ios: string | null; android: string | null } {
  let ios: string | null = null, android: string | null = null;
  for (const url of urls) {
    if (!url) continue;
    ios ??= /(?:apps|itunes)\.apple\.com\/[^\s"']*?\/?id(\d{6,})/i.exec(url)?.[1] ?? null;
    android ??= /play\.google\.com\/store\/apps\/details\?(?:[^\s"']*&)?id=([\w.]+)/i.exec(url)?.[1] ?? null;
  }
  return { ios, android };
}
