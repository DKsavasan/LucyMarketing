"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { formatDay, formatRange, type DateRange } from "./dates.ts";

const Locale = createContext("en-US");
/** Everything inside writes its dates the way people in this place do: "Dec 13" or "13 Dec". */
export function DatesProvider({ locale, children }: { locale: string; children: ReactNode }) {
  return <Locale value={locale}>{children}</Locale>;
}

export interface Dates { day: (day: string, options?: Intl.DateTimeFormatOptions) => string; range: (range: DateRange) => string }
export function useDates(): Dates {
  const locale = useContext(Locale);
  return useMemo(() => ({ day: (day, options) => formatDay(day, options, locale), range: (range) => formatRange(range, locale) }), [locale]);
}
/** The same for parts of a page that are drawn on the server. */
export const DayRange = (range: DateRange): ReactNode => useDates().range(range);
