import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { browser } from "../support/session.ts";
import type { LessonSet } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import { admin, hasLocalDb, makePerson, removePeople } from "../support/db.ts";
import { makeCampaign, QUESTIONS_WIN, setDays, type MadeCampaign } from "./fixture.ts";

const sent = vi.hoisted(() => [] as { name: string; data: Record<string, unknown> }[]);
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
/** What the analyst answers, and whether the memory service is there. */
const world = vi.hoisted(() => ({ lessons: null as unknown, digest: null as unknown, memory: "up" as "up" | "down" | "slow", asked: [] as { promptKey: string; vars: Record<string, string> }[] }));
vi.mock("@/server/integrations.ts", async (original) => {
  const real = await original<typeof import("@/server/integrations.ts")>();
  return {
    ...real, integrationsFor: async (id: string) => {
      const own = await real.integrationsFor(id);
      const broken = new Proxy(own.memory, { get: (t, key) => (key === "then" ? undefined : world.memory === "up" ? t[key as keyof typeof t] : () => (world.memory === "down" ? Promise.reject(new Error("memory is down")) : new Promise(() => undefined))) });
      return { ...own, memory: broken, llm: { ...own.llm, object: async (o: { promptKey: string; vars: Record<string, string>; schema: { parse: (v: unknown) => unknown } }) => {
        world.asked.push({ promptKey: o.promptKey, vars: o.vars });
        const answer = o.promptKey === "lessons" ? world.lessons : world.digest;
        if (!answer) throw new Error("the model is down");
        return { object: o.schema.parse(answer) };
      } } };
    },
  };
});
const { scoreDueOutcomes } = await import("@/server/learning/outcomes.ts");
const { learnFrom, recheckLessons } = await import("@/server/learning/lessons.ts");
const { recallFor } = await import("@/server/learning/recall.ts");
const { gradeCampaign, drainOutbox } = await import("@/server/learning/judge.ts");
const { writeDigest, draftNext, deliverDigest } = await import("@/server/learning/digest.ts");
const { finishReview } = await import("@/server/learning/review.ts");
const { loadLearning } = await import("@/server/learning/loaders.ts");
const { toggleLesson } = await import("@/server/learning/actions.ts");
const { rebuildMemory } = await import("@/server/learning/rebuild.ts");
const { loadPlanInputs } = await import("@/server/plan/inputs.ts");
const { enqueueMemory } = await import("@/server/outbox.ts");

const lesson = (m: MadeCampaign, over: Partial<LessonSet["lessons"][number]> = {}): LessonSet["lessons"][number] => ({ adIds: m.ads.slice(0, 4), trait: "hookType", value: "question", platform: null, audience: null, direction: "does_better", confidence: "clear", text: "Ads that open with a question did better than the rest.", nextTime: "Open with a question again.", ...over });
const answer = (lessons: LessonSet["lessons"], over: Partial<LessonSet> = {}): LessonSet => ({ lessons, outdated: [], toTest: [{ idea: "A film of the product in use", why: "No ad has shown it yet." }], verdict: "Questions carried this campaign.", ...over });
const outcomes = async (m: MadeCampaign) => must(await admin.from("outcomes").select("*").eq("campaign_id", m.campaignId).order("day"));
const lessonsOf = async (m: MadeCampaign) => must(await admin.from("lessons").select("*").eq("campaign_id", m.campaignId)) as unknown as { id: string; text: string; enabled: boolean; effect: number; trait: string; value: string; evidence: { with: { ads: number } } }[];

describe.skipIf(!hasLocalDb)("learning", () => {
  afterAll(removePeople);
  let m: MadeCampaign;
  beforeAll(async () => { m = await makeCampaign({ label: "learn", ads: QUESTIONS_WIN, days: 8, endedDaysAgo: 1 }); });

  it("scores each checkpoint once, the last one early, and queues it for the graph", async () => {
    const now = new Date(), first = await scoreDueOutcomes({ workspaceId: m.workspaceId, campaignId: m.campaignId, now });
    const rows = await outcomes(m);
    expect(first.scored).toBe(7 * 4); expect([...new Set(rows.map((r) => r.day))]).toEqual([1, 3, 7, 14]);
    const of = (ad: string, day: number) => rows.find((r) => r.ad_id === ad && r.day === day)!;
    expect(of(m.ads[0]!, 3)).toMatchObject({ spend: 60, results: 12, cost_per_result: 5, is_final: false, enough_spend: true, source: "demo" });
    expect(of(m.ads[0]!, 1)).toMatchObject({ spend: 20, enough_spend: true }); expect(of(m.ads[0]!, 14)).toMatchObject({ spend: 160 });
    expect(Number(of(m.ads[0]!, 7).quality_index)).toBeGreaterThan(1.2); expect(Number(of(m.ads[5]!, 7).quality_index)).toBeLessThan(0.8);
    expect((await scoreDueOutcomes({ workspaceId: m.workspaceId, campaignId: m.campaignId, now })).scored).toBe(0);
    const box = must(await admin.from("memory_outbox").select("kind, payload, source").eq("workspace_id", m.workspaceId));
    expect(box).toHaveLength(28); expect(box[0]).toMatchObject({ kind: "outcome", source: "simulated" });
  });

  it("scores again when late results change a checkpoint, and once more when it becomes final", async () => {
    const late = QUESTIONS_WIN.map((a, n) => (n === 0 ? { ...a, results: 6 } : a));
    await setDays(m, late);
    expect((await scoreDueOutcomes({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() })).scored).toBe(4);
    const row = (await outcomes(m)).find((r) => r.ad_id === m.ads[0] && r.day === 3)!;
    expect(row).toMatchObject({ results: 18, is_final: false }); expect(Number(row.cost_per_result)).toBeCloseTo(60 / 18);
    await setDays(m, QUESTIONS_WIN);
    expect((await scoreDueOutcomes({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() })).scored).toBe(4);
    const later = new Date(Date.now() + 45 * 86_400_000);
    expect((await scoreDueOutcomes({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: later })).scored).toBe(28);
    expect((await outcomes(m)).every((r) => r.is_final)).toBe(true);
    await setDays(m, late);
    expect((await scoreDueOutcomes({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: later })).scored).toBe(0);
    await setDays(m, QUESTIONS_WIN);
  });

  it("keeps the lesson that holds and refuses the wrong ones", async () => {
    world.lessons = answer([
      lesson(m), lesson(m, { direction: "does_worse", text: "Questions did worse." }), lesson(m, { adIds: ["not-an-ad"] }), lesson(m, { trait: "format", value: "video", text: "Films win." }),
      lesson(m, { value: "statement", adIds: m.ads.slice(4), direction: "does_worse", text: "Statements cost 99 pounds a result.", nextTime: "Skip plain statements." }),
    ]);
    const r = await learnFrom({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() });
    expect(r).toMatchObject({ kept: 2, refused: 3, verdict: "Questions carried this campaign." });
    const saved = await lessonsOf(m);
    expect(saved.map((l) => l.value).sort()).toEqual(["question", "statement"]);
    expect(saved.find((l) => l.value === "question")).toMatchObject({ text: "Ads that open with a question did better than the rest.", enabled: true, evidence: { with: { ads: 4 } } });
    // The invented price is replaced by what the numbers say
    expect(saved.find((l) => l.value === "statement")!.text).toMatch(/^Ads that open with a plain statement did \d+% worse than the rest\. All 3 did worse than the usual ad without it\.$/);
    expect(world.asked.at(-1)!.vars.ads).toContain(m.ads[0]!);
    // Doing it again changes nothing
    expect(await learnFrom({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() })).toMatchObject({ kept: 2 }); expect(await lessonsOf(m)).toHaveLength(2);
  });

  it("reminds the planner of it, with the numbers, and forgets a lesson that is switched off", async () => {
    const ask = { workspaceId: m.workspaceId, brandId: m.brandId, audience: "Audience 1", platforms: ["meta" as const], goal: "leads" as const };
    const r = await recallFor(ask);
    expect(r.lessons).toHaveLength(2); expect(r.text).toContain("Ads that open with a question did better than the rest. Next time: Open with a question again.");
    await browser.signIn(m.person);
    const id = r.lessons.find((l) => l.value === "question")!.id;
    expect(await toggleLesson({ lessonId: id, enabled: false })).toEqual({ ok: true, data: { enabled: false } });
    const after = await recallFor(ask);
    expect(after.lessons.map((l) => l.value)).toEqual(["statement"]); expect(after.text).not.toContain("open with a question did better");
    const insight = must(await admin.from("memory_outbox").select("payload").eq("workspace_id", m.workspaceId).eq("kind", "insight").order("seq", { ascending: false }).limit(1))[0]!;
    expect(insight.payload).toMatchObject({ insightId: id, enabled: false, trait: "hookType", value: "question" });
    // Looking back again respects the owner's choice
    await learnFrom({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() });
    expect((await lessonsOf(m)).find((l) => l.id === id)!.enabled).toBe(false);
    await toggleLesson({ lessonId: id, enabled: true });
  });

  it("does not let someone else switch a lesson", async () => {
    const other = await makePerson("other"), id = (await lessonsOf(m))[0]!.id;
    await browser.signIn(other);
    expect(await toggleLesson({ lessonId: id, enabled: false })).toMatchObject({ ok: false });
    expect((await lessonsOf(m)).find((l) => l.id === id)!.enabled).toBe(true);
  });

  it("goes on quickly when the memory service is down or hangs", async () => {
    const ask = { workspaceId: m.workspaceId, brandId: m.brandId, audience: "Audience 1", platforms: ["meta" as const], goal: "leads" as const }, empty = await makePerson("empty");
    for (const state of ["down", "slow"] as const) {
      world.memory = state;
      const started = Date.now(), r = await recallFor(ask);
      expect(r.recall).toBeNull(); expect(r.lessons).toHaveLength(2); expect(r.text).toContain("Lessons from this brand"); expect(Date.now() - started).toBeLessThan(4000);
    }
    world.memory = "down";
    expect(await recallFor({ ...ask, workspaceId: empty.workspaceId })).toEqual({ recall: null, lessons: [], similar: [], text: "" });
    expect(await recallFor({ ...ask, workspaceId: "00000000-0000-4000-8000-000000000000" })).toEqual({ recall: null, lessons: [], similar: [], text: "" });
    world.memory = "up";
  }, 20_000);

  it("still learns from the numbers when the analyst cannot be asked", async () => {
    const c = await makeCampaign({ label: "alone", ads: QUESTIONS_WIN, days: 7, endedDaysAgo: 1 });
    world.lessons = null;
    expect(await learnFrom({ workspaceId: c.workspaceId, campaignId: c.campaignId, now: new Date() })).toMatchObject({ kept: 2, refused: 0 });
    // Later the numbers turn around, and the lessons go
    await setDays(c, QUESTIONS_WIN.map((a) => ({ ...a, results: a.hookType === "question" ? 1 : 4 })));
    expect(await recheckLessons({ workspaceId: c.workspaceId, campaignId: c.campaignId, now: new Date() })).toEqual({ updated: 0, retired: 2 });
    expect((await lessonsOf(c)).every((l) => !l.enabled)).toBe(true);
  });

  it("teaches nothing when no ad spent enough", async () => {
    const c = await makeCampaign({ label: "thin", ads: QUESTIONS_WIN.map((a) => ({ ...a, spend: 1 })), days: 3, endedDaysAgo: 1 });
    world.lessons = answer([lesson(c)]);
    const r = await learnFrom({ workspaceId: c.workspaceId, campaignId: c.campaignId, now: new Date() });
    expect(r.kept).toBe(0); expect(r.verdict).toContain("None of the 7 ads spent enough");
  });

  it("never plans from simulated results once the workspace uses real ones", async () => {
    const ask = { workspaceId: m.workspaceId, brandId: m.brandId, audience: "Audience 1", platforms: ["meta" as const], goal: "leads" as const }, mode = async (ads_mode: string) => ok(await admin.from("workspaces").update({ ads_mode }).eq("id", m.workspaceId));
    const brand = must(await admin.from("brands").select("*").eq("id", m.brandId).single()), screen = async () => loadLearning({ workspace: must(await admin.from("workspaces").select("*").eq("id", m.workspaceId).single()), brand, canEdit: true });
    await mode("live");
    expect(await recallFor(ask)).toEqual({ recall: null, lessons: [], similar: [], text: "" });
    expect(await screen()).toMatchObject({ source: "live", lessons: [], judgedAds: 0 });
    // The simulated days are not scored as if they were real either
    expect(await scoreDueOutcomes({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() })).toEqual({ scored: 0 });
    await mode("demo");
    expect((await recallFor(ask)).lessons).toHaveLength(2);
  });

  it("a later campaign can undo an earlier lesson", async () => {
    const c = await makeCampaign({ label: "second", ads: QUESTIONS_WIN.map((a) => ({ ...a, results: a.hookType === "question" ? 1 : 4 })), days: 7, endedDaysAgo: 1, person: m.person, brandId: m.brandId });
    const before = (await lessonsOf(m)).find((l) => l.value === "question")!;
    world.lessons = answer([], { outdated: [{ lessonId: before.id, reason: "Questions lost this time." }] });
    expect((await learnFrom({ workspaceId: c.workspaceId, campaignId: c.campaignId, now: new Date() })).retired).toBe(1);
    const after = must(await admin.from("lessons").select("*").eq("id", before.id).single()) as unknown as { enabled: boolean; retired_reason: string };
    expect(after).toMatchObject({ enabled: false, retired_reason: "Questions lost this time." });
    ok(await admin.from("lessons").delete().eq("campaign_id", c.campaignId)); ok(await admin.from("campaigns").delete().eq("id", c.campaignId));
  });

  it("grades the audience test, saves it once and shows the honest number", async () => {
    const lineage = (n: number) => ({
      adId: m.ads[n]!, campaignId: m.campaignId, groupId: m.groups[0]!, brandId: m.brandId, version: 1, traits: { hookType: QUESTIONS_WIN[n]!.hookType, format: "image", style: "product_photo", angle: "price", framework: "problem_agitate_solve", hasPerson: false, hasPrice: false, hasProof: false, realProductPhoto: true, concreteOffer: true, wordCount: 20 },
      concept: { id: `concept-${n}`, angle: "price", hook: QUESTIONS_WIN[n]!.hook, offer: "A free quote", visualIdea: "The product on a table", explores: false }, framework: { key: "problem_agitate_solve", version: 1, name: "Problem first" }, facts: [], phrases: [], references: [], prompts: [], assets: [], campaign: { name: "Learn", goal: "leads", size: "standard" }, group: { name: "Audience 1", description: "People nearby", personaId: null },
    });
    await enqueueMemory([
      ...m.ads.map((_, n) => ({ workspaceId: m.workspaceId, kind: "lineage" as const, payload: lineage(n), idempotencyKey: `test-lineage:${m.ads[n]}` })),
      { workspaceId: m.workspaceId, kind: "brox_run", idempotencyKey: `test-run:${m.campaignId}`, payload: { studyId: "s", round: 2, adapter: "simulated", groupId: m.groups[0]!, campaignId: m.campaignId, items: m.ads.map((id, n) => ({ targetId: id, targetType: "ad", rank: n + 1, score: 90 - n, reasons: [], objections: [], feelings: [] })) } },
    ]);
    const grade = () => gradeCampaign({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() });
    // A running app on this machine may have sent some rows to its own memory, so everything is sent again until all of it came to this one
    const fill = async () => {
      let rebuilt = await rebuildMemory(m.workspaceId), done = await drainOutbox(m.workspaceId);
      for (let n = 0; n < 3 && (!done || (await grade()).comparisons === 0); n++) { rebuilt = await rebuildMemory(m.workspaceId); done = await drainOutbox(m.workspaceId); }
      expect(done).toBe(true);
      return rebuilt;
    };
    await fill();
    const g = await grade();
    expect(g.comparisons).toBeGreaterThan(0);
    await gradeCampaign({ workspaceId: m.workspaceId, campaignId: m.campaignId, now: new Date() });
    const rows = must(await admin.from("judge_grades").select("*").eq("campaign_id", m.campaignId));
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ round: 2, comparisons: g.comparisons, matches: g.matches, sector: "other", source: "demo" });
    await finishReview({ workspaceId: m.workspaceId, campaignId: m.campaignId }, new Date(), { lessons: { kept: 2, refused: 0, retired: 0, verdict: "Questions won." }, graded: true });
    expect(must(await admin.from("campaigns").select("graded_at").eq("id", m.campaignId).single()).graded_at).not.toBeNull();
    const rebuilt = await fill();
    expect(rebuilt.emptied).toBe(true); expect(rebuilt.queued).toBeGreaterThan(30);
    expect((await grade()).comparisons).toBe(g.comparisons);
  }, 60_000);

  it("puts it all on the learning screen", async () => {
    const [workspace, brand] = [must(await admin.from("workspaces").select("*").eq("id", m.workspaceId).single()), must(await admin.from("brands").select("*").eq("id", m.brandId).single())];
    const s = await loadLearning({ workspace, brand, canEdit: true });
    expect(s.judgedAds).toBe(7); expect(s.switchedOff[0]!.stopped!.reason).toBe("Questions lost this time.");
    const card = s.lessons.find((l) => l.about.includes("plain statement"))!;
    expect(card).toMatchObject({ better: false, campaign: { id: m.campaignId, isExample: false } }); expect(card.evidence).toBe("With it, £480 brought 24 enquiries, £20 each. Without it, £640 brought 128 enquiries, £5 each."); expect(card.sides).toEqual({ with: "With it", without: "Without it" }); expect(card.proof.filter((p) => p.side === "with")).toHaveLength(3); expect(card.proof[0]!.href).toBe(`/campaigns/${m.campaignId}/ads/${card.proof[0]!.adId}`);
    expect(s.panel.comparisons).toBeGreaterThan(0); expect(s.reviews[0]!.toTest[0]!.idea).toBe("A film of the product in use");
    expect(s.tried.find((t) => t.key === "format")!.never.map((n) => n.key)).toEqual(["carousel", "video", "text"]); expect(s.frameworks.find((f) => f.key === "problem_agitate_solve")).toMatchObject({ ads: 7, wins: 4 }); expect(s.playbooks[0]).toMatchObject({ key: "online_shop", ads: 7 });
  });

  it("marks what comes from an example campaign, and stops planning from it once the brand ran something itself", async () => {
    const plan = () => loadPlanInputs({ workspaceId: m.workspaceId, brandId: m.brandId, currency: "GBP" }), ask = { workspaceId: m.workspaceId, brandId: m.brandId, audience: "", platforms: ["meta" as const], goal: "leads" as const };
    expect(await plan()).toMatchObject({ historyFrom: "own", history: { leads: { meta: { spend: 1120, results: 152 } } } });
    ok(await admin.from("campaigns").update({ is_history: true }).eq("id", m.campaignId));
    expect(await plan()).toMatchObject({ historyFrom: "examples", history: { leads: { meta: { results: 152 } } } });
    const r = await recallFor(ask);
    expect(r.lessons.every((l) => l.example)).toBe(true); expect(r.text).toContain("Lessons from made-up example campaigns, not from ads this brand ran"); expect(r.text).not.toContain("this brand's own finished campaigns");
    const [workspace, brand] = [must(await admin.from("workspaces").select("*").eq("id", m.workspaceId).single()), must(await admin.from("brands").select("*").eq("id", m.brandId).single())];
    expect((await loadLearning({ workspace, brand, canEdit: true })).lessons.every((l) => l.campaign?.isExample)).toBe(true);
    const c = await makeCampaign({ label: "mine", ads: QUESTIONS_WIN.slice(0, 1), days: 1, endedDaysAgo: 1, person: m.person, brandId: m.brandId });
    expect(await plan()).toMatchObject({ historyFrom: "own", history: { leads: { meta: { spend: 20, results: 4 } } } });
    ok(await admin.from("campaigns").delete().eq("id", c.campaignId)); ok(await admin.from("campaigns").update({ is_history: false }).eq("id", m.campaignId));
  });

  it("learns where results cost least by itself, and plans without it when that lesson is switched off", async () => {
    const c = await makeCampaign({ label: "where", ads: QUESTIONS_WIN.slice(0, 4), days: 7, endedDaysAgo: 1, platforms: ["meta", "tiktok"] }), inputs = () => loadPlanInputs({ workspaceId: c.workspaceId, brandId: c.brandId, currency: "GBP" });
    ok(await admin.from("metrics_rollup_daily").update({ results: 1 }).eq("campaign_id", c.campaignId).eq("platform", "meta"));
    world.lessons = answer([]);
    expect(await learnFrom({ workspaceId: c.workspaceId, campaignId: c.campaignId, now: new Date() })).toMatchObject({ kept: 1 });
    const [l] = must(await admin.from("lessons").select("id, text, platform, evidence").eq("campaign_id", c.campaignId));
    expect(l).toMatchObject({ platform: "tiktok", text: "Results cost 75% less on TikTok than on the other platforms.", evidence: { with: { cost: 5 }, without: { cost: 20 } } });
    const sides = (l!.evidence as { ads: { platform: string; side: string }[] }).ads;
    expect(sides).toHaveLength(8); expect(sides.every((a) => (a.platform === "tiktok") === (a.side === "with"))).toBe(true);
    expect((await inputs()).history.leads).toMatchObject({ tiktok: { results: 112 }, meta: { results: 28 } });
    await browser.signIn(c.person);
    await toggleLesson({ lessonId: l!.id, enabled: false });
    expect((await inputs()).history.leads).not.toHaveProperty("tiktok");
  });

  it("writes the week once, without invented numbers, and drafts a real campaign", async () => {
    world.digest = { verdict: "A great week with 9,999 sign-ups.", learned: [{ lesson: "Ads that open with a plain statement did worse than the rest.", evidence: "They cost more." }], watch: null, nextCampaign: { sentence: "Get more people to ask for a quote", why: "Questions worked." }, subject: "Questions worked this week" };
    const d = (await writeDigest({ workspaceId: m.workspaceId, brandId: m.brandId }))!, again = (await writeDigest({ workspaceId: m.workspaceId, brandId: m.brandId }))!;
    expect(again.digestId).toBe(d.digestId);
    const row = must(await admin.from("digests").select("*").eq("id", d.digestId).single()), c = row.content as unknown as { verdict: string; subject: string; learned: { lessonId: string }[]; numbers: { spend: number } };
    expect(c.verdict).not.toContain("9,999"); expect(c.verdict).toContain("learn campaign"); expect(c.subject).toBe("Questions worked this week"); expect(c.learned[0]!.lessonId).toBeTruthy(); expect(c.numbers.spend).toBeGreaterThan(0);
    const draft = await draftNext({ workspaceId: m.workspaceId, digestId: d.digestId });
    expect(await draftNext({ workspaceId: m.workspaceId, digestId: d.digestId })).toEqual(draft);
    expect(must(await admin.from("campaigns").select("status, request_text").eq("id", draft.campaignId!).single())).toEqual({ status: "planning", request_text: "Get more people to ask for a quote" });
    expect(sent.filter((e) => e.name === "campaign/plan.requested")).toHaveLength(1);
    await deliverDigest({ workspaceId: m.workspaceId, digestId: d.digestId }); await deliverDigest({ workspaceId: m.workspaceId, digestId: d.digestId });
    expect(must(await admin.from("notifications").select("id").eq("workspace_id", m.workspaceId).eq("kind", "digest_ready"))).toHaveLength(1);
  });
});
