import "server-only";
import { cookies, headers } from "next/headers";
import { decodeLocale, LOCALE_COOKIE, localeDefaults } from "@/lib/locale.ts";
import { rpc } from "./rpc.ts";

/** Makes the first workspace for a new person, with them as owner. Safe to call twice: the database keeps it to one. */
export async function createFirstWorkspace(userId: string): Promise<string> {
  const [jar, head] = [await cookies(), await headers()];
  const d = localeDefaults({ browser: decodeLocale(jar.get(LOCALE_COOKIE)?.value), countryHeader: head.get("x-vercel-ip-country"), acceptLanguage: head.get("accept-language") });
  return rpc("create_first_workspace", {
    p_user: userId, p_name: "My business", p_currency: d.currency, p_timezone: d.timeZone, p_settings: { country: d.country, language: d.language },
  });
}
