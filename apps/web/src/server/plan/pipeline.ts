import "server-only";
import { Goal, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { brandContext } from "@/server/brand/context.ts";
import { askForPhotos } from "@/server/brand/photo-state.ts";
import { sourceFor } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { withLessons } from "@/server/learning/apply.ts";
import { recallFor } from "@/server/learning/recall.ts";
import { progress } from "@/server/progress.ts";
import { reportError } from "@/server/report.ts";
import { mustBeOpenToday } from "@/server/spending.ts";
import { computePlan, nowhereToRun } from "./compute.ts";
import { makeDraft, toSavedPersona } from "./draft.ts";
import { restsOnExamples } from "./examples.ts";
import { currentRates, loadPlanInputs } from "./inputs.ts";
import { connectionIds, planningOf, savePlan } from "./save.ts";
import type { PlanDraft, PlanInputs } from "./types.ts";

/* ---------- Starting ---------- */

export interface StartInput { workspaceId: string; brandId: string; request: string; goal?: Goal | null; budget?: number | null; productId?: string | null; createdBy?: string | null }
const DEFAULT_GOAL: Goal = "sales";

/** What the campaign is most likely for, until the plan is ready: the tapped goal, the onboarding answer, then what the brand scan found. */
function likelyGoal(brand: Pick<Row<"brands">, "answers" | "positioning">, tapped?: Goal | null): Goal {
  const answers = brand.answers as { win?: unknown } | null, positioning = brand.positioning as { likelyGoals?: unknown[] } | null;
  return [tapped, answers?.win, ...(Array.isArray(positioning?.likelyGoals) ? positioning.likelyGoals : [])].map((g) => Goal.safeParse(g).data).find((g) => g !== undefined) ?? DEFAULT_GOAL;
}

/** Makes the campaign and starts planning. Callers have already checked who is asking. */
export async function startCampaign(i: StartInput): Promise<{ campaignId: string }> {
  const db = serviceDb();
  const [workspace, brand, source] = await Promise.all([
    db.from("workspaces").select("currency").eq("id", i.workspaceId).single().then(must),
    db.from("brands").select("id, answers, positioning").eq("id", i.brandId).eq("workspace_id", i.workspaceId).maybeSingle().then(ok),
    sourceFor(i.workspaceId),
  ]);
  if (!brand) throw new UserError("Tell us about your work first, so we know what to advertise.");
  if (i.productId && !ok(await db.from("products").select("id").eq("id", i.productId).eq("brand_id", i.brandId).eq("workspace_id", i.workspaceId).maybeSingle())) throw new UserError("That product could not be found. It may have been removed.", "productId");
  await mustBeOpenToday();
  const request = i.request.trim();
  const campaign = must(await db.from("campaigns").insert({
    workspace_id: i.workspaceId, brand_id: i.brandId, name: request.length > 60 ? `${request.slice(0, 57).trimEnd()}...` : request || "New campaign", goal: likelyGoal(brand, i.goal), status: "planning",
    request_text: request || null, currency: workspace.currency, total_budget: i.budget ?? null, product_id: i.productId ?? null, source, created_by: i.createdBy ?? null,
    advanced: { planning: { asked: { goal: !!i.goal, budget: !!i.budget } } },
  }).select("id").single());
  try {
    await send("campaign/plan.requested", { workspaceId: i.workspaceId, campaignId: campaign.id }, { id: `plan:${campaign.id}` });
  } catch (e) {
    reportError(e, "startCampaign");
    ok(await db.from("campaigns").delete().eq("id", campaign.id));
    throw new UserError("We could not start planning. Try again in a moment.");
  }
  return { campaignId: campaign.id };
}

/* ---------- Planning ---------- */

type Job = { workspaceId: string; campaignId: string };
const say = (job: Job, step: string, label: string, status: "running" | "done" | "info" = "running") => progress({ workspaceId: job.workspaceId, subject: { type: "campaign", id: job.campaignId }, step, label, status });

async function waiting(job: Job) {
  const campaign = ok(await serviceDb().from("campaigns").select("*").eq("id", job.campaignId).eq("workspace_id", job.workspaceId).maybeSingle());
  return campaign?.status === "planning" ? campaign : null;
}

/** Step one: read everything side by side, then ask the planner. Null when there is nothing to plan any more. */
export async function draftPlan(job: Job): Promise<PlanDraft | null> {
  const campaign = await waiting(job);
  if (!campaign) return null;
  await say(job, "read", "Reading your brand and past results");
  const db = serviceDb(), goal = Goal.parse(campaign.goal);
  const [brand, personas, inputs, rates, { llm }] = await Promise.all([
    brandContext(job.workspaceId, campaign.brand_id),
    db.from("personas").select("*").eq("workspace_id", job.workspaceId).eq("brand_id", campaign.brand_id).eq("active", true).order("created_at").order("id").limit(12).then(must),
    loadPlanInputs({ workspaceId: job.workspaceId, brandId: campaign.brand_id, currency: campaign.currency }), currentRates(),
    integrationsFor(job.workspaceId),
  ]);
  const connected = inputs.platforms.filter((p) => p.connection).map((p) => p.platform);
  const [recall] = await Promise.all([
    recallFor({ workspaceId: job.workspaceId, brandId: campaign.brand_id, audience: campaign.request_text ?? "", platforms: connected.length ? connected : inputs.platforms.map((p) => p.platform), goal }),
    say(job, "read", recallLabel(inputs.historyFrom), "done"),
  ]);
  await say(job, "choose", "Choosing who to reach and where");
  const { draft, failed } = await makeDraft({ campaign, asked: planningOf(campaign).asked, brand, personas: personas.flatMap((p) => toSavedPersona(p) ?? []), inputs, recall, rates }, llm);
  if (failed) reportError(failed, "campaign plan, used simple rules instead");
  return withLessons(draft, { lessons: recall.lessons, inputs, sentence: campaign.request_text ?? "" });
}
const recallLabel = (from: PlanInputs["historyFrom"]) => (from === "own" ? "Read your brand and past results" : from === "examples" ? "Read your brand and the example campaigns" : "Read your brand. No past results yet, so we use published averages");

/** Step two: every number, then one save. Safe to run again: ids are worked out from the campaign. */
export async function finishPlan(job: Job, draft: PlanDraft): Promise<{ platforms: Platform[]; groups: number } | null> {
  const campaign = await waiting(job);
  if (!campaign) return null;
  await say(job, "choose", "Chose who to reach and where", "done");
  await say(job, "budget", "Working out the budget");
  const [inputs, examples] = await Promise.all([
    loadPlanInputs({ workspaceId: job.workspaceId, brandId: campaign.brand_id, currency: campaign.currency }), serviceDb().from("campaigns").select("id").eq("workspace_id", job.workspaceId).eq("is_history", true).limit(1).then(must),
  ]);
  // The examples may have been removed while this was being planned
  const state = computePlan(examples.length ? draft : { ...draft, learned: draft.learned.filter((l) => !restsOnExamples(l)) }, inputs, { dropUnfunded: true }), stuck = nowhereToRun(state);
  if (stuck) throw new UserError(stuck);
  const saved = await savePlan({ workspaceId: job.workspaceId, campaignId: job.campaignId, state, connections: connectionIds(inputs.platforms), statuses: ["planning"], status: "plan_ready", seen: null, asked: planningOf(campaign).asked });
  // Someone archived or removed it while we were planning
  if (!saved.ok) return null;
  const { productId } = state.plan.promoted;
  if (productId) await askForPhotos({ ...job, brandId: campaign.brand_id, productId });
  await say(job, "budget", "Worked out the budget", "done");
  await say(job, "ready", "Your plan is ready", "done");
  return { platforms: state.plan.platforms.map((p) => p.platform), groups: state.plan.groups.length };
}

export async function markPlanFailed(job: Job, message: string): Promise<void> {
  ok(await serviceDb().from("campaigns").update({ status: "failed", error: message }).eq("id", job.campaignId).eq("workspace_id", job.workspaceId).eq("status", "planning"));
}
