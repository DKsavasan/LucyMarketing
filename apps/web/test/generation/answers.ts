import type { LlmDoubleCall } from "@marketone/integrations";
import { PLATFORMS_IN_TEXT } from "./shop.ts";

const HOOKS = [
  "Your kettle is fine. It's the grinder.", "Two clicks for espresso, nine for filter", "The quiet one your flatmates never hear", "Beans from Tuesday still smell like Tuesday", "Why does cafe coffee taste round?",
  "Forty seconds before the school run", "A burr set you will pass on", "Stop paying for a fifth flat white", "Ground at 7.02, gone by 7.10", "Supermarket beans deserve a chance too", "The dial your barista would set", "No dust on the worktop, ever",
  "What 38 grind settings sound like", "Made in Leeds, fixed in Leeds", "Send it back after 60 mornings", "For people who weigh their coffee", "One dose in, one dose out", "It fits under the cupboard", "Static is why it tastes thin", "The last grinder before the good machine",
  "Coffee for one without waste", "Hear it once, then forget it", "Sunday is for the slow dial", "A mill that outlives the kitchen", "Your V60 is not the problem", "Crema starts at the burr", "Every bean, same size", "Grind late, drink now", "Open it with one coin", "Less noise than the kettle",
];
const SCENES = ["steel grinder on an oak worktop at dawn", "hands tipping beans into the hopper", "close view of the dial between two marks", "the mill beside a chipped mug and a school bag", "grounds falling into a glass, side light", "the burr set taken apart on a tea towel", "a narrow shelf with the grinder tucked under it", "steam and the grinder out of focus behind it"];
let hook = 0;
export const resetAnswers = () => { hook = 0; };

const refs = (sheet: string | undefined, prefix: string) => [...new Set((sheet ?? "").match(new RegExp(`\\b${prefix}\\d+\\b`, "g")) ?? [])];
const factsIn = (c: LlmDoubleCall) => refs(`${c.vars.facts} ${c.cacheable ?? ""}`, "F");

export function concepts(slotsOf: Map<string, string[]>) {
  return (c: LlmDoubleCall) => {
    const keys = [...slotsOf.keys()].filter((k) => c.vars.frameworks?.includes(k));
    const formats = [...(c.vars.formats ?? "").matchAll(/(\d+) (image|video|carousel|text)/g)].flatMap((m) => Array.from({ length: Number(m[1]) }, () => m[2] as string));
    const facts = factsIn(c), phrases = refs(c.vars.phrases, "P");
    return {
      concepts: Array.from({ length: Number(c.vars.count) }, (_, i) => {
        const n = hook++, key = keys[i % keys.length] as string;
        return {
          frameworkKey: key, angle: ["price", "quality", "convenience", "proof", "identity"][n % 5], slots: (slotsOf.get(key) ?? []).map((k) => ({ key: k, value: `slot ${n}` })), hook: HOOKS[n % HOOKS.length], offer: "60 days to try it at home, free return", button: "Shop now",
          visualIdea: SCENES[n % SCENES.length], format: formats[i] ?? "image", factRefs: [facts[n % facts.length]], phraseRef: phrases[n % Math.max(1, phrases.length)] ?? null, answersObjection: null, explores: i < Number(c.vars.exploreCount),
        };
      }),
    };
  };
}

export const goodText = { details: ["38 settings", "Leeds"], specificity: 8, swapTest: { pass: true, reason: "Names the dial and the town." }, cliches: [], claims: [], policyRisks: [], note: "" };
export const goodPicture = { seen: "A steel grinder on a worktop.", visual: { problems: [], productIntact: true, brandColours: true, garbledText: false, believable: true } };

export const script = {
  hookFrame: "Beans already falling", shots: [{ seconds: 4, visual: "Beans drop into the hopper", motion: "slow push in", voiceover: "Two clicks for espresso.", caption: "Two clicks for espresso" }, { seconds: 5, visual: "Grounds fall into a glass", motion: "tilt down", voiceover: "Nine for filter.", caption: "Nine for filter" }],
  musicMood: "warm, unhurried", voice: "calm, northern",
};

export const base: Record<string, unknown> = {
  reference_query: { query: "steel kitchen product on wood, side light", category: null, styles: [], colors: [], typography: [], moods: [], industries: [], backupQuery: "product still life", lookFor: "Calm space above the product" },
  visual_spec: (c: LlmDoubleCall) => ({
    subject: "The Northmill grinder, exactly as in the photo", scene: "An oak worktop in a small kitchen, a chipped mug beside it", composition: "Grinder low right, empty wall above", focalPoint: "The dial", lighting: "Window light from the left, early morning", camera: "Waist height, 50mm", mood: ["calm"], palette: [{ hex: "#1f3d36", role: "panel" }],
    overlay: { template: "bottom_panel", textZone: "bottom", textColor: "#ffffff", panelColor: "#1f3d36", headlineScale: "m" }, negatives: ["no extra products"], finish: "Soft grain", frames: Number(c.vars.frameCount) > 1 ? Array.from({ length: Number(c.vars.frameCount) }, (_, i) => `Frame ${i + 1}: ${SCENES[i]}`) : [], borrowed: [],
  }),
  image_prompt: (c: LlmDoubleCall) => ({ prompt: `A photo of the grinder. ${c.vars.frame} ${c.vars.aspect} ${c.vars.note === "None." ? "" : "Corrected."}`, negatives: ["text", "logos"], altText: "A steel grinder on a worktop" }),
  copy: (c: LlmDoubleCall) => {
    const hookLine = /Hook[^:]*: "?([^"\n]+)/i.exec(c.vars.concept ?? "")?.[1] ?? "Two clicks for espresso";
    return {
      platforms: PLATFORMS_IN_TEXT.filter(([, name]) => c.vars.platforms?.includes(name)).map(([platform]) => ({ platform, headline: "38 settings, one dial", body: `${hookLine.trim()} The Northmill has 38 settings and goes back free within 60 days.`, button: "Shop now" })),
      overlay: { headline: hookLine.trim(), sub: "38 settings, made in Leeds", price: "£189", button: "Shop now" }, frames: Array.from({ length: Number(c.vars.frameCount) }, (_, i) => ({ headline: `Card ${i + 1}`, sub: null })), factRefs: factsIn(c).slice(0, 2),
    };
  },
  critic_fast: goodText, critic: { ...goodPicture, ...goodText },
  trait_tag: { hookType: "question", style: "product_photo", angle: "quality", hasPerson: false, hasPrice: true, hasProof: false, realProductPhoto: true, concreteOffer: true },
  video_script: script, generic_baseline: { headline: "Elevate your coffee", body: "Unlock the perfect cup today.", button: "Learn more", imagePrompt: "A coffee grinder" },
  why_picked: (c: LlmDoubleCall) => ({ ads: refs(c.vars.ads, "[A-Z]").length ? [] : [...(c.vars.ads ?? "").matchAll(/^\[?([A-F])\b/gm)].map((m) => ({ ad: m[1], sentences: ["It names the dial, and most people understood it at once."] })) }),
  hook_rewrite: (c: LlmDoubleCall) => ({ hooks: Array.from({ length: Number(c.vars.count) }, (_, i) => ({ hook: `New opening ${i + 1}: hear the burrs?`, hookType: "question", overlay: `New opening ${i + 1}`, factRefs: factsIn(c).slice(0, 1), why: "It asks." })) }),
  shorten: (c: LlmDoubleCall) => ({ versions: [String(c.vars.text).slice(0, Number(c.vars.limit)).replace(/\s\S*$/, ""), "Short"], lost: null }),
};
