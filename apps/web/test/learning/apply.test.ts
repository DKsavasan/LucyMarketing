import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { applyLessons } from "@/server/learning/apply.ts";
import type { LessonRow } from "@/server/learning/tables.ts";
import { draft, group, inputs, pick, platform } from "../plan/fixtures.ts";

const side = (ads: number, wins: number, cost: number | null) => ({ ads, wins, cost, index: wins / ads });
const lesson = (o: Partial<LessonRow>): LessonRow => ({
  id: randomUUID(), workspace_id: "w", brand_id: "b", campaign_id: "c", text: "Video ads did 60% better than the rest.", next_time: "Make more video ads.", trait: "format", value: "video", platform: null, audience: null, effect: 0.6, confidence: "clear",
  evidence: { ads: [], with: side(4, 4, 5), without: side(4, 1, 20), agree: 1, currency: "GBP", final: true }, enabled: true, branch: "demo", graph_commit: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", retired_at: null, retired_reason: null, ...o,
});
const stills = { ...pick("meta"), formats: ["image" as const] }, names = new Map([["problem_first", "Problem first"]]);
const apply = (lessons: LessonRow[], o: { plan?: Parameters<typeof draft>[0]; sentence?: string; inputs?: Parameters<typeof inputs>[0] } = {}) =>
  applyLessons(draft({ platforms: [stills, pick("tiktok")], ...o.plan }), { lessons, inputs: inputs(o.inputs), sentence: o.sentence ?? "Sell more grinders", names });

describe("putting lessons into the next plan", () => {
  it("adds the kind of ad that did better, and says what changed and why", () => {
    const d = apply([lesson({})]);
    expect(d.platforms.map((p) => p.formats)).toEqual([["image", "video"], ["image", "video"]]);
    expect(d.learned).toEqual([{ change: "Video ads added on Meta", lesson: "Video ads did 60% better than the rest.", evidence: "A result cost £5 with it and £20 without." }]);
  });
  it("takes out the kind of ad that clearly did worse, but not on an early sign, and never the last one", () => {
    const worse = { effect: -0.4, text: "Video ads did 40% worse than the rest." }, d = apply([lesson(worse)], { plan: { platforms: [pick("meta"), { ...pick("tiktok"), formats: ["video"] }] } });
    expect(d.platforms.map((p) => p.formats)).toEqual([["image"], ["video"]]);
    expect(d.learned[0]!.change).toBe("No video ads on Meta");
    expect(apply([lesson({ ...worse, confidence: "early" })], { plan: { platforms: [pick("meta")] } })).toMatchObject({ platforms: [{ formats: ["image", "video"] }], learned: [] });
  });
  it("leaves alone what the person asked for by name", () => {
    expect(apply([lesson({})], { sentence: "Make picture ads for the grinder" })).toMatchObject({ platforms: [{ formats: ["image"] }, {}], learned: [] });
    const costly = lesson({ trait: null, value: null, platform: "tiktok", effect: -0.5, text: "Results cost 100% more on TikTok." });
    expect(apply([costly], { sentence: "Advertise on Meta and TikTok" }).platforms).toHaveLength(2);
    const d = apply([costly]);
    expect(d.platforms.map((p) => p.platform)).toEqual(["meta"]);
    expect(d.learned[0]!.change).toBe("TikTok left out");
    expect(apply([costly], { plan: { platforms: [pick("tiktok")] } }).platforms).toHaveLength(1);
  });
  it("adds a cheaper platform only when it is connected and the budget has room", () => {
    const good = lesson({ trait: null, value: null, platform: "reddit", effect: 0.5, text: "Results cost 33% less on Reddit." }), on = (connected: boolean) => ({ platforms: [platform("meta"), platform("reddit", { connected })] });
    expect(apply([good], { plan: { platforms: [stills] }, inputs: on(true) })).toMatchObject({ platforms: [{ platform: "meta" }, { platform: "reddit" }], learned: [{ change: "Reddit added" }] });
    expect(apply([good], { plan: { platforms: [stills] }, inputs: on(false) })).toMatchObject({ platforms: [{ platform: "meta" }], learned: [] });
    expect(apply([good], { plan: { platforms: [stills], totalBudget: 40 }, inputs: on(true) }).platforms).toHaveLength(1);
  });
  it("leaves out an audience that clearly did worse, as long as another remains", () => {
    const worse = lesson({ trait: null, value: null, audience: "audience 2", effect: -0.4, text: "Ads for Audience 2 did worse." });
    expect(apply([worse], { plan: { groups: [group(1), group(2)] } })).toMatchObject({ groups: [{ name: "Audience 1" }], learned: [{ change: "audience 2 left out" }] });
    expect(apply([worse], { plan: { groups: [group(2)] } })).toMatchObject({ groups: [{ name: "Audience 2" }], learned: [] });
  });
  it("says what the new ads will do, marks an early sign, and names a framework", () => {
    const d = apply([lesson({ trait: "hookType", value: "question", confidence: "early", text: "Questions did better." }), lesson({ trait: "framework", value: "problem_first", effect: -0.3, text: "This one did worse." })]);
    expect(d.learned).toMatchObject([{ change: 'Fewer ads built as "Problem first"' }, { change: "More ads that open with a question", evidence: "A result cost £5 with it and £20 without. This is an early sign, not proven yet." }]);
  });
  it("uses the newer of two lessons about the same thing, and nothing that is switched off", () => {
    const older = lesson({ trait: "hasPrice", value: "true", effect: 0.9, text: "With a price did better." }), newer = lesson({ trait: "hasPrice", value: "true", effect: -0.2, text: "With a price did worse.", updated_at: "2026-12-09T00:00:00Z" });
    expect(apply([older, newer]).learned).toMatchObject([{ change: "Fewer ads that show a price" }]);
    expect(apply([lesson({ enabled: false })])).toEqual(draft({ platforms: [stills, pick("tiktok")] }));
  });
  it("prefers the lesson from a campaign with the same goal, and names what a result was", () => {
    const of = (goal: string, result: string, o: Partial<LessonRow> = {}) => { const l = lesson({ trait: "hasPrice", value: "true", ...o }); return { ...l, evidence: { ...(l.evidence as object), goal, result } } as LessonRow; };
    const visits = of("traffic", "site visit", { updated_at: "2026-12-09T00:00:00Z", effect: 0.9 }), sales = of("sales", "sale");
    expect(apply([visits, sales], { plan: { goal: "sales" } }).learned).toMatchObject([{ evidence: "A sale cost £5 with it and £20 without." }]);
    expect(apply([visits, sales], { plan: { goal: "traffic" } }).learned).toMatchObject([{ evidence: "A site visit cost £5 with it and £20 without." }]);
    expect(apply([of("app_installs", "install")]).learned[0]!.evidence).toBe("An install cost £5 with it and £20 without.");
    expect(apply([of("awareness", "person reached")]).learned[0]!.evidence).toBe("Reaching 1,000 people cost £5 with it and £20 without.");
  });
  it("keeps what the planner learned only when it rests on a lesson or a number, and says nothing twice", () => {
    const learned = [
      { lesson: "Video ads did better than the rest", change: "More films", evidence: "4 of 4 beat the average" }, { lesson: "People like nice things", change: "Nicer ads", evidence: "It is known" },
      { lesson: "Opening with a question did better", change: "Half the ads ask a question", evidence: "Questions were 1.4 times the average" },
    ];
    expect(apply([lesson({})], { plan: { learned } }).learned.map((l) => l.change)).toEqual(["Video ads added on Meta", "Half the ads ask a question"]);
    expect(apply([], { plan: { learned: learned.slice(1, 2) } }).learned).toEqual([]);
  });
});
