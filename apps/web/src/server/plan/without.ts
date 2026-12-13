import "server-only";
import type { CampaignPlan, Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { ok, serviceDb } from "@/server/db.ts";
import { daysOf, outlook } from "./compute.ts";
import { loadPlanInputs } from "./inputs.ts";
import { afterEdit } from "./last-time.ts";
import { planOf } from "./save.ts";
import type { PlanInputs } from "./types.ts";

/** These talk about how the old budget was split, which no longer holds. */
const ABOUT_THE_SPLIT = new Set(["small_budget", "slow_learning", "too_early"]);

/** The plan without platforms it no longer runs on. The ones that stay keep their proportions and share `total`. */
export function planWithout(plan: CampaignPlan, gone: readonly Platform[], total: number, inputs: PlanInputs): CampaignPlan {
  const stay = plan.platforms.filter((p) => !gone.includes(p.platform)), days = daysOf(plan), before = stay.reduce((n, p) => n + p.dailyBudget, 0);
  if (!stay.length || stay.length === plan.platforms.length) return plan;
  const platforms = stay.map((p) => ({ ...p, dailyBudget: ((before > 0 ? p.dailyBudget / before : 1 / stay.length) * total) / days }));
  const spend = platforms.map((p) => ({ platform: p.platform, name: inputs.platforms.find((x) => x.platform === p.platform)?.name ?? p.platform, amount: p.dailyBudget * days }));
  // An estimate that was made from published averages stays one. This campaign's own first days would tilt it
  const { expect } = outlook(plan.expect.basis === "benchmarks" ? { ...inputs, history: {} } : inputs, { goal: plan.goal, spend, totalBudget: total, productId: plan.promoted.productId ?? null, targetCost: plan.successTarget.value });
  return { ...plan, platforms, totalBudget: total, expect, learned: afterEdit(plan.learned, "choice"), warnings: plan.warnings.filter((w) => !ABOUT_THE_SPLIT.has(w.code) && !(w.platform && gone.includes(w.platform))) };
}

/** Takes platforms out of the saved plan of a campaign that was sent, so the plan shows what really runs. Without a total the others share what there was. */
export async function dropFromPlan(i: { workspaceId: string; campaignId: string; platforms: readonly Platform[]; total?: number }): Promise<void> {
  const db = serviceDb(), campaign = ok(await db.from("campaigns").select("brand_id, currency, plan").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle()), plan = campaign && planOf(campaign);
  if (!plan || !plan.platforms.some((p) => i.platforms.includes(p.platform))) return;
  const inputs = await loadPlanInputs({ workspaceId: i.workspaceId, brandId: campaign.brand_id, currency: campaign.currency });
  ok(await db.from("campaigns").update({ plan: planWithout(plan, i.platforms, i.total ?? plan.totalBudget, inputs) as unknown as NonNullable<Json> }).eq("id", i.campaignId).eq("workspace_id", i.workspaceId));
}
