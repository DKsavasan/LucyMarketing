import countryToCurrency from "country-to-currency";

/** Written by the sign-in pages, so the first workspace starts with the person's own time zone, country and currency. */
export const LOCALE_COOKIE = "mo_locale";
export interface BrowserLocale { timeZone: string; language: string }
export interface LocaleDefaults { timeZone: string; country: string | null; currency: string; language: string }

export function encodeLocale(l: BrowserLocale): string { return encodeURIComponent(JSON.stringify(l)); }
export function decodeLocale(raw: string | undefined): Partial<BrowserLocale> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw.startsWith("%") ? decodeURIComponent(raw) : raw) as Record<string, unknown>;
    return { timeZone: typeof v.timeZone === "string" ? v.timeZone : undefined, language: typeof v.language === "string" ? v.language : undefined };
  } catch { return {}; }
}

function canonicalZone(zone: string | undefined): string | null {
  if (!zone) return null;
  try { return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone; } catch { return null; }
}

function regionOf(language: string | undefined): string | null {
  if (!language) return null;
  try { return new Intl.Locale(language).region ?? null; } catch { return null; }
}

let zones: Map<string, string> | undefined;
/** Country for a time zone, from the language data built into the runtime rather than a list kept here. */
export function countryOfZone(zone: string): string | null {
  if (!zones) {
    zones = new Map();
    for (const code of Object.keys(countryToCurrency)) {
      try {
        const locale = new Intl.Locale(`und-${code}`) as Intl.Locale & { getTimeZones?: () => string[] | undefined };
        for (const z of locale.getTimeZones?.() ?? []) {
          const canonical = canonicalZone(z);
          if (canonical && !zones.has(canonical)) zones.set(canonical, code);
        }
      } catch { /* not a region this runtime knows */ }
    }
  }
  return zones.get(canonicalZone(zone) ?? "") ?? null;
}

/**
 * How a workspace writes its dates. The words stay English, the order is the country's: "Dec 13" or "13 Dec". Worked out on the server and handed
 * to the browser, so both always write the same.
 */
export function dateLocale(i: { country?: unknown; language?: unknown; timeZone: string }): "en-US" | "en-GB" {
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined), country = text(i.country) ?? regionOf(text(i.language)) ?? countryOfZone(i.timeZone) ?? "US";
  try {
    const local = new Intl.Locale(`und-${country}`).maximize().language, parts = new Intl.DateTimeFormat(`${local}-${country}`, { day: "numeric", month: "long", timeZone: "UTC" }).formatToParts(0).map((p) => p.type);
    return parts.indexOf("day") < parts.indexOf("month") ? "en-GB" : "en-US";
  } catch { return "en-US"; }
}

/** The host's own country header wins, then the time zone, then the browser language. */
export function localeDefaults(i: { browser: Partial<BrowserLocale>; countryHeader?: string | null; acceptLanguage?: string | null }): LocaleDefaults {
  const timeZone = canonicalZone(i.browser.timeZone) ?? "UTC";
  const accepted = i.acceptLanguage?.split(",")[0]?.split(";")[0]?.trim();
  const language = i.browser.language ?? (accepted && accepted !== "*" ? accepted : "en");
  const header = i.countryHeader && /^[A-Z]{2}$/.test(i.countryHeader) ? i.countryHeader : null;
  const country = header ?? countryOfZone(timeZone) ?? regionOf(i.browser.language) ?? regionOf(accepted);
  const currency = (country && (countryToCurrency as Record<string, string>)[country]) || "USD";
  return { timeZone, country, currency, language };
}
