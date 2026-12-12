import "server-only";
import { BroxStudy, BroxStudyInput, type BroxItem } from "@marketone/core";
import { must, ok, type Json, type Row } from "@marketone/core/db";
import { IntegrationError } from "@marketone/integrations";
import { enqueueMemory } from "@/server/outbox.ts";
import { progress } from "@/server/progress.ts";
import { groupOf, type GenContext, type GenDeps } from "./context.ts";
import { shortHash, stableId } from "./ids.ts";
import { groupRelevance } from "./rank.ts";
import { attempt, type Attempt, type Steps } from "./steps.ts";

export function audienceOf(ctx: GenContext, groupId: string): BroxStudyInput["audience"] {
  const g = groupOf(ctx, groupId);
  return {
    key: g.row.panel_key, name: g.row.name, description: g.row.description, ageMin: g.targeting.ageMin, ageMax: g.targeting.ageMax, countries: g.targeting.countries,
    interests: g.targeting.interests, situation: g.brief.situation, sector: ctx.sector?.key ?? ctx.brand.card.sector,
  };
}

/** Creates the study once; a replay finds the same row and the same study on the other side. */
export async function startStudy(deps: GenDeps, ctx: GenContext, i: { groupId: string; round: 1 | 2; items: BroxItem[] }): Promise<{ id: string }> {
  const id = stableId("study", i.groupId, i.round, shortHash(i.items.map((x) => [x.itemId, x.headline, x.body])));
  const input = BroxStudyInput.parse({
    round: i.round, campaign: { brand: ctx.brand.card.name, product: ctx.plan.promoted.title, goalAction: ctx.goal.action_verb }, audience: audienceOf(ctx, i.groupId), items: i.items.slice(0, 12), panelSize: ctx.settings.panelSize,
  });
  ok(await deps.db.from("brox_studies").upsert({ id, workspace_id: ctx.workspace.id, campaign_id: ctx.campaign.id, group_id: i.groupId, round: i.round, adapter: deps.ai.judge.adapter, input: input as unknown as NonNullable<Json> }, { onConflict: "id", ignoreDuplicates: true }));
  const row = must(await deps.db.from("brox_studies").select("external_study_id, status").eq("id", id).single());
  if (row.external_study_id || row.status === "complete") return { id };
  const { studyId } = await deps.ai.judge.runStudy(input, id);
  ok(await deps.db.from("brox_studies").update({ external_study_id: studyId, status: "running", error: null }).eq("id", id));
  return { id };
}

/** Reads progress; once complete, saves the scores, the audience's own words, and the record for the memory service. */
export async function checkStudy(deps: GenDeps, ctx: GenContext, id: string): Promise<{ state: "waiting" | "complete" }> {
  const row = must(await deps.db.from("brox_studies").select("*").eq("id", id).single());
  if (row.status === "complete") return { state: "complete" };
  const study = await deps.ai.judge.getStudy(row.external_study_id ?? "");
  if (study.status === "failed") {
    ok(await deps.db.from("brox_studies").update({ status: "failed", error: "The audience test stopped before it finished." }).eq("id", id));
    throw new IntegrationError({ vendor: "brox", kind: "invalid_output", message: study.error ?? "study failed", plain: "The audience test stopped before it finished.", retryable: false });
  }
  if (study.status !== "complete") {
    if (study.progress - Number(row.progress) >= 0.2) {
      const g = groupOf(ctx, row.group_id);
      await progress({ workspaceId: ctx.workspace.id, subject: { type: "campaign", id: ctx.campaign.id }, step: `test:${row.round}:${row.group_id}`, label: `Testing ${row.round === 1 ? "ideas" : "finished ads"} with ${g.row.name}: ${Math.round(study.progress * 100)}% answered`, detail: { groupId: row.group_id, done: Math.round(study.progress * study.panel.matched), total: study.panel.matched } });
    }
    ok(await deps.db.from("brox_studies").update({ progress: study.progress, status: "running" }).eq("id", id));
    return { state: "waiting" };
  }
  await saveStudy(deps, ctx, row, study);
  return { state: "complete" };
}

async function saveStudy(deps: GenDeps, ctx: GenContext, row: Row<"brox_studies">, study: BroxStudy): Promise<void> {
  const onConcepts = row.round === 1;
  ok(await deps.db.from("judge_scores").upsert(study.items.map((item) => ({
    id: stableId("score", row.id, item.itemId), workspace_id: row.workspace_id, study_id: row.id, campaign_id: row.campaign_id, group_id: row.group_id, concept_id: onConcepts ? item.itemId : null, ad_id: onConcepts ? null : item.itemId,
    round: row.round, rank: item.rank, score: item.score, confidence: study.confidence.overall, result: item as unknown as NonNullable<Json>, adapter: study.source,
  })), { onConflict: "id" }));
  const texts = (kind: "objection" | "phrase", list: string[]) => [...new Set(list.map((t) => t.trim()).filter((t) => t.length > 3 && t.length <= 240))].slice(0, 8).map((text) => ({
    workspace_id: row.workspace_id, brand_id: ctx.brand.brand.id, persona_id: groupOf(ctx, row.group_id).row.persona_id, kind, text, source_type: "twin", simulated: study.source === "simulated",
  }));
  const said = [...texts("objection", study.items.flatMap((i) => i.objections)), ...texts("phrase", study.items.flatMap((i) => i.phrases))];
  if (said.length) ok(await deps.db.from("phrases").upsert(said, { onConflict: "brand_id,text", ignoreDuplicates: true }));
  const relevance = groupRelevance(study.items);
  const weak = relevance !== null && study.items.length >= 3 && relevance < ctx.settings.relevanceFloor;
  await enqueueMemory([{
    workspaceId: row.workspace_id, kind: "brox_run", idempotencyKey: `brox_run:${row.id}`,
    payload: {
      studyId: row.id, round: row.round, adapter: study.source, groupId: row.group_id, campaignId: row.campaign_id,
      items: study.items.map((i) => ({ targetId: i.itemId, targetType: onConcepts ? "concept" : "ad", rank: i.rank, score: i.score, confidence: study.confidence.overall, reasons: i.topReasons, objections: i.objections, feelings: i.feelings })),
    },
  }]);
  ok(await deps.db.from("brox_studies").update({
    status: "complete", progress: 1, result: study as unknown as NonNullable<Json>, completed_at: new Date().toISOString(), error: null,
    summary: weak ? "Almost nobody in this group found any of this relevant. Changing who it is for would help more than changing the ads." : null,
  }).eq("id", row.id));
}

/** Runs one audience test from start to saved scores. A test that cannot run never stops the campaign. */
export async function runStudy(deps: GenDeps, steps: Steps, id: string, load: () => Promise<GenContext>, i: { groupId: string; round: 1 | 2; items: () => Promise<BroxItem[]> }, maxSeconds: number): Promise<Attempt<{ studyId: string }>> {
  const started = await attempt(steps, `${id}:start`, async () => startStudy(deps, await load(), { groupId: i.groupId, round: i.round, items: await i.items() }));
  if (!started.ok) return started;
  for (let n = 0, waited = 0; waited < maxSeconds; n++) {
    const pause = n < 3 ? 6 : 5;
    waited += pause;
    await steps.sleep(`${id}:wait:${n}`, pause);
    const seen = await attempt(steps, `${id}:check:${n}`, async () => checkStudy(deps, await load(), started.value.id));
    if (!seen.ok) return seen;
    if (seen.value.state === "complete") return { ok: true, value: { studyId: started.value.id } };
  }
  await attempt(steps, `${id}:late`, async () => { ok(await deps.db.from("brox_studies").update({ status: "failed", error: "The audience test took too long." }).eq("id", started.value.id).neq("status", "complete")); return null; });
  return { ok: false, kind: "timeout", plain: "The audience test took too long, so we went on without it." };
}
