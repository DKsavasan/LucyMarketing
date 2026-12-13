import { costGap, publishedWorth, type Goal, type Paid, type Platform } from "@marketone/core";
import type { PlanInputs } from "./types.ts";

/*
 * What this brand's own campaigns say about each platform. The same numbers decide who stays, who gets the most and what the plan says about it.
 * No database, so the browser works it out as well.
 */

/** How sure a gap must be, in standard errors, before a platform is called the best or the worst. Right about nine times in ten. */
const SURE = 1.28;
/** Results needed in all before any platform is called that. */
const ENOUGH = 10;

export interface OwnFigure extends Paid { platform: Platform; name: string; cost: number | null }
export interface Past {
  /** What was spent and won with this goal before, the cheapest platform first. */
  figures: OwnFigure[]; results: number;
  /** How a platform does against this brand's average: 1 is average, above is cheaper. Few results stay close to 1. Nothing for one never tried. */
  index: Partial<Record<Platform, number>>;
  /** The figures above made the index. Otherwise it comes from campaigns with another goal, or there is none. */
  sameGoal: boolean;
  best: Platform | null; worst: Platform | null;
}

const pool = (list: readonly Paid[]): Paid => ({ spend: list.reduce((s, f) => s + f.spend, 0), results: list.reduce((s, f) => s + f.results, 0) });
const clamp = (n: number) => Math.min(2, Math.max(0.5, n));

export function pastOf(inputs: PlanInputs, goal: Goal): Past {
  const own = inputs.history[goal] ?? {};
  const figures = inputs.platforms.flatMap((p): OwnFigure[] => { const h = own[p.platform]; return h && h.spend > 0 ? [{ platform: p.platform, name: p.name, spend: h.spend, results: h.results, cost: h.results > 0 ? h.spend / h.results : null }] : []; })
    .sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity) || b.spend - a.spend);
  const all = pool(figures), sameGoal = figures.length > 1 && all.results > 0;
  if (!sameGoal) return { figures, results: all.results, sameGoal, best: null, worst: null, index: Object.fromEntries(inputs.platforms.flatMap((p) => (p.historyIndex === null ? [] : [[p.platform, p.historyIndex]]))) };

  const average = all.spend / all.results;
  const index = Object.fromEntries(figures.map((f) => { const k = publishedWorth(f.results); return [f.platform, clamp((f.results + k) / (f.spend / average + k))]; }));
  /** Clearly ahead of the rest together, and not level with the next one. */
  const stands = (f: OwnFigure, next: OwnFigure, way: 1 | -1) => all.results >= ENOUGH && (costGap(f, pool(figures.filter((x) => x !== f)))?.sure ?? 0) * way >= SURE && (costGap(f, next)?.sure ?? 0) * way >= SURE / 2;
  const first = figures[0]!, last = figures.at(-1)!;
  return { figures, results: all.results, sameGoal, index, best: stands(first, figures[1]!, 1) ? first.platform : null, worst: stands(last, figures.at(-2)!, -1) ? last.platform : null };
}

/** The same inputs as if nothing had run before, to see what past results change. */
export const withoutPast = (inputs: PlanInputs): PlanInputs => ({ ...inputs, history: {}, platforms: inputs.platforms.map((p) => ({ ...p, historyIndex: null })) });
