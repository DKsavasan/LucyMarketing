import { graphemeLength, trigramSimilarity, truncate, type AdCopy, type Platform, type PlatformCopy } from "@marketone/core";
import type { RuleRow } from "@marketone/connectors";

export interface TooLong { platform: Platform; field: "headline" | "body"; text: string; max: number; measure: (text: string) => number }
const FIELDS = ["headline", "body", "brandName", "displayUrl"] as const;

const ruleFor = (rules: RuleRow[], goal: string) => rules.filter((r) => r.field.startsWith("copy.") && (r.goal === null || r.goal === goal) && (r.effectiveFrom === null || r.effectiveFrom <= new Date().toISOString().slice(0, 10)));
export const maxFor = (rules: RuleRow[], goal: string, field: string): number | null => {
  const found = ruleFor(rules, goal).filter((r) => r.kind === "max_length" && r.field === `copy.${field}` && typeof r.params.max === "number").map((r) => r.params.max as number);
  return found.length ? Math.min(...found) : null;
};
export const buttonsFor = (rules: RuleRow[], goal: string): { values: string[]; fallback: string | null } => {
  const rule = ruleFor(rules, goal).filter((r) => r.kind === "one_of" && r.field === "copy.button").sort((a, b) => Number(b.goal !== null) - Number(a.goal !== null))[0];
  return { values: Array.isArray(rule?.params.values) ? (rule.params.values as string[]) : [], fallback: typeof rule?.params.default === "string" ? rule.params.default : null };
};
/** SHOP_NOW is how the platform writes it; people read "Shop now". */
export const buttonLabel = (button: string): string => { const t = button.replace(/_/g, " ").trim(); return /^[^a-z]+$/.test(t) ? t.charAt(0) + t.slice(1).toLowerCase() : t; };

const sentenceCase = (t: string) => t.toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
/** Removes what a platform never accepts, such as emoji, and puts shouting back into normal letters. */
function strip(text: string, rules: RuleRow[], goal: string, field: string): string {
  return ruleFor(rules, goal).filter((r) => r.kind === "forbid_pattern" && r.field === `copy.${field}`).reduce((t, r) => {
    try {
      const flags = String(r.params.flags ?? "u").replace("g", "");
      if (r.fix === "strip") return t.replace(new RegExp(String(r.params.pattern), `${flags}g`), "").replace(/[ \t]{2,}/g, " ").trim();
      return new RegExp(String(r.params.pattern), flags).test(t) && t === t.toUpperCase() ? sentenceCase(t) : t;
    } catch { return t; }
  }, text);
}
/** TikTok counts Chinese, Japanese and Korean characters twice. */
const measureFor = (rules: RuleRow[], goal: string, field: string) => {
  const double = ruleFor(rules, goal).some((r) => r.kind === "max_length" && r.field === `copy.${field}` && r.params.cjk_counts_double === true);
  return (t: string) => graphemeLength(t) + (double ? (t.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0) : 0);
};

const words = (s: string) => s.toLowerCase().replace(/[_-]+/g, " ").trim();
/** The allowed button closest in meaning and letters to the one written; the first allowed one when nothing is close. */
export function nearestButton(written: string, allowed: string[], fallback: string | null = null): string {
  if (!allowed.length) return written;
  const exact = allowed.find((a) => words(a) === words(written));
  if (exact) return exact;
  const mine = new Set(words(written).split(" "));
  const score = (a: string) => trigramSimilarity(words(a), words(written)) + words(a).split(" ").filter((w) => mine.has(w) && w !== "now").length * 0.5;
  const best = [...allowed].sort((a, b) => score(b) - score(a))[0] as string;
  return score(best) > 0.15 ? best : (fallback ?? allowed.find((a) => words(a) === "learn more") ?? (allowed[0] as string));
}

/** Applies every rule code can settle by itself and lists the texts that still need a rewrite to fit. */
export function applyLimits(copy: AdCopy, rules: Partial<Record<Platform, RuleRow[]>>, goal: string): { copy: AdCopy; tooLong: TooLong[] } {
  const out = structuredClone(copy);
  const tooLong: TooLong[] = [];
  for (const [platform, text] of Object.entries(out.platforms) as [Platform, PlatformCopy | undefined][]) {
    if (!text) continue;
    const own = rules[platform] ?? [];
    for (const field of FIELDS) {
      const value = text[field];
      if (!value) continue;
      const clean = strip(value, own, goal, field);
      const max = maxFor(own, goal, field), measure = measureFor(own, goal, field);
      if (max !== null && measure(clean) > max) {
        if (field === "brandName" || field === "displayUrl") text[field] = truncate(clean, max, "");
        else { text[field] = clean; tooLong.push({ platform, field, text: clean, max, measure }); }
      } else text[field] = clean;
    }
    const { values, fallback } = buttonsFor(own, goal);
    text.button = nearestButton(text.button, values, fallback);
  }
  return { copy: out, tooLong };
}
/** Last resort when no rewrite fits: end at the last full sentence that does, or at a word. */
export function cutToFit(text: string, max: number, measure: (text: string) => number = graphemeLength): string {
  const sentences = text.match(/[^.!?\n]+[.!?]+(?=\s|$)\s*/g) ?? [];
  let kept = "";
  for (const s of sentences) { if (measure((kept + s).trim()) > max) break; kept += s; }
  if (measure(kept.trim()) >= max * 0.4) return kept.trim();
  for (let room = max; room > 0; room--) { const cut = truncate(text, room); if (measure(cut) <= max) return cut; }
  return "";
}
