import type { LlmDoubleCall, LlmDoubleOptions } from "@marketone/integrations";

/**
 * Answers for development, when a stand-in plays the language model. The general stand-in cannot cite facts or fill a framework,
 * so no idea of its would survive our own checks. These use only what the prompt holds: the brand's facts, the buyer's phrases and the limits asked for.
 */
const LEADS = ["", "Worth knowing: ", "Before you choose: ", "One thing to check: ", "The short version: ", "What you get: "];
const SCENES = ["The product on a plain surface by a window", "Hands using the product, seen from close by", "The product beside the things it is used with", "The product on a shelf at home, early light", "One detail of the product, filling the frame", "The product as it arrives, box open"];
const FEELINGS = ["question", "statement", "number"];

const rows = (sheet: string | undefined, letter: string): { ref: string; text: string }[] =>
  [...(sheet ?? "").matchAll(new RegExp(`^\\[(${letter}\\d+)\\] \\([^)]*\\) (.+)$`, "gm"))].map((m) => ({ ref: m[1]!, text: m[2]!.replace(/ (Value|Exact words|Rating): .*$/, "").replace(/^"|"$/g, "").trim() }));
const factsOf = (c: LlmDoubleCall) => rows([c.vars.facts, c.cacheable, ...Object.values(c.vars)].filter(Boolean).join("\n"), "F").filter((f, i, all) => all.findIndex((x) => x.ref === f.ref) === i);
const clip = (text: string, max: number): string => { const one = /^.+?[.!?](?=\s|$)/.exec(text)?.[0] ?? text; return one.length <= max ? one : one.slice(0, max + 1).replace(/\s+\S*$/, "").replace(/[,;:.]+$/, ""); };
const at = <T>(list: readonly T[], i: number): T => list[i % list.length]!;
const line = (sheet: string | undefined, label: string): string | null => new RegExp(`^${label}: (.+)$`, "m").exec(sheet ?? "")?.[1]?.trim() ?? null;

/** The frameworks in the prompt with the slots each one must have. */
function frameworksOf(sheet: string | undefined): { key: string; slots: string[] }[] {
  const out: { key: string; slots: string[] }[] = [];
  for (const l of (sheet ?? "").split("\n")) {
    const head = /^([a-z0-9_]+) \(.+?\): /.exec(l), slot = /^- ([A-Za-z0-9_]+), from /.exec(l);
    if (head) out.push({ key: head[1]!, slots: [] }); else if (slot) out.at(-1)?.slots.push(slot[1]!);
  }
  return out;
}

function ideas(c: LlmDoubleCall) {
  const facts = factsOf(c), phrases = rows(c.vars.phrases, "P"), frameworks = frameworksOf(c.vars.frameworks), taken = new Set((c.vars.taken ?? "").split("\n").map((l) => l.replace(/^- /, "").trim()));
  const formats = [...(c.vars.formats ?? "").matchAll(/(\d+) (image|video|carousel|text)\b/g)].flatMap((m) => Array.from({ length: Number(m[1]) }, () => m[2]!));
  if (!facts.length || !frameworks.length) return { concepts: [] };
  const all = LEADS.flatMap((lead) => facts.map((fact) => ({ fact, hook: `${lead}${clip(fact.text, 70)}` }))).filter((x) => !taken.has(x.hook));
  return {
    concepts: all.slice(0, Number(c.vars.count)).map(({ fact, hook }, i) => {
      const framework = at(frameworks, i);
      return {
        frameworkKey: framework.key, angle: "proof", slots: framework.slots.map((key) => ({ key, value: fact.text })), hook, offer: fact.text, button: "Learn more", visualIdea: `${at(SCENES, i)}. It shows: ${fact.text}`, format: formats[i] ?? formats[0] ?? "image",
        factRefs: [fact.ref], phraseRef: phrases.length ? at(phrases, i).ref : null, answersObjection: null, explores: i < Number(c.vars.exploreCount),
      };
    }),
  };
}

function words(c: LlmDoubleCall) {
  const hook = line(c.vars.concept, "Hook") ?? "", offer = line(c.vars.concept, "Offer") ?? hook, facts = factsOf(c), used = facts.filter((f) => c.vars.concept?.includes(f.ref) || c.vars.concept?.includes(f.text));
  const other = facts.find((f) => !offer.includes(f.text))?.text;
  return {
    platforms: [...(c.vars.platforms ?? "").matchAll(/^([a-z]+) \(/gm)].map((m) => ({ platform: m[1]!, headline: hook, body: [offer, other].filter(Boolean).join(" "), button: "Learn more" })),
    overlay: { headline: clip(hook, 48), sub: clip(other ?? offer, 60), price: null, button: null },
    frames: Array.from({ length: Number(c.vars.frameCount) || 0 }, (_, i) => ({ headline: clip(facts.length ? at(facts, i).text : hook, 48), sub: null })), factRefs: (used.length ? used : facts).slice(0, 3).map((f) => f.ref),
  };
}

const LAYOUTS = [["bottom_panel", "bottom"], ["top_headline", "top"], ["side_split", "left"]] as const;
/** A calm photo of the product with room for the words, in the brand's own darkest colour. */
function look(c: LlmDoubleCall) {
  const ids = [...(c.vars.concept ?? "")].reduce((n, ch) => n + ch.charCodeAt(0), 0), [template, textZone] = LAYOUTS.find(([t]) => !c.vars.usedTemplates?.includes(t)) ?? at(LAYOUTS, ids);
  const panel = /#[0-9a-f]{6}/i.exec(c.vars.brandColors ?? "")?.[0] ?? null, scene = /Picture idea: (.+)/i.exec(c.vars.concept ?? "")?.[1] ?? at(SCENES, ids), frames = Number(c.vars.frameCount) || 0;
  return {
    subject: "The product, exactly as in the photo", scene, composition: "The product stands clear of the words", focalPoint: "The product", lighting: "Daylight from a window on the left", camera: "Table height, 50mm", mood: ["calm"], palette: [],
    overlay: { template, textZone, textColor: "#ffffff", panelColor: panel, headlineScale: "m" }, negatives: ["No other products"], finish: "Soft grain", frames: frames > 1 ? Array.from({ length: frames }, (_, i) => at(SCENES, i)) : [], borrowed: [],
  };
}

const fine = { details: [], specificity: 8, swapTest: { pass: true, reason: "Rehearsal answer. Nobody has judged this ad." }, cliches: [], claims: [], policyRisks: [], note: "" };
const parsed = (json: string | undefined): { frames?: unknown[] } => { try { return JSON.parse(json ?? "") as { frames?: unknown[] }; } catch { return {}; } };
const quoted = (text: string | undefined): string | null => /["“]([^"”]+)["”]/.exec(text ?? "")?.[1]?.trim() ?? null;

export const rehearsal: NonNullable<LlmDoubleOptions["overrides"]> = {
  concepts: ideas,
  copy: words,
  // Other prompts run on the same quick task. They get the general stand-in's answer, not one in the shape of a check
  critic_fast: (c: LlmDoubleCall) => (c.promptKey === "critic_fast" ? fine : undefined),
  reference_query: { query: "One object in a quiet frame with room for a short headline", category: null, styles: [], colors: [], typography: [], moods: [], industries: [], backupQuery: "Object with a short headline", lookFor: "How the space is divided" },
  visual_spec: look,
  image_prompt: (c: LlmDoubleCall) => ({ prompt: ["A plain photograph, taken at home in daylight.", ...(c.vars.spec ?? "").split("\n").slice(0, 3)].join(" "), negatives: [], altText: line(c.vars.spec, "Subject") ?? "The product at home in daylight." }),
  critic: { seen: "Rehearsal answer. Nobody has looked at this picture.", visual: { problems: [], productIntact: true, brandColours: true, garbledText: false, believable: true }, ...fine },
  video_script: (c: LlmDoubleCall) => {
    const facts = factsOf(c), count = Math.max(1, Math.min(3, Number(c.vars.shotCount) || 3)), seconds = Math.max(3, Math.floor((Number(c.vars.seconds) || 15) / count));
    return { hookFrame: at(SCENES, 1), shots: Array.from({ length: count }, (_, i) => { const said = clip(facts.length ? at(facts, i).text : (line(c.vars.concept, "Hook") ?? ""), 60); return { seconds, visual: at(SCENES, i + 1), motion: "Slow push in", voiceover: said, caption: said }; }), musicMood: "calm", voice: "warm, plain" };
  },
  shorten: (c: LlmDoubleCall) => ({ versions: [clip(c.vars.text ?? "", Number(c.vars.limit) || 40)], lost: null }),
  hook_rewrite: (c: LlmDoubleCall) => ({ hooks: factsOf(c).flatMap((f) => LEADS.map((lead) => ({ f, hook: `${lead}${clip(f.text, 70)}` }))).filter((x) => !c.vars.usedHooks?.includes(x.hook)).slice(0, Number(c.vars.count)).map((x, i) => ({ hook: x.hook, hookType: at(FEELINGS, i), overlay: clip(x.hook, 48), factRefs: [x.f.ref], why: "It opens on another fact." })) }),
  ad_edit: (c: LlmDoubleCall) => {
    const value = quoted(c.vars.instruction), cards = (parsed(c.vars.ad).frames ?? []).length, card = Number(/\bcard (\d)\b/i.exec(c.vars.instruction ?? "")?.[1] ?? 1);
    // Without a place it goes where people look first. The card after a carousel's own cards is the overlay
    const path = /\./.test(c.vars.selected ?? "") ? c.vars.selected! : card <= cards ? `frames.${card - 1}.headline` : "overlay.headline";
    return { changes: value ? [{ path, value }] : [], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: value ? "Changed the words you asked for." : "This is a rehearsal without the writing model. Put the new words in quotes to try a change." };
  },
  why_picked: (c: LlmDoubleCall) => ({ ads: [...(c.vars.ads ?? "").matchAll(/^\[([A-Z])\]/gm)].map((m) => ({ ad: m[1]!, sentences: ["It opens on one of your own facts."] })) }),
};
