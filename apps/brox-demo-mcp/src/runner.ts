import { studySheet, StudySummaryLlm, studySummaryFromLlm, type BroxItem, type BroxStudyInput, type BroxTwinAnswer } from "@marketone/core";
import { IntegrationError, type CallContext, type LlmClient } from "@marketone/integrations";
import { askTwin } from "./ask.ts";
import type { ImageLoader } from "./images.ts";
import { createLimit, settleWithin, sleep } from "./limit.ts";
import type { Panels } from "./panels.ts";
import { audienceSheet } from "./plan.ts";
import { confidenceOf, itemResults, type ItemGrouping } from "./scoring.ts";
import { contextOf, type Log, type Store, type StudyInput, type StudyResult, type StudyRow, type TwinReply } from "./types.ts";

/** Nothing the other people try will work when one of these comes back. */
const HOPELESS = new Set<string>(["not_configured", "auth", "quota", "budget"]);
const ENOUGH = 0.75;
const LEAST = 0.5;

export interface RunnerOptions {
  concurrency: number;
  /** When most people have answered by this point, the rest are not waited for. */
  answerBudgetMs: number;
  answerHardMs: number; summaryMs: number; retryMs: number;
}
export interface RunnerDeps { store: Store; llm: LlmClient; panels: Panels; images: ImageLoader; log: Log; options: RunnerOptions }

/** Runs a study to its result. Answers already given, from before a crash, are kept and only the missing people are asked. */
export async function runStudy(d: RunnerDeps, study: StudyRow, input: StudyInput, onProgress: (share: number) => void): Promise<StudyResult> {
  const { store, log, options } = d;
  const ctx = contextOf(input.chargeTo);
  const [twins, earlier, images, platformNames, sector] = await Promise.all([store.twins(study.twinRefs), store.replies(study.id), d.images(input.items), store.platformNames().catch(() => ({})), store.sectorPrior(study.sector).catch(() => null)]);
  const replies = new Map<string, TwinReply>(earlier.map((r) => [r.twinRef, r]));
  const total = twins.length;
  const advance = () => onProgress(0.04 + 0.86 * (replies.size / Math.max(1, total)));
  advance();

  let closed = false;
  let hopeless: unknown = null;
  const note = (e: unknown) => { if (e instanceof IntegrationError && HOPELESS.has(e.kind)) hopeless ??= e; };
  const limit = createLimit(options.concurrency);
  const missing = twins.filter((t) => !replies.has(t.ref));
  const people = await d.panels.ready(missing, input.audience, ctx);
  const work = Promise.all(missing.map(async ({ ref }) => {
    try {
      const twin = await people.get(ref)!;
      await limit(async () => {
        if (closed || hopeless) return;
        // Noted before the slot is handed on, so the next person in line is not asked for nothing
        const reply = await askTwin({ llm: d.llm, twin, studyId: study.id, input, images, platformNames, retryMs: options.retryMs, ctx }).catch((e: unknown) => { note(e); throw e; });
        if (closed) return;
        await store.saveReply(study.id, reply);
        replies.set(ref, reply);
        advance();
      });
    } catch (e) {
      note(e);
      log("twin_failed", { study: study.id, twin: ref, reason: e instanceof Error ? e.message : String(e) });
    }
  }));
  await settleWithin(work, { budgetMs: options.answerBudgetMs, hardMs: options.answerHardMs, ok: () => replies.size >= total * ENOUGH });
  closed = true;
  if (replies.size < total * LEAST) throw hopeless ?? new Error("Too few people answered to give a result. Run the test again.");

  // Panel order, so the same answers always give the same summary
  const answered = twins.flatMap((t) => replies.get(t.ref) ?? []);
  const answers = answered.flatMap((r) => r.answers);
  const groupings = new Map<string, ItemGrouping>();
  const wrongFit: string[] = [];
  let summed = 0;
  const summaries = createLimit(options.concurrency);
  await Promise.all(input.items.map((item) => summaries(async () => {
    const s = await Promise.race([summarise(d.llm, item, input, answers, ctx), sleep(options.summaryMs).then(() => null)]).catch((e: unknown) => { log("summary_failed", { study: study.id, item: item.itemId, reason: e instanceof Error ? e.message : String(e) }); return null; });
    if (s?.item) groupings.set(item.itemId, s.item);
    if (s?.wrongAudience) wrongFit.push(s.wrongAudience);
    onProgress(0.9 + 0.09 * (++summed / input.items.length));
  })));

  const items = itemResults(study.itemIds, answers, groupings);
  const notes: string[] = [];
  const relevance = items.reduce((a, i) => a + i.questions.relevance, 0) / items.length;
  if (relevance < 2 && wrongFit.length * 2 >= items.length) notes.push(wrongFit[0]!);
  const unchecked = items.filter((i) => !groupings.has(i.itemId)).length;
  if (unchecked) notes.push(`For ${unchecked} of ${items.length} ads we could not check whether people understood the message. The reasons shown are single quotes.`);
  if (images.failed.length) notes.push(`The pictures for ${images.failed.length} of ${items.length} ads could not be loaded, so people judged those from the description.`);
  return {
    panel: { requested: study.requested, matched: answered.length, matchQuality: study.matchQuality },
    confidence: confidenceOf({ items, answers, asked: total, answered: answered.length, sector, notes, final: true }), items,
  };
}

/** One ad per call: short enough to come back in seconds, and all ads are sorted at the same time. */
async function summarise(llm: LlmClient, item: BroxItem, input: BroxStudyInput, all: BroxTwinAnswer[], ctx: CallContext): Promise<{ item: ItemGrouping | null; wrongAudience: string | null }> {
  const answers = all.filter((a) => a.itemId === item.itemId);
  const sheet = studySheet([item], answers);
  const { object } = await llm.object({
    task: "study_summary", promptKey: "study_summary", schema: StudySummaryLlm, schemaName: "StudySummaryLlm", ctx,
    vars: { group: audienceSheet(input.audience), goalAction: input.campaign.goalAction, items: sheet.itemsText, answers: sheet.answersText },
  });
  const summary = studySummaryFromLlm(object, sheet, answers);
  return { item: summary.items[0] ?? null, wrongAudience: summary.wrongAudience };
}
