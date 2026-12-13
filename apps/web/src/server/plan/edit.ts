import "server-only";
import { AdCopy, Platform, type CampaignStatus } from "@marketone/core";
import type { Db, Json, Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { askForPhotos } from "@/server/brand/photo-state.ts";
import { countriesOf } from "@/server/brand/places.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { reportError } from "@/server/report.ts";
import { mustBeOpenToday } from "@/server/spending.ts";
import { advancedChoices, advancedOptions, mergeAdvanced, type AdvancedInput } from "./advanced.ts";
import { applyChange, type PlanChange } from "./change.ts";
import { computePlan, nowhereToRun } from "./compute.ts";
import { costOfPlan, loadCostInputs } from "./cost.ts";
import { toSavedPersona } from "./draft.ts";
import { formatUsd, type CostEstimate } from "./estimate.ts";
import { loadPlanInputs, platformRows } from "./inputs.ts";
import { connectionIds, draftOf, groupIdFor, loadSaved, planningOf, planOf, savePlan, type SavedPlan } from "./save.ts";
import { readSentence } from "./sentence.ts";
import type { PlanDraft, PlanInputs, PlanState } from "./types.ts";

/*
 * The work behind the plan actions, after the person's access to the workspace has been checked.
 */

export interface PlanResult { state: PlanState; status: CampaignStatus; cost: CostEstimate }
export type Edit = { workspaceId: string; campaignId: string };
const TRIES = 4;
const BUSY = "Someone else changed this plan at the same moment. Reload the page and try again.";

const WHOLE: CampaignStatus[] = ["plan_ready", "failed"];
/** Once ads exist, only things that do not change the ads themselves. */
const WITH_ADS: ReadonlySet<keyof PlanChange> = new Set(["name", "totalBudget", "startsOn", "endsOn", "landingUrl", "targetCost", "platforms", "platformShares", "groupShares"]);
export const canEdit = (status: string): "all" | "some" | "none" => (WHOLE.includes(status as CampaignStatus) ? "all" : status === "review" ? "some" : "none");

function refuse(status: string): never {
  if (status === "planning" || status === "draft") throw new UserError("Your plan is still being made. It will be ready in a few seconds.");
  if (status === "generating") throw new UserError("Your ads are being made from this plan. You can change the budget and dates as soon as they are ready.");
  if (status === "publishing") throw new UserError("This campaign is being published. Change it from Results once it is live.");
  throw new UserError("This campaign has already run, so its plan can no longer be changed. Change budgets from Results, or duplicate it to start from this plan.");
}

/** Reads the plan, changes it, works out the numbers and saves. Starts over when someone else saved in between. */
async function rework(job: Edit, edit: (draft: PlanDraft, inputs: PlanInputs, saved: SavedPlan) => PlanDraft | Promise<PlanDraft>, o: { needsAll: boolean; sets?: PlanChange }): Promise<PlanResult> {
  for (let i = 0; i < TRIES; i++) {
    const { campaign, saved } = await loadSaved(job.workspaceId, job.campaignId);
    const open = canEdit(campaign.status), before = planningOf(campaign).asked;
    if (open === "none" || !saved) refuse(campaign.status);
    if (open === "some" && o.needsAll) throw new UserError("Your ads are already made for this plan. Duplicate the campaign to change who it is for, what it promotes or what kind of ads it has.");
    const inputs = await loadPlanInputs({ workspaceId: job.workspaceId, brandId: campaign.brand_id, currency: campaign.currency });
    const state = computePlan(await edit(draftOf(saved), inputs, saved), inputs), stuck = nowhereToRun(state);
    if (stuck) throw new UserError(stuck);
    const status: CampaignStatus = campaign.status === "failed" ? "plan_ready" : (campaign.status as CampaignStatus);
    const result = await savePlan({ ...job, state, connections: connectionIds(inputs.platforms), statuses: [campaign.status as CampaignStatus], status, seen: campaign.updated_at, asked: { goal: before.goal || o.sets?.goal !== undefined, budget: before.budget || o.sets?.totalBudget !== undefined } });
    if (result.ok) return { state, status, cost: await costNow(job, state, campaign) };
    if (result.reason === "missing") throw new UserError("That campaign could not be found. It may have been removed.");
  }
  throw new UserError(BUSY);
}
async function costNow(job: Edit, state: PlanState, campaign: Row<"campaigns">): Promise<CostEstimate> {
  const workspace = must(await serviceDb().from("workspaces").select("id, settings, monthly_generation_cap_usd").eq("id", job.workspaceId).single());
  return costOfPlan(state.plan, await loadCostInputs(workspace, campaign));
}

/* ---------- The plan card ---------- */

export async function changePlan(job: Edit, change: PlanChange): Promise<PlanResult> {
  const fields = Object.keys(change).filter((k) => change[k as keyof PlanChange] !== undefined) as (keyof PlanChange)[];
  if (change.startsOn && change.endsOn && change.endsOn < change.startsOn) throw new UserError("The end date has to be after the start date.", "endsOn");
  let brandId = "";
  const result = await rework(job, async (draft, inputs, saved) => {
    brandId = saved.campaign.brand_id;
    const startsOn = change.startsOn ?? draft.startsOn, endsOn = change.endsOn ?? draft.endsOn;
    if (endsOn < startsOn) throw new UserError("The end date has to be after the start date.", "endsOn");
    if (change.startsOn && change.startsOn < inputs.today) throw new UserError("Pick a start date from today on.", "startsOn");
    if (change.endsOn && change.endsOn < inputs.today) throw new UserError("Pick an end date that is still to come.", "endsOn");
    if (change.groups?.some((g) => !draft.groups.some((x) => x.id === g.id)) || Object.keys(change.groupShares ?? {}).some((id) => !draft.groups.some((x) => x.id === id))) throw new UserError("That audience is no longer in the plan. Reload the page.");
    for (const g of change.groups ?? []) { const t = { ...draft.groups.find((x) => x.id === g.id)!.targeting, ...g.targeting }; if (t.ageMax < t.ageMin) throw new UserError("The oldest age has to be above the youngest.", "groups"); }
    if (change.promoted?.productId) await checkProduct(job.workspaceId, saved.campaign.brand_id, change.promoted.productId);
    if (change.platforms) {
      const unknown = change.platforms.find((p) => !inputs.platforms.some((x) => x.platform === p && x.goals[change.goal ?? draft.goal]));
      if (unknown) throw new UserError("That platform does not support this goal.", "platforms");
      if (saved.campaign.status === "review") await checkCopy(job, change.platforms, inputs);
    }
    return applyChange(draft, change, inputs);
  }, { needsAll: fields.some((f) => !WITH_ADS.has(f)), sets: change });
  if (change.promoted?.productId) await askForPhotos({ ...job, brandId, productId: change.promoted.productId });
  return result;
}

async function checkProduct(workspaceId: string, brandId: string, productId: string) {
  if (!ok(await serviceDb().from("products").select("id").eq("id", productId).eq("workspace_id", workspaceId).eq("brand_id", brandId).maybeSingle())) throw new UserError("That product could not be found. It may have been removed.", "promoted");
}
/** Finished ads only have text for the platforms they were made for. */
async function checkCopy(job: Edit, platforms: Platform[], inputs: PlanInputs) {
  const ads = must(await serviceDb().from("ads").select("copy").eq("campaign_id", job.campaignId).eq("workspace_id", job.workspaceId));
  const made = new Set(ads.flatMap((a) => Object.keys(AdCopy.safeParse(a.copy).data?.platforms ?? {})));
  const missing = platforms.find((p) => !made.has(p));
  if (missing) throw new UserError(`Your ads were not made for ${inputs.platforms.find((p) => p.platform === missing)?.name ?? "that platform"}. Duplicate the campaign to add it.`, "platforms");
}

export async function includePlatform(job: Edit, platform: Platform, included: boolean): Promise<PlanResult> {
  const { saved, campaign } = await loadSaved(job.workspaceId, job.campaignId);
  if (!saved) refuse(campaign.status);
  const now = saved.plan.platforms.map((p) => p.platform), next = included ? [...new Set([...now, platform])] : now.filter((p) => p !== platform);
  if (!next.length) throw new UserError("Keep at least one platform.");
  return changePlan(job, { platforms: next });
}

export async function addPersona(job: Edit, personaId: string, isTest: boolean): Promise<PlanResult> {
  return rework(job, async (draft, _inputs, saved) => {
    const row = ok(await serviceDb().from("personas").select("*").eq("id", personaId).eq("workspace_id", job.workspaceId).eq("brand_id", saved.campaign.brand_id).maybeSingle());
    const persona = row && toSavedPersona(row);
    if (!persona) throw new UserError("That audience could not be found. It may have been removed.");
    if (draft.groups.some((g) => g.personaId === personaId)) throw new UserError(`${persona.name} is already in this plan.`);
    if (draft.groups.length >= 4) throw new UserError("Four audiences is the most one campaign can have. Remove one first.");
    const places = persona.targeting.countries.length ? persona.targeting.countries : countriesOf(must(await serviceDb().from("brands").select("answers, card").eq("id", saved.campaign.brand_id).single()));
    const group = { personaId, name: persona.name, description: persona.description, brief: persona.brief, targeting: { ...persona.targeting, countries: places }, isTest };
    const id = groupIdFor(job.campaignId, group), n = draft.groups.length + 1, set = draft.chosen.groupShares;
    // Shares set by hand make equal room for the new one
    const groupShares = Object.keys(set).length && !isTest ? { ...Object.fromEntries(Object.entries(set).map(([k, v]) => [k, (v * (n - 1)) / n])), [id]: 1 / n } : set;
    return { ...draft, groups: [...draft.groups, { ...group, id }], chosen: { ...draft.chosen, groupShares } };
  }, { needsAll: true });
}

export async function dropGroup(job: Edit, groupId: string): Promise<PlanResult> {
  return rework(job, (draft) => {
    const groups = draft.groups.filter((g) => g.id !== groupId);
    if (groups.length === draft.groups.length) throw new UserError("That audience is no longer in the plan.");
    if (!groups.length) throw new UserError("A campaign needs at least one audience. Add another one first.");
    if (groups.every((g) => g.isTest)) groups[0] = { ...groups[0]!, isTest: false };
    return { ...draft, groups, chosen: { ...draft.chosen, groupShares: Object.fromEntries(Object.entries(draft.chosen.groupShares).filter(([id]) => id !== groupId)) } };
  }, { needsAll: true });
}

/* ---------- Things beside the numbers ---------- */

/** A small change to the campaign row that starts over when the row has moved on. */
async function patch(job: Edit, change: (campaign: Row<"campaigns">) => Partial<Pick<Row<"campaigns">, "name" | "plan" | "advanced" | "status" | "error">> | Promise<Partial<Pick<Row<"campaigns">, "name" | "plan" | "advanced" | "status" | "error">>>, db: Db = serviceDb()): Promise<Row<"campaigns">> {
  for (let i = 0; i < TRIES; i++) {
    const campaign = ok(await db.from("campaigns").select("*").eq("id", job.campaignId).eq("workspace_id", job.workspaceId).maybeSingle());
    if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
    const saved = ok(await db.from("campaigns").update(await change(campaign)).eq("id", campaign.id).eq("updated_at", campaign.updated_at).select("*").maybeSingle());
    if (saved) return saved;
  }
  throw new UserError(BUSY);
}
const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export async function rename(job: Edit, name: string): Promise<void> {
  await patch(job, (c) => ({ name, ...(planOf(c) ? { plan: { ...asObject(c.plan), name } as NonNullable<Json> } : {}) }));
}

export async function changeAdvanced(job: Edit, settings: AdvancedInput, generationCapUsd?: number | null): Promise<{ settings: AdvancedInput; generationCapUsd: number | null }> {
  const platforms = await platformRows();
  const row = await patch(job, async (c) => {
    if (canEdit(c.status) === "none") refuse(c.status);
    const merged = mergeAdvanced(advancedChoices(c.advanced), settings, await advancedOptions(c.goal as PlanState["plan"]["goal"]), (p) => platforms.find((x) => x.key === p)?.name ?? "That platform");
    const advanced = { ...asObject(c.advanced), platforms: merged, ...(generationCapUsd !== undefined ? { generationCapUsd } : {}) };
    return { advanced: advanced as NonNullable<Json> };
  });
  const cap = asObject(row.advanced).generationCapUsd;
  return { settings: advancedChoices(row.advanced), generationCapUsd: typeof cap === "number" ? cap : null };
}

/* ---------- Make my ads ---------- */

export async function approve(job: Edit): Promise<void> {
  const db = serviceDb(), { campaign, saved } = await loadSaved(job.workspaceId, job.campaignId);
  // Pressed twice: the first press did it
  if (campaign.status === "generating") return;
  if (!WHOLE.includes(campaign.status as CampaignStatus)) refuse(campaign.status);
  if (!saved) throw new UserError("There is no plan to make ads from yet. Plan it again first.");
  const { plan, split } = saved;
  if (plan.endsOn < (await loadPlanInputs({ workspaceId: job.workspaceId, brandId: campaign.brand_id, currency: campaign.currency })).today) throw new UserError("The end date of this plan has passed. Pick new dates first.", "endsOn");
  if (!split.length || !plan.platforms.length) throw new UserError("There is nothing to make yet. Pick at least one platform and one audience.");
  await mustBeOpenToday();
  const workspace = must(await db.from("workspaces").select("id, settings, monthly_generation_cap_usd").eq("id", job.workspaceId).single());
  const costs = await loadCostInputs(workspace, campaign);
  if (costs.monthLeftUsd <= 0) throw new UserError(`Your workspace has used its ${formatUsd(Number(workspace.monthly_generation_cap_usd))} limit for making ads this month. Raise it in Settings to continue.`);
  if (costs.spentUsd >= costs.bySize[plan.size].campaignCapUsd) throw new UserError(`This campaign has used its ${formatUsd(costs.bySize[plan.size].campaignCapUsd)} limit for making ads. Raise it under Advanced to continue.`);

  const started = ok(await db.from("campaigns").update({ status: "generating", error: null }).eq("id", campaign.id).eq("updated_at", campaign.updated_at).select("updated_at").maybeSingle());
  if (!started) throw new UserError(BUSY);
  try { await send("campaign/generate.requested", job, { id: `generate:${campaign.id}:${started.updated_at}` }); }
  catch (e) {
    reportError(e, "approvePlan");
    ok(await db.from("campaigns").update({ status: campaign.status, error: campaign.error }).eq("id", campaign.id).eq("status", "generating"));
    throw new UserError("We could not start making your ads. Try again in a moment.");
  }
}

/** A plan takes seconds. One that has been going for this long lost its job and may be started again. */
const STUCK_MS = 120_000;
/** Plans the same request again, or a reworded one. Only before any ads exist. */
export async function replan(job: Edit, request?: string): Promise<void> {
  const db = serviceDb(), { campaign } = await loadSaved(job.workspaceId, job.campaignId);
  const stuck = campaign.status === "planning" && Date.now() - Date.parse(campaign.updated_at) > STUCK_MS;
  if (campaign.status === "planning" && !stuck) return;
  if (!stuck && !WHOLE.includes(campaign.status as CampaignStatus)) refuse(campaign.status);
  if ((must(await db.from("ads").select("id").eq("campaign_id", campaign.id).limit(1))).length) throw new UserError("This campaign already has ads. Duplicate it to plan it again.");
  // A budget in the new sentence wins over the one set before
  const planning = planningOf(campaign), asked = { ...planning.asked, budget: planning.asked.budget && !(request && readSentence(request, "2000-01-01").budget) };
  const started = ok(await db.from("campaigns").update({ status: "planning", error: null, advanced: { ...asObject(campaign.advanced), planning: { ...planning, asked } } as NonNullable<Json>, ...(request ? { request_text: request } : {}) }).eq("id", campaign.id).eq("updated_at", campaign.updated_at).select("updated_at").maybeSingle());
  if (!started) throw new UserError(BUSY);
  try { await send("campaign/plan.requested", job, { id: `plan:${campaign.id}:${started.updated_at}` }); }
  catch (e) {
    reportError(e, "planAgain");
    ok(await db.from("campaigns").update({ status: campaign.status, error: campaign.error }).eq("id", campaign.id).eq("status", "planning"));
    throw new UserError("We could not start planning. Try again in a moment.");
  }
}
