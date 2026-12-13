import type { AdTraits } from "@marketone/core";

/** The traits a lesson can be about. The same names as AdTraits and the memory service. */
export const LESSON_TRAITS = ["hookType", "format", "style", "framework", "angle", "hasPerson", "hasPrice", "hasProof", "realProductPhoto", "concreteOffer"] as const;
export type LessonTrait = (typeof LESSON_TRAITS)[number];

const WORDS: Partial<Record<LessonTrait, Record<string, string>>> = {
  hookType: {
    question: "ads that open with a question", offer: "ads that open with the offer", story: "ads that open with a story", testimonial: "ads that open with a customer's words", number: "ads that open with a number",
    how_to: "ads that open by showing how", contrast: "ads that open with a before and after or a comparison", statement: "ads that open with a plain statement",
  },
  format: { image: "still picture ads", carousel: "carousel ads", video: "video ads", text: "text ads" },
  style: { product_photo: "ads with a product photo", lifestyle: "ads showing the product in use", ugc: "ads that look like a customer filmed them", graphic: "ads with a designed graphic", illustration: "ads with an illustration", screen: "ads showing a screen" },
  hasPerson: { true: "ads with a person in them", false: "ads without people" }, hasPrice: { true: "ads that show a price", false: "ads without a price" },
  hasProof: { true: "ads with proof, such as a review or a number", false: "ads without proof" }, realProductPhoto: { true: "ads with a real product photo", false: "ads without a real product photo" },
  concreteOffer: { true: "ads with a concrete offer", false: "ads without a concrete offer" },
  angle: { problem: "ads that start from a problem", proof: "ads that lead with proof", price: "ads that lead with the price", benefit: "ads that lead with what people get" },
};
export const TRAIT_LABELS: Record<string, string> = {
  hookType: "How it opens", format: "Format", style: "Look", framework: "Way to write it", angle: "Angle", hasPerson: "People", hasPrice: "Price", hasProof: "Proof", realProductPhoto: "Real product photo", concreteOffer: "Concrete offer", length: "Length",
  platform: "Platform", audience: "Audience",
};

const plain = (key: string) => key.replace(/_/g, " ").trim();
/** "ads that open with a question": reads well in the middle of a sentence. `names` holds framework names by key. */
export function traitWords(trait: string, value: string, names: ReadonlyMap<string, string> = new Map()): string {
  const known = WORDS[trait as LessonTrait]?.[value];
  if (known) return known;
  if (trait === "framework") return `ads built as "${names.get(value) ?? plain(value)}"`;
  if (trait === "angle") return `ads built on "${plain(value)}"`;
  if (trait === "length") return `ads with ${plain(value)}`;
  return `ads with ${plain(trait)} ${plain(value)}`;
}
export const capital = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** Trait and value pairs of one ad, as text, the way the memory graph stores them. */
export function traitPairs(traits: Partial<AdTraits> | null): Partial<Record<LessonTrait, string>> {
  const out: Partial<Record<LessonTrait, string>> = {};
  for (const t of LESSON_TRAITS) { const v = traits?.[t]; if (v !== undefined && v !== null && v !== "") out[t] = String(v); }
  return out;
}
