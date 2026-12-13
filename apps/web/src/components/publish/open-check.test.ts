import { describe, expect, it } from "vitest";
import type { PreflightResult, Question } from "@/server/publish/types.ts";
import { openCheck } from "./open-check.ts";

const ask = (platform: Question["platform"], key: string): Question => ({ id: `${platform}|${key}`, platform, text: "", detail: null, options: [], input: null, href: null, ads: [] });
const meta = { platform: "meta", mode: "demo", ads: 1, dailyBudget: 8, accountName: null } as unknown as PreflightResult["platforms"][number];

describe("what stands between a campaign and Publish", () => {
  it("does not call an unanswered question a platform that was taken out", () => {
    expect(openCheck({ platforms: [], questions: [ask("meta", "connect")], dailyTotal: 0, approvedDailyTotal: 8 })).toEqual({ missing: ["meta"], out: false, daily: 8 });
  });
  it("says so when the answers really left nothing", () => {
    expect(openCheck({ platforms: [], questions: [], dailyTotal: 0, approvedDailyTotal: 8 })).toEqual({ missing: [], out: true, daily: 0 });
  });
  it("asks to connect only when nothing else is open", () => {
    expect(openCheck({ platforms: [meta], questions: [ask("reddit", "connect"), ask("meta", "legalName")], dailyTotal: 8, approvedDailyTotal: 16 })).toEqual({ missing: [], out: false, daily: 16 });
    expect(openCheck({ platforms: [meta], questions: [], dailyTotal: 8, approvedDailyTotal: 16 })).toEqual({ missing: [], out: false, daily: 8 });
  });
});
