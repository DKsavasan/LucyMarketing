import { trigramSimilarity, type CampaignPlan } from "@marketone/core";

/*
 * Which words on a plan rest on the example campaigns. No database, so it can be tested with plain objects.
 */

type Learned = CampaignPlan["learned"][number];
/** Stands behind everything a plan takes from an example, whoever wrote it. */
export const FROM_EXAMPLE = "This comes from an example campaign, not from your own ads.";
/** The note on a campaign whose target came from examples that are gone. It names them on purpose. */
export const TARGET_CHANGED = "target_changed";
/** How much two sentences must share to be about the same lesson. */
const SAME_LESSON = 0.4;

export const namesExamples = (text: string | null | undefined): boolean => /\bexample campaigns?\b|\bin the examples\b/i.test(text ?? "");
export const restsOnExamples = (l: Learned): boolean => [l.lesson, l.evidence, l.change].some(namesExamples);

export interface Removed {
  /** Lessons that went with the examples, and the brand's own that stayed. A sentence belongs to the one it is most like. */
  gone: readonly string[]; stay: readonly string[];
  /** Nothing of the brand's own had run when this was planned, so whatever it learned came from examples. */
  onlyExamples: boolean;
}
const likeAny = (text: string, lessons: readonly string[]) => Math.max(0, ...lessons.map((l) => trigramSimilarity(l, text)));
const taken = (text: string, r: Pick<Removed, "gone" | "stay">) => { const gone = likeAny(text, r.gone); return gone >= SAME_LESSON && gone > likeAny(text, r.stay); };

/** The plan's words without the ones that rest on examples which are no longer there. */
export function withoutExamples(plan: Pick<CampaignPlan, "learned" | "platforms" | "warnings">, r: Removed): { learned: Learned[]; /** Platforms whose reason has to be given again. */ unexplained: string[]; warnings: CampaignPlan["warnings"] } {
  return {
    learned: plan.learned.filter((l) => !restsOnExamples(l) && !taken(l.lesson, r) && !(r.onlyExamples && likeAny(l.lesson, r.stay) < SAME_LESSON)),
    unexplained: plan.platforms.filter((p) => namesExamples(p.reason) || taken(p.reason, r)).map((p) => p.platform), warnings: plan.warnings.filter((w) => w.code === TARGET_CHANGED || !namesExamples(w.message)),
  };
}
