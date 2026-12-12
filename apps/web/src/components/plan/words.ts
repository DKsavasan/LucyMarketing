import type { AdFormat, AudienceTargeting, CampaignPlan } from "@marketone/core";
import { money, number } from "@marketone/ui";

/** Small wording helpers shared by the planning screens. */

export const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const listOf = (items: readonly string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export const FORMATS: { value: AdFormat; label: string; detail: string }[] = [
  { value: "image", label: "Images", detail: "One picture with your words on it" },
  { value: "carousel", label: "Carousels", detail: "A few pictures people swipe through" },
  { value: "video", label: "Videos", detail: "Short clips with sound and captions" },
  { value: "text", label: "Text posts", detail: "Words only, where a platform takes them" },
];
export const formatWords = (formats: readonly AdFormat[]) => {
  const words = FORMATS.filter((f) => formats.includes(f.value)).map((f) => f.label.toLowerCase());
  const line = listOf(words);
  return line ? line[0]!.toUpperCase() + line.slice(1) : "";
};

const regionName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? code; } catch { return code; } };
export const countryName = regionName;

const ages = (t: AudienceTargeting) => (t.ageMin <= 18 && t.ageMax >= 65 ? "Adults of any age" : t.ageMax >= 65 ? `${t.ageMin} and older` : `${t.ageMin} to ${t.ageMax} years old`);
const genders = (t: AudienceTargeting) => (t.genders.length === 1 && t.genders[0] === "female" ? "women" : t.genders.length === 1 && t.genders[0] === "male" ? "men" : null);
/** "25 to 44 years old, women, in Brighton and Hove" */
export function whoLine(t: AudienceTargeting): string {
  const places = t.cities.length ? t.cities : t.countries.map(regionName);
  const shown = places.length > 3 ? [...places.slice(0, 2), `${places.length - 2} more places`] : places;
  return [ages(t), genders(t), shown.length ? `in ${listOf(shown)}` : null].filter(Boolean).join(", ");
}

/** The address without the parts nobody reads. */
export function shortUrl(url: string): string {
  try { const u = new URL(url); return `${u.hostname.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "")}`; } catch { return url; }
}
/** Accepts "example.com/page" the way people type it. */
export const withProtocol = (text: string) => { const t = text.trim(); return !t || /^https?:\/\//i.test(t) ? t : `https://${t}`; };

const PROMOTED = new Set<CampaignPlan["promoted"]["kind"]>(["product", "offer", "page", "event", "app", "brand"]);
export const promotedKind = (kind: string): CampaignPlan["promoted"]["kind"] => (PROMOTED.has(kind as never) ? (kind as CampaignPlan["promoted"]["kind"]) : "product");

/** A round step for moving money: one of 1, 2 or 5 times a power of ten, about a hundredth of the whole. */
export function moneyStep(total: number): number {
  if (!(total > 0)) return 1;
  const rough = total / 100, power = 10 ** Math.floor(Math.log10(rough)), lead = rough / power;
  return Math.max(1, (lead < 1.5 ? 1 : lead < 3.5 ? 2 : lead < 7.5 ? 5 : 10) * power);
}
export const costRange = (low: number, high: number, currency: string) => (money(low, currency) === money(high, currency) ? money(low, currency) : `${money(low, currency)} to ${money(high, currency)}`);
export const countRange = (low: number, high: number) => (low === high ? number(low, { compact: true }) : `${number(low, { compact: true })} to ${number(high, { compact: true })}`);

/** "OUTCOME_SALES" and "WEB_CONVERSIONS" as a person would write them. */
export const objectiveWords = (objective: string) => { const t = objective.replace(/^OUTCOME_/, "").replace(/_/g, " ").toLowerCase(); return t ? t[0]!.toUpperCase() + t.slice(1) : objective; };

/** A daily amount the way people say it: pence only when they matter. */
export const perDay = (amount: number, currency: string) => `${money(amount >= 10 ? Math.round(amount) : amount, currency)} a day`;

/** What is wrong with a page someone typed, or null when it can be used. Empty is fine. */
export function pageProblem(text: string): string | null {
  if (!text.trim()) return null;
  try { if (/^[^\s]+\.[^\s.]{2,}$/.test(new URL(withProtocol(text)).hostname)) return null; } catch { /* not an address */ }
  return "That is not a web address. Try something like example.com/page.";
}
