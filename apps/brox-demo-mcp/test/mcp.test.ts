import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { BroxStudy } from "@marketone/core";
import { createJudge, IntegrationError } from "@marketone/integrations";
import { createImageLoader } from "../src/images.ts";
import { createMemoryStore } from "./memory-store.ts";
import { audience, closeAll, deps, fakeLlm, items, startServer, study, TOKEN } from "./helpers.ts";

afterEach(closeAll);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const busy = () => new IntegrationError({ vendor: "llm", kind: "unavailable", message: "down", plain: "This service is not responding right now." });
const twinOf = (vars: Record<string, string>) => vars.twin!;

describe("the server", () => {
  it("lists five tools with input and output schemas", async () => {
    const s = await startServer({ llm: fakeLlm().llm });
    const { tools } = await (await s.client()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["ask_twin", "get_study", "list_panels", "match_twins", "run_study"]);
    expect(tools.every((t) => t.outputSchema && t.inputSchema.type === "object" && t.description)).toBe(true);
  });

  it("refuses a missing or wrong token and answers health checks without one", async () => {
    const s = await startServer({ llm: fakeLlm().llm });
    for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: "Bearer " }, { authorization: TOKEN }] as Record<string, string>[]) {
      const r = await fetch(s.url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
    }
    await expect(s.client("wrong")).rejects.toThrow();
    const health = await fetch(s.url.replace("/mcp", "/health"));
    expect([health.status, await health.json()]).toEqual([200, expect.objectContaining({ ok: true, source: "simulated", running: 0 })]);
  });

  it("explains bad input and unknown ids without leaking anything", async () => {
    const s = await startServer({ llm: fakeLlm().llm });
    await expect(s.call("run_study", study({ items: [] }))).rejects.toThrow(/Invalid arguments/);
    await expect(s.call("run_study", study({ items: [items(1)[0], items(1)[0]] }))).rejects.toThrow(/own itemId/);
    await expect(s.call("run_study", study({ twinRefs: ["tw_nobody"] }))).rejects.toThrow(/Twin not found: tw_nobody/);
    await expect(s.call("get_study", { studyId: "st_none" })).rejects.toThrow(/Study not found/);
  });
});

describe("a study, start to finish", () => {
  it("matches people, runs, reports progress, and gives ranked results", async () => {
    const model = fakeLlm(async (c) => { if (c.promptKey === "twin_answer") await wait(15); });
    const s = await startServer({ llm: model.llm, options: { concurrency: 4 } });
    const match = await s.call<{ source: string; matched: number; matchQuality: number; twins: { twinRef: string; matchScore: number }[] }>("match_twins", { audience: audience(), size: 12 });
    expect([match.source, match.matched, match.twins.length]).toEqual(["simulated", 12, 12]);
    expect(match.matchQuality).toBeGreaterThan(0.5);
    expect(match.matchQuality).toBeLessThan(1);

    const started = await s.call<{ studyId: string; status: string }>("run_study", study({ twinRefs: match.twins.map((t) => t.twinRef), idempotencyKey: "k1" }));
    const seen: number[] = [];
    let partial = 0;
    for (;;) {
      const now = await s.call<Record<string, any>>("get_study", { studyId: started.studyId });
      seen.push(now.progress);
      if (now.status === "complete") break;
      expect(["queued", "running"]).toContain(now.status);
      if (now.items.length) partial++;
    }
    expect(partial).toBeGreaterThan(0);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));

    const done = await s.finished(started.studyId);
    const result = BroxStudy.parse(done);
    expect(result).toMatchObject({ status: "complete", source: "simulated", round: 1, progress: 1, sector: "fitness", panel: { requested: 12, matched: 12 }, error: null });
    expect(result.items.map((i) => i.rank)).toEqual([1, 2, 3, 4]);
    expect(new Set(result.items.map((i) => i.score)).size).toBeGreaterThan(1);
    expect(result.items.reduce((a, i) => a + i.bestVotes, 0)).toBe(12);
    expect(new Set(result.twinAnswers.map((a) => a.twinRef)).size).toBe(12);
    expect(new Set(result.twinAnswers.map((a) => a.question)).size).toBe(10);
    expect(result.confidence.caveats[0]).toMatch(/invented people/);
    // Every grouped reason is something a person really said about that ad.
    for (const i of result.items) for (const reason of [...i.topReasons, ...i.objections]) expect(result.twinAnswers.some((a) => a.itemId === i.itemId && a.answer === reason)).toBe(true);

    const asks = model.calls.filter((c) => c.promptKey === "twin_answer");
    expect(asks.length).toBe(12);
    expect(new Set(asks.map((c) => twinOf(c.vars))).size).toBe(12);
    expect(new Set(asks.map((c) => c.vars.items)).size).toBeGreaterThan(6);
    expect(asks.every((c) => !c.vars.items!.includes("You get thing"))).toBe(true);
    expect(model.peak()).toBeLessThanOrEqual(4);
    expect(model.peak()).toBeGreaterThan(1);
  });

  it("keeps the same people from study to study and lists them", async () => {
    const model = fakeLlm();
    const s = await startServer({ llm: model.llm });
    await s.finished((await s.call<{ studyId: string }>("run_study", study({ idempotencyKey: "a" }))).studyId);
    const written = model.calls.filter((c) => c.promptKey === "twin_profile").length;
    const second = await s.finished((await s.call<{ studyId: string }>("run_study", study({ idempotencyKey: "b", round: 2 }))).studyId);
    expect(model.calls.filter((c) => c.promptKey === "twin_profile").length).toBe(written);
    const first = await s.call<Record<string, any>>("match_twins", { audience: audience(), size: 12 });
    expect(new Set(second.twinAnswers.map((a: any) => a.twinRef))).toEqual(new Set(first.twins.map((t: any) => t.twinRef)));
    const { panels } = await s.call<{ panels: any[] }>("list_panels");
    expect(panels).toEqual([expect.objectContaining({ key: "group-1", name: "Tired parents", twins: 30, ready: 12 })]);
    expect(panels[0].countries.map((c: any) => c.count)).toEqual([15, 15]);
  });

  it("gives the same study back for the same key, also when asked twice at once", async () => {
    const model = fakeLlm();
    const s = await startServer({ llm: model.llm });
    const [a, b] = await Promise.all([s.call<any>("run_study", study({ idempotencyKey: "same" })), s.call<any>("run_study", study({ idempotencyKey: "same" }))]);
    expect(a.studyId).toBe(b.studyId);
    await s.finished(a.studyId);
    const again = await s.call<any>("run_study", study({ idempotencyKey: "same", items: items(2) }));
    expect([again.studyId, again.status]).toEqual([a.studyId, "complete"]);
    expect(model.calls.filter((c) => c.promptKey === "twin_answer").length).toBe(12);
    expect((await s.call<any>("run_study", study({ idempotencyKey: "other" }))).studyId).not.toBe(a.studyId);
  });

  it("shows finished pictures in round 2, in each person's own order, and passes the moment on", async () => {
    const model = fakeLlm();
    const red = `data:image/png;base64,${(await sharp({ create: { width: 900, height: 900, channels: 3, background: "#cc0000" } }).png().toBuffer()).toString("base64")}`;
    const s = await startServer({ llm: model.llm, images: createImageLoader({ storageUrl: "http://127.0.0.1:54321" }) });
    const ads = items(3).map((i) => ({ ...i, imageUrls: i.itemId === "ad_3" ? ["https://elsewhere.example/x.png"] : [red] }));
    const done = await s.finished((await s.call<any>("run_study", study({ round: 2, items: ads, context: "It is payday" }))).studyId);
    expect([done.status, done.round]).toEqual(["complete", 2]);
    expect(done.confidence.caveats.join(" ")).toContain("The pictures for 1 of 3 ads could not be loaded");
    const asks = model.calls.filter((c) => c.promptKey === "twin_answer");
    expect(asks.every((c) => c.images === 2 && /Ad [ABC] has no picture here/.test(c.vars.images!) && c.vars.context!.includes("It is payday"))).toBe(true);
    for (const { vars } of asks) expect(vars.images).toContain(`Ad ${/\[([A-C])\][^[]*Headline number 3/.exec(vars.items!)![1]} has no picture`);
  });

  it("lets a person answer a follow-up as themselves", async () => {
    const model = fakeLlm();
    const s = await startServer({ llm: model.llm });
    const done = await s.finished((await s.call<any>("run_study", study())).studyId);
    const twinRef = done.twinAnswers[0].twinRef;
    const reply = await s.call<any>("ask_twin", { studyId: done.studyId, twinRef, question: "What put you off the headline?" });
    expect(reply).toMatchObject({ source: "simulated", twinRef, answer: expect.any(String) });
    const asked = model.calls.at(-1)!;
    expect(asked.promptKey).toBe("twin_follow_up");
    expect(asked.vars.answers).toContain("Would you stop");
    expect(asked.vars.twin).toContain("You are ");
    await expect(s.call("ask_twin", { studyId: done.studyId, twinRef: "tw_other", question: "Why?" })).rejects.toThrow(/Twin not found in this study/);
  });
});

describe("when things go wrong", () => {
  it("finishes without the people who could not answer, and says so", async () => {
    const unlucky = new Set<string>();
    const model = fakeLlm((c) => {
      if (c.promptKey !== "twin_answer") return;
      if (unlucky.size < 3) unlucky.add(twinOf(c.vars));
      if (unlucky.has(twinOf(c.vars))) throw busy();
    });
    const s = await startServer({ llm: model.llm });
    const done = await s.finished((await s.call<any>("run_study", study())).studyId);
    expect([done.status, done.panel.matched]).toEqual(["complete", 9]);
    expect(done.confidence.caveats.join(" ")).toContain("3 of 12 people did not answer");
    // Each of them was asked three times before giving up.
    expect(model.calls.filter((c) => c.promptKey === "twin_answer").length).toBe(9 + 3 * 3);
  });

  it("recovers when a person fails once", async () => {
    const tried = new Set<string>();
    const s = await startServer({ llm: fakeLlm((c) => { if (c.promptKey !== "study_summary" && !tried.has(JSON.stringify(c.vars))) { tried.add(JSON.stringify(c.vars)); throw busy(); } }).llm });
    const done = await s.finished((await s.call<any>("run_study", study())).studyId);
    expect([done.status, done.panel.matched]).toEqual(["complete", 12]);
  });

  it("fails with a reason when most people cannot answer, then picks up where it stopped", async () => {
    let down = true;
    const reached = new Set<string>();
    const model = fakeLlm((c) => {
      if (c.promptKey !== "twin_answer") return;
      if (reached.size < 4) reached.add(twinOf(c.vars));
      if (down && !reached.has(twinOf(c.vars))) throw busy();
    });
    const s = await startServer({ llm: model.llm });
    const { studyId } = await s.call<any>("run_study", study({ idempotencyKey: "retry" }));
    const failed = await s.finished(studyId);
    expect([failed.status, failed.error]).toEqual(["failed", "Too few people answered to give a result. Run the test again."]);
    down = false;
    const before = model.calls.filter((c) => c.promptKey === "twin_answer").length;
    expect((await s.call<any>("run_study", study({ idempotencyKey: "retry" }))).studyId).toBe(studyId);
    expect((await s.finished(studyId)).panel.matched).toBe(12);
    expect(model.calls.filter((c) => c.promptKey === "twin_answer").length - before).toBe(8);
  });

  it("stops straight away when no call can work", async () => {
    const model = fakeLlm((c) => { if (c.promptKey === "twin_answer") throw new IntegrationError({ vendor: "llm", kind: "quota", message: "no credit", plain: "The AI service has run out of credit. Top it up to carry on." }); });
    const s = await startServer({ llm: model.llm, options: { concurrency: 2 } });
    const done = await s.finished((await s.call<any>("run_study", study({ panelSize: 40 }))).studyId);
    expect([done.status, done.error]).toEqual(["failed", "The AI service has run out of credit. Top it up to carry on."]);
    expect(model.calls.filter((c) => c.promptKey === "twin_answer").length).toBeLessThanOrEqual(2);
  });

  it("does not wait for the last slow people", async () => {
    let seen = 0;
    const s = await startServer({ llm: fakeLlm(async (c) => { if (c.promptKey === "twin_answer" && ++seen > 10) await wait(3_000); }).llm, options: { answerBudgetMs: 300 } });
    const started = Date.now();
    const done = await s.finished((await s.call<any>("run_study", study())).studyId);
    expect([done.status, done.panel.matched]).toEqual(["complete", 10]);
    expect(Date.now() - started).toBeLessThan(2_500);
  });

  it("still gives scores when the summary fails", async () => {
    const s = await startServer({ llm: fakeLlm((c) => { if (c.promptKey === "study_summary") throw busy(); }).llm });
    const done = await s.finished((await s.call<any>("run_study", study())).studyId);
    expect(done.status).toBe("complete");
    expect(done.confidence.caveats.join(" ")).toContain("could not check whether people understood");
    expect(done.items[0].objections.length).toBeGreaterThan(0);
  });

  it("carries on with a study whose process died, asking only the people who had not answered", async () => {
    const store = createMemoryStore();
    let answered = 0;
    const first = await startServer({ store, llm: fakeLlm(async (c) => { if (c.promptKey === "twin_answer" && ++answered > 5) await new Promise(() => undefined); }).llm });
    const chargeTo = { workspaceId: randomUUID(), campaignId: randomUUID() };
    const { studyId } = await first.call<any>("run_study", study({ chargeTo }));
    while ((await store.replies(studyId)).length < 5) await wait(10);
    await first.service.stop();
    expect((await store.study(studyId))!.status).toBe("running");

    const model = fakeLlm();
    const second = await startServer({ store, llm: model.llm });
    second.service.start();
    const done = await second.finished(studyId);
    expect([done.status, done.panel.matched]).toEqual(["complete", 12]);
    expect(model.calls.filter((c) => c.promptKey === "twin_answer").length).toBe(7);
    expect(model.calls.every((c) => c.ctx.workspaceId === chargeTo.workspaceId && c.ctx.campaignId === chargeTo.campaignId)).toBe(true);
  });

  it("gives up on a study that keeps dying", async () => {
    const store = createMemoryStore();
    const first = await startServer({ store, llm: fakeLlm(() => new Promise(() => undefined)).llm });
    const { studyId } = await first.call<any>("run_study", study());
    await first.service.stop();
    Object.assign(store.data.studies.get(studyId)!, { attempts: 9, beatAt: 0 });
    const second = await startServer({ store, llm: fakeLlm().llm });
    second.service.start();
    expect((await second.finished(studyId)).error).toMatch(/stopped part way several times/);
  });
});

describe("the app's own judge client", () => {
  const judgeFor = (url: string) => {
    const cache = new Map<string, unknown>();
    return createJudge({ llmProvider: "double", memoryUrl: "", memoryToken: "", broxUrl: url, broxToken: TOKEN }, { ...deps, cache: { get: async (k) => cache.get(k) ?? null, set: async (k, _v, value) => { cache.set(k, value); } } });
  };
  it("runs a study through this server and reads the same ranking", async () => {
    const s = await startServer({ llm: fakeLlm().llm });
    const judge = judgeFor(s.url);
    const input = study({ context: "Payday was yesterday" }) as never;
    expect(await judge.matchPanel(audience(), 12)).toMatchObject({ matched: 12 });
    const { studyId } = await judge.runStudy(input, "job-1");
    expect(await judge.runStudy(input, "job-1")).toEqual({ studyId });
    const ours = await s.finished(studyId);
    const theirs = await judge.getStudy(studyId);
    expect(theirs).toMatchObject({ status: "complete", source: "simulated", sector: "fitness", panel: ours.panel, confidence: ours.confidence });
    // The client fills an empty list of phrases from the answers, so those are left out here.
    const bare = (list: any[]) => list.map(({ phrases: _p, ...item }) => item);
    expect(bare(theirs.items)).toEqual(bare(ours.items));
    for (const i of theirs.items) for (const reason of i.topReasons) expect(theirs.twinAnswers.some((a) => a.itemId === i.itemId && a.question === "stop" && a.answer === reason && a.score! >= 4)).toBe(true);
    expect(theirs.twinAnswers).toEqual(ours.twinAnswers);
    expect((await judge.askTwin({ studyId, twinRef: theirs.twinAnswers[0]!.twinRef, question: "What would change your mind?" })).answer).not.toBe("");
  });
  it("sees a failed study as failed, with the reason", async () => {
    const s = await startServer({ llm: fakeLlm((c) => { if (c.promptKey === "twin_answer") throw busy(); }).llm });
    const judge = judgeFor(s.url);
    const { studyId } = await judge.runStudy(study() as never, "job-2");
    await s.finished(studyId);
    expect(await judge.getStudy(studyId)).toMatchObject({ status: "failed", error: "Too few people answered to give a result. Run the test again." });
  });
  it("charges every model call to the workspace and campaign that asked", async () => {
    const model = fakeLlm();
    const s = await startServer({ llm: model.llm });
    const judge = judgeFor(s.url);
    const ctx = { workspaceId: randomUUID(), campaignId: randomUUID() };
    await judge.matchPanel(audience(), 12, ctx);
    const { studyId } = await judge.runStudy(study() as never, "job-3", ctx);
    const done = await s.finished(studyId);
    const twinRef = done.twinAnswers[0].twinRef;
    const other = { workspaceId: ctx.workspaceId, campaignId: randomUUID() };
    await judge.askTwin({ studyId, twinRef, question: "Why not?", ctx: other });
    expect(model.calls.at(-1)).toMatchObject({ promptKey: "twin_follow_up", ctx: other });
    // Asked without saying who for, a question belongs to whoever paid for the study.
    await judge.askTwin({ studyId, twinRef, question: "Why not?" });
    expect(model.calls.at(-1)).toMatchObject({ promptKey: "twin_follow_up", ctx });
    expect(new Set(model.calls.map((c) => c.promptKey))).toEqual(new Set(["twin_profile", "twin_answer", "study_summary", "twin_follow_up"]));
    expect(model.calls.filter((c) => c.ctx !== model.calls.at(-2)!.ctx).every((c) => c.ctx.workspaceId === ctx.workspaceId && c.ctx.campaignId === ctx.campaignId)).toBe(true);
    expect(JSON.stringify(await judge.getStudy(studyId))).not.toContain(ctx.workspaceId);
  });
  it("charges nobody when it is not told who asked", async () => {
    const model = fakeLlm();
    const s = await startServer({ llm: model.llm });
    await s.finished((await judgeFor(s.url).runStudy(study() as never, "job-4")).studyId);
    expect(model.calls.every((c) => c.ctx.workspaceId === null)).toBe(true);
    await expect(s.call("run_study", study({ chargeTo: { workspaceId: "someone" } }))).rejects.toThrow(/Invalid arguments/);
  });
});
