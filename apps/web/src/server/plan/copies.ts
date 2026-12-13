import "server-only";
import { addDays, type CampaignStatus } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import { sourceFor } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { computePlan, daysOf } from "./compute.ts";
import { loadPlanInputs } from "./inputs.ts";
import { startCampaign } from "./pipeline.ts";
import { connectionIds, draftOf, groupIdFor, loadSaved, planningOf, savePlan } from "./save.ts";

/** What a copy takes over. Audiences and platforms that are not kept are chosen again from the same request. */
export interface Keep { audiences: boolean; platforms: boolean; budget: boolean; advanced: boolean }
const EVERYTHING: Keep = { audiences: true, platforms: true, budget: true, advanced: true };
const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

async function copyPlan(i: { workspaceId: string; fromId: string; template: boolean; name?: string; keepAdvanced: boolean; createdBy: string | null }): Promise<{ campaignId: string }> {
  const db = serviceDb(), { campaign, saved } = await loadSaved(i.workspaceId, i.fromId);
  if (!saved) throw new UserError("This campaign has no plan to copy yet.");
  const [inputs, source] = await Promise.all([loadPlanInputs({ workspaceId: i.workspaceId, brandId: campaign.brand_id, currency: campaign.currency }), sourceFor(i.workspaceId)]);
  const { planning: _planning, archivedAt: _archived, budgetFrom: _budgetFrom, leftOut: _leftOut, ...advanced } = asObject(campaign.advanced);
  const name = i.name?.trim() || (i.template || campaign.is_template ? campaign.name : `${campaign.name} (copy)`).slice(0, 120);
  const copy = must(await db.from("campaigns").insert({
    workspace_id: i.workspaceId, brand_id: campaign.brand_id, name, goal: campaign.goal, status: "draft", is_template: i.template, request_text: campaign.request_text, currency: campaign.currency,
    duplicated_from: campaign.id, source, created_by: i.createdBy, advanced: (i.keepAdvanced ? advanced : {}) as NonNullable<Json>,
  }).select("id").single());
  try {
    const draft = draftOf(saved), fresh = new Map(draft.groups.map((g) => [g.id, groupIdFor(copy.id, g)]));
    const state = computePlan({
      ...draft, name, groups: draft.groups.map((g) => ({ ...g, id: fresh.get(g.id)! })),
      // A copy of a plan that already ran starts today and runs for as long as the original
      startsOn: inputs.today, endsOn: addDays(inputs.today, daysOf(saved.plan) - 1),
      chosen: { ...draft.chosen, groupShares: Object.fromEntries(Object.entries(draft.chosen.groupShares).flatMap(([id, v]) => (fresh.has(id) ? [[fresh.get(id)!, v]] : []))) },
      notes: draft.notes.filter((n) => n.code !== "dates_changed" && n.code !== "suggested_budget"),
    }, inputs);
    const result = await savePlan({ workspaceId: i.workspaceId, campaignId: copy.id, state, connections: connectionIds(inputs.platforms), statuses: ["draft"], status: i.template ? "draft" : "plan_ready", seen: null, asked: planningOf(campaign).asked });
    if (!result.ok) throw new Error(`Copy of ${i.fromId} could not be saved: ${result.reason}`);
  } catch (e) {
    ok(await db.from("campaigns").delete().eq("id", copy.id));
    throw e;
  }
  return { campaignId: copy.id };
}

export async function duplicate(i: { workspaceId: string; fromId: string; name?: string; keep?: Partial<Keep>; createdBy: string | null }): Promise<{ campaignId: string; planning: boolean }> {
  const keep = { ...EVERYTHING, ...i.keep }, { campaign, saved } = await loadSaved(i.workspaceId, i.fromId);
  if (saved && keep.audiences && keep.platforms && keep.budget) return { ...(await copyPlan({ workspaceId: i.workspaceId, fromId: i.fromId, template: false, name: i.name, keepAdvanced: keep.advanced, createdBy: i.createdBy })), planning: false };
  const request = campaign.request_text ?? (saved ? `Advertise ${saved.plan.promoted.title}` : campaign.name);
  return {
    ...(await startCampaign({ workspaceId: i.workspaceId, brandId: campaign.brand_id, request, goal: saved?.plan.goal ?? null, budget: keep.budget && saved ? saved.plan.totalBudget : null, productId: campaign.product_id, createdBy: i.createdBy })),
    planning: true,
  };
}
export const saveTemplate = (i: { workspaceId: string; fromId: string; name?: string; createdBy: string | null }) => copyPlan({ ...i, template: true, keepAdvanced: true });
export async function fromTemplate(i: { workspaceId: string; templateId: string; name?: string; createdBy: string | null }): Promise<{ campaignId: string }> {
  const template = ok(await serviceDb().from("campaigns").select("id").eq("id", i.templateId).eq("workspace_id", i.workspaceId).eq("is_template", true).maybeSingle());
  if (!template) throw new UserError("That template could not be found. It may have been removed.");
  return copyPlan({ workspaceId: i.workspaceId, fromId: i.templateId, template: false, name: i.name, keepAdvanced: true, createdBy: i.createdBy });
}

/* ---------- Putting away ---------- */

const BUSY: CampaignStatus[] = ["generating", "publishing"];
const RUNNING: CampaignStatus[] = ["live", "paused"];
/** Deletes a campaign that never ran. One that ran is only hidden from the list, because its results still count. */
export async function removeOrArchive(i: { workspaceId: string; campaignId: string }): Promise<{ removed: "deleted" | "archived" }> {
  const db = serviceDb(), campaign = await find(i);
  if (BUSY.includes(campaign.status as CampaignStatus)) throw new UserError(campaign.status === "publishing" ? "This campaign is being published. Wait until it is live, then end it." : "Your ads are being made. Wait until they are ready, then remove it.");
  if (!campaign.launched_at && !RUNNING.includes(campaign.status as CampaignStatus) && campaign.status !== "ended") {
    // A launch no ad of which may run is still there on the platforms, and nobody could switch it off once it is gone from here
    const { switchCampaign } = await import("@/server/publish/entities.ts");
    const { failed } = campaign.status === "failed" ? await switchCampaign(i, true) : { failed: [] };
    if (failed[0]) throw new UserError(`${failed[0].message} The campaign was not deleted.`);
    const gone = ok(await db.from("campaigns").delete().eq("id", campaign.id).eq("status", campaign.status).is("launched_at", null).select("id"));
    if (!gone?.length) throw new UserError("This campaign changed while you were removing it. Reload the page and try again.");
    return { removed: "deleted" };
  }
  if (RUNNING.includes(campaign.status as CampaignStatus)) throw new UserError("This campaign is still running or paused on your ad accounts. End it first, then archive it.");
  ok(await db.from("campaigns").update({ advanced: { ...asObject(campaign.advanced), archivedAt: new Date().toISOString() } as NonNullable<Json> }).eq("id", campaign.id));
  return { removed: "archived" };
}
export async function unarchive(i: { workspaceId: string; campaignId: string }): Promise<void> {
  const campaign = await find(i), { archivedAt: _at, ...advanced } = asObject(campaign.advanced);
  ok(await serviceDb().from("campaigns").update({ advanced: advanced as NonNullable<Json> }).eq("id", campaign.id));
}
async function find(i: { workspaceId: string; campaignId: string }): Promise<Row<"campaigns">> {
  const campaign = ok(await serviceDb().from("campaigns").select("*").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  return campaign;
}
export const isArchived = (campaign: Pick<Row<"campaigns">, "advanced">): boolean => typeof asObject(campaign.advanced).archivedAt === "string";
