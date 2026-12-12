import { BROX_QUESTIONS, BroxStudy, type BroxAdapter, type BroxItemResult, type BroxQuestionKey, type BroxTwinAnswer } from "@marketone/core";
import recorded from "./brox-tools.json" with { type: "json" };
import { asList, asText, isRecord, loose, parseJson, rowsOf, type Synonyms, type ToolMapping } from "./lib/mcp.ts";
import { IntegrationError } from "./types.ts";

export interface BroxMapping {
  tools: Record<"panels" | "match" | "run" | "get" | "ask", ToolMapping>;
  synonyms: Synonyms; fields: Record<string, string[]>;
  questions: { key: string; scored: boolean; text: string }[];
  scoring: { weights: Record<"stop" | "relevance" | "trust" | "intent", number>; understoodFloor: number; tieStep: number; defaultSectorPrior: number; fullPanel: number };
}
const defaults = recorded as BroxMapping;
type Scoring = BroxMapping["scoring"];
type Unranked = Omit<BroxItemResult, "rank" | "score">;
type Scores = Partial<Record<BroxQuestionKey, number | null>>;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
const mean = (ns: number[]) => (ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 0);
const num = (v: unknown): number | undefined => {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string" || !v.trim()) return undefined;
  const n = Number(v.trim().replace(/%$/, "")) / (v.includes("%") ? 100 : 1);
  return Number.isFinite(n) ? n : undefined;
};
const share = (v: unknown): number | undefined => { const n = num(v); return n === undefined ? undefined : clamp(n > 1 ? n / 100 : n, 0, 1); };

/** Stop, relevance, trust and intent as one score out of 5. Intent counts most because it is closest to the goal. */
export function scoreItem(questions: Scores, s: Scoring = defaults.scoring): number {
  const used = (Object.entries(s.weights) as [keyof Scoring["weights"], number][]).filter(([q]) => (questions[q] ?? 0) > 0);
  const total = used.reduce((a, [, w]) => a + w, 0);
  return total ? round(clamp(used.reduce((a, [q, w]) => a + questions[q]! * w, 0) / total, 0, 5)) : 0;
}

/** Ads that most people misread go last whatever they score. Close scores are settled by the head to head votes. */
export function rankItems<T extends { itemId: string; score: number; understoodCorrectly: number; bestVotes: number; worstVotes: number }>(items: T[], s: Scoring = defaults.scoring): (T & { rank: number })[] {
  const step = (i: T) => Math.round(i.score / s.tieStep);
  const failed = (i: T) => (i.understoodCorrectly < s.understoodFloor ? 1 : 0);
  const votes = (i: T) => i.bestVotes - i.worstVotes;
  return [...items].sort((a, b) => failed(a) - failed(b) || step(b) - step(a) || votes(b) - votes(a) || b.score - a.score || a.itemId.localeCompare(b.itemId)).map((i, at) => ({ ...i, rank: at + 1 }));
}

const studyIn = (raw: unknown) => (isRecord(raw) && isRecord(raw.study) ? { ...raw, ...raw.study } : raw);

/** True when an answer says how a study is doing, even if that is badly. A study that failed gives its reason in `error`, which a failed call does too, but a failed call has no study to name. */
export function isStudyReport(raw: unknown, m: BroxMapping): boolean {
  const study = studyIn(raw);
  const status = asText(loose(study, "status", "state"))?.toLowerCase();
  if (!status) return false;
  return asText(loose(study, ...m.fields.studyId!)) !== null || /^(failed|cancelled|canceled)$/.test(status);
}

/** Turns any reasonable get_study answer, or an uploaded file, into a BroxStudy. Only the anonymous twin reference is kept about a person. */
export function mapStudy(raw: unknown, m: BroxMapping, o: { source: BroxAdapter; studyId?: string }): BroxStudy | null {
  const study = studyIn(raw);
  if (!isRecord(study)) return null;
  const f = (row: unknown, name: string) => loose(row, ...(m.fields[name] ?? [name]));
  const answers = list(study, "twinAnswers", "answers", "responses").map((r) => toAnswer(r, m)).filter((a): a is BroxTwinAnswer => a !== null);
  const given = list(study, "items", "results", "ads", "concepts").flatMap((row): Unranked[] => {
    const itemId = asText(f(row, "itemId"));
    if (!itemId) return [];
    const fromAnswers = summarise(itemId, answers);
    const scores = loose(row, "questions", "scores", "metrics") ?? row;
    const q = (key: BroxQuestionKey) => clamp(num(loose(scores, key)) ?? fromAnswers.questions[key as "stop"] ?? 0, 0, 5);
    const offer = num(loose(scores, "offer")) ?? fromAnswers.questions.offer;
    const words = (name: string, fallback: string[]) => { const v = asList2(f(row, name)); return v.length ? v : fallback; };
    return [{
      itemId, questions: { stop: q("stop"), relevance: q("relevance"), offer: offer ?? null, trust: q("trust"), intent: q("intent") },
      understoodCorrectly: share(f(row, "understoodCorrectly")) ?? fromAnswers.understoodCorrectly,
      topReasons: words("topReasons", fromAnswers.topReasons), objections: words("objections", fromAnswers.objections), feelings: asList(f(row, "feelings")).length ? asList(f(row, "feelings")) : fromAnswers.feelings,
      phrases: words("phrases", fromAnswers.phrases), bestVotes: Math.round(num(f(row, "bestVotes")) ?? fromAnswers.bestVotes), worstVotes: Math.round(num(f(row, "worstVotes")) ?? fromAnswers.worstVotes),
    }];
  });
  const items = given.length ? given : [...new Set(answers.map((a) => a.itemId))].map((id) => summarise(id, answers));
  const ranked = rankItems(items.map((i) => ({ ...i, score: scoreItem(i.questions, m.scoring) })), m.scoring);

  const status = readStatus(loose(study, "status", "state"), ranked.length > 0);
  const panel = loose(study, "panel");
  const twins = new Set(answers.map((a) => a.twinRef)).size;
  const matched = num(loose(panel, "matched", "size")) ?? num(loose(study, "matched", "panelSize")) ?? twins;
  const confidence = loose(study, "confidence");
  const sectorPrior = share(loose(confidence, "sectorPrior", "prior")) ?? m.scoring.defaultSectorPrior;
  const agreement = share(loose(confidence, "agreement")) ?? agreementOf(answers);
  const done = loose(study, "progress", "percentComplete");
  const progress = isRecord(done) ? (num(loose(done, "done", "completed")) ?? 0) / (num(loose(done, "total")) || 1) : (share(done) ?? 0);
  const problem = loose(study, "error", "failure");
  const out = BroxStudy.safeParse({
    studyId: asText(f(study, "studyId")) ?? o.studyId ?? "imported",
    status,
    // A server that says its answers are simulated is believed, even when it is reached through the live adapter.
    source: asText(loose(study, "source"))?.toLowerCase() === "simulated" ? "simulated" : o.source,
    round: Math.round(num(loose(study, "round")) ?? 1), progress: status === "complete" ? 1 : clamp(progress, 0, 1),
    panel: { requested: Math.round(num(loose(panel, "requested")) ?? matched), matched: Math.round(matched), matchQuality: share(loose(panel, "matchQuality", "quality")) ?? 0 },
    sector: asText(loose(study, "sector", "industry")) ?? "",
    confidence: {
      overall: share(loose(confidence, "overall", "score")) ?? share(confidence) ?? round(sectorPrior * (0.5 + 0.5 * (agreement ?? 0.5)) * Math.min(1, matched / m.scoring.fullPanel)),
      sectorPrior, agreement: agreement ?? null, caveats: asList2(loose(confidence, "caveats", "notes")),
    },
    items: ranked, twinAnswers: answers, error: asText(loose(problem, "message", "detail", "reason", "code")) ?? asText(problem),
  });
  return out.success ? out.data : null;
}

/** Reads the results file Brox sends back: a JSON export of a study, or a CSV with one row per answer or one row per person and ad. */
export function parseBroxImport(text: string): BroxStudy {
  const body = text.replace(/^﻿/, "").trim();
  const bad = (plain: string) => new IntegrationError({ vendor: "brox", kind: "invalid_input", message: `Brox import refused: ${plain}`, plain });
  if (!body) throw bad("That file is empty.");
  let raw = parseJson(body);
  if (raw === undefined && /^[[{]/.test(body)) throw bad("That file is not valid JSON. Ask Brox to export it again.");
  if (Array.isArray(raw)) raw = raw.length === 1 && isRecord(raw[0]) && loose(raw[0], "items", "twinAnswers", "answers") ? raw[0] : fromTable(raw.filter(isRecord));
  if (raw === undefined) raw = fromTable(parseCsv(body));
  const study = mapStudy(isRecord(raw) && !("status" in raw) ? { ...raw, status: "complete" } : raw, defaults, { source: "brox_demo_import" });
  if (!study || study.items.length === 0) throw bad("We could not find any ad scores in that file. It needs a column for the ad and a column for each answer.");
  const unread = !study.twinAnswers.some((a) => a.question === "understanding") && !hasUnderstanding(raw);
  return {
    ...study, source: "brox_demo_import",
    confidence: { ...study.confidence, caveats: unread ? [...study.confidence.caveats, "The file does not say how many people understood each ad, so that check was skipped."] : study.confidence.caveats },
  };
}

const hasUnderstanding = (raw: unknown) => list(raw, "items", "results", "ads", "concepts").some((r) => loose(r, ...defaults.fields.understoodCorrectly!) !== undefined);
const list = (row: unknown, ...names: string[]) => { const v = loose(row, ...names); return Array.isArray(v) ? v.filter(isRecord) : isRecord(v) ? rowsOf(v) : []; };
/** Sentences contain commas, so unlike asList this never splits on them. */
const asList2 = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(asText).filter((s): s is string => Boolean(s)))] : typeof v === "string" && v.trim() ? v.split(/\s*[|;\n]\s*/).filter(Boolean) : []);

function readStatus(v: unknown, hasItems: boolean): BroxStudy["status"] {
  const s = asText(v)?.toLowerCase() ?? "";
  if (/^(complete|completed|done|finished|success|succeeded)$/.test(s)) return "complete";
  if (/^(failed|error|cancelled|canceled)$/.test(s)) return "failed";
  if (/^(queued|pending|created|scheduled)$/.test(s)) return "queued";
  return !s && hasItems ? "complete" : "running";
}

function questionKey(v: unknown): BroxQuestionKey | null {
  const s = asText(v)?.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") ?? "";
  if ((BROX_QUESTIONS as readonly string[]).includes(s)) return s as BroxQuestionKey;
  if (/^(understood|comprehension)/.test(s)) return "understanding";
  const n = /^(?:q|question_?)?(\d{1,2})(?:_|$)/.exec(s)?.[1];
  return (n ? BROX_QUESTIONS[Number(n) - 1] : undefined) ?? BROX_QUESTIONS.find((q) => s.startsWith(q) || s.endsWith(`_${q}`)) ?? null;
}

function toAnswer(row: Record<string, unknown>, m: BroxMapping): BroxTwinAnswer | null {
  const f = (name: string) => loose(row, ...m.fields[name]!);
  const twinRef = asText(f("twinRef"));
  const question = questionKey(f("question"));
  const itemId = asText(loose(row, ...m.fields.itemId!.filter((n) => n !== "id")));
  if (!twinRef || !itemId || !question) return null;
  const answer = asText(f("answer")) ?? "";
  const score = num(f("score")) ?? leadingScore(answer);
  return { twinRef, itemId, question, score: score ?? null, answer };
}

/** From this score out of 5 a person liked what they saw. Anything lower, or no score at all, is not praise. */
const LIKED = 4;
const leadingScore = (text: string) => num(/^\s*([0-5](?:\.\d+)?)(?:\s*\/\s*5)?\s*(?:$|[-:.,)])/.exec(text)?.[1]);

function summarise(itemId: string, all: BroxTwinAnswer[]): Unranked {
  const mine = all.filter((a) => a.itemId === itemId);
  const by = (q: BroxQuestionKey) => mine.filter((a) => a.question === q);
  const average = (q: BroxQuestionKey) => { const s = by(q).flatMap((a) => (typeof a.score === "number" ? [a.score] : [])); return s.length ? round(mean(s)) : undefined; };
  const understood = by("understanding").flatMap((a) => {
    if (typeof a.score === "number") return [a.score > 1 ? Number(a.score >= 3) : a.score];
    return /^(yes|true|correct|no|false|incorrect)\b/i.test(a.answer) ? [Number(/^(yes|true|correct)/i.test(a.answer))] : [];
  });
  const said = (q: BroxQuestionKey, likedFirst = false, least = 0) => by(q).filter((a) => (a.score ?? 0) >= least).sort((a, b) => (likedFirst ? (b.score ?? 0) - (a.score ?? 0) : 0)).map((a) => a.answer.replace(/^\s*[0-5](?:\.\d+)?(?:\s*\/\s*5)?\s*[-:.,)]\s*/, "").trim()).filter((t) => t.length > 2 && !/^[\d.]+$/.test(t));
  const vote = (a: BroxTwinAnswer) => (/^(best|most|top|yes|first)\b/i.test(a.answer) ? 1 : /^(worst|least|last)\b/i.test(a.answer) ? -1 : typeof a.score !== "number" ? 0 : a.score >= 4 ? 1 : a.score <= 2 ? -1 : 0);
  return {
    itemId, questions: { stop: average("stop") ?? 0, relevance: average("relevance") ?? 0, offer: average("offer") ?? null, trust: average("trust") ?? 0, intent: average("intent") ?? 0 },
    understoodCorrectly: understood.length ? round(mean(understood)) : 1,
    topReasons: mostCommon(said("stop", true, LIKED), 3), objections: mostCommon(said("barrier"), 3), feelings: mostCommon(by("feeling").flatMap((a) => asList(a.answer)).map((w) => w.toLowerCase()), 5),
    phrases: [...new Set([...said("stop", true), ...said("barrier")])].filter((t) => t.length <= 90).slice(0, 5),
    bestVotes: by("head_to_head").filter((a) => vote(a) > 0).length, worstVotes: by("head_to_head").filter((a) => vote(a) < 0).length,
  };
}

function mostCommon(words: string[], keep: number): string[] {
  const seen = new Map<string, { text: string; count: number }>();
  for (const w of words) { const k = w.toLowerCase(); const hit = seen.get(k); if (hit) hit.count++; else seen.set(k, { text: w, count: 1 }); }
  return [...seen.values()].sort((a, b) => b.count - a.count).slice(0, keep).map((w) => w.text);
}

/** 1 when everyone gives the same score to the same ad, falling towards 0 as scores spread out. */
function agreementOf(answers: BroxTwinAnswer[]): number | undefined {
  const groups = new Map<string, number[]>();
  for (const a of answers) if (typeof a.score === "number" && a.question !== "head_to_head" && a.question !== "understanding") groups.set(`${a.itemId} ${a.question}`, [...(groups.get(`${a.itemId} ${a.question}`) ?? []), a.score]);
  const spreads = [...groups.values()].filter((s) => s.length > 1).map((s) => { const mid = mean(s); return Math.sqrt(mean(s.map((n) => (n - mid) ** 2))); });
  return spreads.length ? round(clamp(1 - mean(spreads) / 2, 0, 1)) : undefined;
}

/** A table is either one row per answer, one row per person and ad with a column per question, or one row per ad. */
function fromTable(rows: Record<string, unknown>[]): Record<string, unknown> {
  const { fields } = defaults;
  const first = rows[0] ?? {};
  const meta = { studyId: loose(first, "study_id", "study"), round: loose(first, "round"), sector: loose(first, "sector", "industry"), panel: { requested: loose(first, "requested"), matchQuality: loose(first, "match_quality") } };
  const hasTwins = rows.some((r) => loose(r, ...fields.twinRef!) !== undefined);
  if (!hasTwins) return { ...meta, items: rows.map((r) => byQuestion(r)) };
  if (rows.some((r) => loose(r, "question", "question_key") !== undefined)) return { ...meta, twinAnswers: rows };
  const answers = rows.flatMap((r) => {
    const twinRef = loose(r, ...fields.twinRef!);
    const itemId = loose(r, ...fields.itemId!);
    return Object.entries(r).flatMap(([column, cell]) => {
      const question = /reason|why|comment|verbatim/i.test(column) ? null : questionKey(column);
      if (!question || cell === "" || cell === null) return [];
      const why = Object.entries(r).find(([c]) => /reason|why|comment|verbatim/i.test(c) && questionKey(c.replace(/[\s_-]*(reason|why|comment|verbatim)s?$/i, "")) === question)?.[1];
      return [{ twinRef, itemId, question, score: num(cell) ?? leadingScore(asText(cell) ?? ""), answer: asText(why) ?? asText(cell) ?? "" }];
    });
  });
  return { ...meta, twinAnswers: answers };
}

function byQuestion(row: Record<string, unknown>): Record<string, unknown> {
  const questions = Object.fromEntries(Object.entries(row).flatMap(([column, cell]) => { const q = questionKey(column); return q && num(cell) !== undefined ? [[q, num(cell)]] : []; }));
  const understanding = questions.understanding;
  return { ...row, questions, ...(understanding !== undefined && loose(row, ...defaults.fields.understoodCorrectly!) === undefined ? { understoodCorrectly: understanding } : {}) };
}

function parseCsv(text: string): Record<string, unknown>[] {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const separator = [",", ";", "\t"].map((s) => ({ s, n: firstLine.split(s).length })).sort((a, b) => b.n - a.n)[0]!.s;
  const table: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; continue; }
    if (c === '"' && cell === "") quoted = true;
    else if (c === separator) { table.at(-1)!.push(cell); cell = ""; }
    else if (c === "\n") { table.at(-1)!.push(cell); cell = ""; table.push([]); }
    else if (c !== "\r") cell += c;
  }
  table.at(-1)!.push(cell);
  const [header = [], ...rows] = table.filter((r) => r.some((v) => v.trim() !== ""));
  return rows.map((r) => Object.fromEntries(header.map((h, at) => [h.trim(), (r[at] ?? "").trim()])));
}
