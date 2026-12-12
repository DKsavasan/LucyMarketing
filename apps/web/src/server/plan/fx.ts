/** Units of each currency for one US dollar. Plain data, so it can travel to the browser with the plan screen. */
export type UsdRates = Record<string, number>;

/** Latest rate per currency from fx_rates rows, whichever way round each row is stored. */
export function usdRates(rows: { base: string; quote: string; date: string; rate: number }[]): UsdRates {
  const latest = new Map<string, { date: string; rate: number }>();
  const keep = (currency: string, date: string, rate: number) => {
    const seen = latest.get(currency);
    if (!seen || seen.date < date) latest.set(currency, { date, rate });
  };
  for (const row of rows) {
    if (row.base === "USD") keep(row.quote, row.date, Number(row.rate));
    else if (row.quote === "USD") keep(row.base, row.date, 1 / Number(row.rate));
  }
  return { ...Object.fromEntries([...latest].map(([currency, r]) => [currency, r.rate])), USD: 1 };
}

/** Null when the app has no rate for one of the two, so callers can say so instead of guessing. */
export function convert(amount: number, from: string | null | undefined, to: string, rates: UsdRates): number | null {
  const source = from ?? "USD";
  if (source === to) return amount;
  const a = rates[source], b = rates[to];
  return a && b ? (amount / a) * b : null;
}

/** Rounds to a number a person would type, such as 125 or 1,250. */
export function niceAmount(value: number): number {
  if (!(value > 0)) return 0;
  const step = 5 * 10 ** (Math.floor(Math.log10(value)) - 2);
  const rounded = Math.round(value / step) * step;
  return value >= 20 ? Math.round(rounded) : Math.round(rounded * 100) / 100;
}
