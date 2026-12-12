import type { BrandCard, Positioning } from "@marketone/core";

const names = (type: "region" | "language") => { try { return new Intl.DisplayNames("en", { type }); } catch { return null; } };
const regions = names("region"), languages = names("language");
const of = (n: Intl.DisplayNames | null, code: string) => { try { return n?.of(code) ?? code; } catch { return code; } };
export const countryName = (code: string) => of(regions, code);
/** A country inside a sentence: "the United Kingdom", "France". */
export const placeName = (code: string) => { const name = countryName(code); return /^(United|Netherlands|Philippines|Czech Republic|Bahamas|Maldives|Dominican Republic|Central African)/.test(name) ? `the ${name}` : name; };
export const languageName = (code: string) => of(languages, code);

export const list = (items: string[], most = 3): string => {
  const shown = items.slice(0, most), rest = items.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${rest} more`;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
};
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const PRICE_TIERS: { value: Positioning["priceTier"]; label: string }[] = [
  { value: "budget", label: "Low cost" }, { value: "mid", label: "Mid-priced" }, { value: "premium", label: "Premium" }, { value: "luxury", label: "Luxury" }, { value: "unknown", label: "Not sure" },
];
export const BUSINESS_MODELS: { value: Positioning["businessModel"]; label: string }[] = [
  { value: "online_shop", label: "Online shop" }, { value: "software", label: "Software" }, { value: "local_service", label: "Local service" }, { value: "app", label: "App" }, { value: "lead_generation", label: "Enquiries and quotes" },
  { value: "marketplace", label: "Marketplace" }, { value: "media", label: "Media" }, { value: "nonprofit", label: "Non-profit" }, { value: "other", label: "Something else" },
];
export const FACT_KINDS: { value: string; label: string }[] = [
  { value: "review", label: "Reviews" }, { value: "rating", label: "Ratings" }, { value: "number", label: "Numbers" }, { value: "guarantee", label: "Guarantees" }, { value: "benefit", label: "Benefits" }, { value: "spec", label: "Details" }, { value: "price", label: "Prices" },
  { value: "offer", label: "Offers" }, { value: "delivery", label: "Delivery" }, { value: "returns", label: "Returns" }, { value: "press", label: "Press" }, { value: "customer", label: "Customers" }, { value: "award", label: "Awards" }, { value: "ingredient", label: "Ingredients" }, { value: "other", label: "Other" },
];

const ago = (() => { try { return new Intl.RelativeTimeFormat("en", { numeric: "auto" }); } catch { return null; } })();
/** "2 days ago", from a timestamp. Render it after mount or inside suppressHydrationWarning: it depends on the time now. */
export function since(iso: string, now = Date.now()): string {
  const s = (Date.parse(iso) - now) / 1000, a = Math.abs(s);
  const [n, unit] = a < 90 ? [0, "second"] : a < 5400 ? [s / 60, "minute"] : a < 129_600 ? [s / 3600, "hour"] : a < 2_592_000 ? [s / 86_400, "day"] : [s / 2_592_000, "month"];
  return unit === "second" ? "just now" : (ago?.format(Math.round(n as number), unit as Intl.RelativeTimeFormatUnit) ?? "");
}

/** The colour to fill with, and one that reads on top of it. */
export const primaryOf = (card: Pick<BrandCard, "colors">): string | null => (card.colors.find((c) => c.role === "primary") ?? card.colors.find((c) => c.role === "accent") ?? card.colors[0])?.hex ?? null;
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export const textOn = (hex: string): string => (luminance(hex) > 0.24 ? "#14181a" : "#ffffff");

const LINES: Record<string, string> = { name: "Business name", oneliner: "One sentence", whattheysell: "What you sell", whoitsfor: "Who it is for", voice: "How you sound", colors: "Colours", colours: "Colours", fonts: "Fonts", languages: "Languages", countries: "Countries", industry: "Industry", sector: "Industry", people: "People", logo: "Logo" };
/** The website reader names the line it was unsure about by its key; people read a label. */
export const lineName = (line: string): string => LINES[line.replace(/^card\./, "").split(".")[0]!.toLowerCase()] ?? line;
