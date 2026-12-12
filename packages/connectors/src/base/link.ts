import type { LaunchAd, LaunchSpec } from "../types.ts";

export const slug = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

/** The ad's link with the tags the site-side count reads: utm_content is the ad's ID, so a visit finds its ad. */
export function taggedLink(spec: LaunchSpec, ad: LaunchAd): string {
  const url = new URL(ad.link);
  url.searchParams.set("utm_source", spec.platform);
  url.searchParams.set("utm_medium", "paid");
  url.searchParams.set("utm_campaign", slug(spec.name) || spec.campaignId);
  url.searchParams.set("utm_content", ad.adId);
  return url.toString();
}

/** shop.example.co.uk becomes example.co.uk. Two-letter endings with a short second part (co.uk, com.tr) keep three parts. */
export function siteDomain(link: string): string {
  const parts = new URL(link).hostname.split(".");
  const last = parts.at(-1) ?? "", second = parts.at(-2) ?? "";
  return parts.slice(last.length === 2 && second.length <= 3 && parts.length > 2 ? -3 : -2).join(".");
}

export const iosStoreUrl = (id: string): string => `https://apps.apple.com/app/id${id.replace(/^id/, "")}`;
export const androidStoreUrl = (id: string): string => `https://play.google.com/store/apps/details?id=${id}`;

/** "Shop now" or "SHOP_NOW" to the platform's own button word. An unknown button falls back rather than failing the ad. */
export function buttonWord(button: string, words: readonly string[], aliases: Readonly<Record<string, string>>, fallback: string): string {
  const key = button.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const word = aliases[key] ?? key;
  return words.includes(word) ? word : fallback;
}
