import { convert, type UsdRates } from "./fx.ts";

/*
 * Which currency an amount was typed in. "$300" in an account that is kept in pounds is not £300, so it is converted and the person is told.
 * Plain code without a database, because the page reads along while someone types.
 */

/** The sign or word as typed, and the currency when something around it names one: "US$300", "$300 CAD", "300 Canadian dollars". */
export interface Written { sign: string; named: string | null }

const USUAL: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR", "¥": "JPY", "₺": "TRY", "₹": "INR", "₩": "KRW" };
const WORDS: [RegExp, string][] = [[/^dollars?$/, "$"], [/^pounds?$/, "£"], [/^euros?$/, "€"], [/^(?:tl|lira)$/, "₺"]];
const LETTERS: Record<string, string> = { US: "USD", A: "AUD", AU: "AUD", C: "CAD", CA: "CAD", NZ: "NZD", HK: "HKD", S: "SGD", SG: "SGD", R: "BRL", MX: "MXN", NT: "TWD" };
const PLACES: Record<string, string> = { us: "USD", american: "USD", australian: "AUD", canadian: "CAD", "new zealand": "NZD", "hong kong": "HKD", singapore: "SGD", mexican: "MXN", british: "GBP", turkish: "TRY" };
export const PLACE_WORDS = Object.keys(PLACES).join("|").replaceAll(" ", "\\s+");
const CODE = /^\s*(usd|eur|gbp|try|aud|cad|nzd|sgd|hkd|jpy|inr|chf|sek|nok|dkk|pln|mxn|brl)\b/i;

/** `before` and `after` are what stands around the amount, `place` a word such as "Canadian" in front of the sign. */
export function writtenAs(sign: string, o: { before: string; after: string; place?: string }): Written | null {
  // "try £300" starts with a verb; the currency is written TRY
  if (/^try$/i.test(sign) && sign !== "TRY") { const unit = /^\s*([$€£¥₺₹₩]|dollars?|euros?|pounds?|lira|tl\b)/i.exec(o.after)?.[1]; return unit ? { sign: unit, named: null } : null; }
  const code = CODE.exec(o.after)?.[1], letters = /^[$£]$/.test(sign) ? /(?:^|[^A-Za-z])([A-Z]{1,2})$/.exec(o.before)?.[1] : undefined;
  return { sign, named: (o.place && PLACES[o.place.toLowerCase().replace(/\s+/g, " ")]) || (code && code.toUpperCase()) || (letters && LETTERS[letters]) || null };
}

const symbolOf = (currency: string) => { try { return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")?.value ?? ""; } catch { return ""; } };
/** A sign that several countries share means the one the account is kept in, when that is one of them. */
export function currencyOf(w: Written, own: string): string {
  if (w.named) return w.named;
  const word = w.sign.toLowerCase(), symbol = USUAL[word] ? word : WORDS.find(([re]) => re.test(word))?.[1];
  return !symbol ? word.toUpperCase() : symbolOf(own).endsWith(symbol) ? own : USUAL[symbol]!;
}

export interface InOwn { /** Null when there is no rate for it. */ amount: number | null; /** The currency it was typed in, when that is another one. */ from: string | null }
export function inOwn(amount: number, w: Written | null, own: string, rates: UsdRates): InOwn {
  const from = w && currencyOf(w, own);
  if (!from || from === own) return { amount, from: null };
  const here = convert(amount, from, own, rates);
  return { amount: here === null ? null : here >= 20 ? Math.round(here) : Math.round(here * 100) / 100, from };
}

const named = (amount: number, currency: string) => new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "name", minimumFractionDigits: 0, maximumFractionDigits: 2 }).formatToParts(amount);
/** "300 US dollars". With the name, because two currencies can share a sign. */
export const inWords = (amount: number, currency: string): string => { try { return named(amount, currency).map((p) => p.value).join(""); } catch { return `${amount} ${currency}`; } };
/** "British pounds" */
export const currencyName = (currency: string): string => { try { return named(2, currency).find((p) => p.type === "currency")?.value ?? currency; } catch { return currency; } };
