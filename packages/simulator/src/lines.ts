import type { AdTraits } from "@marketone/core";
import type { HistoryFact, HistoryInput, HistoryPersona, HistoryProduct } from "./history.ts";
import { promiseIn, ratingSaid } from "./promises.ts";
import { asks, feature, hoped, lived, ownLine, warm } from "./safe.ts";
import { asHeadline, asSentence, letters, looksEnglish, nameIn, praiseIn, pricesIn, raters, ratingIn, sayName, sayPrice, sentencesOf, tidy, wordsOf } from "./selling.ts";

export type Hook = AdTraits["hookType"];
/** Something an ad can open with or add. Every form is whole, so a platform with little room gets a shorter one and never half of one. */
export interface Line { forms: string[]; /** As a sentence in the text. Null when it only works as an opening. */ body: string | null; factIds: string[]; phrase: string | null; proof: boolean; price: boolean; offer: boolean }
/** A product under the name people use for it. The same one listed twice on a website is one thing. */
export interface Thing { product: HistoryProduct | null; ids: ReadonlySet<string>; name: string; price: string | null; /** Nothing is known but its name and price, so there is little to say about it. */ bare: boolean }
export interface Material { hooks: Partial<Record<Hook, Line[]>>; /** Always true and a little dull: who sells what. Only for where too little else may be said. */ spare: Line[]; about: Line[]; extras: Line[]; /** Short enough for any platform. */ plain: string[] }

/** The words on the picture. More than this is too small to read on a phone. */
export const OPENING = 48;
/** Below this, stars are not a reason to buy. */
const GOOD_RATING = 4.3, FEWEST_RATERS = 5;
const PROOF: ReadonlySet<string> = new Set(["review", "rating", "press", "customer", "award", "number", "guarantee"]);
/** What a product does comes before what it is made of. */
const DETAIL = ["benefit", "number", "award", "press", "customer", "ingredient", "spec"];
/** A price in one of these is for something else, such as posting it. */
const UNPRICED: ReadonlySet<string> = new Set(["delivery", "returns", "review", "rating", "offer", "guarantee", "other"]);
const UNSURE = /^(?:fear|worr|doubt|unsure|not sure|not knowing|afraid|past|reviews?)/iu;
const COMMON = new Set("with from your this that have more into over what when they them then than very each every only just also free online made best home open year years week weeks month months their does other people need needs want wants small large great good like look looks will would could should about after before under while where which whose some such well take takes keep keeps much many more most first last still own them".split(" "));

const stem = (w: string): string => (w.length > 4 ? w.replace(/s$/u, "") : w);
/** The words that say what a text is about. */
export const telling = (t: string): Set<string> => new Set(wordsOf(t).filter((w) => (w.length >= 4 || /^\d{3,}$/.test(w)) && !COMMON.has(w)).map(stem));
const line = (forms: string[], o: Partial<Line> = {}): Line => ({ forms, body: null, factIds: [], phrase: null, proof: false, price: false, offer: false, ...o });

/** Two lines that would say the same next to each other. Words of the product's own name do not count. */
export function alike(a: string, b: string, name = ""): boolean {
  const skip = new Set(wordsOf(name)), set = (t: string): Set<string> => new Set(wordsOf(t).filter((w) => !skip.has(w)).map(stem)), x = set(a), y = set(b);
  if (x.size === 0 || y.size === 0) return wordsOf(a).join(" ") === wordsOf(b).join(" ");
  return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= 0.6;
}

/** What is for sale, best first: one entry per thing, under a name a person would say. */
export function thingsOf(i: HistoryInput): Thing[] {
  const out: (Thing & { ids: Set<string>; facts: number })[] = [], language = i.language ?? "en";
  for (const p of i.products) {
    const name = sayName(p.name, i.brand.name), same = out.find((t) => t.name.toLowerCase() === name.toLowerCase()), own = i.facts.filter((f) => f.productId === p.id);
    // Somebody without a price list often says it in a sentence: "My class is £12 a seat"
    const title = telling(name), told = i.facts.filter((f) => !f.productId && !UNPRICED.has(f.kind) && [...telling(f.text)].some((w) => title.has(w)));
    const price = sayPrice(p.priceText, language) ?? [...own.filter((f) => f.kind === "price"), ...told].map((f) => sayPrice(f.text, language)).find((x) => x !== null) ?? null;
    if (same) { same.ids.add(p.id); same.facts += own.length; Object.assign(same, { price: same.price ?? price, product: { ...same.product!, bestSeller: same.product!.bestSeller || p.bestSeller } }); }
    else out.push({ product: p, ids: new Set([p.id]), name, price, facts: own.length, bare: false });
  }
  for (const t of out) t.bare = t.facts === 0 && wordsOf(t.product?.description ?? "").length < 4;
  const rank = (t: (typeof out)[number]): number => (t.product?.bestSeller ? 100 : 0) + (t.price ? 20 : 0) + Math.min(10, t.facts);
  return out.sort((a, b) => rank(b) - rank(a));
}

/** Reads the brand once, then says for each product and buyer what an ad could open with and what it could add. */
export function reader(i: HistoryInput, things: Thing[]): (thing: Thing | null, persona: HistoryPersona, /** Whether this product is what these buyers are after. If not, their words belong to another ad. */ wanted: boolean) => Material {
  const language = i.language ?? "en", written = [...i.facts.map((f) => f.text), ...i.products.map((p) => p.description ?? "")].filter((t) => wordsOf(t).length > 3);
  // Facts are often noted down in English whatever the website speaks. One ad keeps to one language
  const english = language.startsWith("en") || written.filter(looksEnglish).length > written.length / 2, speaks = (t: string): boolean => english || !looksEnglish(t), tongue = english ? "en" : language, trade = new Set(wordsOf(i.brand.whatTheySell));
  const avoid = (i.avoid ?? []).map((w) => wordsOf(w).join(" ")).filter((w) => w.length > 2), allowed = (t: string): boolean => { const all = ` ${wordsOf(t).join(" ")} `; return speaks(t) && !avoid.some((w) => all.includes(` ${w} `)); };
  const brandWords = telling(i.brand.name), names = [...i.products.map((p) => p.name), ...(i.otherNames ?? [])].map(telling), counts = new Map<string, number>();
  for (const n of names) for (const w of n) if (!brandWords.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const rare = new Set([...counts].filter(([, n]) => n <= Math.max(1, names.length * 0.3)).map(([w]) => w));

  return (thing, persona, wanted) => {
    const product = thing?.product ?? null, name = thing?.name ?? i.brand.name, price = thing?.price ?? null, own = telling(`${product?.name ?? ""} ${product?.description ?? ""}`);
    /** A text that is not tied to a product may still be about another one. */
    const elsewhere = (t: string): boolean => [...telling(t)].some((w) => rare.has(w) && !own.has(w)) || (things.length > 1 && (t.match(/(?<![\p{L}\p{N}])\p{Lu}{4,}(?![\p{L}\p{N}])/gu) ?? []).some((w) => !own.has(stem(w.toLowerCase())) && !brandWords.has(stem(w.toLowerCase()))));
    /** The website reader ties a fact to the wrong product now and then. The name in the text decides. */
    const misplaced = (t: string): boolean => { const low = t.toLowerCase(); return !!thing && !low.includes(name.toLowerCase()) && things.some((o) => o !== thing && low.includes(o.name.toLowerCase())); };
    const facts = i.facts.filter((f) => !misplaced(f.text) && (f.productId ? !thing || thing.ids.has(f.productId) : !elsewhere(`${f.text} ${f.kind === "review" ? (f.quote ?? "") : ""}`))).map((f) => ({ ...f, text: shortened(f.text, name, product?.name ?? "") }));
    const usable = (t: string): boolean => feature(t, tongue) && allowed(t) && !wordsOf(t).every((w) => wordsOf(name).includes(w)), opens = (t: string): string[] => (letters(asHeadline(t)) <= OPENING ? [asHeadline(t)] : []);
    const buyers = (t: string, may: (t: string) => boolean): boolean => wanted && may(t) && allowed(t) && !elsewhere(t) && pricesIn(t).length === 0 && sentencesOf(t).length === 1 && letters(t) <= OPENING - 2;

    const told = DETAIL.flatMap((kind) => facts.filter((f) => f.kind === kind)).filter((f) => ratingIn(f.text) === null && usable(f.text)).map((f) => line(opens(f.text), { body: asSentence(f.text), factIds: [f.id], proof: PROOF.has(f.kind) }));
    const ratings = facts.flatMap((f) => ratingLine(f, { language: tongue, name, brand: i.brand.name }));
    const praise = facts.filter((f) => f.kind === "review" && f.quote).flatMap((f) => praiseIn(f.quote!, f.rating ?? null, f.text).filter((s) => allowed(s) && warm(s, tongue)).slice(0, 2).map((s) => {
      const who = nameIn(f.attribution), words = asSentence(s);
      return line(letters(s) <= OPENING - 2 ? [`“${asHeadline(s)}”`] : [], { body: `${who ? `${who}: ` : ""}“${words}”`, factIds: [f.id], proof: true });
    }));
    const tied = new Set(facts.filter((f) => f.productId).map((f) => f.id)), isTied = (l: Line): boolean => l.factIds.some((id) => tied.has(id));
    // What is promised for this product beats what is promised somewhere on the website
    const promised = facts.flatMap((f) => (allowed(f.text) ? dealLine(f, tongue, new Set(wordsOf(`${name} ${i.brand.name}`)), trade) : [])), deals = promised.some(isTied) ? promised.filter(isTied) : promised;
    const priced = price ? [line([`${name}, ${price}`], { price: true, offer: true, factIds: facts.filter((f) => f.kind === "price" && pricesIn(f.text, language).includes(price)).slice(0, 1).map((f) => f.id) })] : [];
    const described = sentencesOf(shortened(product?.description ?? "", name, product?.name ?? "")).filter(usable).map((s) => line(opens(s), { body: asSentence(s) })).sort((a, b) => Number(wordsOf(a.body!).length < 5) - Number(wordsOf(b.body!).length < 5));
    const brand = [i.brand.oneLiner, i.brand.whatTheySell].filter((t) => allowed(t) && !elsewhere(t)).flatMap((t) => sentencesOf(t).slice(0, 1)).filter(ownLine).map((s) => line(opens(s), { body: asSentence(s) }));

    const { brief } = persona, hooks: Material["hooks"] = {}, add = (hook: Hook, lines: Line[]): void => { const open = lines.filter((l) => l.forms.length > 0); if (open.length) hooks[hook] = open; };
    const asked = (t: string): string => `${language.startsWith("es") ? "¿" : ""}${asHeadline(t)}?`;
    add("testimonial", praise);
    add("number", [...ratings, ...told.filter((l) => /\d/.test(l.body ?? ""))]);
    add("offer", [...priced, ...deals]);
    add("question", brief.phrases.map(tidy).filter((p) => buyers(p, (t) => asks(t, tongue))).map((p) => line([asHeadline(p)], { phrase: p })));
    if (english) {
      add("story", [tidy(brief.situation)].filter((p) => buyers(p, lived)).map((p) => line([asHeadline(p)], { phrase: p })));
      add("contrast", brief.pains.map(tidy).filter((p) => buyers(p, lived) && !UNSURE.test(p)).map((p) => line([/(?<![\p{L}])(?:i|my|me|we|our)(?![\p{L}])/iu.test(p) || /[.!?]$/.test(p) ? asHeadline(p) : asked(p)], { phrase: p })));
      add("how_to", [tidy(brief.desiredResult)].filter((p) => buyers(p, hoped) && !/\?$/.test(p)).map((p) => { const full = `${name}: ${p.charAt(0).toLocaleLowerCase()}${p.slice(1)}`.replace(/\.$/, ""); return line(letters(full) <= OPENING ? [full, asHeadline(p)] : [asHeadline(p)], { phrase: p }); }));
    }
    add("statement", [...told.filter((l) => !/\d/.test(l.body ?? "")), ...described, ...brand]);
    const plain = [...new Set([...(price ? [`${name}, ${price}`] : []), name, i.brand.name])];
    return { hooks, spare: thing && name !== i.brand.name ? [name.toLowerCase().includes(i.brand.name.toLowerCase()) ? name : `${i.brand.name}: ${name}`].filter((t) => letters(t) <= OPENING).map((t) => line([t])) : [], about: [...described, ...told.filter(isTied), ...told.filter((l) => !isTied(l)), ...brand].filter((l) => l.body !== null), extras: [...deals, ...ratings, ...praise, ...priced], plain };
  };
}

/** "Oak table, natural, 45x45 cm costs £90" becomes "Oak table costs £90". */
function shortened(text: string, name: string, full: string): string {
  const t = tidy(text), at = t.toLowerCase().indexOf(name.toLowerCase()), rest = new Set(tidy(full).toLowerCase().replace(name.toLowerCase(), " ").split(/[\s,()/]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)));
  if (at < 0 || rest.size === 0) return t;
  let end = at + name.length;
  for (let m = /^[\s,()/–-]*([^\s,()/]+)\)?,?/u.exec(t.slice(end)); m && rest.has(m[1]!.toLowerCase().replace(/[.:;!?]+$/u, "")); m = /^[\s,()/–-]*([^\s,()/]+)\)?,?/u.exec(t.slice(end))) end += m[0].replace(/[.:;!?]+$/u, "").length;
  return `${t.slice(0, at)}${name}${t.slice(end)}`;
}

/** A good rating of this product or of the whole business, always with how many people gave it. One person's stars are a review, and a low rating is nobody's argument. */
function ratingLine(f: HistoryFact, o: { language: string; name: string; brand: string }): Line[] {
  const r = ratingIn(f.text) ?? (f.kind === "rating" && f.rating ? { value: f.rating, of: 5 } : null), count = raters(f.text);
  if (!r || count === null || count < FEWEST_RATERS || !["rating", "number", "review", "customer"].includes(f.kind) || (r.value / r.of) * 5 < GOOD_RATING) return [];
  const subject = /^(.*?)(?<![\p{L}])(?:has|have|is|are|holds?|gets?|scores?)(?![\p{L}])/iu.exec(f.text)?.[1] ?? "", known = new Set([...wordsOf(`${o.name} ${o.brand}`), "the", "our", "we", "average", "rating", "reviews", "customer", "customers", "shop", "store", "course", "class", "business", "product", "products", "overall", "score"]);
  if (!f.productId && wordsOf(subject).some((w) => !known.has(w))) return [];
  const forms = ratingSaid(r.value, r.of, count, o.language);
  return [line(forms, { body: asSentence(forms[0]!), factIds: [f.id], proof: true })];
}

/** Free delivery, a guarantee, time to change your mind: what makes saying yes easier. */
function dealLine(f: HistoryFact, language: string, names: ReadonlySet<string>, trade: ReadonlySet<string>): Line[] {
  const said = ["delivery", "returns", "guarantee", "offer"].includes(f.kind) ? promiseIn({ kind: f.kind, text: f.text, language, names, trade }) : null;
  return said ? [line(letters(said) <= OPENING ? [asHeadline(said)] : [], { body: asSentence(said), factIds: [f.id], offer: true, proof: f.kind === "guarantee" })] : [];
}
