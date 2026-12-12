import { type BroxAdapter, type BroxItem, type BroxItemResult, type BroxStudy, type BroxStudyInput, type BroxTwinAnswer } from "@marketone/core";
import { rankItems, scoreItem } from "../judge-results.ts";
import { callVendor } from "../lib/call.ts";
import { IntegrationError, type CallContext, type IntegrationConfig, type IntegrationDeps, type JudgeClient } from "../types.ts";

/** A stable number from 0 to 1 for a piece of text. */
export function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const pick = <T>(from: readonly T[], seed: string): T => from[Math.floor(hash01(seed) * from.length)]!;
const round = (n: number) => Math.round(n * 100) / 100;
const score5 = (n: number) => Math.min(5, Math.max(1, n));

const LIKED = ["The first line sounded like something I would say", "I could see what it was without reading", "It showed the product being used, not posed", "The price was right there, so I kept reading", "It looked like a real photo, not an advert"];
const PUT_OFF = ["I could not tell what it was selling", "It looked like every other ad in my feed", "The headline was about them, not me", "Too much to read for one picture"];
const OBJECTIONS = ["I already have one that works", "Not sure it is worth the price", "I would want to read reviews first", "I do not know this brand", "I would wait for a sale", "I am not sure it would suit me"];
const FEELINGS = ["curious", "calm", "amused", "reassured", "bored", "sceptical", "interested", "rushed"];

/** Studies live for the life of the process, and are shared by every client made in it. */
const studies: Map<string, { input: BroxStudyInput; adapter: BroxAdapter }> = ((globalThis as { __judgeDouble?: Map<string, { input: BroxStudyInput; adapter: BroxAdapter }> }).__judgeDouble ??= new Map());

/** Scores come from a hash of the item, so a test sees the same winners and losers every time. */
export function createJudgeDouble(config: IntegrationConfig, deps: IntegrationDeps): JudgeClient {
  const run = async <T>(task: string, ctx: CallContext | undefined, make: () => T): Promise<T> => (await callVendor(deps, { vendor: "brox", task, ctx: ctx ?? { workspaceId: null }, timeoutMs: 5_000, retries: 0, run: async () => ({ value: make() }) })).value;
  const matched = (audience: BroxStudyInput["audience"], size: number) => ({ matched: Math.max(1, Math.round(size * (0.85 + 0.15 * hash01(`${audience.key} size`)))), quality: round(0.72 + 0.2 * hash01(`${audience.key} quality`)) });
  return {
    adapter: config.judgeAdapter ?? "simulated",
    matchPanel: (audience, size, ctx) => run("match", ctx, () => matched(audience, size)),
    runStudy: (input, idempotencyKey, ctx) => run("run", ctx, () => {
      const studyId = `st_double_${Math.floor(hash01(idempotencyKey) * 1e9).toString(36)}`;
      studies.set(studyId, { input, adapter: "simulated" });
      return { studyId };
    }),
    getStudy: (studyId, ctx) => run("get", ctx, () => {
      const hit = studies.get(studyId);
      if (!hit) throw new IntegrationError({ vendor: "brox", kind: "not_found", message: `No study ${studyId}`, plain: "That could not be found." });
      return study(studyId, hit.input, matched(hit.input.audience, hit.input.panelSize));
    }),
    askTwin: ({ twinRef, question, ctx }) => run("ask", ctx, () => ({ answer: `${pick(hash01(twinRef) > 0.5 ? LIKED : PUT_OFF, `${twinRef} ${question}`)}. ${pick(OBJECTIONS, `${question} ${twinRef}`)}.` })),
  };
}

function study(studyId: string, input: BroxStudyInput, panel: { matched: number; quality: number }): BroxStudy {
  const results = input.items.map((item): Omit<BroxItemResult, "rank"> => {
    const seed = `${input.audience.key}|${item.headline}|${item.body}|${item.itemId}`;
    // A wide base spread, so a batch always has clear winners and clear losers.
    const base = 1.9 + 2.5 * hash01(seed);
    const q = (name: string) => round(score5(base + 0.8 * (hash01(`${seed}|${name}`) - 0.5)));
    const questions = { stop: q("stop"), relevance: q("relevance"), offer: item.offer ? q("offer") : null, trust: q("trust"), intent: q("intent") };
    const good = base > 3;
    const some = (from: readonly string[], n: number, tag: string) => [...from].sort((a, b) => hash01(`${seed}${tag}${a}`) - hash01(`${seed}${tag}${b}`)).slice(0, n);
    return {
      itemId: item.itemId, score: scoreItem(questions), questions, understoodCorrectly: round(0.35 + 0.6 * Math.min(1, 0.4 * hash01(`${seed}|understood`) + (base - 1.6) / 2.5)),
      topReasons: good ? some(LIKED, 2, "reason") : [], objections: some(OBJECTIONS, 2, "objection"), feelings: some(FEELINGS, 3, "feeling"), phrases: some(LIKED, 1, "phrase"), bestVotes: 0, worstVotes: 0,
    };
  });
  const order = rankItems(results);
  const voters = panel.matched;
  const withVotes = results.map((r) => {
    const place = order.findIndex((o) => o.itemId === r.itemId);
    const portion = (n: number) => Math.round(voters * (0.5 / 2 ** n));
    return { ...r, bestVotes: portion(place), worstVotes: portion(order.length - 1 - place) };
  });
  return {
    studyId, status: "complete", source: "simulated", round: input.round, progress: 1,
    panel: { requested: input.panelSize, matched: panel.matched, matchQuality: panel.quality }, sector: input.audience.sector,
    confidence: { overall: round(0.55 + 0.2 * panel.quality), sectorPrior: 0.85, agreement: round(0.5 + 0.3 * hash01(studyId)), caveats: [] },
    items: rankItems(withVotes), twinAnswers: input.items.flatMap((item) => answersFor(item, input, results.find((r) => r.itemId === item.itemId)!)), error: null,
  };
}

function answersFor(item: BroxItem, input: BroxStudyInput, r: Omit<BroxItemResult, "rank">): BroxTwinAnswer[] {
  return Array.from({ length: 4 }, (_, i) => `tw_${Math.floor(hash01(`${input.audience.key} ${i}`) * 9000 + 1000)}`).flatMap((twinRef): BroxTwinAnswer[] => {
    const near = (n: number, tag: string) => Math.round(score5(n + 1.6 * (hash01(`${twinRef}${item.itemId}${tag}`) - 0.5)));
    const stop = near(r.questions.stop, "stop");
    return [
      { twinRef, itemId: item.itemId, question: "stop", score: stop, answer: `${pick(stop >= 3 ? LIKED : PUT_OFF, `${twinRef}${item.itemId}`)}.` },
      { twinRef, itemId: item.itemId, question: "intent", score: near(r.questions.intent, "intent"), answer: stop >= 3 ? "I would look it up when I have a minute." : "Probably not this week." },
      { twinRef, itemId: item.itemId, question: "barrier", score: null, answer: `${pick(OBJECTIONS, `${twinRef}${item.itemId}barrier`)}.` },
    ];
  });
}
