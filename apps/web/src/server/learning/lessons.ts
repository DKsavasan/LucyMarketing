import "server-only";
import { LessonSet } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import { brandContext } from "@/server/brand/context.ts";
import { shortHash, stableId } from "@/server/generation/ids.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { writeWithMemory, type MemoryWrite, type RowWrite } from "@/server/outbox.ts";
import { reportError } from "@/server/report.ts";
import { asJson, asObject } from "@/server/results/util.ts";
import { campaignEvidence, evidenceText, savedEvidence, type CampaignEvidence, type SavedEvidence } from "./evidence.ts";
import { checkLesson, compare, holds, honest, lessonsFromNumbers, plainLesson, platformLessons, tidy, wordingOf, type Comparison, type Draft } from "./lesson-check.ts";
import { frameworkNames } from "./recall.ts";
import { learningRules } from "./rules.ts";
import { learningDb, type LessonRow } from "./tables.ts";
import { LESSON_TRAITS } from "./traits.ts";

export interface LessonResult { kept: number; refused: number; retired: number; verdict: string }
const none = (s: string) => s.trim() || "None.";

/** A lesson about the same thing from the same campaign keeps its row, so doing this twice changes nothing. */
const lessonId = (campaignId: string, s: Comparison["subject"]) => stableId("lesson", campaignId, s.trait, s.value?.toLowerCase(), s.platform, s.audience?.toLowerCase());
/** The time is part of the key, so switching a lesson off and on again sends two facts. */
export const insightRow = (l: Pick<LessonRow, "id" | "workspace_id" | "brand_id" | "text" | "trait" | "value" | "platform" | "audience" | "effect" | "enabled" | "evidence" | "updated_at">): MemoryWrite => {
  const payload = { insightId: l.id, brandId: l.brand_id, text: l.text, trait: l.trait, value: l.value, platform: l.platform, audience: l.audience, effect: l.effect === null ? null : Number(l.effect), adIds: adsWith(l.evidence), enabled: l.enabled };
  return { workspaceId: l.workspace_id, kind: "insight", payload, idempotencyKey: `insight:${l.id}:${shortHash([payload, new Date(l.updated_at).getTime()])}` };
};
const adsWith = (evidence: unknown): string[] => [...new Set((asObject(evidence).ads as SavedEvidence["ads"] | undefined ?? []).filter((a) => a.side === "with").map((a) => a.adId))];

/**
 * Looks back at one campaign: asks the analyst, checks every lesson against the numbers, and keeps only what holds.
 * A lesson that is not true would make every later campaign worse, so when in doubt it is left out.
 */
export async function learnFrom(i: { workspaceId: string; campaignId: string; now: Date }): Promise<LessonResult> {
  const evidence = await campaignEvidence(i.workspaceId, i.campaignId, i.now);
  if (!evidence) return { kept: 0, refused: 0, retired: 0, verdict: "This campaign never ran, so there is nothing to learn from it." };
  const db = serviceDb(), { facts } = evidence, scope = { workspace_id: i.workspaceId, brand_id: facts.campaign.brandId };
  const [rules, names, saved] = await Promise.all([learningRules(), frameworkNames(), learningDb(db).from("lessons").select("*").match(scope).eq("branch", facts.branch).order("updated_at", { ascending: false }).limit(200).then(must)]);
  const enough = evidence.rows.some((r) => r.enough);
  const earlier = saved.filter((l) => l.enabled && l.campaign_id !== i.campaignId), sums = allComparisons(evidence);
  const asked = enough ? await askAnalyst(i, evidence, sums, earlier) : null;

  let refused = 0;
  const found: { draft: Draft; comparison: Comparison; confidence: "clear" | "early"; text: string; nextTime: string }[] = [];
  for (const draft of asked?.set.lessons ?? []) {
    const checked = checkLesson(draft, evidence.rows, rules.lessons);
    if (!checked.ok) { refused++; continue; }
    const { comparison } = checked;
    if (found.some((f) => lessonId(i.campaignId, f.comparison.subject) === lessonId(i.campaignId, comparison.subject))) continue;
    found.push({ draft, comparison, confidence: checked.confidence, ...wordingOf(draft, comparison, asked!.material, names, evidence.platformNames.get(comparison.subject.platform ?? "")) });
  }
  const alone = found.length === 0 ? lessonsFromNumbers(evidence.rows, rules.lessons, names) : [], where = found.some((f) => f.draft.platform && !f.draft.trait && !f.draft.audience) ? [] : platformLessons(evidence.rows, rules.lessons, names);
  for (const l of [...where, ...alone]) found.push({ draft: l.draft, comparison: l.checked.comparison, confidence: l.checked.confidence, text: l.draft.text, nextTime: l.draft.nextTime });
  const kept = found.slice(0, rules.lessons.maxPerCampaign), at = new Date(), known = new Map(saved.map((l) => [l.id, l]));

  const rows = kept.map((k): LessonRow => {
    const { subject: s, effect } = k.comparison, id = lessonId(i.campaignId, s), before = known.get(id);
    return {
      id, ...scope, campaign_id: i.campaignId, text: k.text, next_time: k.nextTime, confidence: k.confidence, trait: s.trait, value: s.value, platform: s.platform, audience: s.audience, effect: Math.round(effect * 1000) / 1000,
      evidence: asJson(savedEvidence(evidence, k.comparison, rules.lessons.maxEvidence)), enabled: !before || !!before.retired_at || before.enabled, branch: facts.branch, graph_commit: before?.graph_commit ?? null,
      created_at: before?.created_at ?? i.now.toISOString(), updated_at: at.toISOString(), retired_at: null, retired_reason: null,
    };
  });
  const outdated = new Map((asked?.set.outdated ?? []).map((o) => [o.lessonId, o.reason]));
  const gone = [
    ...earlier.flatMap((l) => { const c = contradicts(l, evidence, rules.lessons); return c ? [retired(l, saidWith(outdated.get(l.id), asked?.material, c), at)] : []; }),
    ...saved.filter((l) => l.campaign_id === i.campaignId && l.enabled && !rows.some((r) => r.id === l.id) && !stillHolds(l, evidence, rules.lessons)).map((l) => retired(l, "The final numbers no longer support it.", at)),
  ];
  const changed = [...rows, ...gone];
  if (changed.length) await writeWithMemory([{ table: "lessons", op: "upsert", values: changed, onConflict: ["id"] } as unknown as RowWrite<"lessons">], changed.map(insightRow));

  const verdict = asked?.verdict || ownVerdict(evidence, rows.length);
  ok(await learningDb(db).from("campaign_reviews").upsert({ campaign_id: i.campaignId, workspace_id: i.workspaceId, verdict, to_test: asJson(asked?.toTest ?? []), kept: rows.length, refused, updated_at: at.toISOString() }, { onConflict: "campaign_id" }));
  return { kept: rows.length, refused, retired: gone.length, verdict };
}

const retired = (l: LessonRow, reason: string, at: Date): LessonRow => ({ ...l, enabled: false, retired_at: at.toISOString(), retired_reason: reason, updated_at: at.toISOString() });
const subjectOf = (l: Pick<LessonRow, "trait" | "value" | "platform" | "audience">) => ({ trait: l.trait, value: l.value, platform: l.platform, audience: l.audience });
type CheckRules = Awaited<ReturnType<typeof learningRules>>["lessons"];

/** Only several ads that spent enough and clearly point the other way can undo an earlier lesson. */
function contradicts(l: LessonRow, e: CampaignEvidence, rules: CheckRules): Comparison | null {
  const c = l.effect === null ? null : compare(e.rows, subjectOf(l));
  return holds(c, -Number(l.effect), rules, rules.clearAds) ? c : null;
}
const stillHolds = (l: LessonRow, e: CampaignEvidence, rules: CheckRules): boolean => holds(compare(e.rows, subjectOf(l)), Number(l.effect ?? 0), rules);
const saidWith = (reason: string | undefined, material: string | undefined, c: Comparison): string => {
  const own = plainLesson(c, new Map()).text;
  return reason && material && honest(reason, material) ? tidy(reason) : `A later campaign showed the opposite: ${own.charAt(0).toLowerCase()}${own.slice(1)}`;
};

/** Per trait and value, so the analyst can copy numbers instead of working them out. */
function allComparisons(e: CampaignEvidence): Comparison[] {
  return LESSON_TRAITS.flatMap((trait) => [...new Set(e.rows.flatMap((r) => r.traits[trait] ?? []))].flatMap((value) => { const c = compare(e.rows, { trait, value, platform: null, audience: null }); return c && c.with.ads.length > 1 ? [c] : []; }));
}

async function askAnalyst(i: { workspaceId: string; campaignId: string }, e: CampaignEvidence, sums: Comparison[], earlier: LessonRow[]): Promise<{ set: LessonSet; material: string; verdict: string; toTest: LessonSet["toTest"] } | null> {
  const { facts } = e, db = serviceDb();
  try {
    const [brand, scores, { llm }] = await Promise.all([
      brandContext(i.workspaceId, facts.campaign.brandId),
      // What people said about an ad that was changed afterwards is not about the ad that ran
      db.from("judge_scores").select("ad_id, rank, result, ads!inner (tested)").eq("campaign_id", i.campaignId).eq("round", 2).is("ads.tested", null).order("rank").limit(40).then(must), integrationsFor(i.workspaceId),
    ]);
    const days = facts.days.map((d) => d.date).sort(), target = facts.target === null ? "no target cost was set" : `the target was ${facts.target.toFixed(2)} ${facts.currency} per result`;
    const campaign = `Name: ${facts.campaign.name}\nRequest: ${facts.campaign.request ?? "None."}\nGoal: ${facts.campaign.goal}; a result is a ${e.words.singular}; ${target}\nRan from ${days[0] ?? "unknown"} to ${days.at(-1) ?? "unknown"}`;
    const ads = evidenceText(e, sums);
    const judge = scores.map((s) => { const r = asObject(s.result), list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 2).map(String).join("; ") : ""); return `- [${s.ad_id}] ranked ${s.rank}. Liked: ${list(r.topReasons) || "nothing named"}. Held back by: ${list(r.objections) || "nothing named"}.`; }).join("\n");
    const earlierLessons = earlier.slice(0, 30).map((l) => `- [${l.id}] ${l.text}`).join("\n");
    const { object } = await llm.object({
      task: "lessons", promptKey: "lessons", schema: LessonSet, schemaName: "LessonSet", ctx: { workspaceId: i.workspaceId, campaignId: i.campaignId },
      vars: { brandContext: brand.text, campaign, ads: none(ads), judge: none(judge), earlierLessons: none(earlierLessons) },
    });
    const material = `${campaign}\n${ads}\n${judge}\n${earlierLessons}`;
    return { set: object, material, verdict: honest(object.verdict, material) ? tidy(object.verdict) : "", toTest: object.toTest.filter((t) => honest(`${t.idea} ${t.why}`, material)).slice(0, 3).map((t) => ({ idea: tidy(t.idea), why: tidy(t.why) })) };
  } catch (error) {
    // The numbers alone still give plain lessons, so the campaign is not lost
    reportError(error, "lessons", { workspaceId: i.workspaceId, campaignId: i.campaignId });
    return null;
  }
}

function ownVerdict(e: CampaignEvidence, kept: number): string {
  const judged = new Set(e.rows.filter((r) => r.enough).map((r) => r.adId)).size, all = new Set(e.rows.map((r) => r.adId)).size;
  if (judged === 0) return `None of the ${all} ads spent enough to judge, so nothing was learned yet.`;
  return kept ? `${judged} of ${all} ads spent enough to judge, and ${kept === 1 ? "one lesson" : `${kept} lessons`} came out of it.` : `${judged} of ${all} ads spent enough to judge, but no difference was large enough to count on.`;
}

/** Late conversions can change what a finished campaign showed. Numbers only, no model: lessons that no longer hold are retired and the others get their new figures. */
export async function recheckLessons(i: { workspaceId: string; campaignId: string; now: Date }): Promise<{ updated: number; retired: number }> {
  const db = learningDb(serviceDb()), [rules, names] = await Promise.all([learningRules(), frameworkNames()]);
  const saved = must(await db.from("lessons").select("*").eq("workspace_id", i.workspaceId).eq("campaign_id", i.campaignId).eq("enabled", true));
  const evidence = saved.length ? await campaignEvidence(i.workspaceId, i.campaignId, i.now) : null;
  if (!evidence) return { updated: 0, retired: 0 };
  const at = new Date(), rows = saved.filter((l) => l.branch === evidence.facts.branch).flatMap((l): LessonRow[] => {
    if (!stillHolds(l, evidence, rules.lessons)) return [retired(l, "The final numbers no longer support it.", at)];
    const c = compare(evidence.rows, subjectOf(l))!, effect = Math.round(c.effect * 1000) / 1000;
    if (Math.abs(effect - Number(l.effect ?? 0)) < 0.02) return [];
    // The old sentence names old numbers, so it is written again from the new ones
    return [{ ...l, ...{ text: plainLesson(c, names, evidence.platformNames.get(l.platform ?? "")).text }, effect, evidence: asJson(savedEvidence(evidence, c, rules.lessons.maxEvidence)), updated_at: at.toISOString() }];
  });
  if (rows.length) await writeWithMemory([{ table: "lessons", op: "upsert", values: rows, onConflict: ["id"] } as unknown as RowWrite<"lessons">], rows.map(insightRow));
  const gone = rows.filter((r) => !r.enabled).length;
  return { updated: rows.length - gone, retired: gone };
}
