import type { BroxItemResult, BroxQuestionKey, BroxStudy, BroxTwinAnswer, StudySummary } from "@marketone/core";
import type { SectorPrior } from "./types.ts";

/** Intent counts most because it is closest to what the campaign is for. The app's own client weighs the answers the same way. */
const WEIGHTS = { stop: 0.2, relevance: 0.25, trust: 0.2, intent: 0.35 } as const;
const UNDERSTOOD_FLOOR = 0.5;
const TIE = 0.1;
const FULL_PANEL = 30;
/** Only used while the sectors table is empty. */
const PRIOR_WITHOUT_TABLE = 0.85;

export type ItemGrouping = StudySummary["items"][number];
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
const mean = (ns: number[]) => (ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 0);

/** Scores and votes come from the answers. The grouped reasons come from the summary when there is one, otherwise from the people's own words. */
export function itemResults(itemIds: string[], answers: BroxTwinAnswer[], groupings: ReadonlyMap<string, ItemGrouping> = new Map()): BroxItemResult[] {
  const rows = itemIds.map((itemId) => {
    const mine = answers.filter((a) => a.itemId === itemId);
    const of = (q: BroxQuestionKey) => mine.filter((a) => a.question === q);
    const average = (q: BroxQuestionKey) => round(mean(of(q).flatMap((a) => (typeof a.score === "number" ? [a.score] : []))));
    const questions = { stop: average("stop"), relevance: average("relevance"), offer: of("offer").length ? average("offer") : null, trust: average("trust"), intent: average("intent") };
    const votes = of("head_to_head");
    const grouped = groupings.get(itemId);
    const own = ownWords(mine);
    return {
      itemId, questions, score: round(WEIGHTS.stop * questions.stop + WEIGHTS.relevance * questions.relevance + WEIGHTS.trust * questions.trust + WEIGHTS.intent * questions.intent),
      understoodCorrectly: grouped ? round(grouped.understoodCorrectly) : 1,
      topReasons: grouped ? grouped.topReasons.slice(0, 5) : own.reasons, objections: grouped ? grouped.objections.slice(0, 5) : own.objections,
      feelings: grouped?.feelings.length ? grouped.feelings.slice(0, 5) : own.feelings, phrases: grouped?.phrases.slice(0, 5) ?? [],
      bestVotes: votes.filter((a) => (a.score ?? 0) >= 4).length, worstVotes: votes.filter((a) => (a.score ?? 5) <= 2).length,
    };
  });
  const misread = (i: (typeof rows)[number]) => (i.understoodCorrectly < UNDERSTOOD_FLOOR ? 1 : 0);
  // An ad most people misread goes last whatever it scored. Scores this close are settled by which ad people picked as best and worst.
  return rows
    .sort((a, b) => misread(a) - misread(b) || Math.round(b.score / TIE) - Math.round(a.score / TIE) || (b.bestVotes - b.worstVotes) - (a.bestVotes - a.worstVotes) || b.score - a.score || a.itemId.localeCompare(b.itemId))
    .map((item, at) => ({ ...item, rank: at + 1 }));
}

function ownWords(mine: BroxTwinAnswer[]) {
  const said = (q: BroxQuestionKey, keep: (score: number) => boolean) => mine.filter((a) => a.question === q && a.answer && keep(a.score ?? 0)).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).map((a) => a.answer);
  const counts = new Map<string, number>();
  for (const word of mine.filter((a) => a.question === "feeling").flatMap((a) => a.answer.split(",")).map((w) => w.trim().toLowerCase()).filter(Boolean)) counts.set(word, (counts.get(word) ?? 0) + 1);
  return {
    reasons: [...new Set(said("stop", (s) => s >= 4))].slice(0, 3), objections: [...new Set(said("barrier", () => true))].slice(0, 3),
    feelings: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w]) => w),
  };
}

/** 1 when everyone gives the same scores, falling to 0 when people are as split as a 1 to 5 scale allows. */
export function agreementOf(answers: BroxTwinAnswer[]): number | null {
  const groups = new Map<string, number[]>();
  for (const a of answers) {
    if (typeof a.score !== "number" || a.question === "head_to_head") continue;
    const key = `${a.itemId}\n${a.question}`;
    groups.set(key, [...(groups.get(key) ?? []), a.score]);
  }
  const spreads = [...groups.values()].filter((g) => g.length > 1).map((g) => { const m = mean(g); return Math.sqrt(mean(g.map((s) => (s - m) ** 2))); });
  return spreads.length ? round(Math.min(1, Math.max(0, 1 - mean(spreads) / 2))) : null;
}

export interface ConfidenceInput { items: BroxItemResult[]; answers: BroxTwinAnswer[]; asked: number; answered: number; sector: SectorPrior | null; notes?: string[]; final: boolean }
export function confidenceOf(i: ConfidenceInput): BroxStudy["confidence"] {
  const agreement = agreementOf(i.answers);
  const sectorPrior = i.sector?.prior ?? PRIOR_WITHOUT_TABLE;
  const overall = i.answered ? round(sectorPrior * (0.5 + 0.5 * (agreement ?? 0.5)) * Math.min(1, i.answered / FULL_PANEL)) : 0;
  return { overall, sectorPrior, agreement, caveats: i.final ? caveats(i, agreement) : [] };
}

function caveats(i: ConfidenceInput, agreement: number | null): string[] {
  const [first, second] = i.items;
  const out = ["These are invented people, not real customers. Treat the confidence as an estimate."];
  if (i.sector && !i.sector.known) out.push("This kind of business has no track record here yet, so the confidence uses the usual figure.");
  else if (i.sector && i.sector.prior < i.sector.typical) out.push(`Tests like this have been less reliable for ${i.sector.label.toLowerCase()}. Give the live results more weight.`);
  if (i.answered < i.asked) out.push(`${i.asked - i.answered} of ${i.asked} people did not answer, so the scores come from the other ${i.answered}.`);
  if (i.answered < FULL_PANEL) out.push(`Only ${i.answered} people answered, so small differences mean little.`);
  if (agreement !== null && agreement < 0.4) out.push("People disagreed a lot. The average hides two camps, so read the reasons on both sides.");
  if (agreement !== null && agreement > 0.95 && i.answered > 5) out.push("Nearly everyone gave the same scores, which is rare in real life. Treat this result with care.");
  if (first && second && Math.round(first.score / TIE) === Math.round(second.score / TIE) && first.understoodCorrectly >= UNDERSTOOD_FLOOR && second.understoodCorrectly >= UNDERSTOOD_FLOOR) out.push("The top two scored about the same. The order between them comes from which one people picked as best and worst.");
  return [...out, ...(i.notes ?? [])];
}
