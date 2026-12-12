import type { PhaseEvent, SimPhase } from "@marketone/simulator";
import type { EntityEventRow } from "./tables.ts";

const inOrder = (events: readonly EntityEventRow[]): EntityEventRow[] => [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id);
const isPause = (e: EntityEventRow) => e.kind === "paused" || e.kind === "resumed";

/**
 * An ad's life as the simulator reads it. A pause lies over the review: an ad paused while it waits stays off after it is approved,
 * until somebody starts it again.
 */
export function adTimeline(events: readonly EntityEventRow[]): PhaseEvent[] {
  let review: SimPhase = "submitted", paused = false;
  const out: PhaseEvent[] = [];
  for (const e of inOrder(events)) {
    if (e.kind === "budget") continue;
    let reason: string | null = null;
    if (isPause(e)) paused = e.kind === "paused";
    else { review = e.kind as SimPhase; reason = e.reason; }
    out.push({ at: e.at, phase: paused && review !== "rejected" ? "paused" : review, reason });
  }
  return out;
}

/** On while neither the campaign nor the group is paused. */
export function parentTimeline(startsAt: string, ...levels: (readonly EntityEventRow[])[]): PhaseEvent[] {
  const paused = levels.map(() => false), out: PhaseEvent[] = [{ at: startsAt, phase: "live" }];
  const all = levels.flatMap((events, level) => events.filter(isPause).map((e) => ({ ...e, level })));
  for (const e of all.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id)) {
    paused[e.level] = e.kind === "paused";
    out.push({ at: e.at, phase: paused.some(Boolean) ? "paused" : "live" });
  }
  return out;
}

export function isPausedAt(events: readonly EntityEventRow[], now: number): boolean {
  return inOrder(events).filter((e) => isPause(e) && Date.parse(e.at) <= now).at(-1)?.kind === "paused";
}

export const budgetsOf = (events: readonly EntityEventRow[]): { at: string; dailyBudget: number }[] =>
  inOrder(events).filter((e) => e.kind === "budget").map((e) => ({ at: e.at, dailyBudget: Number(e.daily_budget ?? 0) }));

/** What a group or campaign says about itself, from the ads inside it. */
export function phaseFromChildren(children: readonly SimPhase[]): SimPhase {
  const has = (...phases: SimPhase[]) => children.some((c) => phases.includes(c));
  if (has("live", "learning")) return "live";
  if (has("in_review")) return "in_review";
  if (has("submitted")) return "submitted";
  // Every ad is off or was sent back: the object itself is still on, waiting for an ad it can show
  return has("paused") ? "live" : "in_review";
}
