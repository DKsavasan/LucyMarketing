import type { Platform } from "@marketone/core";

export interface BudgetRow { groupId: string; platform: Platform; daily: number; min: number }
export interface BudgetFit { rows: BudgetRow[]; changed: { groupId: string; platform: Platform; from: number; to: number }[]; short: number }

const decimalsOf = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
export function roundMoney(amount: number, currency: string, how: "nearest" | "up" = "nearest"): number {
  const p = 10 ** decimalsOf(currency);
  const n = Number((amount * p).toPrecision(12));
  return (how === "up" ? Math.ceil(n) : Math.round(n)) / p;
}
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: Number.isInteger(amount) ? 0 : undefined, minimumFractionDigits: Number.isInteger(amount) ? 0 : undefined }).format(amount);

/**
 * Lifts every budget that is below its platform's minimum by taking from budgets with room to spare, so the daily total stays what was approved.
 * When there is not enough room nothing is changed and `short` says how much is missing.
 */
export function fitMinimums(rows: BudgetRow[], currency: string): BudgetFit {
  const active = rows.filter((r) => r.daily > 0);
  const need = active.reduce((s, r) => s + Math.max(0, r.min - r.daily), 0);
  if (need <= 1e-9) return { rows, changed: [], short: 0 };
  const room = active.reduce((s, r) => s + Math.max(0, r.daily - r.min), 0);
  if (room + 1e-9 < need) return { rows, changed: [], short: roundMoney(need - room, currency, "up") };
  const total = active.reduce((s, r) => s + r.daily, 0);
  const next = rows.map((r) => ({ ...r, daily: r.daily <= 0 ? r.daily : r.daily < r.min ? roundMoney(r.min, currency, "up") : Math.max(r.min, roundMoney(r.daily - (need * (r.daily - r.min)) / room, currency)) }));
  // Rounding leftovers come off the row with the most room
  const drift = next.reduce((s, r) => s + (r.daily > 0 ? r.daily : 0), 0) - total;
  const donor = next.filter((r) => r.daily > 0).sort((a, b) => (b.daily - b.min) - (a.daily - a.min))[0];
  if (donor && donor.daily - drift >= donor.min) donor.daily = roundMoney(donor.daily - drift, currency);
  const changed = next.flatMap((r, i) => (Math.abs(r.daily - rows[i]!.daily) > 1e-9 ? [{ groupId: r.groupId, platform: r.platform, from: rows[i]!.daily, to: r.daily }] : []));
  return { rows: next, changed, short: 0 };
}

/** Shares the budgets of platforms that were left out between the ones that stay, group by group first. */
export function shareOut(rows: BudgetRow[], gone: Platform[], currency: string): BudgetRow[] {
  const kept = rows.filter((r) => !gone.includes(r.platform) && r.daily > 0);
  if (!kept.length) return rows.filter((r) => !gone.includes(r.platform));
  const extra = new Map(kept.map((r) => [r, 0]));
  let loose = 0;
  for (const r of rows.filter((x) => gone.includes(x.platform) && x.daily > 0)) {
    const same = kept.filter((k) => k.groupId === r.groupId);
    const sum = same.reduce((s, k) => s + k.daily, 0);
    if (!same.length) { loose += r.daily; continue; }
    for (const k of same) extra.set(k, extra.get(k)! + (r.daily * k.daily) / sum);
  }
  const sum = kept.reduce((s, k) => s + k.daily, 0);
  return kept.map((k) => ({ ...k, daily: roundMoney(k.daily + extra.get(k)! + (loose * k.daily) / sum, currency) }));
}
