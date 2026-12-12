/** Number formatting shared by every screen, so the same value always looks the same. */

const cache = new Map<string, Intl.NumberFormat>();
function formatter(locale: string | undefined, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale ?? ""}${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) cache.set(key, (f = new Intl.NumberFormat(locale, options)));
  return f;
}

export interface FormatOptions { locale?: string; compact?: boolean }

/** 6.1 -> $6.10, 1240 -> $1,240, 48200 compact -> $48.2K. Cents show under 100 unless the amount is whole. */
export function money(value: number | null | undefined, currency = "USD", { locale = "en-US", compact }: FormatOptions = {}): string {
  if (value == null || !Number.isFinite(value)) return "–";
  if (compact && Math.abs(value) >= 10_000) return formatter(locale, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(value);
  const whole = Math.abs(value) >= 100 || Number.isInteger(value);
  return formatter(locale, { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(value);
}

export function number(value: number | null | undefined, { locale = "en-US", compact }: FormatOptions = {}): string {
  if (value == null || !Number.isFinite(value)) return "–";
  if (compact && Math.abs(value) >= 10_000) return formatter(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value);
  return formatter(locale, { maximumFractionDigits: Math.abs(value) < 10 && !Number.isInteger(value) ? 1 : 0 }).format(value);
}

/** Takes a share: 0.0214 -> 2.1%. */
export function percent(share: number | null | undefined, { locale = "en-US", digits }: FormatOptions & { digits?: number } = {}): string {
  if (share == null || !Number.isFinite(share)) return "–";
  return formatter(locale, { style: "percent", maximumFractionDigits: digits ?? (Math.abs(share) < 0.1 ? 1 : 0) }).format(share);
}

export function currencySymbol(currency: string, locale = "en-US"): string {
  return formatter(locale, { style: "currency", currency, maximumFractionDigits: 0 }).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
