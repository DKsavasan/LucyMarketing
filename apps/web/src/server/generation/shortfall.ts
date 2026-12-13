import { STOPPED } from "./stopped.ts";

/** What the plan asked for against what there is, and the plain reason for the difference. The same words are used on the page, in the bell and by the job. */
export interface Shortfall {
  wanted: number; ready: number;
  /** Ads that were started and did not make it, with what went wrong. */
  failed: number; errors: string[];
  /** Ideas that were set aside because they repeated another one. */
  repeats: number;
  /** How many things we know about the brand that an ad may say. */
  facts: number;
  /** The same try was made before and nothing came of it. */
  again: boolean;
  /** Why the work ended early, such as a spending limit. It says enough on its own. */
  stopped: string | null;
  /** Why a whole group has no ideas. */
  plain: string | null;
}

export const NOTHING_TO_SAY = "We know no facts about what you sell yet, so there was nothing an ad could say. Add one on your brand page, then try again.";
export const NO_IDEA_HELD = "None of the ideas stayed close enough to what we know about your brand. Try again, or add a fact on your brand page first.";
const ADD_A_FACT = "Add another fact on your brand page, and the next ones have something new to say.";
const KEPT = "Your plan is saved, so you can try again.";
const count = (n: number) => (n === 1 ? "one" : String(n));

/** The most common fault, when it says more than that the ad was not finished. */
function fault(errors: string[]): string | null {
  const times = new Map<string, number>();
  for (const e of errors) if (e !== STOPPED && !/^This ad could not be finished/.test(e)) times.set(e, (times.get(e) ?? 0) + 1);
  return [...times].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Null when every ad that was asked for is there. */
export function shortfallText(s: Shortfall): string | null {
  const missing = s.wanted - s.ready;
  if (missing <= 0) return null;
  if (s.stopped) return s.stopped;
  const few = s.facts > 0 && s.facts < s.wanted, known = few ? `, because we know only ${count(s.facts)} ${s.facts === 1 ? "thing" : "things"} about what you sell` : "";
  if (s.ready === 0) {
    if (s.plain) return s.plain;
    if (s.failed) return `${s.failed === 1 ? "The one ad we started could not" : `None of the ${s.failed} ads we started could`} be finished. ${fault(s.errors) ?? KEPT}`;
    return `No idea was good enough to become an ad${known}. ${few ? ADD_A_FACT : KEPT}`;
  }
  const lead = leadOf(s), unfinished = s.failed >= missing || (s.failed > 0 && !s.repeats);
  if (s.again) return unfinished ? `${lead} We tried again and could not finish the rest. ${fault(s.errors) ?? "Try once more in a few minutes."}` : `${lead} We tried again and found nothing new to say. ${ADD_A_FACT}`;
  if (unfinished) return `${lead} The ${missing === 1 ? "other one" : "others"} could not be finished. ${fault(s.errors) ?? "Try again and they go on from where they were."}`;
  if (s.repeats) return `${lead} The other ideas came out nearly the same${known}. ${ADD_A_FACT}`;
  return `${lead} ${s.plain ?? "There were not enough good ideas for the rest."}`;
}

const leadOf = (s: Pick<Shortfall, "ready" | "wanted">): string => `${s.ready} of the ${s.wanted} ads you planned ${s.ready === 1 ? "is" : "are"} ready.`;
const LEAD = /^\d+ of the \d+ ads you planned (?:is|are) ready\./;
export const NO_FILM = "There is no video this time.";

interface Made { adsPerGroup: number; groupIds: string[]; ads: { group_id: string; status: string; error: string | null; based_on_ad_id: string | null }[]; concepts: { group_id: string; status: string }[]; facts: number }
/** Counts one group at a time, so more ads in one never hide that another has too few. */
export function countAds(m: Made): Pick<Shortfall, "wanted" | "ready" | "failed" | "errors" | "repeats" | "facts"> {
  const failed = m.ads.filter((a) => a.status === "failed" && m.groupIds.includes(a.group_id));
  return {
    wanted: m.groupIds.length * m.adsPerGroup, ready: m.groupIds.reduce((n, id) => n + Math.min(m.adsPerGroup, m.ads.filter((a) => a.group_id === id && ["ready", "approved"].includes(a.status)).length), 0),
    failed: failed.length, errors: failed.flatMap((a) => a.error ?? []), repeats: m.concepts.filter((c) => c.status === "rejected" && m.groupIds.includes(c.group_id)).length, facts: m.facts,
  };
}

/** The line above the ads once the job is over, and whether making more ads would help. */
export interface GapNote { text: string; canMake: boolean }
/** The saved note can be older than the ads on the page, so its count is made new, and it goes once nothing is missing. */
export function gapNote(i: { status: string; launched: boolean; saved: string | null; made: ReturnType<typeof countAds>; declined: number; hasFilm: boolean }): GapNote | null {
  const { saved, made } = i, plain = saved ? { text: saved, canMake: false } : null;
  if (i.launched || !["review", "failed"].includes(i.status)) return plain;
  if (made.ready + i.declined < made.wanted) return { text: saved && !saved.startsWith(NO_FILM) ? saved.replace(LEAD, leadOf(made)) : shortfallText({ ...made, again: false, stopped: null, plain: null }) ?? "", canMake: true };
  if (saved?.startsWith(NO_FILM)) return i.hasFilm ? null : { text: saved, canMake: true };
  // What is left is about something else, such as a launch no platform accepted
  return i.status === "failed" ? plain : null;
}
