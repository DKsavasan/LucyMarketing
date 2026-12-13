import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AudienceTargeting } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { must } from "@/server/db.ts";
import { computePlan } from "@/server/plan/compute.ts";
import { chooseCountries, fillPlans } from "@/server/plan/places.ts";
import { answerPreflight, runPreflight } from "@/server/publish/preflight.ts";
import { connect, makeCampaign, type Made } from "../publish/fixture.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { draft, group, inputs, pick } from "./fixtures.ts";

vi.mock("@/server/report.ts", () => ({ reportError: () => {} }));

const makers = { shorten: async () => null, crop: async () => null };
const nowhere = { ...group(1).targeting, countries: [] as string[] };
const brief = { situation: "", jobToBeDone: "", pains: [], desiredResult: "", objections: [], phrases: [] };

/** A website that names no country, a person who skipped the questions, and a campaign whose ads are already made. */
describe.skipIf(!hasLocalDb)("a campaign that has no country", () => {
  let me: Person, made: Made;
  const groups = async (campaignId: string) => must(await admin.from("audience_groups").select("targeting").eq("campaign_id", campaignId).order("position")).map((g) => (g.targeting as unknown as AudienceTargeting).countries);
  const campaign = async (id: string) => must(await admin.from("campaigns").select("status, plan, total_budget").eq("id", id).single());
  const brand = async () => must(await admin.from("brands").select("card, answers").eq("id", made.brandId).single());
  const personas = async () => Object.fromEntries(must(await admin.from("personas").select("name, targeting").eq("brand_id", made.brandId)).map((p) => [p.name, (p.targeting as unknown as AudienceTargeting).countries]));

  beforeAll(async () => {
    me = await makePerson("no-country");
    made = await makeCampaign(me.workspaceId, { platforms: ["meta", "snapchat"], countries: [] });
    await connect(me.workspaceId, ["meta", "snapchat"]);
    const { plan } = computePlan(draft({ platforms: [pick("meta"), pick("snapchat")], groups: [group(1, { targeting: nowhere }), group(2, { targeting: { ...nowhere, countries: ["FR"] } })] }), inputs());
    expect(plan.warnings.map((w) => w.code)).toContain("no_country");
    must(await admin.from("campaigns").update({ plan: plan as unknown as NonNullable<Json> }).eq("id", made.campaignId).select("id"));
    must(await admin.from("personas").insert([["Hikers", "ai", []], ["Commuters", "user", ["DE"]]].map(([name, source, countries]) => ({ workspace_id: me.workspaceId, brand_id: made.brandId, name: String(name), description: "", source: String(source), brief, targeting: { ...nowhere, countries: countries as string[] } }))).select("id"));
  });
  afterAll(() => removePeople());

  it("can be published once the question on the publish page is answered", async () => {
    const asked = await runPreflight({ workspaceId: me.workspaceId, campaignId: made.campaignId, userId: me.id, makers });
    const q = asked.questions.find((x) => x.input?.kind === "countries")!;
    expect(q).toMatchObject({ text: "Which countries should these ads run in?", href: null });
    const after = await answerPreflight({ workspaceId: me.workspaceId, runId: asked.runId, questionId: q.id, value: "GB", userId: me.id, makers });
    expect(after.questions).toEqual([]);
    expect(after.ready).toBe(true);
    expect(after.dailyTotal).toBe(asked.dailyTotal);
    expect(await groups(made.campaignId)).toEqual([["GB"], ["GB"]]);
    const { plan, status, total_budget } = await campaign(made.campaignId), saved = plan as unknown as { groups: { targeting: AudienceTargeting }[]; warnings: { code: string }[] };
    expect([status, Number(total_budget)]).toEqual(["review", 7000]);
    // Only what was empty is filled
    expect(saved.groups.map((g) => g.targeting.countries)).toEqual([["GB"], ["FR"]]);
    expect(saved.warnings.map((w) => w.code)).not.toContain("no_country");
  });

  it("is remembered for the next campaign", async () => {
    expect((await brand()).card).toMatchObject({ countries: ["GB"] });
    expect(await personas()).toEqual({ Hikers: ["GB"], Commuters: ["DE"] });
    // A brand that already says where it sells does not change with one campaign
    const next = await makeCampaign(me.workspaceId, { platforms: ["meta"], countries: [] });
    must(await admin.from("brands").update({ card: { countries: ["US"] } }).eq("id", next.brandId).select("id"));
    await chooseCountries({ workspaceId: me.workspaceId, campaignId: next.campaignId, countries: ["IE"], userId: me.id });
    expect(await groups(next.campaignId)).toEqual([["IE"], ["IE"]]);
    expect(must(await admin.from("brands").select("card").eq("id", next.brandId).single()).card).toMatchObject({ countries: ["US"] });
  });

  it("keeps to the ages a kind of business may reach there, and leaves a campaign that runs alone", async () => {
    const bar = await makeCampaign(me.workspaceId, { platforms: ["meta"], countries: [], categories: ["alcohol"], age: [18, 44] });
    const { plan } = computePlan(draft({ platforms: [pick("meta")], groups: [group(1, { targeting: nowhere })] }), inputs());
    must(await admin.from("campaigns").update({ plan: plan as unknown as NonNullable<Json> }).eq("id", bar.campaignId).select("id"));
    await fillPlans({ workspaceId: me.workspaceId, brandId: bar.brandId, countries: ["US"] });
    const rows = must(await admin.from("audience_groups").select("targeting").eq("campaign_id", bar.campaignId));
    for (const r of rows) expect(r.targeting).toMatchObject({ countries: ["US"], ageMin: 21 });
    const live = await makeCampaign(me.workspaceId, { platforms: ["meta"], countries: [] });
    must(await admin.from("campaigns").update({ status: "live" }).eq("id", live.campaignId).select("id"));
    await expect(chooseCountries({ workspaceId: me.workspaceId, campaignId: live.campaignId, countries: ["GB"], userId: me.id })).rejects.toThrow("already gone out");
    expect(await groups(live.campaignId)).toEqual([[], []]);
  });
});
