import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { must } from "@/server/db.ts";
import { brandContext } from "@/server/brand/context.ts";
import { withCorrection } from "@/server/brand/corrections.ts";
import { mapMarket, marketOf } from "@/server/brand/market.ts";
import { productMeta } from "@/server/brand/offers.ts";
import { plainSteps } from "@/server/brand/runners.ts";
import { scanBrand } from "@/server/brand/scan.ts";
import { patchBrand } from "@/server/brand/store.ts";
import { gatherVoices } from "@/server/brand/voice.ts";
import { admin, hasLocalDb, makePerson, type Person } from "../support/db.ts";
import { removeAll } from "./cleanup.ts";

vi.mock("@/server/integrations.ts", async () => ({ integrationsFor: (await import("./support.ts")).integrationsFor }));

const URL_ = "https://kestrel-bottles.com";
let me: Person;
let brandId: string;

describe.skipIf(!hasLocalDb)("from a website to a brand, a market and buyers", () => {
  beforeAll(async () => {
    me = await makePerson("brand-scan");
    brandId = must(await admin.from("brands").insert({ workspace_id: me.workspaceId, url: URL_ }).select("id").single()).id;
  });
  afterAll(() => removeAll(me?.workspaceId));
  const b = () => ({ workspaceId: me.workspaceId, brandId });
  const brand = async () => must(await admin.from("brands").select("*").eq("id", brandId).single());

  it("reads the site, saves the card and asks for the market", async () => {
    const sent: string[] = [];
    const steps = plainSteps({ pauseMs: 5, onSend: (name) => { sent.push(name); } });
    const result = await scanBrand({ ...b(), url: URL_, refresh: false }, steps);
    expect(result.pages).toBeGreaterThanOrEqual(6);
    expect(sent).toEqual(["brand/market.requested"]);
    const row = await brand();
    expect(row.scan_error).toBeNull();
    expect(row.status).toBe("ready");
    expect(row.name).toBe("Kestrel");
    expect(row.card).toMatchObject({ oneLiner: expect.stringContaining("repair"), countries: ["US"], logoAssetId: expect.any(String), people: [{ name: "Ana Ruiz", consent: false }] });
    expect(row.positioning).toMatchObject({ priceTier: "mid", searchCategory: "steel water bottle" });
    expect(row.design_profile).toBeTruthy();
    expect(new Date(row.next_scan_at!).getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    const pages = must(await admin.from("web_pages").select("*").eq("brand_id", brandId));
    expect(pages.every((p) => p.content_hash && p.markdown)).toBe(true);
    const progress = must(await admin.from("progress_events").select("step, label, status").eq("subject_id", brandId).order("id"));
    expect(progress.at(-1)).toMatchObject({ step: "scan", status: "done" });
    expect(progress.filter((p) => p.status === "failed")).toEqual([]);
  });

  it("never takes the brand's own copy for a buyer's words", async () => {
    const own = (await gatherVoices(b(), { searchCategory: "steel water bottle", problemSearches: [] } as unknown as Parameters<typeof gatherVoices>[1], [])).filter((s) => s.type === "own_reviews");
    expect(own.length).toBeGreaterThan(0);
    const reviewPages = must(await admin.from("web_pages").select("url").eq("brand_id", brandId).eq("kind", "reviews")).map((p) => p.url);
    const quotes = must(await admin.from("facts").select("quote").eq("brand_id", brandId).eq("kind", "review")).map((f) => `"${f.quote}"`);
    for (const s of own.filter((x) => !reviewPages.includes(x.url))) expect(s.text.split("\n").every((l) => quotes.includes(l))).toBe(true);
  });

  it("keeps only products, prices and facts that are on the pages", async () => {
    const products = must(await admin.from("products").select("*").eq("brand_id", brandId));
    expect(products.map((p) => p.name).sort()).toEqual(["15% off for workplaces", "The Everyday Bottle", "Two-Tier Lunch Box"]);
    const bottle = products.find((p) => p.name === "The Everyday Bottle")!;
    expect([Number(bottle.price), bottle.currency]).toEqual([34, "USD"]);
    expect(productMeta(products.find((p) => p.name === "Two-Tier Lunch Box")!).features).toEqual(["Two levels"]);
    const facts = must(await admin.from("facts").select("*").eq("brand_id", brandId));
    const texts = facts.map((f) => f.text);
    expect(texts).toContain("10-year guarantee on the steel body");
    expect(texts).toContain("Free delivery over $50");
    expect(texts.some((t) => /best bottle|250,000|24 hours/.test(t))).toBe(false);
    expect(facts.every((f) => f.source_url?.startsWith(URL_) && f.embedding)).toBe(true);
  });

  it("finds competitors, buyers' words, gaps and buyer groups", async () => {
    const result = await mapMarket(b(), plainSteps());
    expect(result).toMatchObject({ competitors: 2, reason: null });
    const competitors = must(await admin.from("competitors").select("*").eq("brand_id", brandId).order("name"));
    expect(competitors.map((c) => [c.name, c.status])).toEqual([["Coldwell", "ready"], ["Trailpour", "ready"]]);
    expect(competitors[0]!.card).toMatchObject({ pricePoints: ["Classic 24 oz $45"] });
    expect(marketOf(await brand())!.gaps).toHaveLength(1);
    const phrases = must(await admin.from("phrases").select("*").eq("brand_id", brandId));
    expect(phrases.map((p) => [p.text, p.source_type]).sort()).toEqual([["I have thrown away so many bottles because of the lid.", "own_reviews"], ["I just want something that does not leak in my laptop bag", "community"]]);
    const personas = must(await admin.from("personas").select("*").eq("brand_id", brandId));
    expect(personas).toHaveLength(3);
    const first = personas.find((p) => p.name.startsWith("Commuters"))!;
    expect(first.brief).toMatchObject({ phrases: ["I just want something that does not leak in my laptop bag"] });
    expect(first.targeting).toMatchObject({ communities: ["bikecommuting"] });
    expect(phrases.find((p) => p.text.includes("laptop"))!.persona_id).toBe(first.id);
  });

  it("describes the brand the same way every time", async () => {
    const [a, c] = [await brandContext(me.workspaceId, brandId), await brandContext(me.workspaceId, brandId)];
    expect(a.text).toBe(c.text);
    expect(a.text).toContain("Kestrel");
    expect(a.text.length).toBeGreaterThan(1200);
    await expect(brandContext("00000000-0000-4000-8000-000000000000", brandId)).rejects.toThrow();
  });

  it("keeps the person's edits through a later reading, and tells them what changed at a competitor", async () => {
    await patchBrand(me.workspaceId, brandId, (row) => withCorrection(row, "card.oneLiner", "Bottles for life.", me.id));
    const lunch = must(await admin.from("products").select("*").eq("brand_id", brandId).eq("name", "Two-Tier Lunch Box").single());
    await admin.from("products").update({ active: false, meta: { ...productMeta(lunch), removed: true } }).eq("id", lunch.id);
    await admin.from("web_pages").update({ content_hash: "old" }).eq("brand_id", brandId);
    const rival = must(await admin.from("competitors").select("*").eq("brand_id", brandId).eq("name", "Coldwell").single());
    await admin.from("competitors").update({ snapshot: { ...(rival.snapshot as object), pages: [], card: { ...(rival.card as object), pricePoints: ["Classic 24 oz $45", "Sale $39"] } } }).eq("id", rival.id);
    await scanBrand({ ...b(), url: URL_, refresh: true }, plainSteps({ pauseMs: 5 }));
    const row = await brand();
    expect(row.card).toMatchObject({ oneLiner: "Bottles for life." });
    expect(row.corrections).toMatchObject({ "card.oneLiner": { was: expect.stringContaining("repair") } });
    expect(must(await admin.from("products").select("active").eq("id", lunch.id).single()).active).toBe(false);
    const again = await mapMarket(b(), plainSteps());
    expect(again.personas).toBe(3);
    const insights = must(await admin.from("insights").select("*").eq("brand_id", brandId));
    expect(insights).toHaveLength(1);
    expect(insights[0]).toMatchObject({ kind: "market_change", what: "Coldwell cut the Classic 24 oz to $39." });
    const told = must(await admin.from("notifications").select("*").eq("workspace_id", me.workspaceId).eq("kind", "market_change"));
    expect(told).toHaveLength(1);
  });
});
