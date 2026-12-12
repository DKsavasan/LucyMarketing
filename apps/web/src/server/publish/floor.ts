import type { RuleRow } from "@marketone/connectors";
import { convert, type UsdRates } from "@/server/plan/fx.ts";
import { roundMoney } from "./budgets.ts";

/** A rule about the least one audience may spend a day. */
export const isFloor = (r: RuleRow) => r.field === "group.dailyBudget" && r.kind === "min_value" && r.severity === "block";

/** The least one audience may spend a day on a platform, in the campaign's currency. Null when there is no rate to work it out with. */
export function floorOf(rules: RuleRow[], account: string, currency: string, rates: UsdRates, today: string): number | null {
  let floor = 0;
  for (const r of rules.filter((x) => isFloor(x) && (!x.effectiveFrom || x.effectiveFrom <= today))) {
    // Some platforms set their own round number for an account's currency, which wins over the converted one
    const own = (r.params.by_currency as Record<string, unknown> | undefined)?.[account];
    const from = typeof own === "number" ? account : typeof r.params.currency === "string" ? r.params.currency : account;
    const min = convert(typeof own === "number" ? own : Number(r.params.min), from, currency, rates);
    if (min === null) return null;
    floor = Math.max(floor, roundMoney(min, currency, "up"));
  }
  return floor;
}
