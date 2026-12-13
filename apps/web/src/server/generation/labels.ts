import type { SavedCopy } from "./copy.ts";

/**
 * Prompts number what they list: ads are A and B, facts F1, cards 1 to 4. Those names are for the model only.
 * This takes them out of words people read, wherever a model repeats one.
 */
const NAMED = "(?:ad|option|idea|concept|version|variant|variation|hook|headline|frame|card|slide|shot|scene)";
const REFS = /\s*[[(](?:(?:fact|phrase)\s+)?[FP]\d{1,3}(?:\s*(?:,|and|;)\s*[FP]\d{1,3})*[\])]/g;
const START = [new RegExp(`^\\s*[[(]?${NAMED}\\s+(?:[A-Z]|\\d{1,2})[\\])]?\\s*(?:[:.)]|[-–]\\s)\\s*`, "iu"), /^\s*(?:\[[A-Z]\]|\([A-Z]\)|[A-H][:)])\s*/u, /^\s*(?:headline|hook|caption|body|text|variant|variation)\s*:\s*/iu];
const END = new RegExp(`\\s*[[(](?:${NAMED}\\s+)?(?:[A-H]|v\\d{1,2}|(?:version|variant|option)\\s+\\w{1,2})[\\])]\\s*$`, "iu");
const NUMBERED = /^\s*\d{1,2}[.)]\s+(?=\p{L}|["“])/u;

export function withoutLabels(text: string, o: { /** A list may count its own cards, a lone headline may not. */ counted?: boolean } = {}): string {
  let out = text.replace(REFS, "");
  for (const rule of START) out = out.replace(rule, "");
  out = out.replace(END, "");
  if (!o.counted) out = out.replace(NUMBERED, "");
  out = out.trim();
  return out ? (out === text.trim() ? text : out.charAt(0).toLocaleUpperCase() + out.slice(1)) : text;
}
const clean = (t: string | null | undefined, o?: { counted?: boolean }) => (t ? withoutLabels(t, o) : t ?? null);

/** Every line of an ad that someone will see. */
export function cleanCopy<T extends SavedCopy>(copy: T): T {
  const platforms = Object.fromEntries(Object.entries(copy.platforms).map(([p, t]) => [p, t && { ...t, headline: withoutLabels(t.headline), body: withoutLabels(t.body, { counted: true }) }]));
  return {
    ...copy, platforms, overlay: { ...copy.overlay, headline: withoutLabels(copy.overlay.headline), sub: clean(copy.overlay.sub), price: clean(copy.overlay.price, { counted: true }) },
    ...(copy.frames ? { frames: copy.frames.map((f) => ({ headline: withoutLabels(f.headline, { counted: true }), sub: clean(f.sub, { counted: true }) })) } : {}),
  };
}

/** What a person in the test said that only makes sense next to the list they saw, such as "B is clearer than A". */
export const namesAnAd = (said: string): boolean => new RegExp(`\\b${NAMED}\\s+[A-H]\\b`, "i").test(said) || /(?:^|[^\p{L}\p{N}'’.&])(?:[B-H](?=$|[^\p{L}\p{N}'’&+])|A(?=\s+(?:is|was|has|had|says|said|looks|feels|shows|felt|over|than|and|or|wins)\b))/u.test(said) || /\b(?:than|over|like|prefer|to|with|and|or)\s+A(?=$|[.,;!?])/u.test(said);

/** Notes for the owner speak of ads by what they say, never by their letter in a list. */
export function nameLetters(text: string, own: string, names: ReadonlyMap<string, string>): string {
  const called = (letter: string) => (letter === own ? "this ad" : `"${names.get(letter) ?? "another ad"}"`);
  const out = text.replace(REFS, "").replace(/\b(?:[Aa]d|[Oo]ption|[Vv]ersion|[Ii]dea)\s+([A-H])\b/g, (_, l: string) => called(l))
    .replace(/(^|[^\p{L}\p{N}'’.&])([B-H])(?=$|[^\p{L}\p{N}'’&+])/gu, (all: string, before: string, l: string) => (names.has(l) ? `${before}${called(l)}` : all));
  return out.charAt(0).toLocaleUpperCase() + out.slice(1);
}

/** What a buyer would call the product: without the size, colour and other choices a shop puts after the name. */
export function shortName(name: string): string {
  const short = name.split(/\s+[-–|·]\s+|,\s+|\s*\(/u)[0]?.trim() ?? "";
  return short.length >= 3 ? short : name.trim();
}
