import { describe, expect, it, vi } from "vitest";
import { BrandCard, CampaignPlanDraft, type SavedPersona } from "@marketone/core";
import { createLlmDouble, sampleFor, type IntegrationDeps, type LlmClient } from "@marketone/integrations";
import { computePlan } from "../../src/server/plan/compute.ts";
import { byRules, fromModel, makeDraft, planVars, type DraftInput } from "../../src/server/plan/draft.ts";
import { inOwn } from "../../src/server/plan/said-money.ts";
import { isPriceIn, platformsNamed, readSentence, totalFor } from "../../src/server/plan/sentence.ts";
import { group, inputs, platform } from "./fixtures.ts";

const PRODUCT = "11111111-1111-4111-8111-111111111111", PERSONA = "22222222-2222-4222-8222-222222222222", OTHER = "33333333-3333-4333-8333-333333333333";
const persona = (id: string, name: string, description: string): SavedPersona => ({ id, name, description, brief: group(1).brief, targeting: group(1).targeting });
const input = (o: Partial<DraftInput> = {}, request = "Fill our Saturday brunch in Leeds with $600"): DraftInput => ({
  campaign: { id: "44444444-4444-4444-8444-444444444444", workspace_id: "55555555-5555-4555-8555-555555555555", goal: "sales", request_text: request, total_budget: null, product_id: null },
  asked: { goal: false, budget: false }, inputs: inputs(), recall: { text: "" }, rates: { USD: 1, GBP: 0.75, EUR: 0.9, AUD: 1.5 },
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
    expect(budget("Sell more mattresses now they are £229")).toBeNull();
    expect(budget("Linden sofa, now £399, before Christmas")).toBeNull();
    expect(budget("Sell desks now they are £45 with £500")).toEqual({ amount: 500, per: "total" });
    expect(budget("Sell our Everyday Bottles to people who go hiking, £340 over 10 days")).toEqual({ amount: 340, per: "total" });
    expect(budget("Get more sign-ups for the course, £500")).toEqual({ amount: 500, per: "total" });
    expect(budget("Sell our bottles, £35 a day, to hikers")).toEqual({ amount: 35, per: "per_day" });
    expect(budget("Linden sofa, £399, before Christmas")).toBeNull();
    expect(budget("Linden sofa, £399, before Christmas with £900")).toEqual({ amount: 900, per: "total" });
    for (const s of ["Fill my crochet class, £200, 5/1 to 20/1", "Sell bottles, £200, January 5 to 20", "Sell bottles, £200, 5-20 January"]) expect(budget(s), s).toEqual({ amount: 200, per: "total" });
    for (const s of ["Concert tickets, £200, 5 January", "Yoga class, £200, 9 to 5"]) expect(budget(s), s).toBeNull();
    expect(isPriceIn("Sell more mattresses now they are £229", 229)).toBe(true);
    expect(isPriceIn("Linden sofa, £399, before Christmas", 399)).toBe(false);
    expect(isPriceIn("people who go hiking, £340 over 10 days", 340)).toBe(false);
    for (const s of ["Sell my £28 bottle with £900 over 14 days", "Sell my £28 bottle, £900 over 14 days", "Sell £28 bottles with £900", "£900 over 14 days to sell my £28 bottle", "Sell more £28 bottles, £900", "promote our new £28 bottle and spend £900"]) expect(budget(s), s).toEqual({ amount: 900, per: "total" });
    for (const s of ["Sell my £28 bottle", "Sell more £28 bottles", "free gift with £5 shipping", "a pair of £105 scissors"]) expect(budget(s), s).toBeNull();
    expect(budget("£28 bottle, £12 a day")).toEqual({ amount: 12, per: "per_day" });
    expect(budget("Sell the course, £500 on Meta and TikTok")).toEqual({ amount: 500, per: "total" });
    for (const s of ["Sell candles for £45, budget £300", "Free shipping over £50, budget 300 pounds", "Vende mi curso de 49 € con 300 €", "Book calls under £30 each, max £300"]) expect(budget(s), s).toEqual({ amount: 300, per: "total" });
    expect(budget("€15 pro Tag für mein Café")).toEqual({ amount: 15, per: "per_day" });
    expect(budget("Kahvem için 500 TL haftalık")).toEqual({ amount: 500, per: "per_week" });
    expect(budget("500 € für neue Kunden")).toEqual({ amount: 500, per: "total" });
    expect(isPriceIn("Sell my £28 bottle with £900 over 14 days", 28)).toBe(true);
    expect(budget("my budget is £300")).toEqual({ amount: 300, per: "total" });
    expect(budget("it is £20 a day")).toEqual({ amount: 20, per: "per_day" });
    // No currency, but words that can only mean the budget
    expect(budget("sell seats for my class, 100 in all over two weeks")).toEqual({ amount: 100, per: "total" });
    expect(budget("I have 250 to spend")).toEqual({ amount: 250, per: "total" });
    expect(budget("my budget is 1,500")).toEqual({ amount: 1500, per: "total" });
    expect(budget("spend 10 a day on Meta")).toEqual({ amount: 10, per: "per_day" });
    expect(budget("spend 2 weeks selling 6 postcards to 100 people")).toBeNull();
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
    expect(dates("sell more mugs before Christmas")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-24" });
    expect(dates("sell mugs until December 20")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-20" });
    expect(dates("sell mugs before 3rd of January")).toEqual({ startsOn: "2026-12-12", endsOn: "2027-01-02" });
    expect(dates("fill the course before February")).toEqual({ startsOn: "2026-12-12", endsOn: "2027-01-31" });
    expect(dates("Get 50 orders by the end of January with £100 in all")).toEqual({ startsOn: "2026-12-12", endsOn: "2027-01-31" });
    expect(dates("until the end of the month")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-31" });
    expect(dates("until the end of next month")).toEqual({ startsOn: "2026-12-12", endsOn: "2027-01-31" });
    expect(dates("sell eggs until Easter")).toEqual({ startsOn: "2026-12-12", endsOn: "2027-03-28" });
    expect(dates("fill the class until next Friday")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-18" });
    expect(dates("fill the class by Friday")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-18" });
    expect(dates("fill the class by Sunday")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-13" });
    expect(dates("for Valentine’s Day")).toEqual({ startsOn: "2026-12-12", endsOn: "2027-02-14" });
    expect(dates("up to 20% off, by 31 February")).toBeNull();
  });
  it("finds how long it should run", () => {
    const days = (s: string) => readSentence(s, "2026-12-12").days;
    expect(days("about £20 a day for two weeks")).toBe(14);
    expect(days("run 10 days on meta")).toBe(10);
    expect(days("over the next 3 months")).toBe(90);
    expect(days("$20 a day")).toBeNull();
    const d = fromModel(input({}, "Sell coffee, $20 a day for two weeks"), answer({ fromTheSentence: { ...answer().fromTheSentence, budgetAmount: 20, budgetPeriod: "per_day" } }), "sales");
    expect(d).toMatchObject({ totalBudget: 280, endsOn: "2026-12-25" });
  });
  it("keeps the budget the page showed, whatever the model says", () => {
    const d = fromModel(input({}, "Sell more brunch for two ($28) for two weeks with $420"), answer({ fromTheSentence: { ...answer().fromTheSentence, budgetAmount: 28, budgetPeriod: "total" } }), "sales");
    expect(d.totalBudget).toBe(420);
  });
  it("keeps to the start and the end that were written", () => {
    const dates = (s: string) => readSentence(s, "2026-12-12").dates, january = { startsOn: "2027-01-05", endsOn: "2027-01-20" };
    for (const s of [
      "Sell the Everyday Bottle, $340 from January 5 to January 20", "£200 from 5 to 20 January", "Sell bottles January 5-20, £200", "from the 5th to the 20th of January", "5 January until 20 January",
      "between 5 January and 20 January", "between the 5th and 20th of January", "from 2027-01-05 to 2027-01-20", "Jan 5 – Jan 20, 2027", "starting 5 January, until 20 January", "starts January 5 ends January 20 $340", "until 20 January, starting 5 January", "until 20 January starting 5 January", "Sell bottles, starting January 5 for 16 days",
    ]) expect(dates(s), s).toEqual(january);
    expect(dates("from 28 December to 3 January")).toEqual({ startsOn: "2026-12-28", endsOn: "2027-01-03" });
    expect(dates("from 1 December to 20 December")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-20" });
    expect(dates("Sell bottles, start on Monday for 5 days")).toEqual({ startsOn: "2026-12-14", endsOn: "2026-12-18" });
    expect(dates("Sell bottles, £100 starting tomorrow")).toEqual({ startsOn: "2026-12-13", endsOn: null });
    expect(dates("Sell bottles from January to March")).toEqual({ startsOn: "2027-01-01", endsOn: "2027-03-31" });
    expect(dates("Fill the course starting 5 January")).toBeNull();
    expect(dates("$340 starting January 5, 2027 for 2 weeks")).toEqual({ startsOn: "2027-01-05", endsOn: "2027-01-18" });
    expect(dates("£350 for 10 days from 2 Jan 2027")).toEqual({ startsOn: "2027-01-02", endsOn: "2027-01-11" });
    expect(dates("400 pounds starting next Monday for two weeks")).toEqual({ startsOn: "2026-12-14", endsOn: "2026-12-27" });
    expect(dates("Sell bottles, launch on January 5 for a week")).toEqual({ startsOn: "2027-01-05", endsOn: "2027-01-11" });
    expect(dates("Tell people about our launch on January 5")).toBeNull();
    for (const s of ["Sell bottles for 5 to 20 pounds", "open from 9 to 5", "people from 25 to 40"]) expect(dates(s), s).toBeNull();
  });
  it("reads dates in numbers the way the country writes them", () => {
    const dates = (s: string, currency = "GBP") => readSentence(s, "2026-12-12", currency).dates, january = { startsOn: "2027-01-05", endsOn: "2027-01-20" };
    for (const s of ["5/1 to 20/1", "from 05/01 until 20/01", "05/01/2027 - 20/01/2027", "starting 5/1, until 20/1"]) expect(dates(`Sell bottles, £200, ${s}`), s).toEqual(january);
    for (const s of ["1/5 to 1/20", "from 1/5/27 through 1/20/27", "starting 1/5 until 1/20"]) expect(dates(`Sell bottles, $200, ${s}`, "USD"), s).toEqual(january);
    // A day above 12 settles it, whatever the country
    expect(dates("£200, 1/5 to 1/20")).toEqual(january); expect(dates("Sell the Everyday Bottle, £200 for a week from 20/01", "USD")).toEqual({ startsOn: "2027-01-20", endsOn: "2027-01-26" });
    for (const s of ["Open 24/7, £200", "from 1/2 price", "Sell 1/3 of our stock", "increase sales by 1/3", "a 50/50 split", "from 40/50 to 60/70"]) expect(dates(s), s).toBeNull();
  });
  it("names a plan after what is sold, not after the budget", () => {
    const named = (s: string) => byRules(input({}, s), "sales").name;
    expect(named("Fill my Saturday crochet class, £200 over 7 days")).toBe("Fill my Saturday crochet class");
    expect(named("Sell more brunch for two with $420 until Friday")).toBe("Sell more brunch for two");
    expect(named("Sell more brunch")).toBe("Sell more brunch");
  });
  it("runs as long as the sentence says, inside the month it names", () => {
    const dates = (s: string) => readSentence(s, "2026-12-12").dates;
    expect(dates("Sell bottles in January, £200 for 2 weeks")).toEqual({ startsOn: "2027-01-01", endsOn: "2027-01-14" });
    expect(dates("next month, £20 a day for 10 days")).toEqual({ startsOn: "2027-01-01", endsOn: "2027-01-10" });
    expect(dates("in January for one month")).toEqual({ startsOn: "2027-01-01", endsOn: "2027-01-31" });
    expect(dates("for 2 weeks until 20 January")).toEqual({ startsOn: "2027-01-07", endsOn: "2027-01-20" });
    expect(dates("sell 50 before February, £200 for 2 weeks")).toEqual({ startsOn: "2026-12-12", endsOn: "2026-12-25" });
    const said = answer({ fromTheSentence: { ...answer().fromTheSentence, startsOn: "2026-12-12", endsOn: "2027-01-20" } });
    for (const d of [fromModel(input({}, "Sell coffee, $340 from January 5 to January 20"), said, "sales"), byRules(input({}, "Sell coffee, $340 from January 5 to January 20"), "sales")]) expect(d).toMatchObject({ startsOn: "2027-01-05", endsOn: "2027-01-20", totalBudget: 340 });
  });
  it("converts a budget typed in another currency and says so", () => {
    for (const d of [fromModel(input({}, "Sell coffee, £300 over 10 days"), answer(), "sales"), byRules(input({}, "Sell coffee, £300 over 10 days"), "sales")]) {
      expect(d.totalBudget).toBe(400);
      expect(d.notes.filter((n) => n.code === "other_currency").map((n) => n.message)).toEqual(["You wrote 300 British pounds. This budget is kept in US dollars, so it is $400 at today's rate."]);
    }
    const own = byRules(input({}, "Sell coffee, $300 over 10 days"), "sales");
    expect(own.totalBudget).toBe(300);
    expect(own.notes.map((n) => n.code)).not.toContain("other_currency");
    const unknown = byRules(input({}, "Sell coffee, ₺9000 over 10 days"), "sales");
    expect(unknown.totalBudget).not.toBe(9000);
    expect(unknown.notes.find((n) => n.code === "other_currency")?.message).toContain("no exchange rate");
  });
  it("knows which currency was typed", () => {
    const rates = { USD: 1, GBP: 0.75, EUR: 0.9, AUD: 1.5, TRY: 40 };
    const read = (s: string, own: string) => { const t = readSentence(s, "2026-12-12"); return inOwn(t.budget!.amount, t.written, own, rates); };
    expect(read("Sell bottles, $300 over 10 days", "GBP")).toEqual({ amount: 225, from: "USD" });
    expect(read("Sell bottles, $300 over 10 days", "AUD")).toEqual({ amount: 300, from: null });
    expect(read("Sell bottles with A$400", "AUD")).toEqual({ amount: 400, from: null });
    expect(read("Sell bottles with A$400", "GBP")).toEqual({ amount: 200, from: "AUD" });
    expect(read("Sell bottles, US$300 over 10 days", "AUD")).toEqual({ amount: 450, from: "USD" });
    expect(read("Sell bottles, 300 US dollars over 10 days", "AUD")).toEqual({ amount: 450, from: "USD" });
    expect(read("Sell bottles, 300 euros over 10 days", "GBP")).toEqual({ amount: 250, from: "EUR" });
    expect(read("Sell bottles, 4000 TL over 10 days", "GBP")).toEqual({ amount: 75, from: "TRY" });
    expect(read("Sell bottles, try £300 over 10 days", "GBP")).toEqual({ amount: 300, from: null });
    expect(read("Sell bottles, £300 over 10 days", "GBP")).toEqual({ amount: 300, from: null });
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
  it("gives a saved group without a country the places the brand sells in", () => {
    const blank = { ...persona(PERSONA, "Weekend brunch friends", "Groups who book brunch on a Saturday"), targeting: { ...group(1).targeting, countries: [] } }, said = answer({ fromTheSentence: { ...answer().fromTheSentence, countries: [], cities: [] } });
    expect(fromModel(input({ personas: [blank] }), said, "sales").groups[0]!.targeting.countries).toEqual(["GB"]);
    const told = input({ personas: [blank] });
    told.brand = { ...told.brand, brand: { ...told.brand.brand, answers: { locations: { countries: ["IE"], cities: [] } } } };
    expect([fromModel(told, said, "sales"), byRules(told, "sales")].map((d) => d.groups[0]!.targeting.countries)).toEqual([["IE"], ["IE"]]);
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
  it("adds no other platform when the sentence says where to run", () => {
    const all = answer({ platforms: (["tiktok", "meta", "snapchat"] as const).map((p) => ({ platform: p, reason: "a", formats: ["image" as const] })) }), on = (s: string, o: Partial<DraftInput> = {}) => fromModel(input(o, s), all, "sales").platforms.map((p) => p.platform).sort();
    for (const s of ["Sell brunch on Meta and Snapchat, $900", "Brunch on both Instagram and Snapchat with $900", "Meta and Snapchat ads for brunch, $900"]) expect(on(s)).toEqual(["meta", "snapchat"]);
    expect(on("Sell brunch with $900 on Facebook")).toEqual(["meta"]);
    for (const s of ["Sell brunch to people who follow us on Instagram, $900", "Brunch, $900, also on Snapchat", "Anywhere but on Meta, $900", "Sell brunch with $900"]) expect(on(s)).toHaveLength(3);
    // With nothing connected there would be nowhere to run, so another pick stays
    expect(on("Brunch on Snapchat, $9000", { inputs: inputs({ platforms: [platform("meta"), platform("tiktok"), platform("snapchat", { connection: null })] }) })).toEqual(["snapchat", "tiktok"]);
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
