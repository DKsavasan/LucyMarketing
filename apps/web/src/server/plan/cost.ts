import "server-only";
import { CampaignSize, type CampaignPlan, type ModelTask } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, serviceDb } from "@/server/db.ts";
import { generationSettings } from "@/server/generation/settings.ts";
import { cached } from "@/server/reference.ts";
import { rpc } from "@/server/rpc.ts";
import { estimateCost, type CostEstimate, type Prices, type Workload } from "./estimate.ts";

/** What `estimateCost` needs besides the plan. Plain data, so the plan screen can keep the estimate live while something is dragged. */
export interface CostInputs { prices: Prices; bySize: Record<CampaignPlan["size"], { work: Workload; campaignCapUsd: number }>; monthLeftUsd: number; spentUsd: number }

const prices = () => cached("plan:prices", async (): Promise<Prices> => {
  const rows = must(await serviceDb().from("model_registry").select("task, price").eq("enabled", true));
  return Object.fromEntries(rows.map((r) => {
    const p = (r.price ?? {}) as { unit?: unknown; input?: unknown; output?: unknown };
    return [r.task as ModelTask, { unit: String(p.unit ?? ""), ...(Number.isFinite(Number(p.input)) ? { input: Number(p.input) } : {}), ...(Number.isFinite(Number(p.output)) ? { output: Number(p.output) } : {}) }];
  }));
});

const positive = (json: unknown, key: string): number | null => { const v = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>)[key] : null; return typeof v === "number" && v > 0 ? v : null; };

/** The limits are read in the order the spending check uses: this campaign's own, the workspace's, then the usual one for its size. */
export async function loadCostInputs(workspace: Pick<Row<"workspaces">, "id" | "settings" | "monthly_generation_cap_usd">, campaign: Pick<Row<"campaigns">, "id" | "advanced">): Promise<CostInputs> {
  const [known, [spend]] = await Promise.all([prices(), rpc("generation_spend", { p_workspace: workspace.id, p_campaign: campaign.id })]);
  const cap = positive(campaign.advanced, "generationCapUsd") ?? positive(workspace.settings, "campaignGenerationCapUsd");
  return {
    prices: known, spentUsd: Number(spend?.campaign_total ?? 0), monthLeftUsd: Math.max(0, Number(workspace.monthly_generation_cap_usd) - Number(spend?.workspace_month ?? 0)),
    bySize: Object.fromEntries(CampaignSize.options.map((size) => {
      const s = generationSettings(workspace, size);
      return [size, { campaignCapUsd: cap ?? s.campaignCapUsd, work: { conceptsPerGroup: s.conceptsPerGroup, sparePerGroup: s.sparePerGroup, videosPerGroup: s.videosPerGroup, maxVideoSeconds: s.maxVideoSeconds, carouselFrames: s.carouselFrames, panelSize: s.panelSize, criticRetries: s.criticRetries } }];
    })) as CostInputs["bySize"],
  };
}
export const costOfPlan = (plan: CampaignPlan, c: CostInputs): CostEstimate => estimateCost({ plan, prices: c.prices, work: c.bySize[plan.size].work, campaignCapUsd: c.bySize[plan.size].campaignCapUsd, monthLeftUsd: c.monthLeftUsd });
