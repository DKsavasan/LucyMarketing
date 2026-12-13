import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CampaignPlan, CampaignStatus, Platform } from "@marketone/core";
import { must, ok, type Json } from "@marketone/core/db";
import { browser } from "../support/session.ts";
import { computePlan } from "@/server/plan/compute.ts";
import { restsOnExamples, withoutExamples } from "@/server/plan/examples.ts";
import { loadPlanInputs } from "@/server/plan/inputs.ts";
import { connectionIds, planOf, savePlan } from "@/server/plan/save.ts";
import { nothingChosen } from "@/server/plan/types.ts";
import type { DigestContent } from "@/server/learning/digest.ts";
import { admin, hasLocalDb } from "../support/db.ts";
import { draft, group, inputs, pick } from "../plan/fixtures.ts";
import { makeShop, removeShops, type Shop } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { if (!name.startsWith("memory/")) sent.push({ name, data }); } }));
vi.mock("@/server/demo/learning.ts", () => ({ scoreOutcomes: async () => undefined }));
const { removeSampleCampaigns } = await import("@/server/demo/actions.ts");
const { plansWithout, summaryWithout } = await import("@/server/demo/after-examples.ts");
const { seedHistory } = await import("@/server/demo/history.ts");

const EXAMPLE_LESSON = "Ads that open with a question did better for commuters", OWN_LESSON = "A price in the picture brought more sales";
const learned = (lesson: string, evidence: string) => ({ lesson, evidence, change: "Every ad follows this" });
const FROM_EXAMPLES = [learned(EXAMPLE_LESSON, "They cost 38% less"), { ...learned("Still pictures cost more per sale", "This comes from an example campaign, not from your own ads."), change: "No still picture ads on Meta" }, learned("The budget follows what a sale cost in the example campaigns you added.", "In the examples a sale cost £8.40 on Meta")];

describe("figures from examples", () => {
  const cost = { meta: { spend: 2400, results: 280 } }, plan = (from: "own" | "examples" | null) => computePlan(draft({ platforms: [pick("meta")] }), inputs({ history: from ? { sales: cost } : {}, historyFrom: from })).plan;
  it("never set the target or the forecast of somebody's own campaign", () => {
    expect(plan("examples").successTarget).toEqual(plan(null).successTarget);
    expect(plan("examples").expect).toEqual(plan(null).expect);
    // What the brand paid itself still does
    expect(plan("own").successTarget.value).toBeLessThan(plan(null).successTarget.value);
  });
});

describe("words that rest on examples", () => {
  const base = { platforms: [{ platform: "meta" as Platform, reason: "It clearly did best in the example campaigns." }, { platform: "reddit" as Platform, reason: "They compare grinders in communities." }] as CampaignPlan["platforms"], warnings: [{ code: "x", message: "In the examples this went well" }, { code: "y", message: "Budget is low" }] };
  it("go, and the brand's own stay", () => {
    const own = learned(OWN_LESSON, "19% cheaper"), r = withoutExamples({ ...base, learned: [...FROM_EXAMPLES, own] }, { gone: [EXAMPLE_LESSON], stay: [OWN_LESSON], onlyExamples: false });
    expect(r.learned).toEqual([own]); expect(r.unexplained).toEqual(["meta"]); expect(r.warnings.map((w) => w.code)).toEqual(["y"]);
    expect(FROM_EXAMPLES.map(restsOnExamples)).toEqual([false, true, true]);
  });
  it("go altogether when nothing of the brand's own had run", () => {
    expect(withoutExamples({ ...base, learned: [learned("Evenings are cheaper", "12% less")] }, { gone: [], stay: [], onlyExamples: true }).learned).toEqual([]);
  });
});

const digest = (o: Partial<DigestContent> = {}): DigestContent => ({
  period: { since: "2026-12-07", until: "2026-12-13" }, subject: "Questions cost 38% less", verdict: "Autumn did well, and questions cost 38% less.", learned: [], watch: "Keep opening with a question for commuters.",
  nextCampaign: { sentence: "Sell the Kestrel 750 before the weekend", why: "Ads that open with a question did better for commuters." }, numbers: { currency: "GBP", spend: 120, previousSpend: 0, campaigns: [] }, written: "model", ...o,
});
const week = (id: string) => ({ id, name: "Autumn", spend: 120, results: 6, resultWord: "sales" }) as unknown as DigestContent["numbers"]["campaigns"][number];
const item = (lesson: string, evidence: string, lessonId: string) => ({ lesson, evidence, lessonId });

describe("a weekly summary", () => {
  it("keeps the person's own news and says the rest again from the numbers", () => {
    const own = item(OWN_LESSON, "19% cheaper", "own"), numbers = { ...digest().numbers, campaigns: [week("c")] }, before = digest({ learned: [item(EXAMPLE_LESSON, "They cost 38% less", "gone"), own], numbers });
    const r = summaryWithout(before, { ...before, learned: [own] }, [EXAMPLE_LESSON]);
    expect(r.verdict).toBe("Autumn: £120 spent, 6 sales."); expect(r.subject).toBe("Autumn: £120 spent, 6 sales"); expect(r.watch).toBeNull();
    expect(r.nextCampaign).toEqual({ sentence: "Sell the Kestrel 750 before the weekend", why: "The reason for this idea came from the example campaigns you removed." });
    expect(r.learned).toEqual([own]);
  });
  it("is left alone where it never used an example", () => {
    const own = item(OWN_LESSON, "19% cheaper", "own"), fine = digest({ subject: "Six sales", verdict: "Autumn brought six sales.", watch: null, nextCampaign: { sentence: "Sell the 750", why: "It sells well." }, learned: [own], numbers: { ...digest().numbers, campaigns: [week("c")] } });
    expect(summaryWithout({ ...fine, learned: [item(EXAMPLE_LESSON, "They cost 38% less", "gone"), own] }, fine, [EXAMPLE_LESSON])).toEqual(fine);
  });
});

describe.skipIf(!hasLocalDb)("somebody's own campaigns after the examples are removed", () => {
  let shop: Shop;
  const id: Record<"ready" | "live" | "byHand" | "ended", string> = { ready: "", live: "", byHand: "", ended: "" }, digests = { kept: "", gone: "" };
  const row = async (campaignId: string) => must(await admin.from("campaigns").select("*").eq("id", campaignId).single());
  /** A plan as it was saved when the examples still set its figures. */
  async function saved(status: CampaignStatus, o: { targetCost?: number; name: string }): Promise<string> {
    const campaignId = randomUUID(), known = await loadPlanInputs({ workspaceId: shop.workspaceId, brandId: shop.brandId, currency: "GBP" });
    expect(known.historyFrom).toBe("examples");
    ok(await admin.from("campaigns").insert({ id: campaignId, workspace_id: shop.workspaceId, brand_id: shop.brandId, name: o.name, goal: "sales", status: "planning", currency: "GBP", total_budget: 900, source: "demo" }));
    const state = computePlan(draft({ name: o.name, landingUrl: "https://kestrel.example.com/500", groups: [group(1, { id: randomUUID() })], platforms: [pick("meta", true)], totalBudget: 900, startsOn: known.today, endsOn: new Date(Date.parse(known.today) + 13 * 86_400_000).toISOString().slice(0, 10), chosen: { ...nothingChosen(), targetCost: o.targetCost ?? null } }), known);
    const plan: CampaignPlan = {
      ...state.plan, learned: FROM_EXAMPLES, platforms: state.plan.platforms.map((p) => ({ ...p, formats: ["carousel"] })), expect: { ...state.plan.expect, note: "Based on the example campaigns you added, not on your own results." },
      ...(o.targetCost ? {} : { successTarget: { ...state.plan.successTarget, value: 8.65, label: "sales under £8.65 each" } }),
    };
    expect(await savePlan({ workspaceId: shop.workspaceId, campaignId, state: { ...state, plan }, connections: connectionIds(known.platforms), statuses: ["planning"], status, seen: null })).toMatchObject({ ok: true });
    return campaignId;
  }
  beforeAll(async () => {
    shop = await makeShop("demo-after-examples", { platforms: ["meta"], photo: true });
    await seedHistory(shop);
    id.ready = await saved("plan_ready", { name: "Not published" }); id.live = await saved("live", { name: "Running" }); id.byHand = await saved("live", { name: "Target by hand", targetCost: 12 }); id.ended = await saved("ended", { name: "Over" });
    const example = must(await admin.from("campaigns").select("id").eq("workspace_id", shop.workspaceId).eq("is_history", true).limit(1))[0]!.id, base = { workspace_id: shop.workspaceId, brand_id: shop.brandId }, theirs = randomUUID(), own = randomUUID();
    ok(await admin.from("lessons").insert([{ ...base, branch: "demo", id: theirs, campaign_id: example, text: EXAMPLE_LESSON }, { ...base, branch: "demo", id: own, campaign_id: id.live, text: OWN_LESSON }]));
    const both = digest({ learned: [item(EXAMPLE_LESSON, "They cost 38% less", theirs), item(OWN_LESSON, "19% cheaper", own)], numbers: { ...digest().numbers, spend: 320, campaigns: [week(id.live), { ...week(example), spend: 200 }] } });
    const rows = must(await admin.from("digests").insert([{ ...base, week_start: "2026-12-07", content: both as unknown as NonNullable<Json> }, { ...base, week_start: "2026-11-30", content: digest({ learned: [item(EXAMPLE_LESSON, "They cost 38% less", theirs)], numbers: { ...digest().numbers, campaigns: [week(example)] } }) as unknown as NonNullable<Json> }]).select("id, week_start"));
    digests.kept = rows.find((d) => d.week_start === "2026-12-07")!.id; digests.gone = rows.find((d) => d.week_start === "2026-11-30")!.id;
    ok(await admin.from("notifications").insert([digests.kept, digests.gone].map((d) => ({ workspace_id: shop.workspaceId, kind: "digest_ready", title: "Your week is ready", body: "Autumn did well, and questions cost 38% less.", href: "/learning", dedupe_key: `digest:${d}` }))));
    await browser.signIn(shop.person);
  }, 120_000);
  afterAll(removeShops);

  it("get figures of their own, and a running one says so", async () => {
    sent.length = 0;
    expect(await removeSampleCampaigns({})).toMatchObject({ ok: true, data: { plans: 1, targets: 2 } });
    const known = await loadPlanInputs({ workspaceId: shop.workspaceId, brandId: shop.brandId, currency: "GBP" });
    for (const campaignId of [id.ready, id.live, id.ended]) {
      const c = await row(campaignId), plan = planOf(c)!;
      expect(plan.successTarget.value).not.toBe(8.65); expect(plan.successTarget.value).toBeGreaterThan(0); expect(Number(c.target_cost)).toBe(plan.successTarget.value);
      // A sale may not cost more than the bottle brings in
      expect(plan.successTarget.value).toBeLessThanOrEqual(Math.max(...Object.values(known.prices ?? {}).map(Number)));
      expect(plan.expect.note).toMatch(/^Based on published averages/); expect(plan.learned).toEqual([]); expect(JSON.stringify(plan.platforms)).not.toMatch(/example campaign/);
    }
    // An example kept still pictures out of both. Only the plan whose ads are not made yet takes them back
    expect(planOf(await row(id.ready))!.platforms[0]!.formats).toContain("image"); expect(planOf(await row(id.live))!.platforms[0]!.formats).toEqual(["carousel"]);
    expect((await row(id.ready)).status).toBe("plan_ready"); expect(JSON.stringify((await row(id.ready)).plan)).not.toMatch(/example campaign|in the examples/i);
    const live = await row(id.live), plan = planOf(live)!;
    expect(live.status).toBe("live"); expect(plan.totalBudget).toBe(900);
    expect(plan.warnings.find((w) => w.code === "target_changed")!.message).toMatch(/^The old target of £8\.65 came from the example campaigns you removed\. It is now £/);
    expect(must(await admin.from("notifications").select("title, href").eq("workspace_id", shop.workspaceId).eq("dedupe_key", `target:${id.live}`))).toEqual([{ title: "Running has a new target", href: `/campaigns/${id.live}/plan` }]);
    expect(sent.find((s) => s.name === "metrics/updated")!.data.campaignIds).toEqual(expect.arrayContaining([id.live, id.ended]));
  });

  it("keep a target somebody set by hand", async () => {
    const c = await row(id.byHand), plan = planOf(c)!;
    expect(plan.successTarget.value).toBe(12); expect(Number(c.target_cost)).toBe(12);
    expect(plan.learned).toEqual([]); expect(plan.warnings.some((w) => w.code === "target_changed")).toBe(false);
  });

  it("keep their weekly summary without the example, and no notice leads nowhere", async () => {
    const left = must(await admin.from("digests").select("id, content").eq("workspace_id", shop.workspaceId)), content = left[0]!.content as unknown as DigestContent;
    expect(left.map((d) => d.id)).toEqual([digests.kept]);
    expect(content.learned.map((l) => l.lesson)).toEqual([OWN_LESSON]);
    expect(content.numbers.campaigns.map((c) => c.id)).toEqual([id.live]); expect(content.numbers.spend).toBe(120);
    expect(JSON.stringify(content)).not.toMatch(/38%|open with a question/);
    expect(must(await admin.from("notifications").select("dedupe_key, body").eq("workspace_id", shop.workspaceId).eq("kind", "digest_ready"))).toEqual([{ dedupe_key: `digest:${digests.kept}`, body: "Autumn: £120 spent, 6 sales." }]);
  });

  it("are not touched again when the job looks a second time", async () => {
    const before = await Promise.all(Object.values(id).map(row));
    expect(await plansWithout(shop.workspaceId, [])).toEqual({ plans: 0, targets: 0 });
    expect((await Promise.all(Object.values(id).map(row))).map((c) => c.updated_at)).toEqual(before.map((c) => c.updated_at));
  });
});
