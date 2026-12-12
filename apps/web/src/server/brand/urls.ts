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

/** What the person typed, turned into an address we are willing to open. `lookUp` also checks that the site exists. */
export async function publicSiteUrl(typed: string, o: { lookUp?: boolean } = {}): Promise<string> {
  const trimmed = typed.trim().replace(/^['"<]+|['">]+$/g, "");
  const url = cleanUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  if (!url || !hostOf(url).includes(".")) throw new UserError("That does not look like a website address. Try something like yourshop.com.", "url");
  try { assertPublicUrl(url); } catch { throw new UserError("We can only read websites that are open to everyone on the internet.", "url"); }
  if (o.lookUp) { try { await assertPublicHost(url); } catch { throw new UserError(`We could not find a website at ${hostOf(url)}. Check the spelling and try again.`, "url"); } }
  return url;
}

/** Our own address, when services on the internet can reach it. Null on a laptop, where we ask for results instead of waiting to be told. */
export const publicOrigin = (appUrl: string): string | null => (isPublicUrl(appUrl) ? new URL(appUrl).origin : null);
