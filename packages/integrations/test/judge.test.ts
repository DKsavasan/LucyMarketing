import { BroxStudy, type BroxStudyInput } from "@marketone/core";
import { afterEach, describe, expect, it } from "vitest";
import { createJudge, parseBroxImport } from "../src/judge.ts";
import { rankItems, scoreItem } from "../src/judge-results.ts";
import { webConfig, webDeps } from "./support/deps.ts";
import { startMcp, type FakeTool } from "./support/mcp-server.ts";

const input: BroxStudyInput = {
  round: 2, campaign: { brand: "Acme", product: "a steel bottle", goalAction: "buy" }, context: "a stressful week", panelSize: 40,
  audience: { key: "commuters", name: "Commuters", description: "People who carry lunch to work", ageMin: 25, ageMax: 44, countries: ["US"], interests: ["cycling"], situation: "Busy mornings", sector: "retail" },
  items: [{ itemId: "ad_1", platform: "meta", headline: "Built to be dropped", body: "Cold for 24 hours", offer: "$34", button: "Shop now", visualDescription: "Bottle on steps", imageUrls: ["https://cdn.example.com/1.png"], script: null, intendedMessage: "It survives falls" }],
};
/** The example answer from the product plan. */
const planExample = {
  study_id: "st_demo_0142", status: "complete", source: "simulated", round: 2, panel: { requested: 40, matched: 38, match_quality: 0.81 }, sector: "skincare", confidence: { overall: 0.74, sector_prior: 0.85, caveats: [] },
  items: [
    { item_id: "ad_low", rank: 1, score: 5, questions: { stop: 2.1, relevance: 2.4, trust: 3, intent: 1.8 }, understood_correctly: 0.9, top_reasons: [], objections: [], feelings: [] },
    { item_id: "ad_7f2", rank: 2, score: 4.1, questions: { stop: 4.3, relevance: 4.0, trust: 3.8, intent: 3.9 }, understood_correctly: 0.92, top_reasons: ["The before and after on real skin felt honest"], objections: ["Not sure it suits sensitive skin, or mine"], feelings: ["calm", "curious", "reassured"] },
  ],
  twin_answers: [{ twin_ref: "tw_4481", item_id: "ad_7f2", question: "stop", score: 5, answer: "The close-up looked like my bathroom mirror, so I stopped.", name: "Should never be kept" }],
};
const str = { type: "string" };
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });

const demoServer = (): FakeTool[] => [
  { name: "list_panels", description: "Panels", inputSchema: obj({}), run: () => ({ panels: [] }) },
  { name: "match_twins", description: "Match twins to an audience", inputSchema: obj({ audience: obj({ key: str, description: str, age_min: { type: "integer" }, age_max: { type: "integer" }, countries: { type: "array", items: str } }, ["key"]), size: { type: "integer" } }, ["audience"]), run: () => ({ twins: [{ twin_ref: "tw_1", match_score: 0.9 }, { twin_ref: "tw_2", match_score: 0.7 }], matched: 2, match_quality: 0.8 }) },
  { name: "run_study", description: "Start a study", inputSchema: obj({ twin_refs: { type: "array", items: str }, campaign_description: str, context: str, round: { type: "integer" }, questions: { type: "array", items: obj({ key: str, text: str }) }, items: { type: "array", items: obj({ item_id: str, headline: str, image_urls: { type: "array", items: str } }) } }, ["twin_refs", "items"]), run: () => ({ study_id: "st_1", status: "queued" }) },
  { name: "get_study", description: "Progress and results of a study", inputSchema: obj({ study_id: str }, ["study_id"]), run: () => planExample },
  { name: "ask_twin", description: "Ask one twin a follow-up", inputSchema: obj({ study_id: str, twin_ref: str, question: str }, ["study_id", "twin_ref", "question"]), run: (a) => ({ twin_ref: a.twin_ref, answer: `About ${String(a.question)}: too long.` }) },
];
const otherVendor = (): FakeTool[] => [
  { name: "findTwins", description: "Find twin references for an audience", inputSchema: obj({ description: str, ageMin: { type: "integer" }, count: { type: "integer" } }, ["description"]), run: () => ({ twinRefs: ["a", "b", "c"] }) },
  { name: "startStudy", description: "Start a study of ads with twins", inputSchema: obj({ twins: { type: "array", items: str }, ads: { type: "array", items: obj({ id: str, headline: str }) }, campaign: obj({ brand: str, product: str }) }, ["twins", "ads"]), run: () => ({ study: "s9" }) },
  { name: "studyResults", description: "Get progress and results", inputSchema: obj({ study: str }, ["study"]), run: () => ({ state: "running", progress: 40 }) },
  { name: "interviewTwin", description: "Ask a twin a question", inputSchema: obj({ twinId: str, study: str, prompt: str }, ["twinId", "prompt"]), run: () => "Plain words back." },
];

let stop: (() => Promise<void>) | null = null;
afterEach(async () => { await stop?.(); stop = null; });
async function judge(tools: () => FakeTool[], over = {}) {
  const server = await startMcp("brox-token", tools);
  stop = server.stop;
  const deps = webDeps();
  return { server, deps, client: createJudge(webConfig({ broxUrl: server.url, ...over }), deps) };
}

describe("talking to the Brox server", () => {
  it("runs a study end to end and maps the answer", async () => {
    const { client, server } = await judge(demoServer);
    expect(client.adapter).toBe("simulated");
    expect(await client.matchPanel(input.audience, 40)).toEqual({ matched: 2, quality: 0.8 });
    expect(server.calls[0]!.args).toEqual({ audience: { key: "commuters", description: "People who carry lunch to work", age_min: 25, age_max: 44, countries: ["US"] }, size: 40 });

    expect(await client.runStudy(input, "run-1")).toEqual({ studyId: "st_1" });
    const run = server.calls.at(-1)!.args as { questions: { key: string; text: string }[] };
    expect(run).toMatchObject({ twin_refs: ["tw_1", "tw_2"], campaign_description: "Acme sells a steel bottle. The goal is for people to buy.", context: "a stressful week", round: 2, items: [{ item_id: "ad_1", headline: "Built to be dropped", image_urls: ["https://cdn.example.com/1.png"] }] });
    expect(run.questions).toHaveLength(10);
    expect(run.questions[6]).toEqual({ key: "intent", text: "How likely are you to buy in the next week? Answer 1 to 5." });

    const study = await client.getStudy("st_1");
    expect(BroxStudy.parse(study)).toEqual(study);
    expect(study).toMatchObject({ studyId: "st_demo_0142", status: "complete", progress: 1, source: "simulated", panel: { requested: 40, matched: 38, matchQuality: 0.81 }, confidence: { overall: 0.74, sectorPrior: 0.85, caveats: [] } });
    expect(study.items.map((i) => [i.itemId, i.rank, i.score])).toEqual([["ad_7f2", 1, 3.99], ["ad_low", 2, 2.25]]);
    expect(study.items[0]!.objections).toEqual(["Not sure it suits sensitive skin, or mine"]);
    expect(study.twinAnswers).toEqual([{ twinRef: "tw_4481", itemId: "ad_7f2", question: "stop", score: 5, answer: "The close-up looked like my bathroom mirror, so I stopped." }]);

    expect(await client.askTwin({ studyId: "st_1", twinRef: "tw_1", question: "the headline" })).toEqual({ answer: "About the headline: too long." });
  });

  it("gives a retried job the same study instead of starting a second", async () => {
    const { client, server } = await judge(demoServer);
    await client.runStudy(input, "same"); await client.runStudy(input, "same");
    expect(server.calls.filter((c) => c.name === "run_study")).toHaveLength(1);
  });

  it("works with a server that names everything differently", async () => {
    const { client, server } = await judge(otherVendor, { judgeAdapter: "brox_live" });
    expect(await client.matchPanel(input.audience, 10)).toEqual({ matched: 3, quality: 0 });
    expect(server.calls[0]!.args).toEqual({ description: "People who carry lunch to work", ageMin: 25, count: 10 });
    expect(await client.runStudy(input, "x")).toEqual({ studyId: "s9" });
    expect(server.calls.at(-1)!.args).toEqual({ twins: ["a", "b", "c"], ads: [{ id: "ad_1", headline: "Built to be dropped" }], campaign: { brand: "Acme", product: "a steel bottle" } });
    expect(await client.getStudy("s9")).toMatchObject({ studyId: "s9", status: "running", source: "brox_live", progress: 0.4, items: [] });
    expect(await client.askTwin({ studyId: "s9", twinRef: "a", question: "Why?" })).toEqual({ answer: "Plain words back." });
  });

  it("keeps the simulated label even when the live adapter points at the demo server", async () => {
    const { client } = await judge(demoServer, { judgeAdapter: "brox_live" });
    expect((await client.getStudy("st_1")).source).toBe("simulated");
  });

  it("reads a study that failed as a failed study, and a failed call as a failed call", async () => {
    let reply: unknown;
    const { client, deps } = await judge(() => demoServer().map((t) => (t.name === "get_study" ? { ...t, run: () => reply } : t)));
    for (const failed of [
      { study_id: "st_1", status: "failed", progress: 0.4, items: [], twin_answers: [], error: "Too few people answered" },
      { study_id: "st_1", state: "error", error: { code: "panel", message: "Too few people answered" } },
      { study: { study_id: "st_1", status: "failed" }, error: "Too few people answered" },
      { status: "failed", error: "Too few people answered" },
    ]) {
      reply = failed;
      expect(await client.getStudy("st_1"), JSON.stringify(failed)).toMatchObject({ studyId: "st_1", status: "failed", items: [], error: "Too few people answered" });
    }
    expect(deps.usage.every((u) => u.ok)).toBe(true);
    reply = { error: "not_found", message: "No such study" };
    await expect(client.getStudy("st_1")).rejects.toMatchObject({ kind: "not_found" });
    reply = { status: "error", error: "unauthorized" };
    await expect(client.getStudy("st_1")).rejects.toMatchObject({ kind: "auth" });
    // Without a status nobody could tell that it stopped, so the app would wait for it for ever.
    reply = { study_id: "st_1", error: "unauthorized" };
    await expect(client.getStudy("st_1")).rejects.toMatchObject({ kind: "auth" });
    reply = { isError: true, content: [{ type: "text", text: JSON.stringify({ study_id: "st_1", status: "failed", error: "not found" }) }] };
    await expect(client.getStudy("st_1")).rejects.toMatchObject({ kind: "not_found" });
  });

  it("records every call for the workspace and campaign it was made for", async () => {
    const { client, deps } = await judge(demoServer);
    const ctx = { workspaceId: "ws1", campaignId: "c1" };
    await client.matchPanel(input.audience, 40, ctx);
    const { studyId } = await client.runStudy(input, "run-ctx", ctx);
    await client.getStudy(studyId, ctx);
    await client.askTwin({ studyId, twinRef: "tw_1", question: "why", ctx });
    expect(new Set(deps.usage.map((u) => u.task))).toEqual(new Set(["tools", "match", "run", "get", "ask"]));
    expect(deps.usage.every((u) => u.workspaceId === "ws1" && u.campaignId === "c1")).toBe(true);
    await client.getStudy(studyId);
    expect(deps.usage.at(-1)).toMatchObject({ task: "get", workspaceId: null });
  });

  it("tells our own server who to charge, and no other server", async () => {
    const chargeTo = obj({ workspaceId: str, campaignId: str });
    const takes = ["match_twins", "run_study", "ask_twin"];
    const ours = await judge(() => demoServer().map((t) => (takes.includes(t.name) ? { ...t, inputSchema: { ...t.inputSchema, properties: { ...(t.inputSchema.properties as object), chargeTo } } } : t)));
    const ctx = { workspaceId: "ws1", campaignId: "c1", adId: "a1" };
    await ours.client.runStudy(input, "charge", ctx);
    await ours.client.askTwin({ studyId: "st_1", twinRef: "tw_1", question: "why", ctx });
    expect(ours.server.calls.map((c) => [c.name, c.args.chargeTo])).toEqual(takes.map((name) => [name, { workspaceId: "ws1", campaignId: "c1" }]));
    await ours.client.askTwin({ studyId: "st_1", twinRef: "tw_1", question: "why" });
    expect(ours.server.calls.at(-1)!.args).not.toHaveProperty("chargeTo");
    await ours.server.stop();

    const theirs = await judge(() => otherVendor().map((t) => ({ ...t, inputSchema: { ...t.inputSchema, properties: { ...(t.inputSchema.properties as object), workspace_id: str, campaign_id: str } } })), { judgeAdapter: "brox_live" });
    await theirs.client.runStudy(input, "charge", ctx);
    expect(JSON.stringify(theirs.server.calls)).not.toMatch(/ws1|"c1"/);
  });

  it("says what is missing", async () => {
    await expect(createJudge(webConfig({ judgeAdapter: "brox_live" }), webDeps()).getStudy("x")).rejects.toMatchObject({ kind: "not_configured", plain: "Brox is not connected yet. Add its address and token in settings." });
    await expect(createJudge(webConfig({ judgeAdapter: "brox_demo_import" }), webDeps()).runStudy(input, "k")).rejects.toMatchObject({ kind: "not_configured" });
  });
});

describe("scoring", () => {
  it("weights intent highest and copes with a missing question", () => {
    expect(scoreItem({ stop: 5, relevance: 3, trust: 3, intent: 3 })).toBeLessThan(scoreItem({ stop: 3, relevance: 3, trust: 3, intent: 5 }));
    expect(scoreItem({ stop: 4, relevance: 4, intent: 4 })).toBe(4);
    expect(scoreItem({})).toBe(0);
  });
  it("puts misread ads last and settles close scores with the votes", () => {
    const item = (itemId: string, score: number, understoodCorrectly: number, bestVotes = 0, worstVotes = 0) => ({ itemId, score, understoodCorrectly, bestVotes, worstVotes });
    expect(rankItems([item("misread", 4.8, 0.3), item("close", 4.01, 0.9, 2, 5), item("voted", 3.99, 0.9, 9, 1), item("low", 2, 0.9)]).map((i) => i.itemId)).toEqual(["voted", "close", "low", "misread"]);
  });
});

describe("importing a results file", () => {
  it("reads a JSON export", () => {
    const study = parseBroxImport(`﻿${JSON.stringify(planExample)}`);
    expect(study).toMatchObject({ source: "brox_demo_import", status: "complete", sector: "skincare" });
    expect(study.items[0]!.itemId).toBe("ad_7f2");
    expect(study.confidence.caveats).toEqual([]);
  });
  it("reads a CSV with one row per answer", () => {
    const study = parseBroxImport([
      "twin_ref,item_id,question,score,answer", 'tw_1,ad_a,stop,5,"It said ""lunch"", so I looked"', "tw_2,ad_a,stop,4,Nice photo", "tw_1,ad_a,intent,4,", "tw_1,ad_a,understanding,1,A bottle", "tw_1,ad_a,barrier,,Too heavy", "tw_2,ad_a,barrier,,too heavy",
      "tw_1,ad_a,feeling,,calm; curious", "tw_1,ad_a,head_to_head,,Best of the two", "tw_1,ad_b,stop,2,Boring", "tw_1,ad_b,intent,1,", "tw_1,ad_b,understanding,0,No idea", "tw_1,ad_b,head_to_head,,Worst",
    ].join("\r\n"));
    expect(BroxStudy.parse(study)).toEqual(study);
    expect(study.panel).toEqual({ requested: 2, matched: 2, matchQuality: 0 });
    expect(study.items[0]).toMatchObject({ itemId: "ad_a", rank: 1, questions: { stop: 4.5, intent: 4 }, understoodCorrectly: 1, topReasons: ['It said "lunch", so I looked', "Nice photo"], objections: ["Too heavy"], feelings: ["calm", "curious"], bestVotes: 1, worstVotes: 0 });
    expect(study.items[1]).toMatchObject({ itemId: "ad_b", understoodCorrectly: 0, worstVotes: 1 });
  });
  it("never shows a remark from someone who scrolled past as a reason an ad worked", () => {
    const say = (twin: string, item: string, score: number | "", answer: string) => `${twin},${item},stop,${score},${answer}`;
    const study = parseBroxImport(["twin_ref,item_id,question,score,answer", say("t1", "loser", 1, "I had scrolled on before I read it"), say("t2", "loser", 3, "I noticed it"), say("t3", "loser", "", "Looks like an ad"), say("t1", "winner", 2, "Too much text"), say("t2", "winner", 4, "The price was right there"), say("t3", "winner", 5, "That is my kitchen")].join("\n"));
    expect(study.items.map((i) => [i.itemId, i.topReasons])).toEqual([["winner", ["That is my kitchen", "The price was right there"]], ["loser", []]]);
    // A server that found no reasons and says so gets the same treatment.
    const told = parseBroxImport(JSON.stringify({ items: [{ itemId: "loser", questions: { stop: 1.5 }, topReasons: [] }], twinAnswers: [{ twinRef: "t1", itemId: "loser", question: "stop", score: 2, answer: "I had scrolled on before I read it" }] }));
    expect(told.items[0]!.topReasons).toEqual([]);
  });
  it("reads a wide CSV with numbered questions, and a summary with one row per ad", () => {
    const wide = parseBroxImport("twin;ad;Q1 stop;Q1 reason;Q3;Q5;Q7;sector\nt1;a;4 - clear price;Saw the price;4;3;5;retail\nt2;a;3;;3;3;4;retail\nt1;b;1;No idea;2;2;1;retail");
    expect(wide.items.map((i) => [i.itemId, i.questions.stop, i.questions.intent])).toEqual([["a", 3.5, 4.5], ["b", 1, 1]]);
    expect(wide.items[0]!.topReasons).toContain("Saw the price");
    expect(wide.sector).toBe("retail");
    expect(wide.confidence.caveats).toEqual(["The file does not say how many people understood each ad, so that check was skipped."]);
    const summary = parseBroxImport("ad_id,stop,relevance,trust,intent,understood_correctly\nx,3,3,3,3,92%\ny,4,4,4,4,20%");
    expect(summary.items.map((i) => [i.itemId, i.score, i.understoodCorrectly])).toEqual([["x", 3, 0.92], ["y", 4, 0.2]]);
  });
  it("reads head to head votes given as numbers", () => {
    const study = parseBroxImport("twin_ref,item_id,question,score\nt1,a,intent,3\nt1,b,intent,3\nt1,a,head_to_head,1\nt1,b,head_to_head,5");
    expect(study.items.map((i) => [i.itemId, i.bestVotes, i.worstVotes])).toEqual([["b", 1, 0], ["a", 0, 1]]);
  });
  it("explains a file it cannot read", () => {
    for (const bad of ["", "{not json", "hello there", "a,b\n1,2", "[]", "{}"]) expect(() => parseBroxImport(bad), bad).toThrow(expect.objectContaining({ kind: "invalid_input", vendor: "brox" }));
  });
});
