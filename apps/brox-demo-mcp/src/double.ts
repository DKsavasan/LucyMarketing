import { createRandom, type Platform, type StudySummaryLlm, type TwinAnswerLlm, type TwinProfilesLlm } from "@marketone/core";
import type { LlmDoubleCall, LlmOverride } from "@marketone/integrations";
import { BACKGROUND } from "./bank.ts";
import { groupBy } from "./group.ts";

/** Stand-ins for the paid model, used with INTEGRATION_DOUBLES and in tests. The same people and ads always give the same answers, and some ads clearly lose. */

const pick = <T>(list: readonly T[], seed: string): T => list[Math.floor(createRandom(seed)() * list.length)]!;
const PLATFORMS: Platform[] = ["meta", "tiktok", "snapchat", "reddit", "x"];
const WORK = ["works in a warehouse", "teaches part time", "does the books for a small firm", "drives for a living", "is between jobs", "runs a counter", "fixes lifts", "answers phones all day"];
const HOMES = ["lives alone", "lives with a partner", "shares a flat with two others", "lives with two kids", "lives with parents", "lives with a dog"];

const profiles = (call: LlmDoubleCall): TwinProfilesLlm => ({
  twins: [...(call.vars.mix ?? "").matchAll(/^\d+\. Age (\d+)(?:, lives in (.+?))?\. Stance: (\w+) .*? Scepticism (\d), price sensitivity (\d)\. Money: (.+?)\. Lately: (.+?)\. /gm)].map((m) => {
    const [seed, age = "40", country, stance, scepticism, price, money = "", event = ""] = m;
    return {
      age: Number(age), gender: pick(["woman", "man"], `${seed}:g`), place: country ? `A mid-sized town, ${country}` : "A mid-sized town", household: pick(HOMES, `${seed}:h`), work: pick(WORK, `${seed}:w`),
      life: `${age}, ${pick(WORK, `${seed}:w`)} and ${pick(HOMES, `${seed}:h`)}. Lately: ${event}.`, money, rightNow: "A normal week with too little sleep.", platforms: [pick(PLATFORMS, `${seed}:p`)],
      mediaHabits: "Scrolls in bed with the sound off.", adAttitude: "Skips most of them.", scepticism: Number(scepticism), priceSensitivity: Number(price), stance: stance as TwinProfilesLlm["twins"][number]["stance"],
      history: "Bought one years ago and still uses it.", taste: "Plain things that last.", speech: 'Short sentences. "It is fine, I suppose."', background: BACKGROUND.map((b) => ({ question: b.key, answer: pick(["Nothing special.", "I would have to think about that.", "Ask me again on payday."], `${seed}:${b.key}`) })),
    };
  }),
});

const HIGH = ["The picture looked like my own kitchen on a bad day", "It said the price straight away", "It is about the exact thing that annoys me", "Someone real is using it, not a model"];
const LOW = ["I had scrolled on before I read it", "It looks like every other ad", "Too much text for me", "The smile in the picture looks fake"];
const DOUBTS = ["I already have one that works", "I do not know what delivery costs", "I would want to read what other people say first", "Not before payday", "I would forget about it by tomorrow"];
const LOST = "No idea what they want from me";

function answers(call: LlmDoubleCall): TwinAnswerLlm {
  const who = call.vars.twin ?? "";
  const mood = /right now\./.test(who) ? 1 : /not interested in this/.test(who) ? -1.1 : /was put off/.test(who) ? -0.7 : /is happy with it/.test(who) ? -0.4 : 0.2;
  const ads = (call.vars.items ?? "").split(/\n(?=\[[A-Z]+\] )/).map((block) => {
    const ref = /^\[([A-Z]+)\]/.exec(block)?.[1] ?? "A";
    const text = block.slice(block.indexOf("]") + 1);
    const appeal = 1.7 + 2.3 * createRandom(text)();
    const rate = (question: string, lean = 0) => Math.min(5, Math.max(1, Math.round(appeal + mood + lean + 1.6 * (createRandom(`${who}${text}${question}`)() - 0.5))));
    const why = (score: number, question: string) => pick(score >= 4 ? HIGH : LOW, `${who}${text}${question}`);
    const rated = (question: string, lean = 0) => { const score = rate(question, lean); return { score, why: why(score, question) }; };
    const lost = createRandom(`${who}${text}lost`)() < (appeal < 2.1 ? 0.6 : 0.08);
    const stop = rated("stop");
    const intent = rated("intent", -0.5);
    const relevance = rated("relevance");
    return {
      ref, total: stop.score + relevance.score + intent.score + createRandom(`${who}${text}total`)(), stop, relevance, offer: rated("offer"), trust: rated("trust", 0.2), intent, understanding: lost ? LOST : `They want me to try ${/Headline: (.*)/.exec(text)?.[1]?.toLowerCase() ?? "it"}`,
      nextStep: intent.score >= 4 ? "tap" as const : intent.score === 3 ? "look_up_later" as const : "scroll_past" as const, nextStepWhy: intent.why, barrier: pick(DOUBTS, `${who}${text}barrier`),
      feelings: stop.score >= 4 ? ["curious", "calm", "seen"] : stop.score === 3 ? ["neutral", "curious", "tired"] : ["bored", "annoyed", "nothing"],
    };
  });
  const ranked = [...ads].sort((a, b) => b.total - a.total);
  return {
    gutReaction: "Most of these went past without me reading them.", items: ads.map(({ ref, total: _total, ...rest }) => ({ item: ref, ...rest })),
    best: { item: ranked[0]!.ref, why: ranked[0]!.stop.why }, worst: { item: ranked.at(-1)!.ref, why: ranked.at(-1)!.barrier },
  };
}

function summary(call: LlmDoubleCall): StudySummaryLlm {
  const parts = (call.vars.answers ?? "").split(/^Ad (?=[A-Z]+$)/m).filter((p) => p.trim());
  return {
    items: parts.map((part) => {
      const rows = part.split("\n").slice(1).flatMap((line) => {
        const ref = /^\[(T\d+)\] /.exec(line);
        return ref ? line.slice(ref[0].length).split(" | ").map((cell) => { const m = /^(\w+)(?: (\d))?: (.*)$/.exec(cell); return { ref: ref[1]!, question: m?.[1] ?? "", score: Number(m?.[2] ?? 0), text: m?.[3] ?? "" }; }) : [];
      });
      const grouped = (keep: (r: (typeof rows)[number]) => boolean) => [...groupBy(rows.filter(keep), (r) => r.text)].map(([text, who]) => ({ text, twins: who.map((w) => w.ref) }));
      const reasons = grouped((r) => r.question === "stop" && r.score >= 4);
      const words = rows.filter((r) => r.question === "feeling").flatMap((r) => r.text.split(", "));
      return {
        item: part.split("\n")[0]!.trim(), reasons, objections: grouped((r) => r.question === "barrier"), feelings: [...groupBy(words, (w) => w)].sort((a, b) => b[1].length - a[1].length).map(([w]) => w),
        phrases: reasons.slice(0, 2).map((r) => ({ words: r.text, twin: r.twins[0]! })), misreadBy: rows.filter((r) => r.question === "understanding" && r.text === LOST).map((r) => r.ref),
      };
    }),
    summary: "One ad did clearly better with this group.", wrongAudience: null,
  };
}

export const doubleAnswers: Record<string, LlmOverride> = {
  twin_profile: profiles, twin_answer: answers, study_summary: summary,
  twin_follow_up: (call: LlmDoubleCall) => pick(["Honestly, the price. I did not see one, so I assumed the worst.", "It was the picture. Nobody looks that happy on a Tuesday.", "Nothing much. I just do not need it right now."], `${call.vars.twin}${call.vars.question}`),
};
