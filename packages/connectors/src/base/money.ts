/** How many decimals a currency uses, from the runtime's own currency data. */
export const currencyDecimals = (currency: string): number => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** A plain amount with the right number of decimals: 25.5 in USD, 2500 in JPY. */
export const amount = (value: number, currency: string): number => Number(value.toFixed(currencyDecimals(currency)));
/** The amount as reports print it: "25.50". */
export const amountText = (value: number, currency: string): string => value.toFixed(currencyDecimals(currency));
/** Cents, kurus, yen: the smallest unit of the currency. */
export const minorUnits = (value: number, currency: string, decimals = currencyDecimals(currency)): number => Math.round(value * 10 ** decimals);
/** Millionths, the unit Snapchat, Reddit and X use. */
export const micros = (value: number): number => Math.round(value * 1_000_000);
