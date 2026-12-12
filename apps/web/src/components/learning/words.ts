export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** "Ads that open with a question" becomes "A question" when the line already says it is about openings. */
export function short(label: string): string {
  if (/look like a customer filmed/i.test(label)) return "Filmed by a customer";
  const cut = label.replace(/^ads (that open |that show |built as |showing |with |about )(with |by )?/i, "").replace(/ ads$/i, "").replace(/ in them$/i, "").replace(/^"(.*)"$/, "$1");
  return capital(cut || label);
}

/** An index of 1 is the brand's own average. */
export function againstAverage(index: number): string {
  const gap = Math.round(Math.abs(index - 1) * 100);
  if (gap < 3) return "About average for this brand";
  return index > 1 ? (index >= 2 ? `${(Math.round(index * 10) / 10).toLocaleString("en-US")} times the average` : `${gap}% better than average`) : `${gap}% below average`;
}

/** The claim on its own when the counts behind it follow in the same sentence. They are shown with the proof instead. */
export function claim(text: string): string {
  const cut = /^(.{20,}?),? and \d+ of \d+ .*beat .*average\.?$/i.exec(text.trim());
  return cut ? `${cut[1]}.` : text;
}
/** Every plan keeps testing something new, so that part is said once and not after each lesson. */
export const instruction = (text: string): string => text.replace(/,? and keep testing something new next to them\.?$/i, ".");

export const shortDay = (iso: string): string => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const list = (words: string[]): string => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
