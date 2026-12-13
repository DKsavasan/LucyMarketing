import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, Role, WorkspaceAccess } from "@/server/contract.ts";
import { must, ok } from "@/server/db.ts";
import { AccessError } from "@/server/errors.ts";
import * as act from "@/server/brand/actions.ts";
import * as link from "@/server/brand/connection-actions.ts";
import { loadBrandCard, loadBuyers, loadConnections, loadMarket, loadOnboarding, loadSetupGuide } from "@/server/brand/loaders.ts";
import { brandContext } from "@/server/brand/context.ts";
import { plainSteps } from "@/server/brand/runners.ts";
import { scanBrand } from "@/server/brand/scan.ts";
import { mapMarket } from "@/server/brand/market.ts";
import { admin, hasLocalDb, makePerson, type Person } from "../support/db.ts";
import { removeAll } from "./cleanup.ts";

vi.stubEnv("INTEGRATION_DOUBLES", "1");
const sent: { name: string; data: Record<string, unknown> }[] = [];
let me: Person, role: Role = "owner";

vi.mock("@/server/integrations.ts", async () => ({ integrationsFor: (await import("./support.ts")).integrationsFor }));
vi.mock("@/inngest/client.ts", async (real) => ({ ...(await real<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("next/server", async (real) => ({ ...(await real<object>()), after: (run: () => unknown) => { void run(); } }));
vi.mock("@/server/access.ts", () => ({
  requireWorkspace: async (min: Role = "viewer"): Promise<WorkspaceAccess> => {
    const rank = { viewer: 0, editor: 1, admin: 2, owner: 3 };
    if (rank[role] < rank[min]) throw new AccessError("You need more access to do that.");
    const workspace = must(await admin.from("workspaces").select("*").eq("id", me.workspaceId).single());
    const brand = ok(await admin.from("brands").select("*").eq("workspace_id", me.workspaceId).order("created_at", { ascending: false }).limit(1).maybeSingle());
    return { user: { id: me.id, email: me.email }, workspace, role, brand };
  },
}));
const done = async <T>(r: Promise<ActionResult<T>>): Promise<T> => { const x = await r; if (!x.ok) throw new Error(x.error.message); return x.data; };
const refused = async (r: Promise<ActionResult<unknown>>): Promise<string> => { const x = await r; if (x.ok) throw new Error("Expected a refusal"); return x.error.message; };

describe.skipIf(!hasLocalDb)("what the brand, onboarding and connection screens load and change", () => {
  beforeAll(async () => { me = await makePerson("brand-screens"); });
  beforeEach(() => { sent.length = 0; role = "owner"; });
  afterAll(() => removeAll(me?.workspaceId));
  const b = async () => ({ workspaceId: me.workspaceId, brandId: (await loadBrandCard()).view!.id });

  it("starts with nothing, then reads the website", async () => {
    expect((await loadOnboarding())).toMatchObject({ step: "website", brand: null, questions: null });
    expect(await refused(act.startScan({ url: "localhost:3000" }))).toMatch(/website/i);
    expect(await refused(act.startScan({ url: "http://10.0.0.8/admin" }))).toMatch(/open to everyone/);
    const { brandId } = await done(act.startScan({ url: "kestrel-bottles.com" }));
    expect(sent).toEqual([{ name: "brand/scan.requested", data: { workspaceId: me.workspaceId, brandId, url: "https://kestrel-bottles.com", refresh: false } }]);
    expect((await loadBrandCard()).view).toMatchObject({ status: "scanning", name: "Kestrel Bottles", cardReady: false });
    await scanBrand({ workspaceId: me.workspaceId, brandId, url: "https://kestrel-bottles.com", refresh: false }, plainSteps({ pauseMs: 5 }));
    await mapMarket({ workspaceId: me.workspaceId, brandId }, plainSteps());
    const { view } = await loadBrandCard();
    expect(view).toMatchObject({ status: "ready", cardReady: true, name: "Kestrel", host: "kestrel-bottles.com" });
    expect(view!.logo!.url).toMatch(/^http/);
    expect(view!.progress.find((p) => p.step === "card")).toMatchObject({ status: "done" });
    expect(view!.toCheck).toHaveLength(1);
    expect((await loadMarket()).view).toMatchObject({ status: "ready", canAddMore: true });
    expect((await loadBuyers()).view!.personas).toHaveLength(3);
    expect(JSON.stringify(view)).not.toMatch(/storage_path|embedding|markdown/);
  });

  it("edits a line, shows it and puts the website's version back", async () => {
    await done(act.editBrandField({ field: "card.oneLiner", value: "Bottles for life." }));
    expect((await loadBrandCard()).view).toMatchObject({ card: { oneLiner: "Bottles for life." }, edited: { "card.oneLiner": { was: expect.stringContaining("repair") } } });
    expect(await refused(act.editBrandField({ field: "card.colors", value: [{ hex: "red", role: "primary" }] }))).toBeTruthy();
    await done(act.resetBrandField({ field: "card.oneLiner" }));
    const { view } = await loadBrandCard();
    expect(view!.card.oneLiner).toContain("repair");
    expect(view!.edited).toEqual({});
    role = "viewer";
    expect(await refused(act.editBrandField({ field: "card.oneLiner", value: "No" }))).toMatch(/access/);
  });

  it("adds, rewrites and removes facts and products for good", async () => {
    const before = (await loadBrandCard()).view!;
    const fact = before.facts.find((f) => f.text.includes("10-year"))!;
    await done(act.saveFact({ id: fact.id, kind: "guarantee", text: "We guarantee the steel body for 10 years" }));
    const bottle = before.products.find((p) => p.name === "The Everyday Bottle")!;
    await done(act.saveProduct({ ...bottle, kind: "product", price: 36 }));
    await done(act.removeProduct({ id: before.products.find((p) => p.name === "Two-Tier Lunch Box")!.id }));
    const { id } = await done(act.saveFact({ kind: "award", text: "Design award 2025" }));
    await done(act.removeFact({ id }));
    await admin.from("web_pages").update({ content_hash: "old" }).eq("brand_id", before.id);
    await scanBrand({ ...(await b()), url: "https://kestrel-bottles.com", refresh: true }, plainSteps({ pauseMs: 5 }));
    const after = (await loadBrandCard()).view!;
    expect(after.facts.filter((f) => /10.year/.test(f.text)).map((f) => [f.text, f.source])).toEqual([["We guarantee the steel body for 10 years", "user"]]);
    expect(after.products.map((p) => [p.name, p.price, p.priceText])).toEqual([["The Everyday Bottle", 36, null]]);
    expect(after.facts.some((f) => f.text.includes("award"))).toBe(false);
  });

  it("never touches another workspace's rows", async () => {
    const other = await makePerson("brand-other");
    const theirs = must(await admin.from("brands").insert({ workspace_id: other.workspaceId, url: "https://other.com", name: "Other" }).select("id").single());
    const fact = must(await admin.from("facts").insert({ workspace_id: other.workspaceId, brand_id: theirs.id, kind: "other", text: "Theirs", source: "user" }).select("id").single());
    const account = must(await admin.from("ad_connections").insert({ workspace_id: other.workspaceId, platform: "meta", mode: "demo", external_account_id: "act_1", account_name: "Theirs", currency: "USD", timezone: "UTC" }).select("id").single());
    expect(await refused(act.saveFact({ id: fact.id, kind: "other", text: "Mine now" }))).toMatch(/no longer there/);
    expect(await refused(act.removeFact({ id: fact.id }))).toMatch(/no longer there/);
    expect(await refused(link.disconnect({ connectionId: account.id }))).toMatch(/no longer there/);
  });

  it("saves the answers one by one and explains what a budget buys", async () => {
    await done(act.confirmCard({}));
    let state = await loadOnboarding();
    expect(state.step).toBe("questions");
    expect(state.questions!.win).toMatchObject({ answer: null, suggested: "sales" });
    expect(state.questions!.has.suggested).toEqual({ app: false, shop: true, booking: false });
    const ranges = state.questions!.monthlyBudget.options;
    expect(ranges).toHaveLength(5);
    expect(ranges.every((r) => /Enough/.test(r.buys) && r.currency === "GBP")).toBe(true);
    expect(ranges.map((r) => r.label)).toEqual(["Less than £5 a day", "£5 to £10 a day", "£10 to £20 a day", "£20 to £50 a day", "More than £50 a day"]);
    expect(ranges.map((r) => r.platforms.length)).toEqual([...ranges.map((r) => r.platforms.length)].sort((x, y) => x - y));
    expect(await refused(act.saveAnswers({ specialCategories: ["made_up"] }))).toMatch(/list/);
    await done(act.saveAnswers({ win: "leads" }));
    await done(act.saveAnswers({ locations: { countries: ["GB"], cities: ["Brighton"] } }));
    await done(act.saveAnswers({ monthlyBudget: { min: ranges[1]!.min, max: ranges[1]!.max }, has: { app: false, shop: true, booking: false }, specialCategories: [] }));
    state = await loadOnboarding();
    expect(state.done.questions).toBe(true);
    expect((await loadBuyers()).view!.personas[0]!.targeting).toMatchObject({ countries: ["GB"], cities: ["Brighton"] });
    expect((await brandContext(me.workspaceId, (await b()).brandId)).text).toContain("Brighton");
  });

  it("moves the buyer groups, the answer and waiting plans along when Where you sell changes", async () => {
    const { workspaceId, brandId } = await b();
    const campaign = must(await admin.from("campaigns").insert({ workspace_id: workspaceId, brand_id: brandId, name: "Bottles", goal: "sales", status: "review", currency: "GBP", total_budget: 350 }).select("id").single());
    const blank = { countries: [], cities: [], ageMin: 18, ageMax: 65, genders: ["all"], languages: [], interests: [], keywords: [], communities: [], broad: true };
    must(await admin.from("audience_groups").insert({ workspace_id: workspaceId, campaign_id: campaign.id, name: "Everyone", description: "", brief: {}, targeting: blank, panel_key: "p", position: 0, budget_share: 1 }).select("id"));
    const own = must(await admin.from("personas").insert({ workspace_id: workspaceId, brand_id: brandId, name: "Gift buyers", description: "", source: "user", brief: {}, targeting: { ...blank, countries: ["FR"] } }).select("id").single());
    const places = async () => must(await admin.from("personas").select("source, targeting").eq("brand_id", brandId).eq("active", true)).map((p) => `${p.source} ${(p.targeting as { countries: string[]; cities: string[] }).countries.join()} ${(p.targeting as { cities: string[] }).cities.join()}`.trim());

    await done(act.editBrandField({ field: "card.countries", value: ["GB", "IE"] }));
    expect([...new Set(await places())].sort()).toEqual(["ai GB,IE Brighton", "user FR"]);
    await done(act.editBrandField({ field: "card.countries", value: ["CA"] }));
    // Brighton is not in Canada
    expect([...new Set(await places())].sort()).toEqual(["ai CA", "user FR"]);
    expect((await loadOnboarding()).questions!.locations.answer).toEqual({ countries: ["CA"], cities: [] });
    // The campaign had no country until the first change. What it got then stays
    expect(must(await admin.from("audience_groups").select("targeting").eq("campaign_id", campaign.id).single()).targeting).toMatchObject({ countries: ["GB", "IE"] });
    await done(act.resetBrandField({ field: "card.countries" }));
    expect([...new Set(await places())].sort()).toEqual(["ai US", "user FR"]);
    must(await admin.from("campaigns").delete().eq("id", campaign.id).select("id"));
    must(await admin.from("personas").delete().eq("id", own.id).select("id"));
  });

  it("adds and removes competitors, openings and buyer groups", async () => {
    expect(await refused(act.addCompetitor({ url: "https://www.kestrel-bottles.com/shop" }))).toMatch(/your own/);
    const { competitorId } = await done(act.addCompetitor({ url: "boxwright.example", name: "Boxwright" }));
    expect(sent.at(-1)).toMatchObject({ name: "competitor/added", data: { competitorId } });
    await done(act.removeCompetitor({ competitorId }));
    expect((await loadMarket()).view!.competitors.some((c) => c.id === competitorId)).toBe(false);
    await done(act.saveGap({ was: "Only one with spare parts", title: "The only bottle with spare parts", evidence: "Nobody else sells lids.", angle: "Show a lid being replaced." }));
    expect((await loadMarket()).view!.gaps).toMatchObject([{ title: "The only bottle with spare parts", edited: true }]);
    const group = (await loadBuyers()).view!.personas[0]!;
    await done(act.savePersona({ id: group.id, name: "People with wet laptops", description: group.description, brief: group.brief, targeting: group.targeting }));
    expect((await loadBuyers()).view!.personas[0]).toMatchObject({ name: "People with wet laptops", source: "user" });
    await done(act.removePersona({ personaId: group.id }));
    expect((await loadBuyers()).view!.personas).toHaveLength(2);
  });

  it("walks through setup and connects a sample account without ever showing its token", async () => {
    const guide = (await loadSetupGuide("meta"))!;
    expect(guide.steps.length).toBeGreaterThan(2);
    const { guide: shorter } = await done(link.saveSetupAnswers({ platform: "meta", answers: { has_ad_account: "yes", nonsense: "yes" } }));
    expect(shorter!.steps.length).toBeLessThan(guide.steps.length);
    expect(shorter!.questions.find((q) => q.key === "has_ad_account")!.answer).toBe("yes");
    const { guide: ticked } = await done(link.markSetupStep({ platform: "meta", step: shorter!.steps[0]!.key, done: true }));
    expect(ticked!.done).toBe(1);

    role = "editor";
    expect(await refused(link.connectDemo({ platform: "meta" }))).toMatch(/access/);
    role = "owner";
    const { connectionId } = await done(link.connectDemo({ platform: "meta" }));
    // Nobody gets made-up past campaigns without asking for them
    expect(sent.filter((s) => s.name === "demo/history.requested")).toEqual([]);
    const screen = await loadConnections();
    const card = screen.cards.find((c) => c.platform === "meta")!;
    expect(card).toMatchObject({ state: "connected", mode: "demo", account: { id: connectionId }, issues: [] });
    expect(card.setup!.done).toBe(card.setup!.total);
    expect(screen.cards.filter((c) => c.recommendation.startHere)).toHaveLength(2);
    expect(screen.cards.find((c) => c.platform === "tiktok")).toMatchObject({ state: "not_connected", account: null });
    expect(JSON.stringify(screen)).not.toMatch(/token|vault|secret/i);

    await done(link.updateConnection({ connectionId, pixelId: "123456789012345" }));
    expect((await loadConnections()).cards.find((c) => c.platform === "meta")!.account!.pixel).toEqual({ id: "123456789012345", status: "unknown" });
    await admin.from("ad_connections").update({ status: "expired", connection_expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", connectionId);
    const tired = (await loadConnections()).cards.find((c) => c.platform === "meta")!;
    expect(tired.state).toBe("expired");
    expect(tired.issues[0]).toMatchObject({ fix: "reconnect", severity: "block" });
    expect((await done(link.reconnect({ connectionId }))).connectionId).toBe(connectionId);
    expect((await loadConnections()).cards.find((c) => c.platform === "meta")!).toMatchObject({ state: "connected", account: { pixel: { id: "123456789012345" } } });
    await done(link.disconnect({ connectionId }));
    expect((await loadConnections()).cards.find((c) => c.platform === "meta")!.state).toBe("not_connected");
    const { data: secret } = await admin.rpc("read_connection_secret", { p_connection: connectionId });
    expect(secret).toBe("removed");
    expect((await done(link.connectDemo({ platform: "meta" }))).connectionId).toBe(connectionId);
    expect((await loadOnboarding()).step).toBe("first_campaign");
  });

  it("saves creative settings and a mood board", async () => {
    await done(act.saveCreativeSettings({ wordsToAvoid: ["cheap"], toneBold: 70 }));
    await done(act.saveCreativeSettings({ ownPhotosOnly: true }));
    const { picks } = await done(act.searchMoodboard({ query: "calm product photo" }));
    expect(picks.length).toBeGreaterThan(0);
    await done(act.saveMoodboard({ picks: [{ referenceId: picks[0]!.id, title: picks[0]!.title, summary: picks[0]!.summary }] }));
    expect((await loadBrandCard()).view!.settings).toMatchObject({ wordsToAvoid: ["cheap"], toneBold: 70, ownPhotosOnly: true, moodboard: [{ referenceId: picks[0]!.id }] });
  });
});
