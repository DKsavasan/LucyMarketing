import type { Platform } from "@marketone/core";
import type { PreflightResult, Question } from "@/server/publish/types.ts";

export const isConnect = (q: Pick<Question, "id">) => q.id.endsWith("|connect");

/** What still stands between this campaign and the Publish button. `missing`: only these accounts have to be connected. `out`: the answers left nothing to publish. */
export function openCheck({ platforms, questions, dailyTotal, approvedDailyTotal }: Pick<PreflightResult, "platforms" | "questions" | "dailyTotal" | "approvedDailyTotal">): { missing: Platform[]; out: boolean; daily: number } {
  const open = questions.length > 0;
  return {
    missing: open && questions.every(isConnect) ? questions.map((q) => q.platform) : [],
    // A platform with an open question is not counted yet, which is not the same as left out
    out: !open && platforms.length === 0,
    daily: open ? approvedDailyTotal || dailyTotal : dailyTotal,
  };
}
