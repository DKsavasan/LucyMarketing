import "server-only";
import { refSheet, WhyPickedLlm, whyFromLlm, type BroxItemResult, type BroxStudy, type ConceptDraft } from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import { progress } from "@/server/progress.ts";
import { draftOf, recallOf, traitsOfIdea } from "./concepts.ts";
import { groupOf, type GenContext, type GenDeps } from "./context.ts";
import { adAsText } from "./critic.ts";
import { stillNotice } from "./film.ts";
import { stableId } from "./ids.ts";
import { nameLetters, namesAnAd } from "./labels.ts";
import { callCtx } from "./look.ts";
import * as m from "./material.ts";
import { asJson, recordLineage } from "./record.ts";
import { pastResult, pick, score, type Candidate, type Scored } from "./rank.ts";
import { weightOf } from "./select.ts";
import { countsFor } from "./tested.ts";

interface AdCandidate extends Candidate { ad: Row<"ads">; weak: boolean; draft: ConceptDraft }

/** Ranks the finished ads, marks the best ones ready, keeps the rest as runners-up, and writes down why. */
export async function finaliseGroup(deps: GenDeps, ctx: GenContext, groupId: string, adIds: string[]): Promise<{ ready: number; waiting: number }> {
  if (!adIds.length) return { ready: 0, waiting: 0 };
  const g = groupOf(ctx, groupId);
  const [ads, concepts, scores, films, recall, weight, study, approved] = await Promise.all([
    deps.db.from("ads").select("*").in("id", adIds).in("status", ["generating", "ready", "runner_up"]).order("id").then(must),
    deps.db.from("concepts").select("*").eq("group_id", groupId).then(must),
    deps.db.from("judge_scores").select("ad_id, concept_id, round, result, created_at").eq("group_id", groupId).then(ok),
    deps.db.from("assets").select("ad_id").in("ad_id", adIds).eq("kind", "video").in("status", ["ready", "failed"]).then(ok),
    recallOf(ctx, g), weightOf(deps, ctx, 2),
    deps.db.from("brox_studies").select("result").eq("group_id", groupId).eq("status", "complete").order("round", { ascending: false }).limit(1).then(ok),
    deps.db.from("ads").select("id").eq("group_id", groupId).eq("status", "approved").is("based_on_ad_id", null).then(ok),
  ]);
  const resultFor = (ad: Row<"ads">): BroxItemResult | null => {
    const about = (scores ?? []).filter((s) => countsFor(ad, s.created_at));
    return ((about.find((s) => s.round === 2 && s.ad_id === ad.id) ?? about.find((s) => s.round === 1 && s.concept_id === ad.concept_id))?.result ?? null) as unknown as BroxItemResult | null;
  };
  const candidates = ads.flatMap((ad): AdCandidate[] => {
    const row = concepts.find((c) => c.id === ad.concept_id);
    if (!row) return [];
    const draft = draftOf(row);
    return [{ id: ad.id, ad, draft, weak: (ad.critic as { pass?: boolean } | null)?.pass === false, angle: draft.angle, framework: draft.frameworkKey, format: draft.format, explores: ad.explores, hook: draft.hook, close: draft.close, judge: resultFor(ad), past: pastResult(traitsOfIdea(ctx, draft), recall.recall) }];
  });
  // With few ads left, one that many people misread still beats an empty place; it goes last and says so
  const scored = score(candidates, { weight, understoodFloor: ctx.settings.understoodFloor });
  // Approved ads keep their places. A film that came later gets its own, so it never pushes a finished ad out
  const held = (approved ?? []).length, wanted = Math.max(0, ctx.plan.adsPerGroup - held) + (held && ads.some((a) => a.format === "video") ? 1 : 0);
  const formats = ctx.platforms.map((p) => ctx.platformFormats[p] ?? []).filter((f) => f.length > 0);
  const isFilm = (s: Scored<AdCandidate>) => s.candidate.format === "video", strong = scored.filter((s) => !s.candidate.weak);
  // A film that was asked for is shown when there is one, also when the checker found it a little plain
  const film = ctx.settings.videosPerGroup > 0 && formats.some((f) => f.includes("video")), open = film && !strong.some(isFilm) ? [...strong, ...scored.filter(isFilm)] : strong;
  const chosen = pick(open, { count: wanted, exploreShare: ctx.settings.exploreShare, mustCover: film ? [["video"], ...formats] : formats });
  for (const s of [...open, ...scored]) if (chosen.length < wanted && !chosen.includes(s)) chosen.push(s);

  const why = await explain(deps, ctx, groupId, chosen, (study?.[0]?.result ?? null) as unknown as BroxStudy | null, m.memoryText(recall.recall, recall.text));
  const hasFilm = new Set((films ?? []).map((f) => f.ad_id));
  let ready = 0, waiting = 0;
  await Promise.all(scored.map(async (s) => {
    const rank = chosen.indexOf(s), ad = s.candidate.ad;
    const judged = { judge_score: s.candidate.judge?.score ?? null, judge_rank: rank >= 0 ? rank + 1 : null, ...(s.candidate.judge ? { tested: null } : {}) };
    if (rank < 0) { ok(await deps.db.from("ads").update({ ...judged, status: "runner_up", why: asJson([keptBack(s, chosen)]) }).eq("id", ad.id)); return; }
    const filming = ad.format === "video" && !hasFilm.has(ad.id);
    if (filming) waiting++; else ready++;
    ok(await deps.db.from("ads").update({ ...judged, status: filming ? "generating" : "ready", why: asJson([...(s.misread ? [keptBack(s, chosen)] : []), ...(why[ad.id] ?? [fallbackWhy(s)])]) }).eq("id", ad.id));
  }));
  await progress({ workspaceId: ctx.workspace.id, subject: { type: "campaign", id: ctx.campaign.id }, step: `group:${groupId}`, label: `${ready + waiting} ${ready + waiting === 1 ? "ad" : "ads"} picked for ${g.row.name}`, status: "done", detail: { groupId, ready, waiting, runnerUps: scored.length - chosen.length } });
  return { ready, waiting };
}

const said = (lines: string[]): string | null => lines.find((t) => !namesAnAd(t))?.replace(/[.\s]+$/, "") ?? null;
function keptBack(s: Scored<AdCandidate>, chosen: Scored<AdCandidate>[]): string {
  const j = s.candidate.judge, last = chosen.at(-1)?.candidate.judge;
  if (s.misread && j) return `Only ${Math.round(j.understoodCorrectly * 100)}% of the test audience understood what it offers.`;
  if (s.candidate.weak) return "Our checker found it less specific than the ads that were picked.";
  if (j && last && j.score < last.score) return `The test audience gave it ${j.score.toFixed(1)} out of 5, and the last one picked ${last.score.toFixed(1)}.${said(j.objections) ? ` What held it back: ${said(j.objections)}.` : ""}`;
  return "Close to one that was picked, so it waits in reserve.";
}
const fallbackWhy = (s: Scored<AdCandidate>): string => {
  const j = s.candidate.judge;
  if (j && said(j.topReasons)) return `The test audience gave it ${j.score.toFixed(1)} out of 5. What worked: ${said(j.topReasons)}.`;
  return s.candidate.explores ? "It tries something this brand has not tried yet, so you learn from it either way." : `It says one clear thing: ${s.candidate.draft.offer.replace(/[.\s]+$/, "")}.`;
};

async function explain(deps: GenDeps, ctx: GenContext, groupId: string, chosen: Scored<AdCandidate>[], study: BroxStudy | null, recall: string): Promise<Record<string, string[]>> {
  if (!chosen.length) return {};
  const facts = new Map(ctx.brand.facts.map((f) => [f.id, f.text]));
  const people = study?.panel.matched ?? null;
  const sheet = refSheet(chosen, {
    label: (i) => String.fromCharCode(65 + i), id: (s) => s.candidate.id,
    line: (s) => {
      const j = s.candidate.judge;
      const stopped = j && study ? study.twinAnswers.filter((a) => a.itemId === j.itemId && a.question === "stop") : [];
      return [
        adAsText(ctx, s.candidate.ad), `Facts it stands on: ${s.candidate.ad.fact_ids.map((id) => facts.get(id)).filter(Boolean).join("; ") || "none"}`, s.candidate.explores ? "It tries something this brand has not tried." : "",
        j ? `Test: score ${j.score.toFixed(1)} of 5, ${Math.round(j.understoodCorrectly * 100)}% understood it${stopped.length ? `, ${stopped.filter((a) => (a.score ?? 0) >= 4).length} of ${stopped.length} would stop for it` : ""}. Liked: ${j.topReasons.filter((t) => !namesAnAd(t)).join("; ") || "nothing said"}. Doubts: ${j.objections.filter((t) => !namesAnAd(t)).join("; ") || "none"}.` : "Not tested with an audience.",
      ].filter(Boolean).join("\n");
    },
  });
  const notes = [people ? `${people} people like this group answered.` : "No audience test was run.", ...(study?.confidence.caveats ?? []), study?.source === "simulated" ? "These are simulated people, so treat the numbers as a rough guide." : ""].filter(Boolean).join(" ");
  const r = await deps.ai.llm.object({ task: "study_summary", promptKey: "why_picked", schema: WhyPickedLlm, schemaName: "WhyPickedLlm", ctx: callCtx(ctx), vars: { group: m.audienceText(groupOf(ctx, groupId)), ads: sheet.text, testNote: notes, recall } }).catch(() => null);
  if (!r) return {};
  const names = new Map(chosen.map((s, i) => [String.fromCharCode(65 + i), s.candidate.ad.name]));
  return Object.fromEntries(Object.entries(whyFromLlm(r.object, sheet)).map(([id, lines]) => [id, lines.map((t) => nameLetters(t, sheet.refFor(id) ?? "", names))]));
}

/** Called when a film is done, or could not be made. Either way the ad it belongs to is now complete. */
export async function releaseFilm(deps: GenDeps, ctx: GenContext, adId: string, result: { ok: boolean; notice: string | null }): Promise<void> {
  const ad = must(await deps.db.from("ads").select("status, judge_rank, name, error").eq("id", adId).single());
  // The job can get lost after the film was stored; then there is a film after all
  const film = result.ok ? result : { ...result, ok: (ok(await deps.db.from("assets").select("id").eq("ad_id", adId).eq("kind", "video").eq("status", "ready").limit(1)) ?? []).length > 0 };
  if (!film.ok) {
    ok(await deps.db.from("assets").upsert({ id: stableId(adId, "no-film"), workspace_id: ctx.workspace.id, brand_id: ctx.brand.brand.id, campaign_id: ctx.campaign.id, ad_id: adId, kind: "video", status: "failed", error: film.notice ?? stillNotice(null) }, { onConflict: "id" }));
    if (ad.status !== "failed") ok(await deps.db.from("ads").update({ error: film.notice ?? stillNotice(null) }).eq("id", adId));
  }
  if (ad.status === "generating" && ad.judge_rank !== null) ok(await deps.db.from("ads").update({ status: "ready" }).eq("id", adId).eq("status", "generating"));
  await recordLineage(deps, ctx, adId);
  await progress({ workspaceId: ctx.workspace.id, subject: { type: "campaign", id: ctx.campaign.id }, step: `film:${adId}`, label: film.ok ? `The video "${ad.name}" is ready` : `"${ad.name}" runs as a picture for now`, status: film.ok ? "done" : "info", detail: { adId } });
}
