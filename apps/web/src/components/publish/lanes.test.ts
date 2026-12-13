import { describe, expect, it } from "vitest";
import type { PlainStatus, Platform } from "@marketone/core";
import type { PlatformView, PublishView, Rejection } from "@/server/publish/types.ts";
import { isComplete, isSettled, lanesOf, stagesOf, tookSeconds, tookWords } from "./lanes.ts";
import type { LaunchPictures } from "./pictures.ts";
import { leaveLine, leftLine } from "./words.ts";

const step = (n: number, o: Partial<PlatformView["steps"][number]> = {}): PlatformView["steps"][number] => ({ id: `s${n}`, seq: n, kind: "ad", label: "", status: "done", attempt: 1, platformStatus: null, plainStatus: null, error: null, adId: null, groupId: null, startedAt: null, finishedAt: null, request: null, response: null, ...o });
const lane = (platform: Platform, status: PlatformView["status"], ads: PlainStatus[], o: Partial<PlatformView> = {}): PlatformView => ({
  platform, name: platform, mode: "demo", accountName: "Account", status, plain: status, error: null, canRetry: false, steps: [step(1), step(2, { kind: "activate" })], done: 2, total: 2, without: null,
  ads: ads.map((plainStatus, i) => ({ adId: `${platform}-${i}`, name: `Ad ${i}`, format: "image", platformWord: null, plainStatus, reason: null })), ...o,
});
const view = (platforms: PlatformView[], o: Partial<PublishView> = {}): PublishView => ({
  campaign: { id: "c", name: "Bowls", status: "live", currency: "GBP", startsOn: null, endsOn: null, hasRun: true }, run: { id: "r", status: "done", startedAt: "2026-01-01T10:00:00Z", finishedAt: "2026-01-01T10:00:18Z" },
  preflight: null, platforms, rejections: [], showRequests: false, canEdit: true, sending: false, ...o,
});
const rejection = (o: Partial<Rejection> = {}): Rejection => ({ adId: "meta-1", platform: "meta", adName: "Ad 1", reason: "Why", platformWord: "REJECTED", offer: { kind: "runner_up", replacementAdId: "spare", replacementName: "Spare", text: "", before: null, after: null }, status: "open", replacedBy: null, error: null, ...o });
const pictures: LaunchPictures = { byAd: {}, planned: { meta: ["meta-0", "meta-1"], x: ["x-0"] } };

describe("the lanes of a launch", () => {
  it("lets every planned ad wait at the start before a platform has any", () => {
    const [meta] = lanesOf(view([lane("meta", "planned", [], { steps: [] })], { campaign: { ...view([]).campaign, status: "publishing" } }), null, true, pictures);
    expect(meta).toMatchObject({ state: "creating", made: 0 });
    expect(meta!.ads.map((a) => [a.adId, a.stage])).toEqual([["meta-0", 0], ["meta-1", 0]]);
  });
  it("shows an ad once, whether the platform has it yet or not", () => {
    const [meta] = lanesOf(view([lane("meta", "publishing", ["created"])]), null, false, pictures);
    expect(stagesOf([meta!])).toEqual({ meta: { "meta-0": 0, "meta-1": 0 } });
  });
  it("is live only when no ad of the platform is still in review", () => {
    const [meta, x] = lanesOf(view([lane("meta", "live", ["live", "in_review"]), lane("x", "live", ["learning"])]), null, false, pictures);
    expect([meta!.state, x!.state]).toEqual(["review", "live"]);
    expect([isComplete([meta!, x!]), isComplete([x!]), isSettled([meta!, x!])]).toEqual([false, true, false]);
  });
  it("waits for the person when an ad was turned down, and takes the old ad out once it is replaced", () => {
    const platforms = [lane("meta", "live", ["live", "rejected"])];
    const lanes = lanesOf(view(platforms, { rejections: [rejection()] }), null, false, pictures);
    expect(lanes[0]).toMatchObject({ state: "down", rejection: { adId: "meta-1" } });
    expect([isSettled(lanes), isComplete(lanes)]).toEqual([true, false]);
    expect(lanesOf(view(platforms, { rejections: [rejection({ status: "replacing" })] }), null, false, pictures)[0]!.state).toBe("fixing");
    const after = lanesOf(view([lane("meta", "live", ["live", "rejected", "in_review"])], { rejections: [rejection({ status: "replaced", replacedBy: "meta-2" })] }), null, false, pictures)[0]!;
    expect(after.state).toBe("review");
    expect(after.ads.map((a) => a.adId)).toEqual(["meta-0", "meta-2"]);
    // The first ad runs all along, so the platform counts as live, but the launch is not over
    expect([after.isLive, isComplete([after])]).toEqual([true, false]);
  });
  it("counts a platform as live while its other ad runs, and not while nothing runs there", () => {
    const meta = (ads: PlainStatus[], status: PlatformView["status"] = "live", o: Partial<Rejection> = {}) => lanesOf(view([lane("meta", status, ads)], { rejections: [rejection(o)] }), null, false, pictures)[0]!;
    expect(meta(["live", "rejected"])).toMatchObject({ state: "down", isLive: true });
    expect(meta(["learning", "rejected"], "live", { status: "replacing" })).toMatchObject({ state: "fixing", isLive: true });
    expect(meta(["rejected", "rejected"], "failed")).toMatchObject({ state: "down", isLive: false });
    expect(meta(["live", "rejected", "in_review"])).toMatchObject({ state: "down", isLive: false });
  });
  it("counts a platform as live when a turned-down ad has no replacement, but never calls the launch finished", () => {
    const lanes = lanesOf(view([lane("meta", "live", ["live", "rejected"])], { rejections: [rejection({ offer: { kind: "none", replacementAdId: null, replacementName: null, text: "Change the ad yourself.", before: null, after: null } })] }), null, false, pictures);
    expect(lanes[0]).toMatchObject({ state: "live", isLive: true });
    expect(isComplete(lanes)).toBe(false);
  });
  it("keeps the ads of a failed platform at the start", () => {
    const [x] = lanesOf(view([lane("x", "failed", [], { error: "No" })]), null, false, pictures);
    expect(x).toMatchObject({ state: "failed", ads: [{ adId: "x-0", stage: 0 }] });
    expect(isSettled([x!])).toBe(true);
  });
});

describe("leaving a platform out", () => {
  const cost = { perDay: 12.17, total: 121.7, perDayNow: 34.99, totalNow: 350 };
  it("says what is no longer spent before and after", () => {
    expect(leaveLine("meta", ["snapchat"], cost, "GBP", true)).toBe("The £22.82 a day for Meta is not spent anywhere else. Snapchat goes on with £12.17 a day, about £122 in all instead of £350. Meta cannot be added back to this campaign, but you can raise the budget in Results.");
    expect(leaveLine("meta", ["snapchat", "tiktok"], { ...cost, total: null, totalNow: null }, "GBP", false)).toBe("The £22.82 a day for Meta is not spent anywhere else. Snapchat and TikTok go on with £12.17 a day.");
    expect([leftLine("meta", cost, "GBP"), leftLine("meta", null, "GBP")]).toEqual(["Meta is left out. This campaign now costs about £122 in all.", "Meta is left out."]);
  });
});

describe("how long it took", () => {
  it("is the time until the last thing was done", () => {
    expect(tookSeconds(view([lane("meta", "live", ["live"], { steps: [step(1, { finishedAt: "2026-01-01T10:00:21Z" })] })]))).toBe(21);
    expect(tookSeconds(view([]), Date.parse("2026-01-01T10:00:07Z"))).toBe(7);
  });
  it("says nothing when someone had to fix an ad in between, or when it took very long", () => {
    expect(tookSeconds(view([], { rejections: [rejection({ status: "replaced" })] }))).toBe(0);
    expect([tookWords(0), tookWords(1), tookWords(42), tookWords(180), tookWords(4000)]).toEqual([null, "1 second", "42 seconds", "3 minutes", null]);
  });
});
