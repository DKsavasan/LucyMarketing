import { currencyDigits, splitWithFloors, type Platform } from "@marketone/core";

export interface Allocation { groupId: string; platform: Platform; daily: number }
export interface BudgetChange { groupId: string; platform: Platform; from: number; to: number }

/**
 * Changes what one platform (or one audience on it) spends a day, sharing the change by what each audience spends now.
 * Works in whole cents so the parts always add up, and never takes a budget below its minimum. Null when it cannot be done.
 */
export function changeBudget(rows: readonly Allocation[], i: { platform: Platform; groupId?: string | null; delta: number; currency: string; minPerGroup?: number }): BudgetChange[] | null {
  const scale = 10 ** currencyDigits(i.currency);
  const own = rows.filter((r) => r.platform === i.platform && (!i.groupId || r.groupId === i.groupId) && (r.daily > 0 || i.groupId));
  if (own.length === 0) return null;
  const now = own.map((r) => Math.round(r.daily * scale));
  const total = now.reduce((a, b) => a + b, 0) + Math.round(i.delta * scale);
  const floor = Math.ceil((i.minPerGroup ?? 0) * scale);
  // A budget already under the minimum is left where it is rather than blocking the change
  const floors = now.map((v) => Math.min(v, floor));
  if (total < floors.reduce((a, b) => a + b, 0) || total <= 0) return null;
  const next = splitWithFloors(total, own.map((_, n) => ({ weight: now[n] || 1, floor: floors[n]! })));
  return own.map((r, n) => ({ groupId: r.groupId, platform: r.platform, from: r.daily, to: next[n]! / scale })).filter((c) => c.from !== c.to);
}

export const platformTotal = (rows: readonly Allocation[], platform: Platform, groupId?: string | null) =>
  rows.filter((r) => r.platform === platform && (!groupId || r.groupId === groupId)).reduce((sum, r) => sum + r.daily, 0);
