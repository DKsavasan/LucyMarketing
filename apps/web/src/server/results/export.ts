import type { CsvCell } from "./csv.ts";
import type { Column, Numbers, ResultsView } from "./types.ts";

const unit = (c: Column, currency: string) => (c.format === "money" ? ` (${currency})` : c.format === "percent" ? " (%)" : c.format === "seconds" ? " (seconds)" : "");
/** Shares are written as percentages, because that is how the screen shows them. */
const value = (c: Column, n: Numbers | null): CsvCell => { const v = n?.[c.key]; return typeof v === "number" ? (c.format === "percent" ? v * 100 : v) : (v ?? null); };

/** The table on screen, row by row: a heading line, every row, then the total. */
export function* exportRows(v: ResultsView): Generator<CsvCell[]> {
  const { columns, rows, kind } = v.table, compare = !!v.previousRange, billed = rows.some((r) => r.billed), ads = kind === "ads", made = v.examples ? [true] : [];
  const name = { campaigns: "Campaign", groups: "Audience", ads: "Ad", platforms: "Platform" }[kind];
  yield [name, ...(ads ? ["Belongs to", "Format"] : []), "Status", "Label", ...columns.flatMap((c) => { const label = `${c.label}${unit(c, v.currency)}`; return compare ? [label, `${label}, period before`] : [label]; }), ...(billed ? ["Spend as billed", "Billed in"] : []), ...(ads ? ["Test panel score"] : []), "From", "To", "Final", ...(v.examples ? ["Made-up example"] : [])];
  const cells = (now: Numbers, was: Numbers | null) => columns.flatMap((c) => (compare ? [value(c, now), value(c, was)] : [value(c, now)]));
  for (const r of rows) yield [r.name, ...(ads ? [r.context, r.format] : []), r.statusWord, r.label?.label, ...cells(r.numbers, r.previous), ...(billed ? [r.billed?.spend, r.billed?.currency] : []), ...(ads ? [r.judgeScore] : []), v.range.since, v.range.until, r.isFinal, ...made];
  yield ["Total", ...(ads ? ["", ""] : []), "", "", ...cells(v.table.total, v.previousTotals), ...(billed ? ["", ""] : []), ...(ads ? [""] : []), v.range.since, v.range.until, v.trend.firstOpenDay === null, ...made];
}
