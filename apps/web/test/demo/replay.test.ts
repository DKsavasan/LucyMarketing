import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const listed = vi.hoisted(() => [] as string[]);
vi.mock("@/env.ts", async (original) => { const real = await original<typeof import("@/env.ts")>(); return { ...real, serverEnv: () => ({ ...real.serverEnv(), ADMIN_EMAILS: listed }) }; });
import { z } from "zod";
import type { BroxStudyInput } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import type { Integrations } from "@marketone/integrations";
import { forgetReplayMode, recordedSteps, withReplay } from "@/server/demo/replay.ts";
import { hide, places, show } from "@/server/demo/replay-keys.ts";
import { saveDemoSettings } from "@/server/demo/settings.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { makeShop, setClock, type Shop, removeShops } from "./fixture.ts";

describe("what makes a request the same", () => {
  const ask = (id: string, date: string) => JSON.stringify({ adId: id, offerEnds: date, hook: "Hot at eleven" });
  it("ignores ids and dates, and puts this run's back into the answer", () => {
    const [a, b] = [randomUUID(), randomUUID()], first = places(ask(a, "2026-10-05")), second = places(ask(b, "2026-10-09"));
    expect(first.same).toBe(second.same);
    expect(places(ask(b, "2026-10-09").replace("eleven", "noon")).same).not.toBe(first.same);
    const kept = hide(`{"ad":"${a}","until":"2026-10-05","review":"2026-10-12"}`, first.was);
    // The date that was in the request is this run's; the one the model worked out moves with the calendar
    expect(show(kept, second.was, "2026-10-01", "2026-10-05")).toBe(`{"ad":"${b}","until":"2026-10-09","review":"2026-10-16"}`);
  });
});

describe.skipIf(!hasLocalDb)("replay", () => {
  let shop: Shop, calls: string[], ai: Integrations;
  const mode = async (on: boolean) => { await saveDemoSettings(shop.workspaceId, { replay_mode: on }); forgetReplayMode(shop.workspaceId); };
  beforeAll(async () => {
    shop = await makeShop("demo-replay");
    listed.push(shop.person.email.toLowerCase());
    await setClock(shop.workspaceId, "2026-10-05T10:00:00Z");
    const real = await integrationsFor(shop.workspaceId);
    calls = [];
    let n = 0;
    const counted: Integrations = {
      ...real,
      llm: { ...real.llm, object: (async (i: { promptKey: string; vars: Record<string, string> }) => { calls.push("object"); return { object: { hook: `Hook ${++n}`, forAd: i.vars.adId, ends: "2026-10-19" }, modelId: "writer-1", costUsd: 0.02, promptVersion: { templateKey: i.promptKey, version: 3 } }; }) as unknown as Integrations["llm"]["object"], text: async () => { calls.push("text"); return { text: `Text ${++n}`, modelId: "writer-1", costUsd: 0.01 }; } },
      fal: { ...real.fal, submit: (i) => { calls.push("submit"); return real.fal.submit(i); }, result: (s) => { calls.push("result"); return real.fal.result(s); }, download: (u) => { calls.push("download"); return real.fal.download(u); } },
      judge: { adapter: real.judge.adapter, matchPanel: (a, s) => { calls.push("panel"); return real.judge.matchPanel(a, s); }, runStudy: (i, k) => { calls.push("study"); return real.judge.runStudy(i, k); }, getStudy: (id) => { calls.push("look"); return real.judge.getStudy(id); }, askTwin: (i) => { calls.push("ask"); return real.judge.askTwin(i); } },
    };
    ai = withReplay(shop.workspaceId, counted);
  }, 60_000);
  afterAll(removeShops);

  const Answer = z.object({ hook: z.string(), forAd: z.string(), ends: z.string() });
  const write = (adId: string, extra: Record<string, string> = {}) => ai.llm.object({ task: "copy", promptKey: "copy", vars: { adId, idea: "Hot at eleven", today: new Date().toISOString(), ...extra }, schema: Answer, schemaName: "Answer", ctx: { workspaceId: shop.workspaceId } });

  it("gives back what the writing model said, with the new ids and dates, and charges nothing", async () => {
    await mode(false);
    const first = await write(randomUUID());
    expect(first.costUsd).toBe(0.02);
    await mode(true);
    await setClock(shop.workspaceId, "2026-10-08T10:00:00Z");
    const before = calls.length, adId = randomUUID(), again = await write(adId);
    expect(again).toEqual({ object: { hook: first.object.hook, forAd: adId, ends: "2026-10-22" }, modelId: "writer-1", costUsd: 0, promptVersion: { templateKey: "copy", version: 3 } });
    expect(calls.length).toBe(before);
    // Something new is made for real, and can be played back from then on
    const fresh = await write(adId, { idea: "Cold at noon" });
    expect(fresh.object.hook).not.toBe(first.object.hook);
    expect((await write(adId, { idea: "Cold at noon" })).object.hook).toBe(fresh.object.hook);
    expect(calls.length).toBe(before + 1);
  });

  it("plays back a picture from its own copy of the file", async () => {
    const make = async () => {
      const job = await ai.fal.submit({ task: "image_scene", prompt: "A steel bottle on a station bench", aspect: "4:5", seed: Math.floor(Math.random() * 1e6), ctx: { workspaceId: shop.workspaceId } });
      expect((await ai.fal.status(job)).state).toBe("done");
      const [media] = await ai.fal.result(job);
      return { job, media: media!, file: await ai.fal.download(media!.url) };
    };
    await mode(false);
    const first = await make();
    await mode(true);
    const before = calls.length, again = await make();
    expect(calls.length).toBe(before);
    expect(again.job.estimatedCostUsd).toBe(0);
    expect(again.job.modelId).toBe(first.job.modelId);
    expect(again.job.requestId).not.toBe((await make()).job.requestId);
    expect([again.media.width, again.media.kind]).toEqual([first.media.width, first.media.kind]);
    expect(Buffer.from(again.file.bytes).equals(Buffer.from(first.file.bytes))).toBe(true);
  });

  it("plays back an audience test, with its questions", async () => {
    const input = (ids: string[]): BroxStudyInput => ({
      round: 1, campaign: { brand: "Kestrel", product: "Kestrel 500", goalAction: "buy" }, panelSize: 20,
      audience: { key: randomUUID(), name: "Commuters", description: "People on trains", sector: "retail", countries: ["GB"], ageMin: 25, ageMax: 54, interests: [], situation: "Waiting at seven" },
      items: ids.map((itemId, n) => ({ itemId, platform: "meta", headline: `Idea ${n}`, body: "Hot at eleven", visualDescription: "A bottle on a bench", imageUrls: [`https://files.example.com/${randomUUID()}.png`], intendedMessage: "Stays hot" })),
    });
    await mode(false);
    const three = (): string[] => [randomUUID(), randomUUID(), randomUUID()], ids = three(), a = await ai.judge.runStudy(input(ids), randomUUID()), first = await ai.judge.getStudy(a.studyId);
    await mode(true);
    const before = calls.length, next = three(), b = await ai.judge.runStudy(input(next), randomUUID()), again = await ai.judge.getStudy(b.studyId);
    expect(calls.length).toBe(before);
    expect(again.studyId).toBe(b.studyId);
    expect(again.items.map((i) => [next.indexOf(i.itemId), i.rank, i.score])).toEqual(first.items.map((i) => [ids.indexOf(i.itemId), i.rank, i.score]));
    const twinRef = again.twinAnswers[0]!.twinRef, said = await ai.judge.askTwin({ studyId: b.studyId, twinRef, question: "Why not?" });
    expect(await ai.judge.askTwin({ studyId: b.studyId, twinRef, question: "why not? " })).toEqual(said);
    expect(calls.filter((c) => c === "ask")).toHaveLength(1);
  });

  it("keeps nothing for people who cannot open the demo page", async () => {
    await mode(false);
    listed.length = 0;
    forgetReplayMode(shop.workspaceId);
    const before = await recordedSteps(shop.workspaceId);
    await write(randomUUID(), { idea: "Never kept" });
    expect(await recordedSteps(shop.workspaceId)).toEqual(before);
    listed.push(shop.person.email.toLowerCase());
    forgetReplayMode(shop.workspaceId);
  });

  it("counts what it has, and stays out of the way in live mode", async () => {
    expect(await recordedSteps(shop.workspaceId)).toMatchObject({ writing: 2, media: 1, studies: 1 });
    ok(await admin.from("workspaces").update({ ads_mode: "live" }).eq("id", shop.workspaceId));
    forgetReplayMode(shop.workspaceId);
    const before = calls.length;
    await write(randomUUID()); await write(randomUUID());
    expect(calls.length).toBe(before + 2);
    expect((await recordedSteps(shop.workspaceId)).writing).toBe(2);
    ok(await admin.from("workspaces").update({ ads_mode: "demo" }).eq("id", shop.workspaceId));
    forgetReplayMode(shop.workspaceId);
  });
});
