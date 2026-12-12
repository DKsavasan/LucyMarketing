const segmenters = new Map<string, Intl.Segmenter>();
const segmenter = (granularity: "grapheme" | "word", locale = "en") => {
  const key = `${granularity}:${locale}`;
  let s = segmenters.get(key);
  if (!s) { s = new Intl.Segmenter(locale, { granularity }); segmenters.set(key, s); }
  return s;
};

export const graphemes = (text: string): string[] => Array.from(segmenter("grapheme").segment(text), (s) => s.segment);
/** Length as a person counts it: one family emoji or one accented letter is one. */
export function graphemeLength(text: string): number {
  let n = 0;
  for (const _ of segmenter("grapheme").segment(text)) n++;
  return n;
}
export const words = (text: string, locale = "en"): string[] =>
  Array.from(segmenter("word", locale).segment(text)).filter((s) => s.isWordLike).map((s) => s.segment);

/** Cuts at a word, never inside an emoji, and never leaves a comma or dash hanging. The result fits in `max` graphemes, ellipsis included. */
export function truncate(text: string, max: number, ellipsis = "…"): string {
  const clean = text.trim();
  const all = graphemes(clean);
  if (all.length <= max) return clean;
  const room = max - graphemeLength(ellipsis);
  if (room <= 0) return all.slice(0, Math.max(0, max)).join("");
  const head = all.slice(0, room).join("");
  const cutsWord = /[\p{L}\p{N}]$/u.test(head) && /^[\p{L}\p{N}]/u.test(all[room] ?? "");
  const atWord = cutsWord ? head.replace(/[\s\p{Pd}][^\s\p{Pd}]*$/u, "") : head;
  const kept = graphemeLength(atWord) >= Math.ceil(room * 0.4) ? atWord : head;
  return kept.replace(/[\s,;:(\p{Pd}]+$/u, "") + ellipsis;
}

export interface BannedPhraseRow { phrase: string; kind?: string | null; scope?: string | null; reason?: string | null; id?: string | null }
export interface BannedMatch { phrase: string; match: string; index: number; scope: string; reason: string | null }
export interface BannedMatcher {
  find(text: string, scopes?: readonly string[]): BannedMatch[];
  /** Patterns that are not valid regular expressions. They match nothing, so show them in the admin screen. */
  invalid: { phrase: string; error: string }[];
}

const sameLengthQuotes = (text: string) => text.normalize("NFC").replace(/[‘’ʼ′]/g, "'").replace(/[“”″]/g, '"').replace(/ /g, " ");
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** A phrase matches whole words in any alphabet, with any spacing, hyphens or quote style between them. */
function phraseRegex(phrase: string): RegExp {
  const parts = sameLengthQuotes(phrase).trim().split(/[\s\p{Pd}]+/u).filter(Boolean).map(escapeRegex);
  if (parts.length === 0) throw new Error("empty phrase");
  const body = parts.join("[\\s\\p{Pd}]+");
  const left = /^[\p{L}\p{N}]/u.test(phrase.trim()) ? "(?<![\\p{L}\\p{N}\\p{M}])" : "";
  const right = /[\p{L}\p{N}\p{M}]$/u.test(phrase.trim()) ? "(?![\\p{L}\\p{N}\\p{M}])" : "";
  return new RegExp(left + body + right, "giu");
}
function patternRegex(pattern: string): RegExp {
  const source = sameLengthQuotes(pattern).replace(/^\(\?i\)/, "");
  try { return new RegExp(source, "giu"); } catch { return new RegExp(source, "gi"); }
}

/** Build once per set of banned_phrases rows, then reuse for every ad. */
export function bannedMatcher(rows: readonly BannedPhraseRow[]): BannedMatcher {
  const invalid: BannedMatcher["invalid"] = [];
  const compiled: { row: BannedPhraseRow; regex: RegExp }[] = [];
  for (const row of rows) {
    try { compiled.push({ row, regex: row.kind === "pattern" ? patternRegex(row.phrase) : phraseRegex(row.phrase) }); }
    catch (e) { invalid.push({ phrase: row.phrase, error: e instanceof Error ? e.message : String(e) }); }
  }
  return {
    invalid,
    find(text, scopes) {
      const subject = sameLengthQuotes(text);
      const out: BannedMatch[] = [];
      for (const { row, regex } of compiled) {
        const scope = row.scope ?? "generic";
        if (scopes && !scopes.includes(scope)) continue;
        for (const m of subject.matchAll(regex)) if (m[0]) out.push({ phrase: row.phrase, match: m[0], index: m.index, scope, reason: row.reason ?? null });
      }
      return out.sort((a, b) => a.index - b.index || b.match.length - a.match.length);
    },
  };
}
export const findBannedPhrases = (text: string, rows: readonly BannedPhraseRow[], scopes?: readonly string[]): BannedMatch[] => bannedMatcher(rows).find(text, scopes);

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new RangeError(`Vectors differ in length: ${a.length} and ${b.length}`);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i] ?? 0, y = b[i] ?? 0; dot += x * y; na += x * x; nb += y * y; }
  return na === 0 || nb === 0 ? 0 : Math.max(-1, Math.min(1, dot / Math.sqrt(na * nb)));
}

function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of sameLengthQuotes(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const chars = ["", "", ...Array.from(word), ""].map((c) => c || " ");
    for (let i = 0; i + 2 < chars.length; i++) out.add(chars.slice(i, i + 3).join(""));
  }
  return out;
}
/** Same idea as Postgres pg_trgm: shared letter triples over all letter triples, 0 to 1. */
export function trigramSimilarity(a: string, b: string): number {
  const x = trigrams(a), y = trigrams(b);
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return shared / (x.size + y.size - shared);
}

const FUNCTION_WORDS = new Set("a an and any are as at be been but by can did do does for from had has have he her him his how i if in into is it its just me more most my no not of on or our out she so some than that the their them then there these they this to too up us was we were what when which who why will with you your all also about over very get got make made every each only own new now here".split(" "));
const UNIT = /(?:[$€£¥₺₹]\s?\d)|(?:\d\s?(?:%|[$€£¥₺₹]))|(?:\d[\s-]?(?:mg|g|kg|ml|l|cm|mm|m|km|mi|in|ft|oz|lb|lbs|min|mins|minutes?|hours?|hrs?|days?|weeks?|months?|years?|seconds?|secs?|calories|watts?|gb|tb)\b)/giu;

/** Numbers in a text, written one way, so "1,000" and "1000" are the same. */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\d+(?:[.,  ]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)?/g)) {
    let raw = m[0].replace(/[  ]/g, "");
    const grouped = /^\d{1,3}([.,])\d{3}(?:\1\d{3})*(?:[.,]\d{1,2})?$/.exec(raw);
    if (grouped) raw = raw.split(grouped[1] as string).join("");
    out.push(String(Number(raw.replace(",", "."))));
  }
  return out;
}
/** Numbers in an ad that no fact contains. A supported claim never needs one. */
export function unsupportedNumbers(text: string, facts: readonly string[]): string[] {
  const known = new Set(facts.flatMap(numbersIn));
  return [...new Set(numbersIn(text))].filter((n) => !known.has(n));
}

/** Names in the facts: capitalised words that are not simply the start of a sentence. */
export function properNounsFrom(facts: readonly string[], extra: readonly string[] = []): string[] {
  const found = new Map<string, string>();
  for (const fact of facts) for (const m of fact.matchAll(/(?<=[\p{L}\p{N},;:'")]\s)\p{Lu}[\p{L}\p{N}&'-]+(?:\s\p{Lu}[\p{L}\p{N}&'-]+)*/gu)) found.set(m[0].toLowerCase(), m[0]);
  for (const name of extra) if (name.trim()) found.set(name.trim().toLowerCase(), name.trim());
  return [...found.values()].filter((n) => !FUNCTION_WORDS.has(n.toLowerCase()));
}

const contentWords = (text: string) => words(text.toLowerCase()).filter((w) => graphemeLength(w) > 2 && !FUNCTION_WORDS.has(w) && !/^\d/.test(w));

export interface Specificity {
  /** 0 to 10. Cheap first pass for the critic; it counts evidence, it does not judge the writing. */
  score: number;
  wordCount: number; numbers: string[]; unsupportedNumbers: string[]; units: number; properNouns: string[]; concreteNouns: string[];
}
/** How much of an ad is checkable detail from the facts bank rather than words any competitor could use. */
export function specificity(text: string, facts: readonly string[], names: readonly string[] = []): Specificity {
  const lower = ` ${sameLengthQuotes(text).toLowerCase()} `;
  const numbers = [...new Set(numbersIn(text))];
  const unsupported = unsupportedNumbers(text, facts);
  const properNouns = properNounsFrom(facts, names).filter((n) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(n.toLowerCase())}(?![\\p{L}\\p{N}])`, "u").test(lower));
  const named = new Set(properNouns.flatMap((n) => words(n.toLowerCase())));
  const factWords = new Set(facts.flatMap(contentWords));
  const content = [...new Set(contentWords(text))];
  const concreteNouns = content.filter((w) => factWords.has(w) && !named.has(w));
  const units = (text.match(UNIT) ?? []).length;
  const supported = numbers.length - unsupported.length;
  const evidence = Math.min(4, supported * 2) + Math.min(1, units * 0.5) + Math.min(2.5, properNouns.length * 1.25) + Math.min(4, concreteNouns.length) * (content.length ? 0.4 + 0.6 * Math.min(1, concreteNouns.length / content.length / 0.4) : 0);
  const score = Math.max(0, Math.min(10, evidence - unsupported.length * 1.5));
  return { score: Math.round(score * 10) / 10, wordCount: words(text).length, numbers, unsupportedNumbers: unsupported, units, properNouns, concreteNouns };
}
