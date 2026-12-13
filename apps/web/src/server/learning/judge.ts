import "server-only";
import type { JudgeGrade } from "@marketone/core";
import type { Insert } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { stableId } from "@/server/generation/ids.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { sendOutboxBatch } from "@/server/outbox-sender.ts";
import { asObject, groupBy } from "@/server/results/util.ts";
import { learningRules } from "./rules.ts";

const IDLE_ROUNDS = 8;
/** The graph can only grade what has arrived there. False when rows are still waiting. */
export async function drainOutbox(workspaceId: string, batches = 20): Promise<boolean> {
  const left = async () => {
    const { count, error } = await serviceDb().from("memory_outbox").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "pending");
    if (error) throw new Error(error.message);
    return count ?? 0;
  };
  for (let n = 0, idle = 0; n < batches && idle < IDLE_ROUNDS; n++) {
    const r = await sendOutboxBatch(workspaceId);
    if (r.waiting > 0) return false;
    if (r.claimed > 0) { idle = 0; continue; }
    if ((await left()) === 0) return true;
    // The job that sends everybody's rows is busy with these, which takes it a moment
    idle++;
    await new Promise((done) => setTimeout(done, 1000));
  }
  return (await left()) === 0;
}

/**
 * How often the audience test's favourites really won in this campaign, per platform and round, and how much its next scores should count.
 * The weight looks at every campaign so far, so one small campaign cannot undo what many showed.
 */
export async function gradeCampaign(i: { workspaceId: string; campaignId: string; now: Date }): Promise<{ comparisons: number; matches: number }> {
  const db = serviceDb();
  const campaign = must(await db.from("campaigns").select("id, source, brands (card)").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
  const sector = String(asObject((campaign.brands as { card: unknown } | null)?.card).sector || "other");
  const { memory } = await integrationsFor(i.workspaceId);
  const grades = (await memory.gradeJudge({ workspaceId: i.workspaceId, sector, campaignId: i.campaignId })).filter((g) => g.comparisons > 0 && g.matchRate !== null);
  if (grades.length === 0) return { comparisons: 0, matches: 0 };
  const [{ judge }, earlier] = await Promise.all([learningRules(), db.from("judge_grades").select("platform, round, comparisons, matches").eq("workspace_id", i.workspaceId).eq("sector", sector).neq("campaign_id", i.campaignId).then(must)]);
  const rows = grades.map((g): Insert<"judge_grades"> => {
    const matches = matchesOf(g), before = earlier.filter((e) => e.platform === g.scope.platform && e.round === g.scope.round);
    return {
      id: stableId("grade", i.campaignId, g.scope.platform, g.scope.round), workspace_id: i.workspaceId, campaign_id: i.campaignId, sector, platform: g.scope.platform, round: g.scope.round,
      comparisons: g.comparisons, matches, match_rate: matches / g.comparisons, weight: weightFrom([...before, { comparisons: g.comparisons, matches }], judge.priorComparisons), source: campaign.source, created_at: i.now.toISOString(),
    };
  });
  ok(await db.from("judge_grades").upsert(rows, { onConflict: "id" }));
  return { comparisons: sumOf(rows, "comparisons"), matches: sumOf(rows, "matches") };
}

const matchesOf = (g: JudgeGrade) => Math.round(g.matchRate! * g.comparisons);
const sumOf = <K extends "comparisons" | "matches">(rows: { [k in K]?: number | null }[], key: K): number => rows.reduce((s, r) => s + Number(r[key] ?? 0), 0);
/** 0.5 is a coin flip. Half of the imaginary comparisons count as right, so a young record stays near the middle. */
export const weightFrom = (grades: { comparisons: number; matches: number }[], prior: number): number => Math.round(((sumOf(grades, "matches") + prior / 2) / (sumOf(grades, "comparisons") + prior)) * 1000) / 1000;

export interface PanelRecord { comparisons: number; matches: number; rate: number | null; verdict: string; detail: string; platforms: { platform: string; comparisons: number; matches: number; rate: number }[]; byCampaign: { campaignId: string; at: string; comparisons: number; matches: number }[] }
type GradeRow = { campaign_id: string | null; platform: string; round: number; comparisons: number; matches: number; created_at: string };

/** What the panel is measured against. Simulated results are never called real. */
export const didBetter = (simulated: boolean): string => `did better ${simulated ? "in the simulated results" : "for real"}`;
/** The honest number, and what it means. Only finished ads count (round 2); ideas that were never made cannot be checked against results. */
export function panelRecord(rows: GradeRow[], names: ReadonlyMap<string, string>, simulated: boolean): PanelRecord {
  const round = rows.some((r) => r.round === 2) ? 2 : 1, own = rows.filter((r) => r.round === round && r.comparisons > 0);
  const comparisons = sumOf(own, "comparisons"), matches = sumOf(own, "matches"), rate = comparisons ? matches / comparisons : null;
  const platforms = [...groupBy(own, (r) => r.platform)].map(([platform, list]) => ({ platform, comparisons: sumOf(list, "comparisons"), matches: sumOf(list, "matches"), rate: sumOf(list, "matches") / sumOf(list, "comparisons") })).sort((a, b) => b.rate - a.rate);
  const byCampaign = [...groupBy(own.filter((r) => r.campaign_id), (r) => r.campaign_id!)].map(([campaignId, list]) => ({ campaignId, at: list[0]!.created_at, comparisons: sumOf(list, "comparisons"), matches: sumOf(list, "matches") })).sort((a, b) => a.at.localeCompare(b.at));
  if (rate === null) return { comparisons, matches, rate, verdict: "Not known yet", detail: `Once a campaign has finished, this shows how often the ad the test audience preferred also ${didBetter(simulated)}.`, platforms, byCampaign };
  // Within about two standard errors of a coin flip is not evidence either way
  const doubt = 1 / Math.sqrt(comparisons), verdict = rate - doubt > 0.5 ? (rate >= 0.7 ? "It picks the better ad most of the time" : "It is better than guessing") : rate + doubt < 0.5 ? "It has been wrong more often than right" : "Too early to say if the test audience is right";
  const best = platforms[0], worst = platforms.at(-1), gap = best && worst && best !== worst && best.comparisons >= 5 && worst.comparisons >= 5 && best.rate - worst.rate >= 0.15;
  return {
    comparisons, matches, rate, verdict, platforms, byCampaign,
    detail: `When the test audience preferred one ad over another, the same ad ${didBetter(simulated)} ${matches} of ${comparisons} times (${Math.round(rate * 100)}%). Guessing would get about half right.${gap ? ` It did best on ${names.get(best.platform) ?? best.platform} and worst on ${names.get(worst.platform) ?? worst.platform}.` : ""}`,
  };
}
