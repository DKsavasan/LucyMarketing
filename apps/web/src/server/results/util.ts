import type { Json } from "@marketone/core/db";

export const asJson = (value: unknown) => (value ?? {}) as NonNullable<Json>;
export const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export function groupBy<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of items) { const k = key(item), list = out.get(k); if (list) list.push(item); else out.set(k, [item]); }
  return out;
}
export const sum = (values: Iterable<number | null | undefined>): number => { let total = 0; for (const v of values) total += v ?? 0; return total; };
