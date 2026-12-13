import { formatMetric, formatMoney, formatPercent, type Goal } from "@marketone/core";
import type { Tone } from "@marketone/ui";
import type { ResultsMetric, ResultsState, StatusFilter } from "@/lib/results-params.ts";
import type { AdResultView, Change, Column, Numbers, ResultsView } from "@/server/results/types.ts";

/** The part of the view every block needs to write its numbers. */
export interface Units { currency: string; goal: ResultsView["goal"]; target: number | null; costKey: CostKey; costLabel: string }
export type CostKey = "cost_per_result" | "cpm" | "roas";

export const numberOf = (numbers: Numbers | null | undefined, key: string): number | null => {
  const v = numbers?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** The one number ads, audiences and platforms are ranked by. People can only be counted on one platform, so awareness falls back to the price of 1,000 views. */
export function unitsOf(view: Pick<ResultsView, "currency" | "goal" | "target" | "platforms" | "state">): Units {
  const awareness = view.goal.key === "awareness", byPeople = awareness && view.platforms.some((p) => numberOf(p.numbers, "cost_per_result") !== null);
  return {
    currency: view.currency, goal: view.goal, costKey: awareness && !byPeople ? "cpm" : "cost_per_result",
    costLabel: awareness ? (byPeople ? "Cost per 1,000 people" : "Cost per 1,000 views") : `Cost per ${view.goal.singular}`,
    target: view.target && view.target.metric !== "roas" && (!awareness || byPeople) ? view.target.value : null,
  };
}

export const moneyText = (v: number | null, currency: string) => formatMoney(v, currency);
/** Round figures where cents would only add noise. */
export const roundMoney = (v: number | null, currency: string) => formatMoney(v, currency, { cents: v !== null && Math.abs(v) < 10 && !Number.isInteger(v) });
export const metricText = (v: number | null, c: Pick<Column, "format">, currency: string) => formatMetric(v, c.format, currency);

export function countWords(n: number | null, goal: ResultsView["goal"]): string {
  if (n === null) return "–";
  return `${formatMetric(n, "number", "USD")} ${Math.round(n) === 1 ? goal.singular : goal.plural}`;
}

const nth = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;
/** Where the test panel put an ad and where buyers did. Buyers are only called real when the results are. */
export function placeWords(ad: Pick<AdResultView, "judge" | "real">, view: Pick<ResultsView, "source" | "verdict">): { sentence: string; buyers: string; of: number } {
  const simulated = view.source === "demo", buyers = simulated ? "Simulated buyers" : "Real buyers", said = ad.judge?.rank ?? null, came = ad.real.rank, of = Math.max(ad.real.of, said ?? 0, came ?? 0);
  const sentence = said === null ? (came === null ? `${simulated ? "Simulated" : "Real"} results will show whether the panel was right.` : `It came ${nth(came)} of ${of} for this audience.`)
    : view.verdict.state === "early" ? `The panel put it ${nth(said)} of ${of}. It is too early to say if ${buyers.toLowerCase()} agree.`
    : came === null ? `${simulated ? "Simulated" : "Real"} results will show whether the panel was right.`
    : said === came ? `The panel put it ${nth(said)} of ${of}, and that is where ${simulated ? "it came in the simulation" : "it came"}.` : `The panel put it ${nth(said)} of ${of}. ${buyers} put it ${nth(came)}.`;
  return { sentence, buyers, of };
}

/** "12% less" in plain words. Null when there is nothing to compare with. */
export function changeWords(now: number | null, before: number | null): { text: string; up: boolean } | null {
  if (now === null || before === null || before === 0) return null;
  const change = (now - before) / Math.abs(before);
  if (Math.abs(change) < 0.005) return { text: "No change", up: false };
  if (change > 9) return { text: "Over ten times more", up: true };
  return { text: `${formatPercent(Math.abs(change), { digits: 0 })} ${change > 0 ? "more" : "less"}`, up: change > 0 };
}

/** A change in the past tense: "Paused "Cold by the second bus?"". */
export function didWords(c: Pick<Change, "type" | "about" | "label">): string {
  const ad = c.about ? `"${c.about.replace(/^"|"$/g, "")}"` : "an ad";
  switch (c.type) {
    case "pause_ad": return `Paused ${ad}`;
    case "resume_ad": return `Switched ${ad} back on`;
    case "make_variants": return `New versions of ${ad} are being made`;
    case "refresh_creative": return `A fresh version of ${ad} is being made`;
    case "regenerate_hook": return `A new opening for ${ad} is being made`;
    default: return c.label.replace(/^Move /, "Moved ").replace(/^Lower /, "Lowered ").replace(/^Raise /, "Raised ");
  }
}

export const LABEL_TONE: Record<string, Tone> = { Winner: "good", Best: "good", Fine: "neutral", Learning: "learning", Tiring: "warn", Weak: "bad", Rejected: "bad" };
export const VERDICT_TONE: Record<ResultsView["verdict"]["state"], Extract<Tone, "good" | "warn" | "bad" | "learning">> = { good: "good", close: "warn", off: "bad", early: "learning" };

export const FORMAT_WORDS: Record<string, string> = { image: "Pictures", video: "Videos", carousel: "Carousels", text: "Text ads" };
export const STATUS_FILTER_WORDS: Record<StatusFilter, string> = { winner: "Winners", learning: "Learning", tiring: "Tiring", weak: "Weak", rejected: "Rejected", live: "Live", paused: "Paused", in_review: "In review", ended: "Ended" };
export const TABLE_WORDS = { campaigns: "Campaigns", groups: "Audiences", ads: "Ads", platforms: "Platforms" } as const;

export const metricLabel = (catalogue: Column[], key: ResultsMetric) => catalogue.find((c) => c.key === key)?.label ?? key;

/** "4 hours ago", on the real clock: that is when somebody or Autopilot did it. */
export function agoWords(at: string | null, now: string): string {
  if (!at) return "";
  const minutes = Math.max(0, Math.round((Date.parse(now) - Date.parse(at)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export const isAwareness = (goal: Goal) => goal === "awareness";
export const filterCount = (s: ResultsState) => [s.goal, s.format, s.status].filter(Boolean).length;

/** One that was undone is still in the list, with its story, but nothing is different because of it. */
export function changesWords(changes: { status: "applied" | "undone" }[]): string {
  const made = changes.filter((c) => c.status === "applied").length, n = made || changes.length;
  return `${n} ${n === 1 ? "change" : "changes"} ${made ? "made lately" : "undone"}`;
}
