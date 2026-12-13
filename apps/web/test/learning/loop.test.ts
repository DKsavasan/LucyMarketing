import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CampaignPlan, PLATFORMS } from "@marketone/core";
import { must } from "@marketone/core/db";
import { browser } from "../support/session.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { makeShop, removeShops, type Shop } from "../demo/fixture.ts";

/**
 * The whole loop in the running app, with its own job server and the real memory service: a campaign, the fast clock, lessons, and a second campaign
 * that is different because of them. Takes minutes, so it only runs when asked:
 * bash -c 'source scripts/env.sh && cd apps/web && LIVE_LOOP=1 INNGEST_DEV=http://localhost:8288 INTEGRATION_DOUBLES=llm,fal,firecrawl,pano,brox npx vitest run test/learning/loop.test.ts'
 */
const LIVE = hasLocalDb && process.env.LIVE_LOOP === "1";
/** LOOP_KEEP is a file to write the sign-in to. The workspace then stays, to be looked at and deleted by hand. */
const keep = process.env.LOOP_KEEP;

// The fast clock is for the people who run the site, so the person in this test is one of them
const site = vi.hoisted(() => ({ admins: [] as string[] }));
vi.mock("@/env.ts", async (load) => { const real = await load<typeof import("@/env.ts")>(); return { ...real, serverEnv: () => ({ ...real.serverEnv(), ADMIN_EMAILS: site.admins }) }; });

const plan = await import("@/server/plan/actions.ts");
const ads = await import("@/server/generation/actions.ts");
const publish = await import("@/server/publish/actions.ts");
const demo = await import("@/server/demo/actions.ts");
const { toggleLesson } = await import("@/server/learning/actions.ts");
const { rebuildMemory } = await import("@/server/learning/rebuild.ts");
const { recallFor } = await import("@/server/learning/recall.ts");
const { integrationsFor } = await import("@/server/integrations.ts");

type Result<T> = { ok: true; data: T } | { ok: false; error: { message: string } };
const done = async <T>(job: Promise<Result<T>>): Promise<T> => { const r = await job; if (!r.ok) throw new Error(r.error.message); return r.data; };
const log = (...what: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...what);
async function until<T>(what: string, read: () => Promise<T | null | false>, seconds: number): Promise<T> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 2000))) { const v = await read(); if (v) return v; }
  throw new Error(`Waited ${seconds} seconds for ${what}`);
}

describe.skipIf(!LIVE)("the learning loop in the running app", () => {
  let shop: Shop, first = "", second = "";
  const campaign = async (id: string) => must(await admin.from("campaigns").select("*").eq("id", id).single());
  const reach = (id: string, status: string, seconds = 240) => until(`campaign ${status}`, async () => { const c = await campaign(id); if (c.status === "failed") throw new Error(c.error ?? "failed"); return c.status === status && c; }, seconds);
  const planned = async (request: string) => {
    const { campaignId } = await done(plan.createCampaign({ request, goal: "sales" }));
    const c = await reach(campaignId, "plan_ready", 120), p = CampaignPlan.parse(c.plan);
    log("plan", c.name, JSON.stringify({ platforms: p.platforms.map((x) => `${x.platform} ${x.dailyBudget} ${x.formats.join("+")}`), groups: p.groups.map((g) => g.name), learned: p.learned }, null, 1));
    return { campaignId, plan: p };
  };
  const lessons = async () => must(await admin.from("lessons").select("*").eq("workspace_id", shop.workspaceId).order("created_at"));

  beforeAll(async () => { shop = await makeShop("loop", { platforms: PLATFORMS, photo: true }); site.admins = [shop.person.email]; await browser.signIn(shop.person); if (keep) writeFileSync(keep, JSON.stringify({ email: shop.person.email, password: shop.person.password, userId: shop.person.id, workspaceId: shop.workspaceId, brandId: shop.brandId })); log("workspace", shop.workspaceId); }, 120_000);
  afterAll(async () => {
    if (!LIVE || keep) return;
    await integrationsFor(shop.workspaceId).then(({ memory }) => memory.resetDemo(shop.workspaceId)).catch(() => undefined);
    await removeShops();
  }, 60_000);

  it("makes, publishes and plays a first campaign", async () => {
    first = (await planned("Sell the Kestrel 500 bottle to people who commute, £1,500 over 14 days")).campaignId;
    await done(plan.approvePlan({ campaignId: first }));
    await reach(first, "review", 600);
    log("ads made", (await done(ads.approveAll({ campaignId: first }))) as object);
    let check = await done(publish.preflight({ campaignId: first }));
    for (let n = 0; n < 12 && check.questions.length; n++) {
      const q = check.questions[0]!, pick = q.input ? null : (q.options.find((o) => !o.value.startsWith("leave")) ?? q.options[0]);
      log("question", q.text, "->", pick?.label ?? "typed");
      check = await done(publish.answerQuestion({ campaignId: first, runId: check.runId, questionId: q.id, value: pick?.value ?? "https://kestrel.example.com/500" }));
    }
    expect(check.ready).toBe(true);
    await done(publish.startPublish({ campaignId: first }));
    await reach(first, "live", 300);
    log("live", check.platforms.map((p) => `${p.name} ${p.ads} ads`));
    await done(demo.startDemoClock({ days: 18, realSeconds: 90, campaignId: first }));
    await reach(first, "ended", 600);
    await until("the look back", async () => (await campaign(first)).graded_at, 300);
  }, 2_400_000);

  it("turns its results into lessons with their evidence, and keeps them in the memory service", async () => {
    const scored = must(await admin.from("outcomes").select("ad_id, platform, day, quality_index, source").eq("campaign_id", first));
    expect(scored.length).toBeGreaterThan(0); expect(scored.every((o) => o.source === "demo")).toBe(true);
    const found = await lessons();
    for (const l of found) log("lesson", l.text);
    // The simulated results differ each time. When nothing in them is certain enough there is no lesson, and that is right
    if (!found.length) log("no lesson", "nothing was certain enough this time");
    expect(found.every((l) => l.branch === "demo")).toBe(true);
    const { memory } = await integrationsFor(shop.workspaceId), ask = { workspaceId: shop.workspaceId, brandId: shop.brandId, audience: null, platforms: [], goal: null };
    await until("the memory rows", async () => (must(await admin.from("memory_outbox").select("id").eq("workspace_id", shop.workspaceId).neq("status", "done").limit(1))).length === 0, 120);
    const graph = await memory.recall(ask);
    log("graph", { ads: graph.adsSeen, insights: graph.insights.length, winning: graph.winning.length });
    expect(new Set(graph.insights.map((x) => x.id))).toEqual(new Set(found.filter((l) => l.enabled).map((l) => l.id)));
    // Emptied and filled again from the saved facts, it knows the same
    const { queued } = await rebuildMemory(shop.workspaceId);
    await until("the rebuild", async () => (must(await admin.from("memory_outbox").select("id").eq("workspace_id", shop.workspaceId).neq("status", "done").limit(1))).length === 0, 300);
    const again = await memory.recall(ask);
    log("rebuilt from", queued, "facts");
    expect({ ...again, insights: again.insights.map((x) => x.id).sort() }).toEqual({ ...graph, insights: graph.insights.map((x) => x.id).sort() });
  }, 600_000);

  it("plans the next campaign differently, says why, and forgets a lesson that is switched off", async () => {
    const next = await planned("Get more people to buy the Kestrel 750, £1,500 over 14 days");
    second = next.campaignId;
    expect(next.plan.learned.length).toBeGreaterThan(0);
    const known = await lessons(), used = next.plan.learned.flatMap((x) => known.find((l) => l.text === x.lesson) ?? []);
    expect(next.plan.learned.length - used.length).toBeLessThanOrEqual(1);
    // The line about money quotes no lesson, though it follows the ones about platforms. Switching one of those off takes its figures out of the plan
    const off = used[0] ?? known[0];
    if (!off) return;
    await done(toggleLesson({ lessonId: off.id, enabled: false }));
    const third = await planned("Sell more of the Kestrel 750 with £1,500 over 14 days");
    expect(third.plan.learned.map((x) => x.lesson)).not.toContain(off.text);
    if (off.platform && !off.trait) expect(third.plan.learned.map((x) => x.evidence)).not.toContain(next.plan.learned[0]!.evidence);
    const recalled = await recallFor({ workspaceId: shop.workspaceId, brandId: shop.brandId, audience: "", platforms: [...PLATFORMS], goal: "sales" });
    expect(recalled.lessons.map((l) => l.id)).not.toContain(off.id); expect(recalled.text).not.toContain(off.text);
    log("switched off", off.text, "second", second, "third", third.campaignId);
  }, 600_000);
});
