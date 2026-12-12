import type { SimRow } from "../types.ts";

/** Adds up rows that fall into one platform bucket, for example 55-64 and 65+ where a platform only has 55 and over. */
export function groupRows(rows: SimRow[], bucketOf: (value: string) => string): SimRow[] {
  const out = new Map<string, SimRow>();
  for (const row of rows) {
    const breakdownValue = row.breakdownValue === null ? null : bucketOf(row.breakdownValue);
    const key = [row.externalId, row.date, row.hour, breakdownValue].join("|");
    const sum = out.get(key);
    if (!sum) { out.set(key, { ...row, breakdownValue }); continue; }
    for (const [k, v] of Object.entries(row)) {
      const field = k as keyof SimRow;
      if (typeof v === "number" && field !== "hour") (sum as unknown as Record<string, number>)[field] = (sum[field] as number) + v;
    }
  }
  return [...out.values()];
}

export const ratio = (top: number, bottom: number): number => (bottom > 0 ? top / bottom : 0);
