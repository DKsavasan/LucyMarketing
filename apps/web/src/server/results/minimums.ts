import "server-only";
import type { Platform } from "@marketone/core";
import { rulesFor } from "@/server/connectors.ts";
import { rateOn } from "./reference.ts";

/** Least one audience may spend a day on a platform, from platform_rules, in the given currency. */
export async function minimumBudget(platform: Platform, currency: string, date: string): Promise<number> {
  const rules = (await rulesFor(platform)).filter((r) => r.field === "group.dailyBudget" && r.kind === "min_value" && (!r.effectiveFrom || r.effectiveFrom <= date));
  let least = 0;
  for (const r of rules) {
    const min = Number(r.params.min), from = typeof r.params.currency === "string" ? r.params.currency : currency;
    const rate = await rateOn(from, currency, date);
    if (Number.isFinite(min) && rate !== null) least = Math.max(least, Math.ceil(min * rate * 100 - 1e-6) / 100);
  }
  return least;
}
