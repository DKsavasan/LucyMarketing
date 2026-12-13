import "server-only";
import { AdFormat, daysInclusive, trigramSimilarity, type CampaignPlan, type Goal } from "@marketone/core";
import { budgetGuide } from "@/server/plan/compute.ts";
import { FROM_EXAMPLE, restsOnExamples } from "@/server/plan/examples.ts";
import { moneyFromLastTime, withBest } from "@/server/plan/last-time.ts";
import { pastOf } from "@/server/plan/past.ts";
import { platformsNamed } from "@/server/plan/sentence.ts";
import type { PlanDraft, PlanInputs } from "@/server/plan/types.ts";
import { evidenceOf, evidenceWords } from "./evidence.ts";
import { frameworkNames } from "./recall.ts";
import type { KnownLesson } from "./tables.ts";
import { traitWords } from "./traits.ts";

type Learned = CampaignPlan["learned"][number];
export interface ApplyInput { lessons: readonly KnownLesson[]; inputs: PlanInputs; /** What the person typed. Anything they asked for by name is left alone. */ sentence: string; names: ReadonlyMap<string, string> }

const MOST = 3;
/** How much two sentences must share to be about the same lesson. */
const SAME_LESSON = 0.4;
const FORMAT_WORDS: Record<AdFormat, string> = { image: "still picture ads", carousel: "carousel ads", video: "video ads", text: "text ads" };
const ASKS_FORMAT = /\b(video|film|clip|reel|carousel|image|picture|photo|still|text ad)s?\b/i;
const OPPOSITE: Record<string, string> = { true: "false", false: "true" };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const helps = (l: KnownLesson) => Number(l.effect ?? 0) > 0;
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));

/**
 * The brand's own lessons before the ones from example campaigns, then proven ones, then the ones from campaigns with the same goal, then the ones that
 * make the most difference. When two say something about the same thing, the one with the same goal counts, and after that the newer one.
 */
function inOrder(lessons: readonly KnownLesson[], goal: Goal): KnownLesson[] {
  const alike = new Map(lessons.map((l) => [l.id, Number(evidenceOf(l.evidence)?.goal === goal)])), sameGoal = (a: KnownLesson, b: KnownLesson) => alike.get(b.id)! - alike.get(a.id)!;
  const ownFirst = (a: KnownLesson, b: KnownLesson) => Number(!!a.example) - Number(!!b.example);
  // "With a price does better" and "without a price does worse" are one thing
  const subject = (l: KnownLesson) => [l.trait, l.value && OPPOSITE[l.value] ? "" : l.value, l.platform, l.audience].map((v) => (v ?? "").toLowerCase()).join("|"), seen = new Set<string>();
  return lessons.filter((l) => l.enabled && Number(l.effect ?? 0) !== 0).sort((a, b) => ownFirst(a, b) || sameGoal(a, b) || b.updated_at.localeCompare(a.updated_at))
    .filter((l) => { const s = subject(l); if (seen.has(s)) return false; seen.add(s); return true; })
    .sort((a, b) => ownFirst(a, b) || Number(b.confidence === "clear") - Number(a.confidence === "clear") || sameGoal(a, b) || Math.abs(Number(b.effect)) - Math.abs(Number(a.effect)));
}

function said(l: KnownLesson, change: string, i: ApplyInput): Learned {
  const e = evidenceOf(l.evidence), words = e && evidenceWords(e, l, i.inputs.platforms.find((p) => p.platform === l.platform)?.name);
  return { change, lesson: l.text, evidence: [words ? words.cost || words.facts : "", l.example ? FROM_EXAMPLE : l.confidence === "early" ? "This is an early sign, not proven yet." : ""].filter(Boolean).join(" ") || l.text };
}

type Step = (d: PlanDraft, l: KnownLesson, i: ApplyInput) => { draft: PlanDraft; change: string } | null;

/** A kind of ad that did better joins the platforms that take it. One that clearly did worse leaves where something else can run. */
const formats: Step = (d, l, i) => {
  const format = AdFormat.safeParse(l.value).data;
  if (l.trait !== "format" || !format || l.audience || d.chosen.formats || ASKS_FORMAT.test(i.sentence)) return null;
  const touched: string[] = [], platforms = d.platforms.map((p) => {
    const info = i.inputs.platforms.find((x) => x.platform === p.platform), best = info?.goals[d.goal]?.formats ?? [], known = p.formats?.filter((f) => best.includes(f)) ?? [], now = known.length ? known : best.slice(0, 2);
    if (!info || (l.platform && l.platform !== p.platform)) return p;
    const others = best.filter((f) => f !== format), kept = now.filter((f) => f !== format);
    const next = helps(l) ? (!now.includes(format) && best.includes(format) ? [...now, format] : now) : now.includes(format) && l.confidence === "clear" && others.length ? (kept.length ? kept : others.slice(0, 1)) : now;
    if (next === now) return p;
    touched.push(info.name);
    return { ...p, formats: next };
  });
  if (!touched.length) return null;
  return { draft: { ...d, platforms }, change: helps(l) ? `${FORMAT_WORDS[format][0]!.toUpperCase()}${FORMAT_WORDS[format].slice(1)} added on ${list(touched)}` : `No ${FORMAT_WORDS[format]} on ${list(touched)}` };
};

/**
 * A platform where results cost less joins while the budget has room for it. One that clearly cost more is left out, as long as another remains and the
 * results of all campaigns together do not call it the best. Once a platform is in the plan, what it earned decides its share.
 */
const platform: Step = (d, l, i) => {
  if (l.trait || l.audience || !l.platform || platformsNamed(i.sentence, i.inputs.platforms).length) return null;
  const info = i.inputs.platforms.find((p) => p.platform === l.platform), goal = info?.goals[d.goal], inPlan = d.platforms.some((p) => p.platform === l.platform);
  if (!info || !goal) return null;
  if (!helps(l)) return inPlan && d.platforms.length > 1 && l.confidence === "clear" && pastOf(i.inputs, d.goal).best !== l.platform ? { draft: { ...d, platforms: d.platforms.filter((p) => p.platform !== l.platform) }, change: `${info.name} left out` } : null;
  if (inPlan) return null;
  const ready = info.connection && (!goal.needsPixel || info.connection.pixelId) && (!goal.needsApp || i.inputs.hasApp);
  if (!ready || d.platforms.length >= budgetGuide(i.inputs, d.goal, d.totalBudget / daysInclusive(d.startsOn, d.endsOn)).maxPlatforms) return null;
  return { draft: { ...d, platforms: [...d.platforms, { platform: info.platform, /* What an example showed is said under what is different, where it is marked */ reason: l.example ? null : l.text, formats: null, keep: false }] }, change: `${info.name} added` };
};

/** An audience that clearly did worse is left out, as long as another remains and nobody asked for it. */
const audience: Step = (d, l, i) => {
  if (l.trait || !l.audience || l.platform || helps(l) || l.confidence !== "clear") return null;
  const groups = d.groups.filter((g) => !same(g.name, l.audience!));
  return groups.length && groups.length < d.groups.length && !i.sentence.toLowerCase().includes(l.audience.toLowerCase()) ? { draft: { ...d, groups }, change: `${l.audience} left out` } : null;
};

/** What the new ads will do more or less of. The same lessons go to the writer, so nothing in the plan itself has to change. */
const creative: Step = (d, l, i) => {
  if (!l.trait || l.trait === "format" || !l.value || (l.platform && !d.platforms.some((p) => p.platform === l.platform)) || (l.audience && !d.groups.some((g) => same(g.name, l.audience!)))) return null;
  const name = i.inputs.platforms.find((p) => p.platform === l.platform)?.name;
  return { draft: d, change: [`${helps(l) ? "More" : "Fewer"} ${traitWords(l.trait, l.value, i.names)}`, l.audience ? `for ${l.audience}` : "", name ? `on ${name}` : ""].filter(Boolean).join(" ") };
};

/**
 * Puts what earlier campaigns proved into a plan, and writes down each thing that is different because of it. Works the same whether the planner or
 * the simple rules made the draft. Where the money goes follows what each platform cost before, so that comes first. Lessons that are switched off
 * never get here. What the planner says it learned is only kept when it is about one of these lessons or rests on a number from the past results,
 * which `fromModel` has already checked.
 */
export function applyLessons(draft: PlanDraft, i: ApplyInput): PlanDraft {
  const lessons = inOrder(i.lessons, draft.goal), changes: Learned[] = [], used = new Set<string>();
  let d = platformsNamed(i.sentence, i.inputs.platforms).length ? draft : withBest(draft, i.inputs);
  const joined = d !== draft;
  for (const l of lessons) for (const step of [formats, platform, audience]) {
    const done = step(d, l, i);
    if (!done) continue;
    d = done.draft; used.add(l.id); changes.push(said(l, done.change, i));
  }
  const { learned: money, note } = moneyFromLastTime(d, i.inputs, joined ? { ...d, platforms: draft.platforms } : d);
  const planner = draft.learned.flatMap((x) => {
    if (money && aboutMoney(x, i.inputs)) return [];
    const about = lessons.map((l) => ({ id: l.id, example: l.example, like: trigramSimilarity(l.text, x.lesson) })).sort((a, b) => b.like - a.like)[0], found = about && about.like >= SAME_LESSON ? about : null;
    if (found ? used.has(found.id) : !/\d/.test(`${x.evidence} ${x.lesson}`)) return [];
    if (found) used.add(found.id);
    // The planner does not always say that a lesson or a number is made up
    const made = found ? found.example : i.inputs.historyFrom === "examples";
    return [made && !restsOnExamples(x) ? { ...x, evidence: `${x.evidence} ${FROM_EXAMPLE}`.trim() } : x];
  });
  const ads = lessons.flatMap((l) => { const done = used.has(l.id) ? null : creative(d, l, i); return done ? [said(l, done.change, i)] : []; });
  const learned = [...(money ? [money] : []), ...changes, ...planner, ...ads].slice(0, MOST);
  return { ...d, learned, notes: note && learned.length === 0 ? [...d.notes, note] : d.notes };
}
/** The planner's own words for what the split already says with the real figures. */
const aboutMoney = (x: Learned, inputs: PlanInputs) => platformsNamed(x.change, inputs.platforms).length > 0 && /\b(budget|money|spend|share|more|most|less|bigger|focus)\b/i.test(x.change);

export async function withLessons(draft: PlanDraft, i: Omit<ApplyInput, "names">): Promise<PlanDraft> {
  return applyLessons(draft, { ...i, names: i.lessons.length ? await frameworkNames().catch(() => new Map<string, string>()) : new Map() });
}
