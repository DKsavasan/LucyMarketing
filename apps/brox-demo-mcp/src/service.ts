import { randomUUID } from "node:crypto";
import { itemSheet, type BroxAudience, type BroxQuestionKey, type BroxStudy } from "@marketone/core";
import { IntegrationError, type LlmClient } from "@marketone/integrations";
import { orderFor } from "./ask.ts";
import { PANEL_MAX } from "./bank.ts";
import { groupBy } from "./group.ts";
import type { ImageLoader } from "./images.ts";
import { createLimit } from "./limit.ts";
import { createPanels } from "./panels.ts";
import { pickTwins, shortHash, twinSheet } from "./plan.ts";
import { runStudy as run, type RunnerOptions } from "./runner.ts";
import { confidenceOf, itemResults } from "./scoring.ts";
import { contextOf, ToolError, type ChargeTo, type Log, type Store, type StudyInput, type StudyRow } from "./types.ts";

const SOURCE = "simulated" as const;
const MAX_ATTEMPTS = 5;
export const FOLLOW_UP_PROMPT = "twin_follow_up";

export interface ServiceOptions extends RunnerOptions { maxStudies: number; heartbeatMs: number; staleMs: number; recoverMs: number }
export const DEFAULT_OPTIONS: ServiceOptions = {
  concurrency: 12, answerBudgetMs: 60_000, answerHardMs: 240_000, summaryMs: 22_000, retryMs: 500,
  maxStudies: 4, heartbeatMs: 2_000, staleMs: 20_000, recoverMs: 10_000,
};

export interface RunStudyArgs extends StudyInput { twinRefs?: string[] | undefined; sector?: string | undefined; idempotencyKey?: string | undefined }
export interface PanelCount { name: string; count: number }
export interface PanelSummary { key: string; name: string; sector: string; twins: number; ready: number; countries: PanelCount[]; ageBands: PanelCount[]; interests: PanelCount[] }
export interface MatchedTwin { twinRef: string; matchScore: number; age: number; country: string; interests: string[] }

export interface BroxService {
  listPanels(): Promise<{ source: typeof SOURCE; panels: PanelSummary[] }>;
  matchTwins(audience: BroxAudience, size: number, chargeTo?: ChargeTo): Promise<{ source: typeof SOURCE; panelKey: string; requested: number; matched: number; matchQuality: number; twins: MatchedTwin[] }>;
  runStudy(args: RunStudyArgs): Promise<{ source: typeof SOURCE; studyId: string; status: BroxStudy["status"]; panel: BroxStudy["panel"] }>;
  getStudy(studyId: string): Promise<BroxStudy>;
  /** Without `chargeTo` the answer is charged to whoever the study was for. */
  askTwin(args: { studyId: string; twinRef: string; question: string; chargeTo?: ChargeTo | undefined }): Promise<{ source: typeof SOURCE; studyId: string; twinRef: string; question: string; answer: string }>;
  health(): Promise<{ ok: boolean; database: boolean; running: number; queued: number }>;
  /** Picks up studies that another process left behind, now and then every few seconds. */
  start(): void;
  /** Hands unfinished studies back so the next process can carry on at once. */
  stop(): Promise<void>;
  /** Resolves when nothing is running here. Used by tests. */
  idle(): Promise<void>;
}

export function createBroxService(o: { store: Store; llm: LlmClient; images: ImageLoader; log?: Log; options?: Partial<ServiceOptions> }): BroxService {
  const options = { ...DEFAULT_OPTIONS, ...o.options };
  const { store, llm } = o;
  const log: Log = o.log ?? (() => undefined);
  const owner = randomUUID();
  const panels = createPanels({ store, llm, log, limit: createLimit(options.concurrency) });
  const studySlots = createLimit(options.maxStudies);
  const jobs = new Map<string, { status: "queued" | "running"; progress: number; done: Promise<void> }>();
  let heart: NodeJS.Timeout | null = null;
  let recovery: NodeJS.Timeout | null = null;
  let stopped = false;

  async function beat(): Promise<void> {
    await Promise.all([...jobs].map(([id, job]) => store.beat(id, owner, { status: job.status, progress: job.progress }).catch((e: unknown) => { log("heartbeat_failed", { study: id, reason: String(e) }); })));
  }

  function enqueue(study: StudyRow): void {
    if (stopped || jobs.has(study.id)) return;
    const job = { status: "queued" as "queued" | "running", progress: study.progress, done: Promise.resolve() };
    jobs.set(study.id, job);
    heart ??= setInterval(() => void beat(), options.heartbeatMs);
    job.done = studySlots(async () => {
      if (stopped) return;
      const started = Date.now();
      job.status = "running";
      try {
        if (study.attempts > MAX_ATTEMPTS) throw new ToolError("This test stopped part way several times, so we gave up on it. Start a new one.");
        await store.beat(study.id, owner, { status: "running", progress: job.progress });
        const input = await store.studyInput(study.id);
        if (!input) throw new Error("The study has no input");
        const result = await run({ store, llm, panels, images: o.images, log, options }, study, input, (share) => { job.progress = Math.max(job.progress, Math.min(0.99, share)); });
        if (stopped) return;
        await store.finish(study.id, owner, { status: "complete", result });
        log("study_complete", { study: study.id, people: result.panel.matched, seconds: Math.round((Date.now() - started) / 1000) });
      } catch (e) {
        if (stopped) return;
        log("study_failed", { study: study.id, reason: e instanceof Error ? e.message : String(e) });
        await store.finish(study.id, owner, { status: "failed", error: plain(e) }).catch((again: unknown) => log("study_not_closed", { study: study.id, reason: String(again) }));
      }
    }).finally(() => {
      jobs.delete(study.id);
      if (!jobs.size && heart) { clearInterval(heart); heart = null; }
    });
  }

  async function recover(): Promise<void> {
    if (stopped) return;
    const left = (await store.claimStale(owner, new Date(Date.now() - options.staleMs))).filter((s) => !jobs.has(s.id));
    for (const study of left) { log("study_resumed", { study: study.id, attempt: study.attempts }); enqueue(study); }
  }

  async function pick(audience: BroxAudience, size: number) {
    const chosen = pickTwins(await panels.ensure(audience, size), audience, size);
    return { chosen, quality: chosen.length ? Math.round((chosen.reduce((a, c) => a + c.score, 0) / chosen.length) * 100) / 100 : 0 };
  }

  return {
    async listPanels() {
      const byPanel = groupBy(await store.members(), (m) => m.audienceKey);
      return {
        source: SOURCE,
        panels: [...byPanel].map(([key, people]) => ({
          key, name: people[0]!.panelName, sector: people[0]!.sector, twins: people.length, ready: people.filter((p) => p.ready).length,
          countries: count(people.map((p) => p.country || "Not set")), ageBands: count(people.map((p) => ageBand(p.age))).sort((a, b) => a.name.localeCompare(b.name)), interests: count(people.flatMap((p) => p.interests)),
        })),
      };
    },

    async matchTwins(audience, size, chargeTo) {
      const wanted = Math.min(PANEL_MAX, Math.max(1, size));
      const { chosen, quality } = await pick(audience, wanted);
      // People are written in the background from here, so the study that usually follows starts with them ready.
      void panels.ready(chosen.map((c) => c.twin), audience, contextOf(chargeTo)).catch((e: unknown) => log("panel_failed", { reason: String(e) }));
      return {
        source: SOURCE, panelKey: audience.key, requested: size, matched: chosen.length, matchQuality: quality,
        twins: chosen.map(({ twin, score }) => ({ twinRef: twin.ref, matchScore: score, age: twin.plan.age, country: twin.plan.country, interests: twin.plan.interests })),
      };
    },

    async runStudy({ twinRefs, sector, idempotencyKey, chargeTo, ...input }) {
      const itemIds = input.items.map((i) => i.itemId);
      if (new Set(itemIds).size !== itemIds.length) throw new ToolError("Invalid items: every ad needs its own itemId.");
      const key = idempotencyKey ?? shortHash(JSON.stringify([input, twinRefs ?? null]), 40);
      const id = `st_demo_${shortHash(key, 16)}`;
      const reply = (s: StudyRow) => ({ source: SOURCE, studyId: s.id, status: s.status, panel: { requested: s.requested, matched: s.twinRefs.length, matchQuality: s.matchQuality } });

      // The key decides, not the content: a retried job may carry freshly signed picture links for the same ads.
      const existing = await store.study(id);
      if (existing) {
        if (existing.status !== "failed" || !(await store.reopen(id, owner))) return reply(existing);
        const study = { ...existing, status: "queued" as const, attempts: 0, error: null };
        enqueue(study);
        return reply(study);
      }

      let refs: string[];
      let quality: number;
      if (twinRefs?.length) {
        refs = [...new Set(twinRefs)].slice(0, input.panelSize);
        const people = await store.twins(refs);
        const unknown = refs.filter((r) => !people.some((p) => p.ref === r));
        if (unknown.length) throw new ToolError(`Twin not found: ${unknown.slice(0, 3).join(", ")}${unknown.length > 3 ? ` and ${unknown.length - 3} more` : ""}. Call match_twins first.`);
        const scores = pickTwins(people, input.audience, people.length).map((p) => p.score);
        quality = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100;
      } else {
        const picked = await pick(input.audience, input.panelSize);
        refs = picked.chosen.map((c) => c.twin.ref);
        quality = picked.quality;
      }
      const { study, created } = await store.createStudy({ id, idempotencyKey: key, round: input.round, sector: sector ?? input.audience.sector, input: { ...input, ...(chargeTo ? { chargeTo } : {}) }, itemIds, twinRefs: refs, requested: input.panelSize, matchQuality: quality }, owner);
      if (created) enqueue(study);
      return reply(study);
    },

    async getStudy(studyId) {
      const study = await store.study(studyId);
      if (!study) throw new ToolError(`Study not found: ${studyId}`);
      const order = new Map(study.twinRefs.map((ref, at) => [ref, at]));
      const replies = (await store.replies(studyId)).sort((a, b) => (order.get(a.twinRef) ?? 0) - (order.get(b.twinRef) ?? 0));
      const answers = replies.flatMap((r) => r.answers);
      const here = jobs.get(studyId);
      const head = {
        studyId, status: study.status, source: SOURCE, round: study.round, sector: study.sector, twinAnswers: answers, error: study.error,
        progress: study.status === "complete" ? 1 : Math.max(study.progress, here?.progress ?? 0),
      };
      if (study.result) return { ...head, ...study.result };
      const items = replies.length ? itemResults(study.itemIds, answers) : [];
      const prior = await store.sectorPrior(study.sector).catch(() => null);
      return {
        ...head, panel: { requested: study.requested, matched: study.twinRefs.length, matchQuality: study.matchQuality },
        confidence: confidenceOf({ items, answers, asked: study.twinRefs.length, answered: replies.length, sector: prior, final: false }), items,
      };
    },

    async askTwin({ studyId, twinRef, question, chargeTo }) {
      const [study, input, [twin], replies] = await Promise.all([store.study(studyId), store.studyInput(studyId), store.twins([twinRef]), store.replies(studyId)]);
      if (!study || !input) throw new ToolError(`Study not found: ${studyId}`);
      if (!twin || !study.twinRefs.includes(twinRef)) throw new ToolError(`Twin not found in this study: ${twinRef}`);
      const ctx = contextOf(chargeTo ?? input.chargeTo);
      const person = await (await panels.ready([twin], input.audience, ctx)).get(twinRef)!;
      const shown = orderFor(input.items, studyId, twinRef);
      const sheet = itemSheet(shown);
      const mine = replies.find((r) => r.twinRef === twinRef);
      const said = mine ? shown.map((i) => `Ad ${sheet.refFor(i.itemId)}\n${mine.answers.filter((a) => a.itemId === i.itemId).map((a) => `${LABELS[a.question]}${a.score != null && a.question !== "head_to_head" ? ` (${a.score} of 5)` : ""}: ${a.question === "head_to_head" ? ((a.score ?? 0) >= 4 ? "Most likely to act on this one. " : "Least likely to act on this one. ") : ""}${a.answer}`).join("\n")}`).join("\n\n") : "You have not said anything about them yet.";
      const { text } = await llm.text({
        task: "twin_answer", promptKey: FOLLOW_UP_PROMPT, ctx, maxOutputTokens: 1_200,
        vars: { twin: twinSheet(person), brand: input.campaign.brand, product: input.campaign.product, context: input.context?.trim() ? `What today is like for you: ${input.context.trim()}` : "", ads: sheet.text, answers: said, question },
      });
      const answer = text.trim().replace(/^"([\s\S]*)"$/, "$1").trim();
      if (!answer) throw new ToolError("That person had nothing to say. Try asking another way.");
      return { source: SOURCE, studyId, twinRef, question, answer };
    },

    async health() {
      const database = await Promise.race([store.ping().then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 2_000).unref())]);
      const states = [...jobs.values()].map((j) => j.status);
      return { ok: database, database, running: states.filter((s) => s === "running").length, queued: states.filter((s) => s === "queued").length };
    },

    start() {
      const tick = () => void recover().catch((e: unknown) => log("recovery_failed", { reason: e instanceof Error ? e.message : String(e) }));
      tick();
      recovery ??= setInterval(tick, options.recoverMs);
    },
    async stop() {
      stopped = true;
      for (const timer of [heart, recovery]) if (timer) clearInterval(timer);
      heart = recovery = null;
      if (jobs.size) await store.release(owner);
    },
    async idle() { while (jobs.size) await Promise.all([...jobs.values()].map((j) => j.done)); },
  };
}

const LABELS: Record<BroxQuestionKey, string> = {
  stop: "Would you stop", understanding: "What you thought it offers", relevance: "Relevant to you", offer: "The offer", trust: "Trust", next_step: "What you would do next", intent: "Likely to act this week", barrier: "What holds you back", feeling: "How it makes you feel", head_to_head: "Compared with the others",
};

const plain = (e: unknown): string => (e instanceof IntegrationError ? e.plain : e instanceof ToolError || (e instanceof Error && e.message.startsWith("Too few people")) ? e.message : "Something went wrong while people were answering. Run the test again.");

function count(values: string[]): PanelCount[] {
  const seen = new Map<string, number>();
  for (const v of values) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
const BANDS = [18, 25, 35, 45, 55, 65];
const ageBand = (age: number): string => {
  const at = BANDS.findLastIndex((from) => age >= from);
  return at < 0 ? "Under 18" : at === BANDS.length - 1 ? "65 and over" : `${BANDS[at]} to ${BANDS[at + 1]! - 1}`;
};
