import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { ActionResult, WorkspaceAccess } from "@/server/contract.ts";
import { must, ok } from "@/server/db.ts";
import { putMedia } from "@/server/media.ts";
import * as act from "@/server/brand/actions.ts";
import { brandContext } from "@/server/brand/context.ts";
import { isOwnPage } from "@/server/brand/described.ts";
import { loadBrandCard, loadOnboarding } from "@/server/brand/loaders.ts";
import { plainSteps } from "@/server/brand/runners.ts";
import { scanBrand } from "@/server/brand/scan.ts";
import { admin, hasLocalDb, makePerson, type Person } from "../support/db.ts";
import { answers } from "./answers.ts";
import { removeAll } from "./cleanup.ts";

vi.stubEnv("INTEGRATION_DOUBLES", "1");
const sent: { name: string; data: Record<string, unknown> }[] = [];
let me: Person;

vi.mock("@/server/integrations.ts", async () => ({ integrationsFor: (await import("./support.ts")).integrationsFor }));
vi.mock("@/inngest/client.ts", async (real) => ({ ...(await real<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("next/server", async (real) => ({ ...(await real<object>()), after: (run: () => unknown) => { void run(); } }));
vi.mock("@/server/access.ts", () => ({
  requireWorkspace: async (): Promise<WorkspaceAccess> => {
    const workspace = must(await admin.from("workspaces").select("*").eq("id", me.workspaceId).single());
    const brand = ok(await admin.from("brands").select("*").eq("workspace_id", me.workspaceId).order("created_at", { ascending: false }).limit(1).maybeSingle());
    return { user: { id: me.id, email: me.email }, workspace, role: "owner", brand };
  },
}));
const done = async <T>(r: Promise<ActionResult<T>>): Promise<T> => { const x = await r; if (!x.ok) throw new Error(x.error.message); return x.data; };
const refused = async (r: Promise<ActionResult<unknown>>) => { const x = await r; if (x.ok) throw new Error("Expected a refusal"); return x.error; };

const LINK = "https://instagram.com/beas.bread", WORDS = "Sourdough classes for beginners in my kitchen in Leeds. Three hours, six people, £45 each, and everyone takes a loaf home.";
const told = { name: "Bea's Bread Club", offer: WORDS, link: "instagram.com/beas.bread" };

describe("whose page it is", () => {
  it("only counts someone's own address on a shared site as theirs", () => {
    const own = { url: LINK, described: { name: "Bea", offer: WORDS, at: "2026-01-01" } };
    expect([isOwnPage("https://instagram.com/beas.bread/reels", own), isOwnPage("https://www.instagram.com/someone.else", own), isOwnPage("https://instagram.com/beas.breadmaker", own)]).toEqual([true, false, false]);
    expect(isOwnPage("https://blog.shop.com/a", { url: "https://shop.com", described: null })).toBe(true);
  });
});

describe.skipIf(!hasLocalDb)("a brand without a website", () => {
  const before = { ...answers };
  beforeAll(async () => {
    me = await makePerson("brand-told");
    const fact = (kind: string, text: string) => ({ sourceUrl: LINK, quote: null, kind, text, value: null, rating: null, attribution: null, productName: null });
    answers.brand_card = (() => ({ name: "Leeds Sourdough School", whatTheySell: "Sourdough classes for beginners.", whoItsFor: ["Beginners in Leeds"], oneLiner: "Sourdough classes for beginners in a Leeds kitchen.", voice: { examples: ["everyone takes a loaf home"], adjectives: ["warm"], summary: "Plain.", do: [], dont: [] }, colors: [], fonts: [], languages: ["en"], countries: ["gb"], industry: "other", people: [], toCheck: [] })) as unknown as (typeof answers)["brand_card"];
    answers.offer_extract = (() => ({ products: [
      { name: "Sourdough classes", kind: "service", description: "Three hours for six people.", price: 45, currency: "GBP", priceText: "£45", url: null, category: null, features: [], imageUrls: [], bestSeller: false },
      { name: "Pizza night", kind: "service", description: "Made up.", price: 60, currency: "GBP", priceText: "£60", url: null, category: null, features: [], imageUrls: [], bestSeller: false },
    ], offers: [], terms: [] })) as unknown as (typeof answers)["offer_extract"];
    answers.facts_extract = (() => ({ facts: [fact("benefit", "Everyone takes a loaf home"), fact("number", "Six people in each class"), fact("number", "Rated 4.9 by 300 bakers")] })) as unknown as (typeof answers)["facts_extract"];
  });
  beforeEach(() => { sent.length = 0; });
  afterAll(async () => { Object.assign(answers, before); await removeAll(me?.workspaceId); });

  it("says plainly what is missing", async () => {
    expect(await refused(act.describeBrand({ ...told, name: " " }))).toMatchObject({ field: "name" });
    expect(await refused(act.describeBrand({ ...told, offer: "Bread" }))).toMatchObject({ field: "offer", message: expect.stringMatching(/little more/) });
    expect(await refused(act.describeBrand({ ...told, link: "my insta" }))).toMatchObject({ field: "link", message: expect.stringMatching(/does not look like a link/) });
    expect(await refused(act.describeBrand({ ...told, link: "@beas.bread" }))).toMatchObject({ field: "link" });
    expect(await refused(act.describeBrand({ ...told, link: "http://192.168.1.4" }))).toMatchObject({ field: "link" });
    expect(await refused(act.readDescription({}))).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it("waits for the photos, then builds the same card from the person's own words", async () => {
    const { brandId, started } = await done(act.describeBrand({ ...told, photos: 1 }));
    expect([started, sent.length]).toEqual([false, 0]);
    // Someone who leaves before the photos are in can still finish from the card
    expect((await loadBrandCard()).view).toMatchObject({ status: "failed", reason: expect.stringMatching(/photos/), described: { name: told.name, offer: WORDS } });
    const bytes = await sharp({ create: { width: 900, height: 900, channels: 3, background: "#c2452d" } }).jpeg().toBuffer();
    const { path } = await putMedia({ workspaceId: me.workspaceId, brandId, folder: "uploads", bytes, mime: "image/jpeg" });
    must(await admin.from("brand_assets").insert({ workspace_id: me.workspaceId, brand_id: brandId, kind: "photo", storage_path: path, mime: "image/jpeg", width: 900, height: 900 }).select("id").single());
    await done(act.readDescription({}));
    expect(sent).toEqual([{ name: "brand/scan.requested", data: { workspaceId: me.workspaceId, brandId, url: LINK, refresh: false } }]);

    const asked: string[] = [];
    const result = await scanBrand({ workspaceId: me.workspaceId, brandId, url: LINK, refresh: false }, plainSteps({ onSend: (n) => { asked.push(n); } }));
    expect(result).toMatchObject({ status: "ready", reason: null, pages: 1, products: 1, facts: 2 });
    expect(asked).toEqual(["brand/market.requested"]);
    const { view } = await loadBrandCard();
    expect(view).toMatchObject({ status: "ready", cardReady: true, name: told.name, url: LINK });
    expect(view!.card.colors[0]!.hex).toMatch(/^#c[0-9a-f]4[0-9a-f]2[0-9a-f]$/i);
    expect(view!.products).toMatchObject([{ name: "Sourdough classes", price: 45, currency: "GBP" }]);
    // Nothing that is not in the person's words, and no page named as a source that was never read
    expect(view!.facts.map((f) => [f.text, f.sourceUrl, f.source]).sort()).toEqual([["Everyone takes a loaf home", null, "user"], ["Six people in each class", null, "user"]]);
    expect((await brandContext(me.workspaceId, brandId)).text).toContain("No website");
    expect((await loadOnboarding())).toMatchObject({ step: "card" });
  });

  it("keeps the card while the weekly check only looks at the market", async () => {
    const { id } = (await loadBrandCard()).view!, asked: string[] = [];
    await scanBrand({ workspaceId: me.workspaceId, brandId: id, url: LINK, refresh: true }, plainSteps({ onSend: (n) => { asked.push(n); } }));
    expect(asked).toEqual(["brand/market.requested"]);
    expect((await loadBrandCard()).view).toMatchObject({ status: "ready", name: told.name, lastReadAt: expect.any(String) });
  });

  it("changes with new words, keeps what is still true and what the person typed, and starts over for a real website", async () => {
    const first = (await loadBrandCard()).view!;
    await done(act.saveFact({ kind: "benefit", text: "Flour from a mill nearby" }));
    const six = first.facts.find((f) => f.text.startsWith("Six"))!.id, texts = async () => (await loadBrandCard()).view!.facts.map((f) => f.text).sort();
    const campaign = must(await admin.from("campaigns").insert({ workspace_id: me.workspaceId, brand_id: first.id, name: "Classes", goal: "sales" }).select("id").single());
    const group = must(await admin.from("audience_groups").insert({ workspace_id: me.workspaceId, campaign_id: campaign.id, name: "Beginners", description: "New to baking", brief: {}, targeting: {}, panel_key: "told" }).select("id").single());
    must(await admin.from("ads").insert({ workspace_id: me.workspaceId, brand_id: first.id, campaign_id: campaign.id, group_id: group.id, name: "A", format: "image", fact_ids: [six] }).select("id").single());
    const { brandId } = await done(act.describeBrand({ ...told, offer: WORDS.replace("six people", "eight people") }));
    expect(brandId).toBe(first.id);
    expect(await texts()).toEqual(["Everyone takes a loaf home", "Flour from a mill nearby"]);
    // The ad can still show what it was built on, and the fact comes back when the words do
    expect(must(await admin.from("facts").select("active").eq("id", six).single()).active).toBe(false);
    await done(act.describeBrand({ ...told, offer: `${WORDS} Bring an apron.` }));
    await scanBrand({ workspaceId: me.workspaceId, brandId, url: LINK, refresh: false }, plainSteps());
    expect(await texts()).toEqual(["Everyone takes a loaf home", "Flour from a mill nearby", "Six people in each class"]);
    expect(await done(act.startScan({ url: "kestrel-bottles.com" }))).not.toEqual({ brandId: first.id });
    expect((await loadBrandCard()).view).toMatchObject({ described: null, host: "kestrel-bottles.com" });
  });
});
