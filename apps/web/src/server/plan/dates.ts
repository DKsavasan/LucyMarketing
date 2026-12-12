/** True for a real calendar day written YYYY-MM-DD. */
export const isDate = (v: string): boolean => {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v;
};
export const monthOf = (date: string): number => Number(date.slice(5, 7));

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SEASONS: Record<string, [north: number[], south: number[]]> = {
  spring: [[3, 4, 5], [9, 10, 11]], summer: [[6, 7, 8], [12, 1, 2]], autumn: [[9, 10, 11], [3, 4, 5]], fall: [[9, 10, 11], [3, 4, 5]], winter: [[12, 1, 2], [6, 7, 8]],
};
/** Months named in a phrase such as "November to January", "early spring" or "Nov". */
export function monthsIn(text: string, southern = false): number[] {
  const words = text.toLowerCase();
  const found = [...words.matchAll(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/g)]
    .map((m) => ({ at: m.index, end: m.index + m[0].length, month: MONTHS.indexOf(m[0].slice(0, 3)) + 1 }));
  const months = new Set(found.map((f) => f.month));
  for (let i = 0; i + 1 < found.length; i++) {
    const a = found[i]!, b = found[i + 1]!;
    if (!/^\s*(?:(?:to|through|until|till)\b.*|[-–].*)$/.test(words.slice(a.end, b.at))) continue;
    for (let m = a.month; m !== b.month; m = (m % 12) + 1) months.add(m);
  }
  for (const [season, [north, south]] of Object.entries(SEASONS)) if (new RegExp(`\\b${season}\\b`).test(words)) for (const m of southern ? south : north) months.add(m);
  return [...months].sort((a, b) => a - b);
}
