import { assertPublicHost, assertPublicUrl, isPublicUrl } from "@marketone/integrations";
import { UserError } from "@/server/errors.ts";

const TRACKING = /^(utm_|fbclid|gclid|mc_|ref$|_pos|_sid|_ss|srsltid)/i;

/** One spelling per page, so the same page is never stored or paid for twice. */
export function cleanUrl(url: string, base?: string): string | null {
  let u: URL;
  try { u = new URL(url, base); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  u.hash = "";
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  u.searchParams.sort();
  const path = u.pathname.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1");
  return `${u.origin}${path === "/" ? "" : path}${u.search}`;
}

export const hostOf = (url: string): string => { try { return new URL(url).hostname.toLowerCase().replace(/^www\d?\./, ""); } catch { return ""; } };
export const sameSite = (a: string, b: string): boolean => {
  const [x, y] = [hostOf(a), hostOf(b)];
  return x !== "" && y !== "" && (x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`));
};

/** The same for an address with and without www, or with http. Many sites list their pages under the other one. */
export const pageKey = (url: string): string => { const c = cleanUrl(url); return c ? hostOf(c) + c.slice(new URL(c).origin.length) : ""; };

/** What the person typed, turned into an address we are willing to open. `lookUp` also checks that the site exists. */
export async function publicSiteUrl(typed: string, o: { lookUp?: boolean; /** "link" when it is only where people should go, and nothing is read there. */ as?: "site" | "link" } = {}): Promise<string> {
  const link = o.as === "link", field = link ? "link" : "url";
  const trimmed = typed.trim().replace(/^['"<]+|['">]+$/g, "");
  const url = cleanUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  if (!url || !hostOf(url).includes(".") || (link && /^@|\s/.test(trimmed))) throw new UserError(link ? "That does not look like a link. Copy it from your browser or your profile, such as instagram.com/yourname." : "That does not look like a website address. Try something like yourshop.com.", field);
  try { assertPublicUrl(url); } catch { throw new UserError(link ? "Use a link that is open to everyone on the internet." : "We can only read websites that are open to everyone on the internet.", field); }
  if (o.lookUp) { try { await assertPublicHost(url); } catch { throw new UserError(`We could not find ${link ? "" : "a website at "}${hostOf(url)}. Check the spelling and try again.`, field); } }
  return url;
}

/** Our own address, when services on the internet can reach it. Null on a laptop, where we ask for results instead of waiting to be told. */
export const publicOrigin = (appUrl: string): string | null => (isPublicUrl(appUrl) ? new URL(appUrl).origin : null);
