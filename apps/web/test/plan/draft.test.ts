import { describe, expect, it, vi } from "vitest";
import { BrandCard, CampaignPlanDraft, type SavedPersona } from "@marketone/core";
import { createLlmDouble, sampleFor, type IntegrationDeps, type LlmClient } from "@marketone/integrations";
import { computePlan } from "../../src/server/plan/compute.ts";
import { byRules, fromModel, makeDraft, planVars, type DraftInput } from "../../src/server/plan/draft.ts";
import { platformsNamed, readSentence, totalFor } from "../../src/server/plan/sentence.ts";
import { group, inputs, platform } from "./fixtures.ts";

const PRODUCT = "11111111-1111-4111-8111-111111111111", PERSONA = "22222222-2222-4222-8222-222222222222", OTHER = "33333333-3333-4333-8333-333333333333";
const persona = (id: string, name: string, description: string): SavedPersona => ({ id, name, description, brief: group(1).brief, targeting: group(1).targeting });
const input = (o: Partial<DraftInput> = {}, request = "Fill our Saturday brunch in Leeds with $600"): DraftInput => ({
  campaign: { id: "44444444-4444-4444-8444-444444444444", workspace_id: "55555555-5555-4555-8555-555555555555", goal: "sales", request_text: request, total_budget: null, product_id: null },
  asked: { goal: false, budget: false }, inputs: inputs(), recall: { text: "" },
  personas: [persona(OTHER, "Office managers", "They order lunch for teams"), persona(PERSONA, "Weekend brunch friends", "Groups who book brunch on a Saturday")],
  brand: {
    text: "# About Corner Cafe\nhttps://cafe.example/brunch\nBrunch for two, 24 pounds", card: { ...sampleFor(BrandCard), name: "Corner Cafe", keyPages: [], countries: ["GB"] },
    brand: { url: "https://cafe.example", answers: {} } as DraftInput["brand"]["brand"],
    products: [{ id: PRODUCT, name: "Brunch for two", kind: "offer", price_text: "24 pounds", url: "https://cafe.example/brunch", best_seller: true }] as DraftInput["brand"]["products"],
  }, ...o,
});
const answer = (o: Partial<CampaignPlanDraft> = {}): CampaignPlanDraft => ({
  fromTheSentence: { startsOn: null, endsOn: null, budgetAmount: 600, budgetPeriod: "total", targetCost: null, countries: ["GB"], cities: ["Leeds"] }, goal: "sales", goalReason: "You want bookings.",
  promoted: { kind: "offer", productId: PRODUCT, title: "Brunch for two", detail: "24 pounds" }, landingUrl: "https://cafe.example/brunch", learned: [],
  groups: [{ personaId: PERSONA, name: "Brunch friends in Leeds", description: "Friends who plan Saturdays", reason: "They book", isTest: false, newAudience: null }],
  platforms: [{ platform: "meta", reason: "Your buyers look at food photos here.", formats: ["image"] }], size: "standard", name: "Saturday brunch", assumptions: ["We aim at people in Leeds."], ...o,
});

describe("reading the sentence", () => {
  it("finds budgets and leaves prices and targets alone", () => {
    const budget = (s: string) => readSentence(s, "2026-12-12").budget;
    expect(budget("Sell the grinder with $600")).toEqual({ amount: 600, per: "total" });
    expect(budget("spend 20 euros a day on reddit")).toEqual({ amount: 20, per: "per_day" });
    expect(budget("£1,500 per month for new customers")).toEqual({ amount: 1500, per: "per_month" });
    expect(budget("use a $2k budget")).toEqual({ amount: 2000, per: "total" });
    expect(budget("1.500 TL weekly")).toEqual({ amount: 1500, per: "per_week" });
    expect(budget("sign-ups under $8 each")).toBeNull();
    expect(budget("promote our $24 brunch")).toBeNull();
    expect(budget("$20 off this weekend")).toBeNull();
    expect(budget("Sell more of Saturday brunch for two (£28)")).toBeNull();
    expect(budget("Sell more of Saturday brunch for two (£28) for two weeks with £420")).toEqual({ amount: 420, per: "total" });
  });
  it("finds simple dates", () => {
    const dates = (s: string) => readSentence(s, "2026-12-12").dates;
    expect(dates("Fill brunch next month")).toEqual({ startsOn: "2027-01-01", endsOn: "2027-01-31" });
    expect(dates("a push for February")).toEqual({ startsOn: "2027-02-01", endsOn: "2027-02-28" });
    expect(dates("next week")).toEqual({ startsOn: "2026-12-14", endsOn: "2026-12-20" });
    expect(dates("we may need more people")).toBeNull();
  });
  it("finds how long it should run", () => {
    const days = (s: string) => readSentence(s, "2026-12-12").days;
    expect(days("about £20 a day for two weeks")).toBe(14);
    expect(days("run 10 days on meta")).toBe(10);
    expect(days("over the next 3 months")).toBe(90);
    expect(days("$20 a day")).toBeNull();
    const d = fromModel(input({}, "Sell coffee, £20 a day for two weeks"), answer({ fromTheSentence: { ...answer().fromTheSentence, budgetAmount: 20, budgetPeriod: "per_day" } }), "sales");
    expect(d).toMatchObject({ totalBudget: 280, endsOn: "2026-12-25" });
  });
  it("keeps the budget the page showed, whatever the model says", () => {
    const d = fromModel(input({}, "Sell more brunch for two (£28) for two weeks with £420"), answer({ fromTheSentence: { ...answer().fromTheSentence, budgetAmount: 28, budgetPeriod: "total" } }), "sales");
    expect(d.totalBudget).toBe(420);
  });
  it("never lets a plan claim it runs on Instagram alone", () => {
    const said = answer({ assumptions: ["The ads run on Instagram only, not Facebook, since that is where you asked.", "The ads link to your menu page."] });
    const one = input({}, "Sell more coffee on Instagram"), notes = fromModel(one, said, "sales").notes;
    expect(notes.filter((n) => n.code === "whole_platform")).toEqual([{ code: "whole_platform", platform: "meta", message: "Meta will show these ads on Facebook as well as Instagram. You cannot pick only one here yet." }]);
    expect(notes.some((n) => n.message.includes("Instagram only"))).toBe(false);
    expect(notes.some((n) => n.message.includes("menu page"))).toBe(true);
    expect(byRules(one, "sales").notes.map((n) => n.code)).toContain("whole_platform");
    for (const all of ["Ads on Facebook and Instagram", "Ads on Meta", "Sell coffee"]) expect(fromModel(input({}, all), said, "sales").notes.map((n) => n.code)).not.toContain("whole_platform");
  });
  it("spots platforms by the names people use", () => {
    const all = inputs().platforms;
    expect(platformsNamed("ads on Instagram and Reddit", all)).toEqual(["meta", "reddit"]);
    expect(platformsNamed("run it on X", all)).toEqual(["x"]);
    expect(platformsNamed("a 2 x 3 print", all)).toEqual([]);
  });
  it("turns weekly money into a total", () => expect(totalFor(70, "per_week", 30)).toBe(300));
});

describe("a plan from the model", () => {
  it("keeps what the user said and works out the rest", () => {
    const d = fromModel(input(), answer(), "sales");
    expect(d).toMatchObject({ name: "Saturday brunch", goal: "sales", totalBudget: 600, startsOn: "2026-12-12", landingUrl: "https://cafe.example/brunch", promoted: { productId: PRODUCT } });
    expect(d.groups[0]).toMatchObject({ personaId: PERSONA, targeting: { countries: ["GB"], cities: ["Leeds"] } });
    expect(d.notes.map((n) => n.code)).toEqual(["assumption"]);
    const again = fromModel(input(), answer(), "sales");
    expect(again.groups[0]!.id).toBe(d.groups[0]!.id);
  });
  it("ignores numbers, ids and pages the model made up", () => {
    const bad = answer({
      fromTheSentence: { ...answer().fromTheSentence, budgetAmount: 9000, targetCost: 3, startsOn: "2020-01-01", endsOn: "2020-02-01" }, landingUrl: "https://evil.example/", promoted: { kind: "product", productId: OTHER, title: "Thing", detail: null },
      groups: [{ personaId: "nobody", name: "Ghosts", description: "x", reason: "y", isTest: false, newAudience: null }], learned: [{ evidence: "Cost fell 40%", lesson: "Video wins", change: "More video" }], assumptions: ["You will get 900 orders."],
    });
    const d = fromModel(input({ recall: { text: "Video ads cost 12% less." } }), bad, "sales");
    expect(d).toMatchObject({ totalBudget: 600, startsOn: "2026-12-12", landingUrl: "https://cafe.example", learned: [], promoted: { productId: null }, chosen: { targetCost: null } });
    expect(d.groups.length).toBeGreaterThan(0);
    expect(d.notes.map((n) => n.code)).toEqual(["dates_changed"]);
  });
  it("shows a lesson when its numbers are in the past results", () => {
    const learned = [{ evidence: "Video ads cost 12% less", lesson: "Video did better for you", change: "Half the ads are video" }];
    expect(fromModel(input({ recall: { text: "Video ads cost 12% less than images." } }), answer({ learned }), "sales").learned).toEqual(learned);
  });
  it("lets a tapped goal and a typed budget win", () => {
    const i = input({ asked: { goal: true, budget: true } });
    i.campaign.total_budget = 250;
    expect(fromModel(i, answer({ goal: "leads" }), "traffic")).toMatchObject({ goal: "traffic", totalBudget: 250 });
  });
  it("keeps a platform the user named even when the budget guide is narrower", () => {
    const d = fromModel(input({}, "Brunch on TikTok and Reddit, $300"), answer({ platforms: [{ platform: "meta", reason: "a", formats: ["image"] }, { platform: "reddit", reason: "b", formats: ["image"] }] }), "sales");
    expect(d.platforms.filter((p) => p.keep).map((p) => p.platform).sort()).toEqual(["reddit", "tiktok"]);
  });
  it("gives an open-ended campaign a last day and says so", () => {
    const d = fromModel(input({}, "Keep selling brunch, $20 a day"), answer({ size: "always_on", fromTheSentence: { ...answer().fromTheSentence, budgetAmount: 20, budgetPeriod: "per_day" } }), "sales");
    expect(d).toMatchObject({ totalBudget: 1860, endsOn: "2027-03-14" });
    expect(d.notes[0]!.message).toContain("three months");
  });
});

describe("when the model is down", () => {
  const deps = {
    prompts: { get: async () => ({ key: "campaign_plan", version: 1, task: "campaign_plan", system: "s", template: "{{brandContext}}{{personas}}{{platforms}}{{benchmarks}}{{recall}}{{budgetGuide}}{{today}}{{goalChip}}{{sentence}}" }) },
    models: { get: async () => ({ task: "campaign_plan", provider: "anthropic", modelId: "double", params: {}, price: { unit: "mtok", input: 1, output: 1 } }) }, recordUsage: async () => {}, cache: { get: async () => null, set: async () => {} },
  } as unknown as IntegrationDeps;
  const llm = (run: () => unknown): LlmClient => ({ object: run } as unknown as LlmClient);

  it("asks once with every variable the prompt needs", async () => {
    const double = createLlmDouble({ llmProvider: "anthropic", doubles: true } as never, deps, { overrides: { campaign_plan: answer() } });
    const { draft, failed } = await makeDraft(input(), double);
    expect(failed).toBeNull();
    expect(draft.name).toBe("Saturday brunch");
    expect(Object.keys(planVars(input(), "sales", 600, 30)).sort()).toEqual(["benchmarks", "brandContext", "budgetGuide", "goalChip", "personas", "platforms", "recall", "sentence", "today"]);
  });
  it("makes a labelled plan by simple rules from the same data", async () => {
    const { draft, failed } = await makeDraft(input(), llm(() => Promise.reject(new Error("down"))));
    expect(String(failed)).toContain("down");
    expect(draft.notes[0]).toMatchObject({ code: "rule_based" });
    expect(draft).toMatchObject({ totalBudget: 600, promoted: { productId: PRODUCT, kind: "offer" } });
    expect(draft.groups[0]!.personaId).toBe(PERSONA);
    const state = computePlan(draft, inputs(), { dropUnfunded: true });
    expect(state.plan.platforms.length).toBeGreaterThan(0);
    expect(state.plan.warnings[0]!.code).toBe("rule_based");
  });
  it("does not wait for a model that never answers", async () => {
    vi.useFakeTimers();
    const pending = makeDraft(input(), llm(() => new Promise(() => {})), 1000);
    await vi.advanceTimersByTimeAsync(1001);
    expect((await pending).draft.notes[0]!.code).toBe("rule_based");
    vi.useRealTimers();
  });
  it("works with no saved audiences, no products and nothing connected", () => {
    const bare = input({ personas: [], inputs: inputs({ platforms: [platform("meta", { connected: false })] }) }, "");
    bare.brand = { ...bare.brand, products: [] };
    const state = computePlan(byRules(bare, "sales"), bare.inputs, { dropUnfunded: true });
    expect(state.plan).toMatchObject({ promoted: { kind: "brand", title: "Corner Cafe" }, groups: [{ name: "Everyone you serve", targeting: { countries: ["GB"] } }] });
    expect(state.plan.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(["rule_based", "suggested_budget", "no_connections"]));
  });
});
