import "server-only";
import { requireCampaign, requireWorkspace } from "@/server/access.ts";
import { sourceFor } from "@/server/clock.ts";
import { connectionsFor } from "@/server/connectors.ts";
import { listCampaigns, pathFor, type CampaignSummary, type ListOptions } from "./campaigns.ts";
import { newCampaignFor, planScreenFor, type NewCampaign, type PlanScreen } from "./screen.ts";

export type { CampaignSummary, NewCampaign, PlanScreen };

/** /campaigns. Pass { templates: true } for saved templates and { archived: true } for what was put away. */
export async function campaignList(o: ListOptions = {}): Promise<CampaignSummary[]> {
  const { workspace } = await requireWorkspace();
  return listCampaigns(workspace, await sourceFor(workspace.id), o);
}

/** /campaigns/new: ideas for what to advertise, the goal chips and the product picker. Null before the brand has been read. */
export async function newCampaignScreen(): Promise<NewCampaign | null> {
  const { workspace, brand } = await requireWorkspace();
  if (!brand) return null;
  const connections = await connectionsFor(workspace.id);
  return newCampaignFor(workspace, brand, [...new Set(connections.filter((c) => c.status === "connected" || c.status === "expiring").map((c) => c.platform))]);
}

/** /campaigns/[id]/plan */
export async function planScreen(campaignId: string): Promise<PlanScreen> {
  const { workspace, campaign } = await requireCampaign(campaignId);
  return planScreenFor(workspace, campaign.id);
}

/** /campaigns/[id] sends people on to the step the campaign is at. */
export async function campaignRedirect(campaignId: string): Promise<string> {
  const { campaign } = await requireCampaign(campaignId);
  return pathFor(campaign);
}
