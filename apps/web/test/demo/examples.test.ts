import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { browser } from "../support/session.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { launch, makeShop, removeShops, setClock, useFigures, type Launched, type Shop } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { if (!name.startsWith("memory/")) sent.push({ name, data }); } }));
vi.mock("@/server/demo/learning.ts", () => ({ scoreOutcomes: async () => undefined }));
const { addHistory, removeSampleCampaigns } = await import("@/server/demo/actions.ts");
const { finishHistory, historyNote, historyProgress, historyWanted, pullHistory, pullHistoryDetails, seedHistory, TOO_LITTLE } = await import("@/server/demo/history.ts");
const { pictureHistory, rememberHistory } = await import("@/server/demo/history-pictures.ts");
const { clearFiles } = await import("@/server/demo/reset.ts");
const { sampleOffer } = await import("@/server/demo/sample.ts");
const { demoSettings } = await import("@/server/demo/settings.ts");
const { requireWorkspace } = await import("@/server/access.ts");
const { pullMetrics } = await import("@/server/results/pull.ts");
const { finishReview } = await import("@/server/learning/review.ts");

const error = (r: { ok: boolean }) => (r as unknown as { error?: { message: string } }).error?.message;
const ids = async (table: "campaigns" | "ads" | "lessons" | "notifications" | "digests" | "progress_events" | "metric_pulls", workspaceId: string) => must(await admin.from(table as "campaigns").select("id").eq("workspace_id", workspaceId)).map((r) => String(r.id)).sort();
const count = async (table: string, workspaceId: string) => { const r = await admin.from(table as "campaigns").select("workspace_id", { count: "exact", head: true }).eq("workspace_id", workspaceId); if (r.error) throw new Error(r.error.message); return r.count ?? 0; };

describe.skipIf(!hasLocalDb)("taking the examples away", () => {
  let shop: Shop, other: Shop, own: Launched, examples: string[];
  const mine = { lesson: randomUUID(), theirs: randomUUID() };
  beforeAll(async () => {
    [shop, other] = [await makeShop("demo-examples", { platforms: ["meta"], photo: true }), await makeShop("demo-examples-other", { platforms: ["meta"], photo: true })];
    for (const s of [shop, other]) await seedHistory(s);
    ok(await admin.from("demo_settings").update({ account_profile: { age: "established", past: true, industry: "jewelry" } }).eq("workspace_id", shop.workspaceId));
    examples = await ids("campaigns", shop.workspaceId);
    // Their own campaign runs on the same sample account
    const start = new Date();
    await setClock(shop.workspaceId, start, 1);
    own = await launch(shop, { platforms: ["meta"], launchedAt: start });
    await setClock(shop.workspaceId, new Date(start.getTime() + 3 * 86_400_000), 1);
    useFigures();
    await pullMetrics({ workspaceId: shop.workspaceId, campaignId: own.campaignId, kind: "daily", since: new Date().toISOString().slice(0, 10), until: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) });
    const base = { workspace_id: shop.workspaceId, brand_id: shop.brandId, branch: "demo" }, sampleLesson = randomUUID();
    ok(await admin.from("lessons").insert([{ ...base, id: sampleLesson, campaign_id: examples[0]!, text: "Questions did better" }, { ...base, id: mine.lesson, campaign_id: own.campaignId, text: "Offers did better" }]));
    ok(await admin.from("lessons").insert({ ...base, workspace_id: other.workspaceId, brand_id: other.brandId, id: mine.theirs, campaign_id: (await ids("campaigns", other.workspaceId))[0]!, text: "Numbers did better" }));
    ok(await admin.from("notifications").insert([examples[0]!, own.campaignId].map((id) => ({ workspace_id: shop.workspaceId, kind: "campaign_ended", title: "Finished", href: `/results?campaign=${id}`, dedupe_key: `examples-test:${id}` }))));
    ok(await admin.from("digests").insert([{ week_start: "2026-11-30", lessonId: sampleLesson }, { week_start: "2026-12-07", lessonId: mine.lesson }].map(({ week_start, lessonId }) => ({ workspace_id: shop.workspaceId, brand_id: shop.brandId, week_start, content: { learned: [{ lessonId }] } }))));
    ok(await admin.from("memory_outbox").insert([sampleLesson, mine.lesson].map((insightId) => ({ workspace_id: shop.workspaceId, kind: "insight", source: "simulated", status: "done", payload: { insightId }, idempotency_key: `examples-test:${insightId}` }))));
    await historyNote(shop.workspaceId, "done", "3 past campaigns added");
    await browser.signIn(shop.person);
  }, 120_000);
  afterAll(removeShops);

  it("is for owners and admins, and waits until the examples are complete", async () => {
    const role = async (r: string) => ok(await admin.from("workspace_members").update({ role: r }).eq("user_id", shop.person.id));
    await role("editor");
    expect(error(await removeSampleCampaigns({}))).toContain("admin access");
    await role("owner");
    await historyNote(shop.workspaceId, "running", "Adding past campaigns to your sample account");
    expect(error(await removeSampleCampaigns({}))).toContain("still being added");
    await historyNote(shop.workspaceId, "done", "3 past campaigns added");
    expect(await ids("campaigns", shop.workspaceId)).toEqual([...examples, own.campaignId].sort());
  });

  it("removes every example of this workspace with what was learned from it, and nothing else", async () => {
    const theirs = await Promise.all((["campaigns", "ads", "lessons", "metric_pulls"] as const).map((t) => ids(t, other.workspaceId))), theirDays = await count("metrics_daily", other.workspaceId);
    const days = must(await admin.from("metrics_daily").select("id, campaign_id").eq("workspace_id", shop.workspaceId).eq("campaign_id", own.campaignId));
    expect(days.length).toBeGreaterThan(0);
    sent.length = 0;
    // A run that broke off halfway is cleaned up the same way
    await historyNote(shop.workspaceId, "failed", "Past campaigns could not be added");
    expect(await removeSampleCampaigns({})).toMatchObject({ ok: true, data: { campaigns: examples.length, lessons: 1 } });
    expect(sent).toEqual([{ name: "demo/reset.requested", data: { workspaceId: shop.workspaceId } }]);

    expect(await ids("campaigns", shop.workspaceId)).toEqual([own.campaignId]);
    expect(await ids("ads", shop.workspaceId)).toEqual([...own.ads].sort());
    expect(await ids("lessons", shop.workspaceId)).toEqual([mine.lesson]);
    expect(await count("metrics_daily", shop.workspaceId)).toBe(days.length);
    const pulls = await ids("metric_pulls", shop.workspaceId), raw = must(await admin.from("metrics_raw").select("pull_id").eq("workspace_id", shop.workspaceId));
    expect(raw.length).toBeGreaterThan(0);
    expect(raw.every((r) => pulls.includes(r.pull_id))).toBe(true);
    expect(must(await admin.from("notifications").select("href").eq("workspace_id", shop.workspaceId)).map((n) => n.href)).toEqual([`/results?campaign=${own.campaignId}`]);
    expect(must(await admin.from("digests").select("week_start").eq("workspace_id", shop.workspaceId)).map((d) => d.week_start)).toEqual(["2026-12-07"]);
    const queued = must(await admin.from("memory_outbox").select("payload").eq("workspace_id", shop.workspaceId)).map((r) => JSON.stringify(r.payload));
    expect(queued.some((p) => p.includes(mine.lesson))).toBe(true);
    for (const id of examples) expect(queued.some((p) => p.includes(id))).toBe(false);

    expect(await Promise.all((["campaigns", "ads", "lessons", "metric_pulls"] as const).map((t) => ids(t, other.workspaceId)))).toEqual(theirs);
    expect(await count("metrics_daily", other.workspaceId)).toBe(theirDays);
  });

  it("keeps the account settings, clears the files, and does nothing the second time", async () => {
    expect(await demoSettings(shop.workspaceId)).toMatchObject({ historyPlan: null, historySeeded: false, profile: { past: false, industry: "jewelry", age: "established" } });
    expect(await clearFiles(shop.workspaceId)).toBeGreaterThan(5);
    expect(must(await admin.storage.from("media").list(`${shop.workspaceId}/${shop.brandId}/photos`))).toHaveLength(1);
    sent.length = 0;
    expect(await removeSampleCampaigns({})).toMatchObject({ ok: true, data: { campaigns: 0, lessons: 0 } });
    expect(sent).toEqual([]);
  });

  it("does not let work that was still on its way bring them back or fail", async () => {
    expect(await historyWanted(shop.workspaceId)).toBe(false);
    expect(await historyWanted(randomUUID())).toBe(false); // The whole workspace went
    const gone = { workspaceId: shop.workspaceId, campaignId: examples[0]! }, pull = { ...gone, since: "2026-11-01", until: "2026-11-05" };
    await pullHistory(pull); await pullHistoryDetails(pull); await rememberHistory(gone);
    expect(await pictureHistory(gone)).toBe(0);
    await finishHistory(shop.workspaceId, { brandId: shop.brandId, campaigns: [], platforms: ["meta"] });
    await finishReview(gone, new Date(), { lessons: { kept: 0, refused: 0, retired: 0, verdict: "" }, graded: true });
    expect(await ids("campaigns", shop.workspaceId)).toEqual([own.campaignId]);
    expect((await demoSettings(shop.workspaceId)).historySeeded).toBe(false);
  });

  it("can add them again afterwards", async () => {
    expect(await sampleOffer(await requireWorkspace())).toMatchObject({ state: "ready" });
    expect(await addHistory({})).toMatchObject({ ok: true });
    expect(await historyWanted(shop.workspaceId)).toBe(true);
    await seedHistory(shop);
    expect((await ids("campaigns", shop.workspaceId)).length).toBeGreaterThan(2);
    for (const id of examples) expect(await ids("campaigns", shop.workspaceId)).not.toContain(id);
  }, 60_000);
});

describe.skipIf(!hasLocalDb)("a brand with nothing good to say yet", () => {
  afterAll(removeShops);
  it("gets no examples and is told why", async () => {
    const shop = await makeShop("demo-thin", { platforms: ["meta"] });
    ok(await admin.from("facts").delete().eq("brand_id", shop.brandId));
    ok(await admin.from("facts").insert({ workspace_id: shop.workspaceId, brand_id: shop.brandId, kind: "returns", text: "The right of withdrawal does not apply to opened bottles.", source_url: "https://kestrel.example.com" }));
    ok(await admin.from("products").update({ description: null, price: null, price_text: null }).eq("brand_id", shop.brandId));
    ok(await admin.from("personas").delete().eq("brand_id", shop.brandId));
    const { card } = must(await admin.from("brands").select("card").eq("id", shop.brandId).single());
    ok(await admin.from("brands").update({ card: { ...(card as object), oneLiner: "", whatTheySell: "Bottles" } }).eq("id", shop.brandId));
    expect(await seedHistory(shop)).toBeNull();
    expect(await ids("campaigns", shop.workspaceId)).toEqual([]);
    expect(await historyProgress(shop.workspaceId)).toEqual({ state: "failed", label: TOO_LITTLE });
    await browser.signIn(shop.person);
    expect(await sampleOffer(await requireWorkspace())).toMatchObject({ state: "little" });
  }, 60_000);
});
