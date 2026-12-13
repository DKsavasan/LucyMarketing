import "server-only";
import type { Json, Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { chooseCountries } from "@/server/plan/places.ts";
import { decide, NONE_APPLY, readAnswer, type Decision, type Makers } from "./decide.ts";
import { loadLaunch, type LaunchData } from "./launch.ts";
import { makersFor } from "./makers.ts";
import type { PreflightResult, PreflightState } from "./types.ts";

export type RunRow = Row<"publish_runs">;
/** A campaign can be checked and published once its ads are ready, and again after a launch that created nothing. */
export const CAN_PUBLISH = ["review", "failed"];
const OPEN = ["preflight", "needs_answer"];
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Json;

export const stateOf = (run: Pick<RunRow, "preflight">): PreflightState | null => run.preflight as unknown as PreflightState | null;
export const isReady = (s: PreflightState): boolean => s.questions.length === 0 && s.platforms.length > 0;

/** What the screen may see. The laid-over values and everything made for them stay on the server. */
export function resultOf(run: Pick<RunRow, "id" | "preflight">): PreflightResult | null {
  const s = stateOf(run);
  if (!s) return null;
  const { checkedAt, checkMs, currency, dailyTotal, approvedDailyTotal, platforms, fixes, questions, notes, answers } = s;
  return { runId: run.id, ready: isReady(s), checkedAt, checkMs, currency, dailyTotal, approvedDailyTotal, platforms, fixes, questions, notes, answers };
}

export async function openRun(campaignId: string): Promise<RunRow | null> {
  return ok(await serviceDb().from("publish_runs").select("*").eq("campaign_id", campaignId).in("status", OPEN).order("started_at", { ascending: false }).limit(1).maybeSingle());
}

/** Answers that only make sense while the problem exists: "leave these ads out" is dropped once none of them is in the launch. */
function stillApplies(answers: Record<string, string>, data: LaunchData): Record<string, string> {
  const ads = new Set(data.ads.map((a) => a.id)), platforms = new Set<string>(data.setups.map((s) => s.platform));
  return Object.fromEntries(Object.entries(answers).filter(([id, v]) => platforms.has(id.split("|")[0]!) && (!v.startsWith("leave_ads:") || v.slice(10).split(",").some((x) => ads.has(x)))));
}

/** Checks the launch as it stands now and saves the outcome on the run. Nothing is created on any platform. */
export async function check(run: RunRow, answers: Record<string, string>, makers?: Makers): Promise<{ run: RunRow; decision: Decision; data: LaunchData }> {
  const data = await loadLaunch(run.workspace_id, run.campaign_id);
  if (!data.ads.length) throw new UserError("Approve at least one ad before you publish.");
  if (!data.setups.length) throw new UserError("This campaign has no platforms. Add one in the plan first.");
  const decision = await decide(data, { answers: stillApplies(answers, data), made: stateOf(run)?.made ?? [] }, makers ?? (await makersFor(run.workspace_id, data)));
  const saved = must(await serviceDb().from("publish_runs").update({
    status: decision.state.questions.length ? "needs_answer" : "preflight", preflight: asJson(decision.state), platforms: decision.state.platforms.map((p) => p.platform), ad_ids: adIdsOf(decision),
  }).eq("id", run.id).in("status", OPEN).select("*"));
  return { run: saved[0] ?? run, decision, data };
}
export const adIdsOf = (d: Decision): string[] => [...new Set(d.specs.flatMap((s) => s.groups.flatMap((g) => g.ads.map((a) => a.adId))))];

export interface PreflightInput { workspaceId: string; campaignId: string; userId: string | null; /** Forgets earlier answers, so platforms that were left out are offered again. */ restart?: boolean; makers?: Makers }

export async function runPreflight(i: PreflightInput): Promise<PreflightResult> {
  const db = serviceDb();
  const campaign = ok(await db.from("campaigns").select("id, status").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  if (!CAN_PUBLISH.includes(campaign.status)) throw new UserError(campaign.status === "publishing" || campaign.status === "live" ? "This campaign has already been published." : "The ads for this campaign are not ready yet.");
  const had = await openRun(i.campaignId);
  const run = had ?? must(await db.from("publish_runs").insert({ workspace_id: i.workspaceId, campaign_id: i.campaignId, status: "preflight", platforms: [], ad_ids: [], requested_by: i.userId }).select("*").single());
  const { run: checked } = await check(run, i.restart ? {} : (stateOf(run)?.answers ?? {}), i.makers);
  return resultOf(checked)!;
}

/** Takes one answer and checks again. Answers about the business are kept for the next campaign. */
export async function answerPreflight(i: { workspaceId: string; runId: string; questionId: string; value: string; userId?: string | null; makers?: Makers }): Promise<PreflightResult> {
  const db = serviceDb();
  const run = ok(await db.from("publish_runs").select("*").eq("id", i.runId).eq("workspace_id", i.workspaceId).in("status", OPEN).maybeSingle());
  const state = run ? stateOf(run) : null;
  if (!run || !state) throw new UserError("This check is no longer open. Start it again.");
  const question = state.questions.find((q) => q.id === i.questionId);
  if (!question) return resultOf(run)!;
  const value = readAnswer(question, i.value);
  if (i.questionId.endsWith("|campaign.specialCategories") && value !== "leave_out") await saveCategories(run, value === NONE_APPLY ? [] : [value]);
  if (i.questionId.endsWith("|campaign.advertiserLegalName") && value !== "leave_out") await saveLegalName(run.workspace_id, value);
  // Kept in the plan itself, so there is no answer to forget when the check starts over
  const inPlan = i.questionId.endsWith("|targeting.countries");
  if (inPlan) await chooseCountries({ workspaceId: run.workspace_id, campaignId: run.campaign_id, countries: value.split(","), userId: i.userId ?? null });
  return resultOf((await check(run, { ...state.answers, ...(inPlan ? {} : { [i.questionId]: value }) }, i.makers)).run)!;
}

const objectOf = (v: Json | null | undefined): Record<string, Json> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json>) : {});
async function saveCategories(run: RunRow, keys: string[]): Promise<void> {
  const db = serviceDb();
  const { brand_id } = must(await db.from("campaigns").select("brand_id").eq("id", run.campaign_id).single());
  const { answers } = must(await db.from("brands").select("answers").eq("id", brand_id).single());
  ok(await db.from("brands").update({ answers: { ...objectOf(answers), specialCategories: keys } }).eq("id", brand_id));
}
async function saveLegalName(workspaceId: string, legalName: string): Promise<void> {
  const db = serviceDb();
  const { settings } = must(await db.from("workspaces").select("settings").eq("id", workspaceId).single());
  ok(await db.from("workspaces").update({ settings: { ...objectOf(settings), legalName } }).eq("id", workspaceId));
}
