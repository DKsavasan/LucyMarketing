import { BroxStudy, LineageResponse, RecallResponse, type BroxStudyInput, type LineagePayload, type OutcomePayload } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createFirecrawlDouble } from "../src/doubles/firecrawl.ts";
import { createJudgeDouble } from "../src/doubles/judge.ts";
import { createMemoryDouble } from "../src/doubles/memory.ts";
import { createPanoDouble } from "../src/doubles/pano.ts";
import { downloadPublicFile } from "../src/firecrawl.ts";
import { ctx, webConfig, webDeps } from "./support/deps.ts";

describe("Firecrawl double", () => {
  const deps = webDeps();
  const client = createFirecrawlDouble(webConfig(), deps);
  it("serves a six page shop for any address", async () => {
    const pages = await client.map({ url: "https://www.northpeak.com", ctx });
    expect(pages).toHaveLength(6);
    const { jobId } = await client.startBatch({ urls: pages.map((p) => p.url), formats: ["markdown", "branding", "product", "images", "links", "screenshot"], ctx });
    const batch = await client.batchResult(jobId, ctx);
    expect(deps.usage.at(-1)).toMatchObject({ task: "batch_status", workspaceId: "ws1" });
    expect(batch).toMatchObject({ status: "done", completed: 6 });
    expect(new Set(batch.pages.map((p) => p.markdown)).size).toBe(6);
    const [home] = batch.pages;
    expect(home!.title).toContain("Northpeak");
    expect(home!.branding).toMatchObject({ brandName: "Northpeak", colors: { primary: "#1F4D3F" } });
    expect(batch.pages.flatMap((p) => p.products)).toHaveLength(1);
    expect((await downloadPublicFile(home!.screenshotUrl!)).mediaType).toBe("image/png");
    await expect(client.scrape({ url: "http://localhost/", formats: ["markdown"], ctx })).rejects.toMatchObject({ kind: "invalid_input" });
  });
  it("finds three competitors that can be read, and buyers talking", async () => {
    const hits = await client.search({ query: "steel bottle brands", ctx });
    const rivals = hits.slice(0, 3);
    const sites = await Promise.all(rivals.map((h) => client.scrape({ url: h.url, formats: ["markdown", "branding"], ctx })));
    expect(new Set(sites.map((s) => (s.branding as { brandName: string }).brandName)).size).toBe(3);
    expect(hits.length).toBeGreaterThan(3);
    const voices = await client.search({ query: "insulated bottle", includeDomains: ["reddit.com"], read: true, ctx });
    expect(voices[0]!.markdown).toMatch(/lid|seal/);
  });
});

describe("PANO double", () => {
  it("returns twelve varied references that follow the question", async () => {
    const client = createPanoDouble(webConfig(), webDeps());
    const all = await client.search({ query: "ad", ctx });
    expect(all).toHaveLength(12);
    expect(new Set(all.map((r) => r.styles.join())).size).toBeGreaterThan(8);
    const dark = await client.search({ query: "product at night", moods: ["dramatic"], colors: ["dark"], limit: 3, ctx });
    expect(dark[0]!.colors).toContain("dark");
    const facets = await client.facets(ctx);
    for (const r of all) for (const s of r.styles) expect(facets.styles).toContain(s);
    expect((await client.similar(all[0]!.id, ctx)).map((r) => r.id)).not.toContain(all[0]!.id);
    expect((await client.palette(["#112233", "#ffffff"], ctx)).pairings).toHaveLength(2);
    expect(await client.describe(all[2]!.id, ctx)).toEqual(all[2]);
    expect((await client.tools()).map((t) => t.name)).toContain("search_inspiration");
  });
});

describe("judge double", () => {
  const input = (n: number): BroxStudyInput => ({
    round: 1, campaign: { brand: "B", product: "P", goalAction: "buy" }, panelSize: 40, audience: { key: "g", name: "G", description: "", ageMin: 18, ageMax: 40, countries: ["US"], interests: [], situation: "", sector: "retail" },
    items: Array.from({ length: n }, (_, i) => ({ itemId: `i${i}`, platform: "meta" as const, headline: `Headline ${i}`, body: "Body", visualDescription: "", imageUrls: [], intendedMessage: "" })),
  });
  it("gives the same scores every time, with winners and losers", async () => {
    const study = async () => { const c = createJudgeDouble(webConfig(), webDeps()); return c.getStudy((await c.runStudy(input(8), "k")).studyId); };
    const [a, b] = [await study(), await study()];
    expect(a).toEqual(b);
    expect(BroxStudy.parse(a)).toEqual(a);
    expect(a.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(a.items[0]!.score - Math.min(...a.items.map((i) => i.score))).toBeGreaterThan(0.8);
    expect(a.items[0]!.bestVotes).toBeGreaterThan(a.items[7]!.bestVotes);
    expect(a.source).toBe("simulated");
    const c = createJudgeDouble(webConfig(), webDeps());
    expect((await c.askTwin({ studyId: a.studyId, twinRef: "tw_1", question: "Why?" })).answer.length).toBeGreaterThan(10);
    await expect(c.getStudy("nope")).rejects.toMatchObject({ kind: "not_found" });
  });
  it("gives reasons only for ads people liked, and records calls where they belong", async () => {
    const deps = webDeps();
    const c = createJudgeDouble(webConfig(), deps);
    const here = { workspaceId: "ws1", campaignId: "c1" };
    await c.matchPanel(input(8).audience, 40, here);
    const { studyId } = await c.runStudy(input(8), "reasons", here);
    const { items } = await c.getStudy(studyId, here);
    await c.askTwin({ studyId, twinRef: "tw_1", question: "Why?", ctx: here });
    expect(deps.usage.map((u) => [u.task, u.workspaceId, u.campaignId])).toEqual(["match", "run", "get", "ask"].map((task) => [task, "ws1", "c1"]));
    expect(items[0]!.topReasons.length).toBeGreaterThan(0);
    expect(items.at(-1)!.topReasons).toEqual([]);
  });
});

describe("memory double", () => {
  const lineage = (adId: string, hookType: LineagePayload["traits"]["hookType"]): LineagePayload => ({
    adId, campaignId: "c1", groupId: "g1", brandId: "b1", version: 1, campaign: { name: "Launch", goal: "sales" }, group: { name: "Commuters", description: "" },
    concept: { id: `concept-${adId}`, angle: "durability", hook: `Hook ${adId}`, offer: "$34", visualIdea: "stairs", explores: false },
    traits: { hookType, format: "image", style: "product_photo", angle: "durability", framework: "pas", hasPerson: false, hasPrice: true, hasProof: false, realProductPhoto: true, concreteOffer: true, wordCount: 12 },
    framework: { key: "pas", name: "Problem first", version: 1 }, facts: [{ id: "f1", text: "10-year guarantee" }], phrases: [{ text: "buy a lid, not a bottle", kind: "phrase" }], references: [], prompts: [{ templateKey: "copy", version: 2 }], assets: [],
  });
  const outcome = (adId: string, index: number): OutcomePayload => ({ outcomeId: `o-${adId}`, adId, platform: "meta", day: 7, index, costPerResult: 9, ctr: 0.01, hookRate: null, frequency: 1.2, spend: 80, results: 9, isFinal: false, enoughSpend: true });

  it("keeps lineage and results, recalls what won, and empties only the demo branch", async () => {
    const m = createMemoryDouble(webConfig(), webDeps());
    const workspaceId = `ws-${Math.random()}`;
    const send = (kind: string, payload: unknown, idempotencyKey: string) => m.send({ workspaceId, source: "simulated", kind, payload, idempotencyKey, occurredAt: "2026-12-12T10:00:00.000Z" });
    expect(await send("lineage", lineage("a1", "question"), "k1")).toEqual({ applied: true, commit: "c000001" });
    expect(await send("lineage", lineage("a1", "question"), "k1")).toEqual({ applied: false, commit: "c000001" });
    await send("lineage", lineage("a2", "offer"), "k2");
    await send("outcome", outcome("a1", 1.4), "k3"); await send("outcome", outcome("a2", 0.6), "k4");
    await send("brox_run", { studyId: "s", round: 2, adapter: "simulated", groupId: "g1", campaignId: "c1", items: [{ targetId: "a1", targetType: "ad", rank: 1, score: 4, objections: ["Too heavy"] }, { targetId: "a2", targetType: "ad", rank: 2, score: 3 }] }, "k5");
    await send("insight", { insightId: "i1", brandId: "b1", text: "Questions win.", adIds: ["a1"] }, "k6");

    // A second client sees the same memory.
    const other = createMemoryDouble(webConfig(), webDeps());
    const r = await other.recall({ workspaceId, brandId: "b1", platforms: [] });
    expect(RecallResponse.parse(r)).toEqual(r);
    expect(r).toMatchObject({ branch: "demo", adsSeen: 2, objections: ["Too heavy"], insights: [{ id: "i1", evidence: ["a1"] }], topAds: [{ adId: "a1" }, { adId: "a2" }] });
    expect(r.winning).toContainEqual({ trait: "hookType", value: "question", ads: 1, wins: 1, index: 1.4, platforms: ["meta"] });
    expect(r.losing[0]).toMatchObject({ trait: "hookType", value: "offer" });
    expect(r.untried).toContainEqual({ trait: "hookType", value: "story" });
    expect((await m.recall({ workspaceId, brandId: "other", platforms: [] })).adsSeen).toBe(0);

    const g = await m.lineage(workspaceId, "a1");
    expect(LineageResponse.parse(g)).toEqual(g);
    expect(g!.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(["Ad", "Concept", "Campaign", "AudienceGroup", "Fact", "Outcome"]));
    for (const e of g!.edges) for (const id of [e.from, e.to]) expect(g!.nodes.some((n) => n.id === id)).toBe(true);
    expect(await m.lineage(workspaceId, "nope")).toBeNull();
    expect(await m.gradeJudge({ workspaceId, sector: "retail", campaignId: "c1" })).toMatchObject([{ scope: { round: 2 }, comparisons: 1, matchRate: 1 }]);

    await m.setMode(workspaceId, "main");
    await expect(m.resetDemo(workspaceId)).rejects.toMatchObject({ kind: "invalid_input" });
    await m.setMode(workspaceId, "demo");
    await m.resetDemo(workspaceId);
    expect((await m.recall({ workspaceId, brandId: "b1", platforms: [] })).adsSeen).toBe(0);
  });

  it("embeds similar texts close together", async () => {
    const m = createMemoryDouble(webConfig(), webDeps());
    const [a, b, c, e] = await m.embed(["Buy a lid, not a bottle", "Buy a lid and not a new bottle", "Learn Spanish in ten minutes a day", ""]) as [number[], number[], number[], number[]];
    const cos = (x: number[], y: number[]) => x.reduce((s, n, i) => s + n * y[i]!, 0);
    expect([a.length, e.length]).toEqual([384, 384]);
    expect(cos(a, a)).toBeCloseTo(1);
    expect(cos(a, b)).toBeGreaterThan(cos(a, c) + 0.3);
  });
});
