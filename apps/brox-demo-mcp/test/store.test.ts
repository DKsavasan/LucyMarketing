import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { TwinProfileLlm, type BroxStudyInput } from "@marketone/core";
import { createServiceDb } from "@marketone/core/db";
import { sampleFor } from "@marketone/integrations";
import { planTwins } from "../src/plan.ts";
import { asBroxDb, createStore } from "../src/store.ts";
import type { NewStudy, Store } from "../src/types.ts";
import { audience, study } from "./helpers.ts";
import { createMemoryStore } from "./memory-store.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
/** Run through scripts/env.sh to check the local database as well. Never runs against anything but this machine. */
const local = url && key && ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
const db = local ? asBroxDb(createServiceDb(url, key)) : null;
const run = `test-${randomUUID()}`;

afterAll(async () => {
  if (!db) return;
  await db.from("broxdemo_studies").delete().like("id", `${run}%`);
  await db.from("broxdemo_twins").delete().eq("audience_key", run);
});

const stores: [string, () => Store][] = [["memory", () => createMemoryStore()], ...(db ? [["postgres", () => createStore(db)] as [string, () => Store]] : [])];
describe.each(stores)("the %s store", (_name, make) => {
  const store = make();
  const twins = planTwins(audience({ key: run }), [0, 1, 2]);
  const refs = twins.map((t) => t.ref);
  const profile = (seed: string): TwinProfileLlm => ({ ...sampleFor(TwinProfileLlm, seed), life: seed });
  const fresh = (name: string): NewStudy => ({ id: `${run}-${name}`, idempotencyKey: `${run}-${name}`, round: 1, sector: "fitness", input: study() as BroxStudyInput, itemIds: ["ad_1", "ad_2"], twinRefs: refs, requested: 12, matchQuality: 0.8 });

  it("keeps the first people and the first profile", async () => {
    await Promise.all([store.addTwins(twins), store.addTwins(twins)]);
    expect((await store.panel(run)).map((t) => [t.ref, t.profile])).toEqual(refs.map((r) => [r, null]));
    expect((await store.saveProfile(refs[0]!, profile("one"))).profile!.life).toBe("one");
    expect((await store.saveProfile(refs[0]!, profile("two"))).profile!.life).toBe("one");
    expect((await store.twins([refs[2]!, "tw_none", refs[0]!])).map((t) => t.ref)).toEqual([refs[2], refs[0]]);
    expect((await store.members()).filter((m) => m.audienceKey === run).map((m) => m.ready).sort()).toEqual([false, false, true]);
  });

  it("remembers who a study is charged to", async () => {
    const chargeTo = { workspaceId: randomUUID(), campaignId: randomUUID() };
    const plain = fresh("free"), charged = fresh("charged");
    await store.createStudy(plain, "a");
    await store.createStudy({ ...charged, input: { ...charged.input, chargeTo } }, "a");
    expect(await store.studyInput(`${run}-charged`)).toEqual({ ...charged.input, chargeTo });
    expect(await store.studyInput(`${run}-free`)).toEqual(plain.input);
  });

  it("creates a study once, however many ask", async () => {
    const made = await Promise.all(["a", "b", "c"].map((owner) => store.createStudy(fresh("once"), owner)));
    expect(made.filter((m) => m.created).length).toBe(1);
    expect(made.every((m) => m.study.status === "queued" && m.study.matchQuality === 0.8)).toBe(true);
    expect((await store.studyInput(`${run}-once`))!.items.length).toBe(4);
    expect(await store.study(`${run}-none`)).toBeNull();
  });

  it("only lets the owner move a study on, and hands a quiet one to exactly one process", async () => {
    const id = `${run}-owned`;
    await store.createStudy(fresh("owned"), "a");
    await store.beat(id, "b", { status: "running", progress: 0.9 });
    expect((await store.study(id))!.progress).toBe(0);
    await store.beat(id, "a", { status: "running", progress: 0.4 });
    expect(await store.study(id)).toMatchObject({ status: "running", progress: 0.4, attempts: 1 });
    const mine = async (owner: string) => (await store.claimStale(owner, new Date(Date.now() - 60_000))).filter((s) => s.id === id);
    expect(await mine("b")).toEqual([]);
    await store.release("a");
    const claims = await Promise.all([mine("b"), mine("c"), mine("d")]);
    expect(claims.flat().length).toBe(1);
    await store.finish(id, "a", { status: "failed", error: "late" });
    expect((await store.study(id))!.status).toBe("running");
    await store.finish(id, ["b", "c", "d"][claims.findIndex((c) => c.length)]!, { status: "failed", error: "no" });
    expect(await store.study(id)).toMatchObject({ status: "failed", error: "no" });
    expect([await store.reopen(id, "a"), await store.reopen(id, "a")]).toEqual([true, false]);
    const result = { panel: { requested: 12, matched: 3, matchQuality: 0.8 }, confidence: { overall: 0.1, sectorPrior: 0.8, agreement: null, caveats: ["x"] }, items: [] };
    await store.finish(id, "a", { status: "complete", result });
    expect(await store.study(id)).toMatchObject({ status: "complete", progress: 1, error: null, result });
  });

  it("stores one reply per person", async () => {
    const id = `${run}-once`;
    const reply = (answer: string) => ({ twinRef: refs[0]!, itemOrder: ["ad_2", "ad_1"], gutReaction: null, answers: [{ twinRef: refs[0]!, itemId: "ad_1", question: "stop" as const, score: 4, answer }] });
    await store.saveReply(id, reply("first"));
    await store.saveReply(id, reply("second"));
    expect(await store.replies(id)).toEqual([reply("first")]);
  });
});
