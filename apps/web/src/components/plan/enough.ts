import type { Platform } from "@marketone/core";
import { previewPlan } from "@/server/plan/change.ts";
import type { PlanInputs, PlanState } from "@/server/plan/types.ts";

const round = (n: number) => { const step = n < 200 ? 5 : n < 2_000 ? 10 : n < 20_000 ? 100 : 1_000; return Math.ceil(n / step) * step; };

/** The smallest round total that really pays for these platforms and everyone in the plan. Tried against the planner, so a button that offers it keeps its word. */
export function enoughFor(state: PlanState, inputs: PlanInputs, platforms: Platform[]): number | null {
  const at = (totalBudget: number) => previewPlan(state, { platforms, totalBudget }, inputs);
  try {
    const least = Math.max(previewPlan(state, { platforms }, inputs).totalForEverything, state.plan.totalBudget);
    for (let times = 1; times <= 4; times += 0.1) {
      const total = round(least * times);
      if (total <= state.plan.totalBudget) continue;
      const next = at(total);
      if (platforms.every((p) => next.byPlatform.some((b) => b.platform === p)) && next.plan.groups.every((g) => g.budgetShare > 0)) return total;
    }
  } catch { /* nothing to offer */ }
  return null;
}
