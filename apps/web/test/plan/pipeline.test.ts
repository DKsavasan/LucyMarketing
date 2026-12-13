import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BrandCard, CampaignPlan, type CampaignPlanDraft } from "@marketone/core";
import { createIntegrations, sampleFor } from "@marketone/integrations";
import { createDeps } from "@/server/deps.ts";
import { must } from "@/server/db.ts";
import { listCampaigns, pathFor } from "@/server/plan/campaigns.ts";
import { previewPlan } from "@/server/plan/change.ts";
import { duplicate, fromTemplate, removeOrArchive, saveTemplate } from "@/server/plan/copies.ts";
import { addPersona, approve, changeAdvanced, changePlan, dropGroup, includePlatform, rename, replan } from "@/server/plan/edit.ts";
import { draftPlan, finishPlan, markPlanFailed, startCampaign } from "@/server/plan/pipeline.ts";
import { newCampaignFor, planScreenFor } from "@/server/plan/screen.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { group } from "./fixtures.ts";

const sent: { name: string; data: { campaignId: string } }[] = [];
let queueDown = false, modelDown = false;
let answer: CampaignPlanDraft;
vi.mock("@/inngest/client.ts", () => ({ send: async (name: string, data: { campaignId: string }) => { if (queueDown) throw new Error("queue down"); sent.push({ name, data }); } }));
vi.mock("@/server/learning/recall.ts", () => ({ recallFor: async () => ({ recall: null, lessons: [], similar: [], text: "Ads with a price in the picture cost 22% less than ads without (9 ads)." }) }));
vi.mock("@/server/integrations.ts", () => ({
  integrationsFor: async (workspaceId: string) => createIntegrations({ doubles: true } as Parameters<typeof createIntegrations>[0], createDeps(workspaceId), { llm: { overrides: { campaign_plan: () => { if (modelDown) throw new Error("model down"); return answer; } } } }),
}));

let me: Person, brandId: string, personas: string[], product: string;
const workspace = async () => must(await admin.from("workspaces").select("*").eq("id", me.workspaceId).single());
const row = async (id: string) => must(await admin.from("campaigns").select("*").eq("id", id).single());
const groupsOf = async (id: string) => must(await admin.from("audience_groups").select("*").eq("campaign_id", id).order("position"));
const platformsOf = async (id: string) => must(await admin.from("campaign_platforms").select("*").eq("campaign_id", id).order("platform"));
const budgetsOf = async (id: string) => must(await admin.from("budget_allocations").select("*").eq("campaign_id", id));
const job = (campaignId: string) => ({ workspaceId: me.workspaceId, campaignId });
async function planned(request = "Sell the hand grinder on Meta and Reddit with 900 pounds"): Promise<string> {
  const { campaignId } = await startCampaign({ workspaceId: me.workspaceId, brandId, request, createdBy: me.id });
  await finishPlan(job(campaignId), (await draftPlan(job(campaignId)))!);
  return campaignId;
}

describe.skipIf(!hasLocalDb)("from a sentence to a saved plan", () => {
  beforeAll(async () => {
    me = await makePerson("plan");
    const ws = { workspace_id: me.workspaceId };
    const card = { ...sampleFor(BrandCard), name: "Northpeak", industry: "coffee", countries: ["GB"], keyPages: [] };
    brandId = must(await admin.from("brands").insert({ ...ws, url: "https://northpeak.example", name: "Northpeak", status: "ready", card, answers: { win: "sales", specialCategories: ["alcohol"] } }).select("id").single()).id;
    const mine = { ...ws, brand_id: brandId };
    product = must(await admin.from("products").insert({ ...mine, name: "Hand grinder", price: 80, currency: "GBP", price_text: "80 pounds", url: "https://northpeak.example/grinder", best_seller: true }).select("id").single()).id;
    personas = must(await admin.from("personas").insert([1, 2, 3].map((n) => ({ ...mine, name: `Persona ${n}`, description: `People ${n}`, brief: group(n).brief, targeting: { ...group(n).targeting, ageMin: 16 } }))).select("id, name")).sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id);
    must(await admin.from("ad_connections").insert((["meta", "reddit"] as const).map((platform) => ({ ...ws, platform, mode: "demo", status: "connected", external_account_id: `demo-${platform}`, account_name: `Demo ${platform}`, currency: "GBP", timezone: "Europe/London", pixel_id: "px", pixel_status: "active" }))).select("id"));
  });
  beforeEach(() => {
    queueDown = modelDown = false; sent.length = 0;
    answer = {
      fromTheSentence: { startsOn: null, endsOn: null, budgetAmount: 900, budgetPeriod: "total", targetCost: null, countries: [], cities: [] }, goal: "sales", goalReason: "r", promoted: { kind: "product", productId: product, title: "Hand grinder", detail: "80 pounds" },
      landingUrl: "https://northpeak.example/grinder", learned: [{ evidence: "Ads with a price cost 22% less", lesson: "A price in the picture helps", change: "Every ad shows the price" }],
      groups: [{ personaId: personas[0]!, name: "Home brewers", description: "They brew at home", reason: "r", isTest: false, newAudience: null }],
      platforms: [{ platform: "reddit", reason: "They compare grinders in communities.", formats: ["image"] }, { platform: "meta", reason: "They look at coffee photos.", formats: ["image", "video"] }], size: "standard", name: "Grinder, winter", assumptions: [],
    };
  });
  afterAll(removePeople);

  it("makes the campaign, plans it and saves every part", async () => {
    const { campaignId } = await startCampaign({ workspaceId: me.workspaceId, brandId, request: "Sell the hand grinder on Meta and Reddit with 900 pounds", createdBy: me.id });
    expect(sent).toEqual([{ name: "campaign/plan.requested", data: job(campaignId) }]);
    expect(await row(campaignId)).toMatchObject({ status: "planning", goal: "sales", currency: "GBP", source: "demo" });
    const draft = (await draftPlan(job(campaignId)))!;
    expect(JSON.parse(JSON.stringify(draft))).toEqual(draft);
    expect(await finishPlan(job(campaignId), draft)).toMatchObject({ groups: 1 });

    const c = await row(campaignId), plan = CampaignPlan.parse(c.plan);
    expect(c).toMatchObject({ status: "plan_ready", name: "Grinder, winter", product_id: product, total_budget: 900, landing_url: "https://northpeak.example/grinder", starts_on: plan.startsOn, ends_on: plan.endsOn });
    expect(plan.currency).toBe("GBP");
    expect(plan.learned).toHaveLength(1);
    expect(plan.platforms.map((p) => p.platform).sort()).toEqual(["meta", "reddit"]);
    expect(plan.warnings.map((w) => w.code)).toContain("special_category");
    const [g] = await groupsOf(campaignId);
    expect(g).toMatchObject({ persona_id: personas[0], name: "Home brewers", status: "active", budget_share: 1 });
    expect((g!.targeting as { ageMin: number }).ageMin).toBe(18);
    expect(g!.panel_key).toHaveLength(24);
    expect((await platformsOf(campaignId)).map((p) => [p.platform, p.status, !!p.connection_id])).toEqual([["meta", "planned", true], ["reddit", "planned", true]]);
    expect((await budgetsOf(campaignId)).reduce((s, b) => s + Number(b.daily_budget), 0)).toBeCloseTo(30, 0);
    const steps = must(await admin.from("progress_events").select("label, status").eq("subject_id", campaignId).order("id"));
    expect(steps.at(-1)).toMatchObject({ label: "Your plan is ready", status: "done" });

    // A retry of the last step finds the plan done; planning again gives the same rows
    expect(await finishPlan(job(campaignId), draft)).toBeNull();
    await admin.from("campaigns").update({ status: "planning" }).eq("id", campaignId);
    await finishPlan(job(campaignId), draft);
    expect((await groupsOf(campaignId)).map((x) => x.id)).toEqual([g!.id]);
    const other = await groupsOf(await planned());
    expect(other[0]!.id).not.toBe(g!.id);
    expect(other[0]!.panel_key).toBe(g!.panel_key);
  });

  it("falls back to simple rules when the model is down", async () => {
    modelDown = true;
    const plan = CampaignPlan.parse((await row(await planned("Sell the hand grinder with £900"))).plan);
    expect(plan.warnings[0]!.code).toBe("rule_based");
    expect(plan).toMatchObject({ totalBudget: 900, promoted: { productId: product } });
  });

  it("does not leave a campaign behind when planning cannot start", async () => {
    const count = async () => must(await admin.from("campaigns").select("id").eq("workspace_id", me.workspaceId)).length;
    const before = await count();
    queueDown = true;
    await expect(startCampaign({ workspaceId: me.workspaceId, brandId, request: "Sell more" })).rejects.toThrow("could not start planning");
    expect(await count()).toBe(before);
    await expect(startCampaign({ workspaceId: me.workspaceId, brandId, request: "Sell", productId: "99999999-9999-4999-8999-999999999999" })).rejects.toThrow("product could not be found");
  });

  it("changes the plan, matches the preview and keeps two edits made at once", async () => {
    const id = await planned(), screen = await planScreenFor(await workspace(), id), plan = screen.plan!;
    expect(screen.editable).toBe("all");
    const preview = previewPlan(plan.state, { totalBudget: 600 }, plan.inputs), saved = await changePlan(job(id), { totalBudget: 600 });
    expect(saved.state).toEqual(preview);
    expect((await budgetsOf(id)).reduce((s, b) => s + Number(b.daily_budget), 0)).toBeCloseTo(saved.state.dailyTotal, 2);
    await Promise.all([changePlan(job(id), { name: "Both kept" }), changePlan(job(id), { totalBudget: 1200 })]);
    expect(await row(id)).toMatchObject({ name: "Both kept", total_budget: 1200 });
    await expect(changePlan(job(id), { startsOn: "2020-01-01" })).rejects.toThrow("from today on");
    await expect(changePlan(job(id), { promoted: { kind: "product", title: "x", productId: "99999999-9999-4999-8999-999999999999" } })).rejects.toThrow("product could not be found");
  });

  it("adds and removes audiences and platforms", async () => {
    const id = await planned();
    expect((await addPersona(job(id), personas[1]!, true)).state.plan.groups.map((g) => g.isTest)).toEqual([false, true]);
    await expect(addPersona(job(id), personas[1]!, false)).rejects.toThrow("already in this plan");
    await changePlan(job(id), { totalBudget: 3000 });
    const [first, second] = await groupsOf(id);
    const left = await dropGroup(job(id), first!.id);
    expect(left.state.plan.groups).toMatchObject([{ name: "Persona 2", isTest: false, budgetShare: 1 }]);
    expect((await groupsOf(id)).map((g) => g.id)).toEqual([second!.id]);
    await expect(dropGroup(job(id), second!.id)).rejects.toThrow("at least one audience");
    expect((await includePlatform(job(id), "reddit", false)).state.plan.platforms.map((p) => p.platform)).toEqual(["meta"]);
    await expect(includePlatform(job(id), "meta", false)).rejects.toThrow("at least one platform");
    const named = await includePlatform(job(id), "x", true);
    expect(named.state.plan.platforms.map((p) => p.platform)).toContain("x");
    expect(named.state.plan.warnings.find((w) => w.platform === "x" && w.code === "not_connected")).toBeTruthy();
  });

  it("only takes advanced choices the platform offers, and keeps the plan beside them", async () => {
    const id = await planned(), before = (await row(id)).advanced as Record<string, unknown>;
    await expect(changeAdvanced(job(id), { meta: { bidStrategy: "MAGIC" } })).rejects.toThrow("Meta does not offer that");
    await expect(changeAdvanced(job(id), { meta: { bidStrategy: "COST_CAP" } })).rejects.toThrow("Enter the amount");
    const set = await changeAdvanced(job(id), { meta: { bidStrategy: "COST_CAP", bidAmount: 9, attributionWindow: "7d_click" } }, 12);
    expect(set).toEqual({ settings: { meta: { bidStrategy: "COST_CAP", bidAmount: 9, attributionWindow: "7d_click" } }, generationCapUsd: 12 });
    expect((await changeAdvanced(job(id), { meta: { bidStrategy: null } })).settings).toEqual({ meta: { attributionWindow: "7d_click" } });
    expect((await row(id)).advanced).toMatchObject({ planning: before.planning as object, generationCapUsd: 12 });
    await changePlan(job(id), { totalBudget: 800 });
    expect((await row(id)).advanced).toMatchObject({ platforms: { meta: { attributionWindow: "7d_click" } } });
  });

  it("starts making ads once, and puts the plan back when that fails", async () => {
    const id = await planned();
    queueDown = true;
    await expect(approve(job(id))).rejects.toThrow("could not start making");
    expect((await row(id)).status).toBe("plan_ready");
    queueDown = false; sent.length = 0;
    await approve(job(id));
    await approve(job(id));
    expect(sent.map((s) => s.name)).toEqual(["campaign/generate.requested"]);
    expect((await row(id)).status).toBe("generating");
    await expect(changePlan(job(id), { totalBudget: 500 })).rejects.toThrow("Your ads are being made");
    await admin.from("campaigns").update({ status: "review" }).eq("id", id);
    expect((await changePlan(job(id), { totalBudget: 500 })).status).toBe("review");
    await expect(changePlan(job(id), { adsPerGroup: 5 })).rejects.toThrow("already made");
  });

  it("marks a failed plan and lets it be planned again", async () => {
    const { campaignId: id } = await startCampaign({ workspaceId: me.workspaceId, brandId, request: "Sell more" });
    await markPlanFailed(job(id), "Try again in a moment.");
    expect(await row(id)).toMatchObject({ status: "failed", error: "Try again in a moment." });
    await expect(approve(job(id))).rejects.toThrow("no plan to make ads from");
    await replan(job(id), "Sell the hand grinder with £900");
    expect(await row(id)).toMatchObject({ status: "planning", error: null, request_text: "Sell the hand grinder with £900" });
    await finishPlan(job(id), (await draftPlan(job(id)))!);
    expect((await row(id)).status).toBe("plan_ready");
    // A budget changed by hand survives planning again, unless the new sentence names one
    await changePlan(job(id), { totalBudget: 1234 });
    await replan(job(id));
    await finishPlan(job(id), (await draftPlan(job(id)))!);
    expect((await row(id)).total_budget).toBe(1234);
    await replan(job(id), "Sell the hand grinder with £900");
    await finishPlan(job(id), (await draftPlan(job(id)))!);
    expect((await row(id)).total_budget).toBe(900);
  });

  it("copies a campaign, keeps templates apart and removes what never ran", async () => {
    const id = await planned();
    await rename(job(id), "Winter grinder");
    const copy = await duplicate({ workspaceId: me.workspaceId, fromId: id, createdBy: me.id });
    expect(copy.planning).toBe(false);
    const c = await row(copy.campaignId);
    expect(c).toMatchObject({ name: "Winter grinder (copy)", status: "plan_ready", duplicated_from: id, product_id: product });
    expect((await groupsOf(copy.campaignId))[0]!.id).not.toBe((await groupsOf(id))[0]!.id);
    expect(await budgetsOf(copy.campaignId)).toHaveLength((await budgetsOf(id)).length);
    sent.length = 0;
    const again = await duplicate({ workspaceId: me.workspaceId, fromId: id, keep: { audiences: false }, createdBy: me.id });
    expect(again.planning).toBe(true);
    expect(await row(again.campaignId)).toMatchObject({ status: "planning", total_budget: 900 });

    const template = await saveTemplate({ workspaceId: me.workspaceId, fromId: id, name: "Grinder push", createdBy: me.id });
    const ws = await workspace(), names = async (o = {}) => (await listCampaigns(ws, "demo", o)).map((x) => x.name);
    expect(await names({ templates: true })).toEqual(["Grinder push"]);
    expect(await names()).not.toContain("Grinder push");
    const made = await fromTemplate({ workspaceId: me.workspaceId, templateId: template.campaignId, createdBy: me.id });
    expect(await row(made.campaignId)).toMatchObject({ name: "Grinder push", status: "plan_ready", is_template: false });
    await expect(fromTemplate({ workspaceId: me.workspaceId, templateId: id, createdBy: me.id })).rejects.toThrow("template could not be found");

    expect(await removeOrArchive(job(copy.campaignId))).toEqual({ removed: "deleted" });
    await admin.from("campaigns").update({ status: "live", launched_at: new Date().toISOString() }).eq("id", id);
    await expect(removeOrArchive(job(id))).rejects.toThrow("End it first");
    await admin.from("campaigns").update({ status: "ended" }).eq("id", id);
    expect(await removeOrArchive(job(id))).toEqual({ removed: "archived" });
    expect(await names()).not.toContain("Winter grinder");
    expect(await names({ archived: true })).toEqual(["Winter grinder"]);
  });

  it("lists campaigns, suggests what to advertise and sends people to the right step", async () => {
    const id = await planned(), ws = await workspace();
    const item = (await listCampaigns(ws, "demo")).find((c) => c.id === id)!;
    expect(item).toMatchObject({ status: "plan_ready", statusLabel: "Plan ready", href: `/campaigns/${id}/plan`, totalBudget: 900, spend: 0, result: null, thumbnails: [] });
    expect(item.platforms.map((p) => p.platform)).toContain("meta");
    expect(await pathFor({ ...(await row(id)), status: "live" })).toBe(`/results?campaign=${id}`);
    const brand = must(await admin.from("brands").select("*").eq("id", brandId).single());
    const fresh = await newCampaignFor(ws, brand, ["meta"]);
    expect(fresh.suggestions[0]).toMatchObject({ kind: "product", productId: product });
    expect(fresh.goals).toHaveLength(5);
    const screen = await planScreenFor(ws, id);
    expect(screen.personas).toHaveLength(2);
    expect(screen.plan!.cost.totalUsd).toBeGreaterThan(0);
    expect(screen.plan!.advanced.options.every((o) => o.platform === "meta" || o.platform === "reddit")).toBe(true);
  });

  it("says in the saved plan that asking for Instagram buys Facebook too", async () => {
    const { campaignId: id } = await startCampaign({ workspaceId: me.workspaceId, brandId, request: "Sell the hand grinder on Instagram and Reddit with 900 pounds", createdBy: me.id });
    await finishPlan(job(id), (await draftPlan(job(id)))!);
    const saved = async () => ((await row(id)).plan as { warnings: { code: string }[] }).warnings.map((w) => w.code);
    expect(await saved()).toContain("whole_platform");
    await changePlan(job(id), { totalBudget: 1000 });
    expect(await saved()).toContain("whole_platform");
    await includePlatform(job(id), "meta", false);
    expect(await saved()).not.toContain("whole_platform");
  });

  it("shows what a campaign did and plans the next one from it", async () => {
    const id = await planned(), [g] = await groupsOf(id), ws = await workspace();
    await admin.from("campaigns").update({ status: "live", launched_at: "2026-12-01T00:00:00Z" }).eq("id", id);
    const ad = must(await admin.from("ads").insert({ workspace_id: me.workspaceId, brand_id: brandId, campaign_id: id, group_id: g!.id, name: "Ad", format: "image", status: "approved" }).select("id").single());
    const none = { clicks: 0, conversion_value: 0, video_starts: 0, video_views_short: 0, video_views_long: 0, video_p25: 0, video_p50: 0, video_p75: 0, video_p100: 0, watch_seconds: 0, engagement: 0, is_final: true };
    must(await admin.from("metrics_rollup_daily").insert([{ platform: "meta", spend: 300, results: 60 }, { platform: "reddit", spend: 400, results: 40 }].map((m) => ({ ...none, ...m, workspace_id: me.workspaceId, source: "demo", date: "2026-12-05", campaign_id: id, group_id: g!.id, ad_id: ad.id, impressions: 9000, link_clicks: 90 }))).select("platform"));
    const item = (await listCampaigns(ws, "demo")).find((c) => c.id === id)!;
    expect(item).toMatchObject({ spend: 700, href: `/results?campaign=${id}`, ads: { total: 1, approved: 1 }, result: { results: 100, cost: 7, onTarget: true } });
    const next = (await planScreenFor(ws, await planned())).plan!;
    expect(next.inputs.history.sales).toEqual({ meta: { spend: 300, results: 60 }, reddit: { spend: 400, results: 40 } });
    expect(next.state.plan.expect.basis).toBe("your_history");
    expect(next.inputs.platforms.find((p) => p.platform === "meta")!.historyIndex).toBeGreaterThan(1);
  });

  it("says what the budget is now once it was changed while the campaign ran", async () => {
    const id = await planned(), ws = await workspace(), read = () => planScreenFor(ws, id);
    expect(await read()).toMatchObject({ editable: "all", budgetNow: null });
    await admin.from("campaigns").update({ status: "live", launched_at: "2026-12-01T00:00:00Z" }).eq("id", id);
    expect((await read()).budgetNow).toBeNull();
    const { advanced } = await row(id);
    await admin.from("campaigns").update({ total_budget: 1400, advanced: { ...(advanced as object), budgetFrom: { at: "2026-12-05T23:30:00Z", spent: 120 } } }).eq("id", id);
    const double = async () => { for (const b of await budgetsOf(id)) await admin.from("budget_allocations").update({ daily_budget: Number(b.daily_budget) * 2 }).eq("group_id", b.group_id).eq("platform", b.platform); };
    const before = (await budgetsOf(id)).reduce((n, b) => n + Number(b.daily_budget), 0), daily = (s: { plan: { state: { split: { dailyBudget: number }[] } } | null }) => s.plan!.state.split.reduce((n, x) => n + x.dailyBudget, 0);
    await double();
    const after = await read();
    expect(after.budgetNow).toEqual({ total: 1400, perDay: expect.closeTo(before * 2, 2), changedOn: "2026-12-05" });
    expect(after.plan!.state.plan.totalBudget).toBe(900);
    // Everything about the plan itself is in the plan's own amounts, so one page never gives two daily budgets for it
    expect(daily(after)).toBeCloseTo(before, 1);
    expect(daily(after)).toBeCloseTo(after.plan!.state.dailyTotal, 5);
    // A suggestion can raise the daily budget and leave the amount in all as it is
    await admin.from("campaigns").update({ total_budget: 900 }).eq("id", id);
    expect((await read()).budgetNow).toEqual({ total: 900, perDay: expect.closeTo(before * 2, 2), changedOn: "2026-12-05" });
    // What making the ads costs is in US dollars; one dollar in the campaign's own currency says roughly what that is here
    expect(after.plan!.usdRate).toBeGreaterThan(0.4);
    expect(after.plan!.usdRate).toBeLessThan(1.2);
  });

  it("keeps the save function away from signed-in users and other workspaces", async () => {
    const id = await planned();
    const call = (db: typeof admin, p_workspace: string) => (db.rpc.bind(db) as unknown as (n: string, a: object) => PromiseLike<{ data: { ok: boolean; reason?: string } | null; error: object | null }>)("save_campaign_plan", {
      p_workspace, p_campaign: id, p_statuses: ["plan_ready"], p_seen: null, p_values: {}, p_groups: [], p_platforms: [], p_allocations: [],
    });
    expect((await call(me.db, me.workspaceId)).error).toBeTruthy();
    expect((await call(admin, "99999999-9999-4999-8999-999999999999")).data).toMatchObject({ ok: false, reason: "missing" });
    await expect(changePlan({ workspaceId: "99999999-9999-4999-8999-999999999999", campaignId: id }, { name: "Mine now" })).rejects.toThrow("could not be found");
  });
});
