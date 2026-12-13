import "server-only";
import { routes } from "@/lib/routes.ts";
import { audit } from "@/server/audit.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import { drainOutbox, gradeCampaign } from "./judge.ts";
import { learnFrom, type LessonResult } from "./lessons.ts";
import { scoreDueOutcomes } from "./outcomes.ts";
import { learnVoice } from "./voice.ts";

export interface Review { workspaceId: string; campaignId: string }
const say = (r: Review, step: string, label: string, status: "running" | "done" | "info" = "running") => progress({ workspaceId: r.workspaceId, subject: { type: "campaign", id: r.campaignId }, step: `learn:${step}`, label, status });

/** The parts of looking back at a finished campaign, in order. Each one can run again without doing anything twice. */
export async function finalScores(r: Review, now: Date): Promise<number> {
  await say(r, "scores", "Working out how each ad did in the end");
  return (await scoreDueOutcomes({ ...r, now })).scored;
}

export async function gradePanel(r: Review, now: Date): Promise<{ comparisons: number; matches: number }> {
  await say(r, "judge", "Checking whether the test audience picked the right ads");
  if (!(await drainOutbox(r.workspaceId))) throw new Error("Results are still on their way to the memory graph");
  const g = await gradeCampaign({ ...r, now });
  await say(r, "judge", g.comparisons ? `The test audience was right ${g.matches} of ${g.comparisons} times` : "No two tested ads could be compared fairly, so the test audience was not graded", "done");
  return g;
}

export async function writeLessons(r: Review, now: Date): Promise<LessonResult> {
  await say(r, "lessons", "Writing down what to remember");
  const result = await learnFrom({ ...r, now });
  await say(r, "lessons", result.kept === 0 ? "Nothing certain enough to remember this time" : result.kept === 1 ? "One lesson saved for next time" : `${result.kept} lessons saved for next time`, "done");
  return result;
}

export async function finishReview(r: Review, now: Date, o: { lessons: LessonResult; graded: boolean }): Promise<void> {
  const db = serviceDb();
  const campaign = ok(await db.from("campaigns").select("id, name, brand_id, is_history, graded_at").eq("id", r.campaignId).eq("workspace_id", r.workspaceId).maybeSingle());
  if (!campaign) return; // Examples can be removed while this looks back at them
  const habits = await learnVoice({ workspaceId: r.workspaceId, brandId: campaign.brand_id });
  if (habits.length) await say(r, "voice", `Noticed in your edits: ${habits.join(" ")}`, "info");
  // Left empty when the grade is missing, so the daily job comes back for it
  if (o.graded) ok(await db.from("campaigns").update({ graded_at: now.toISOString() }).eq("id", r.campaignId));
  await audit({ workspaceId: r.workspaceId, action: "campaign.reviewed", targetType: "campaign", targetId: r.campaignId, detail: { kept: o.lessons.kept, refused: o.lessons.refused, retired: o.lessons.retired, graded: o.graded } });
  if (!campaign.is_history && o.lessons.kept > 0) await notify({ workspaceId: r.workspaceId, kind: "lessons_ready", title: `What ${campaign.name} taught us`, body: o.lessons.verdict, href: routes.learning, dedupeKey: `lessons:${r.campaignId}` });
}
