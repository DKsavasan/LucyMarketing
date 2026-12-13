import { createHash } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { must, ok } from "@/server/db.ts";
import type { Insert, Row } from "@marketone/core/db";
import { createIntegrations, type Integrations } from "@marketone/integrations";
import { isPhysical, photoSearch } from "@/server/brand/physical.ts";
import { looksSame } from "@/server/brand/images.ts";
import { likelyFirst } from "@/server/brand/offers.ts";
import { askForPhotos, planPhotos } from "@/server/brand/photo-state.ts";
import { ensureProductPhotos } from "@/server/brand/product-photos.ts";
import { addressesOf, pageNamed, pictureKey, shotsOf } from "@/server/brand/product-shots.ts";
import { createDeps } from "@/server/deps.ts";
import { putMedia } from "@/server/media.ts";
import { admin, hasLocalDb, makePerson, type Person } from "../support/db.ts";
import { removeAll } from "./cleanup.ts";

const asked = vi.hoisted(() => ({ pages: [] as string[], sent: [] as { name: string; id?: string }[], pictures: [] as string[], verdicts: ((): string[] => []) as (round: number) => string[], rounds: 0, broken: false, gone: [] as string[] }));
vi.mock("@/server/demo/doubles.ts", () => ({ doubles: () => true, doubled: () => false }));
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: vi.fn(async (name: string, _data: unknown, o?: { id?: string }) => { asked.sent.push({ name, id: o?.id }); }) }));
vi.mock("@/server/integrations.ts", () => ({
  integrationsFor: async (id: string): Promise<Integrations> => {
    const ai = createIntegrations({ doubles: true } as Parameters<typeof createIntegrations>[0], createDeps(id), { llm: { overrides: { product_photos: (c: { vars: Record<string, string> }) => { const said = asked.verdicts(++asked.rounds); return { pictures: Array.from({ length: Number(c.vars.count) }, (_, i) => ({ number: i + 1, verdict: said[i] ?? "pass" })) }; } } } });
    return { ...ai, firecrawl: { ...ai.firecrawl, scrape: async (i) => { asked.pages.push(i.url); if (asked.broken) throw new Error("the page did not open"); return ai.firecrawl.scrape(i); } } };
  },
}));
/** Every address has its own picture, so two of them never look alike by accident. */
const picture = async (seed: string) => {
  const greys = Buffer.concat([0, 1, 2].map((i) => createHash("sha256").update(`${seed}${i}`).digest())).subarray(0, 72);
  return new Uint8Array(await sharp(greys, { raw: { width: 9, height: 8, channels: 1 } }).resize(900, 800, { kernel: "nearest" }).toColourspace("srgb").jpeg().toBuffer());
};
vi.mock("@/server/brand/images.ts", async (original) => ({ ...(await original<object>()), downloadImage: async (url: string) => { asked.pictures.push(url); if (asked.gone.some((g) => url.includes(g))) throw new Error("no such picture"); return picture(url); } }));

const p = (name: string, o: Partial<Row<"products">> = {}) => ({ id: name, kind: "product", name, category: null, meta: {}, ...o });
const page = (o: Partial<Parameters<typeof shotsOf>[0]>) => ({ url: "https://shop.example/p/trail-shoe-gtx", markdown: "# Trail Shoe GTX", images: [], products: [], socialImage: null, ...o });
const want = { name: "Trail Shoe GTX", url: "https://shop.example/p/trail-shoe-gtx", brandName: "Shop", others: ["Trail Shoe", "Rain Jacket"] };

describe("what can be photographed", () => {
  it.each([["Trail Shoe GTX", "product", true], ["Golf course towel", "product", true], ["Sourdough masterclass", "product", false], ["Lightroom presets", "product", false], ["Gift card", "product", false], ["Boiler repair", "service", false], ["Team plan", "plan", false], ["20% off", "offer", false]])("%s, a %s: %s", (name, kind, yes) => expect(isPhysical(p(name, { kind }), { businessModel: "online_shop" })).toBe(yes));
  it("never asks a software company for photos", () => expect(isPhysical(p("Invoice Pro"), { businessModel: "software" })).toBe(false));
});

describe("the pictures on a product's page", () => {
  it("takes the product in any colour and leaves out other products, charts, badges and buyers' pictures", () => {
    const found = shotsOf(page({ markdown: [
      "![Trail Shoe GTX in black](https://cdn.example/trail-shoe-gtx-black.jpg)", "# Trail Shoe GTX", "![Trail Shoe GTX in sand](https://cdn.example/trail-shoe-gtx-sand.jpg)", "![Size chart](https://cdn.example/trail-shoe-gtx-size-chart.jpg)", "![Free returns badge](https://cdn.example/badge-returns.png)",
      "![](https://cdn.okendo.io/trail-shoe-gtx-1.jpg)", "## You may also like", "[![Rain Jacket](https://cdn.example/rain-jacket.jpg)](https://shop.example/p/rain-jacket)", "[![Trail Shoe](https://cdn.example/trail-shoe.jpg)](https://shop.example/p/trail-shoe)",
    ].join("\n\n") }), want).map((s) => s.url.split("/").at(-1));
    expect(found).toEqual(["trail-shoe-gtx-black.jpg", "trail-shoe-gtx-sand.jpg"]);
  });
  it("trusts what the page's code lists, and only guesses for a picture without a name", () => {
    const found = shotsOf(page({ markdown: "# Trail Shoe GTX\n\n![](https://cdn.example/a81f.jpg)", products: [{ title: "Trail Shoe GTX", images: [{ url: "https://cdn.example/0001.jpg" }] }] as never }), want);
    expect(found).toMatchObject([{ url: "https://cdn.example/0001.jpg", sure: true }, { url: "https://cdn.example/a81f.jpg", sure: false }]);
  });
  it("knows one picture under several addresses and asks for the largest", () => {
    expect(pictureKey("https://a.example/files/shoe_300x.jpg?v=1")).toBe(pictureKey("https://b.example/files/shoe.jpg?v=2&width=90"));
    expect(addressesOf("https://a.example/files/shoe_300x300.jpg?width=300")).toEqual(["https://a.example/files/shoe.jpg", "https://a.example/files/shoe_300x300.jpg", "https://a.example/files/shoe_300x300.jpg?width=300"]);
    expect(addressesOf("https://a.example/image/cache/catalog/pans/pan-375x375.jpg")[0]).toBe("https://a.example/image/catalog/pans/pan.jpg");
    expect(addressesOf("https://a.example/media/catalog/product/cache/0a1b2c/p/a/pan.jpg")[0]).toBe("https://a.example/media/catalog/product/p/a/pan.jpg");
    const linked = page({ markdown: "# Trail Shoe GTX\n\n[![Trail Shoe GTX](https://cdn.example/small/trail-shoe-gtx.jpg)](https://cdn.example/large/trail-shoe-gtx.jpg)" });
    expect(shotsOf(linked, want).map((s) => s.url)).toEqual(["https://cdn.example/large/trail-shoe-gtx.jpg"]);
    const folder = page({ markdown: "# Trail Shoe GTX", images: ["https://cdn.example/trail-shoe/IMG_01.jpg", "https://cdn.example/other/IMG_02.jpg"] });
    expect(shotsOf(folder, want)).toEqual([{ url: "https://cdn.example/trail-shoe/IMG_01.jpg", alt: null, sure: false }]);
  });
  it("count as repeats only when outline and greys match", () => {
    const outline = "0030303030303010", front = outline + "c".repeat(64), back = outline + "c".repeat(32) + "8".repeat(32);
    expect([looksSame(front, outline + "d".repeat(64)), looksSame(front, back), looksSame(front, outline), looksSame(front, "ffffffffffffffff" + "c".repeat(64))]).toEqual([true, false, true, false]);
  });
  it("finds the page named after a product", () => expect(pageNamed("Trail Shoe GTX", ["https://s.example/p/trail-shoe", "https://s.example/p/trail-shoe-gtx-kids", "https://s.example/p/trail-shoe-gtx-4711"])).toBe("https://s.example/p/trail-shoe-gtx-4711"));
});

it("saves the photos of what will probably be advertised first", () => {
  const products = [{ id: "plain", url: "/list", best_seller: false }, { id: "listed", url: "/list", best_seller: false }, { id: "page", url: "/page", best_seller: false }, { id: "best", url: "/list", best_seller: true }, { id: "sold", url: null, best_seller: false }];
  const shots = [null, "plain", "listed", "page", "best", "sold"].map((productId) => ({ url: String(productId), productId, alt: null }));
  expect(likelyFirst(shots, products, { sold: new Set(["sold"]), proven: new Set(["listed"]), pages: new Set(["/page", "/list"]) }).map((s) => s.url)).toEqual(["sold", "best", "page", "listed", "plain", "null"]);
});

describe.skipIf(!hasLocalDb)("the photos of one product", () => {
  let me: Person, n = 0;
  const campaigns = new Map<string, string>();
  beforeAll(async () => { me = await makePerson("product-photos"); });
  afterAll(() => removeAll(me?.workspaceId));
  beforeEach(() => { Object.assign(asked, { pages: [], sent: [], pictures: [], verdicts: () => [], rounds: 0, broken: false, gone: [] }); });

  async function shop(product: Partial<Insert<"products">> = {}, brand: Partial<Insert<"brands">> = {}, o: { scanned?: boolean } = {}) {
    const url = `https://shop-${++n}.example`, own = { workspace_id: me.workspaceId };
    const { id: brandId } = must(await admin.from("brands").insert({ ...own, url, name: "Kestrel", status: "ready", positioning: { businessModel: "online_shop" }, ...brand }).select("id").single());
    const { id: productId } = must(await admin.from("products").insert({ ...own, brand_id: brandId, name: "The Everyday Bottle", kind: "product", url: `${url}/products/everyday-bottle`, ...product }).select("id").single());
    ok(await admin.from("products").insert({ ...own, brand_id: brandId, name: "Two-Tier Lunch Box", kind: "product", url: `${url}/products/lunch-box` }));
    // The scan has read the product's page for its price and facts, unless a test says otherwise
    if (o.scanned !== false) ok(await admin.from("web_pages").insert({ ...own, brand_id: brandId, url: `${url}/products/everyday-bottle`, kind: "product", markdown: "The Everyday Bottle" }));
    const { id: campaignId } = must(await admin.from("campaigns").insert({ ...own, brand_id: brandId, name: "Test", goal: "sales", status: "plan_ready", currency: "GBP", product_id: productId }).select("id").single());
    campaigns.set(productId, campaignId);
    return { workspaceId: me.workspaceId, brandId, productId, campaignId };
  }
  type Job = Awaited<ReturnType<typeof shop>>;
  const photos = async (j: Job) => must(await admin.from("brand_assets").select("*").eq("brand_id", j.brandId).order("created_at"));
  const lines = async (j: Job) => must(await admin.from("progress_events").select("label, status").eq("subject_id", j.campaignId).eq("step", "photos").order("id"));
  const found = async (j: Job) => photoSearch(must(await admin.from("products").select("meta").eq("id", j.productId).single()))?.state;
  async function keep(j: Job, seed: string, o: Partial<Insert<"brand_assets">> = {}) {
    const { path } = await putMedia({ workspaceId: j.workspaceId, brandId: j.brandId, folder: "photos", bytes: await picture(seed), mime: "image/jpeg" });
    return must(await admin.from("brand_assets").insert({ workspace_id: j.workspaceId, brand_id: j.brandId, kind: "product_photo", product_id: j.productId, storage_path: path, mime: "image/jpeg", width: 900, height: 800, ...o }).select("id").single()).id;
  }

  it("come from its own page, once, and the plan shows them", async () => {
    const job = await shop();
    expect((await planPhotos(job))?.state).toBe("reading");
    expect(await ensureProductPhotos(job)).toEqual({ physical: true, photos: 3 });
    const saved = await photos(job);
    expect(saved.map((a) => a.source_url?.split("/").at(-1))).toEqual(["everyday-bottle-forest.jpg", "everyday-bottle-sand.jpg", "everyday-bottle-slate.jpg"]);
    expect(saved.every((a) => a.product_id === job.productId && a.kind === "product_photo" && a.storage_path)).toBe(true);
    expect(await lines(job)).toEqual([{ label: "Getting photos of The Everyday Bottle from your website", status: "running" }, { label: "Saved 3 photos of The Everyday Bottle", status: "done" }]);
    await ensureProductPhotos(job);
    expect(asked.pages).toHaveLength(1);
    const plan = await planPhotos(job);
    expect([plan?.state, plan?.pictures.length]).toEqual(["ready", 3]);
  });

  it("bring the price along when the scan never got to that page", async () => {
    const job = await shop({ name: "Everyday Bottle" }, {}, { scanned: false });
    await keep(job, "one"); await keep(job, "two");
    expect(await ensureProductPhotos(job)).toEqual({ physical: true, photos: 2 });
    expect(asked.pages).toHaveLength(1);
    const products = must(await admin.from("products").select("id, name, price, currency").eq("brand_id", job.brandId).eq("active", true).eq("kind", "product"));
    expect(products.filter((x) => /everyday/i.test(x.name))).toEqual([{ id: job.productId, name: "Everyday Bottle", price: expect.any(Number), currency: expect.any(String) }]);
    await ensureProductPhotos(job);
    expect(asked.pages).toHaveLength(1);
  });

  it("are read once when the plan and the ads ask at the same moment", async () => {
    const job = await shop();
    const both = await Promise.all([ensureProductPhotos(job), ensureProductPhotos(job)]);
    expect(both).toEqual([{ physical: true, photos: 3 }, { physical: true, photos: 3 }]);
    expect(asked.pages).toHaveLength(1);
    expect(await photos(job)).toHaveLength(3);
  });

  it("leave out what shows something else, also among the ones the website scan saved", async () => {
    const job = await shop();
    const ids = [await keep(job, "a"), await keep(job, "b"), await keep(job, "c")];
    asked.verdicts = () => ["pass", "graphic", "pass"];
    expect(await ensureProductPhotos(job)).toEqual({ physical: true, photos: 2 });
    expect((await photos(job)).filter((a) => !a.usable).map((a) => a.id)).toEqual([ids[1]]);
    expect(asked.pages).toHaveLength(0);
  });

  it("make way for better ones when none of the saved ones shows the product", async () => {
    const job = await shop();
    const wrong = [await keep(job, "x"), await keep(job, "y")];
    asked.verdicts = (round) => (round === 1 ? ["other_product", "other_product"] : []);
    const r = await ensureProductPhotos(job), all = await photos(job);
    expect(r.photos).toBeGreaterThan(0);
    expect(all.filter((a) => !a.usable).map((a) => a.id).sort()).toEqual([...wrong].sort());
    expect(asked.pages).toHaveLength(1);
  });

  it("are missing without a page or a picture, which the plan says and a photo of the owner's own puts right", async () => {
    const job = await shop({ url: null, name: "Copper Kettle" });
    expect(await ensureProductPhotos(job)).toEqual({ physical: true, photos: 0 });
    expect([await found(job), (await planPhotos(job))?.state, asked.pages.length]).toEqual(["none", "missing", 0]);
    expect((await lines(job)).at(-1)).toEqual({ label: "No photo of Copper Kettle found, so the ads will not show it", status: "done" });
    await askForPhotos(job);
    expect(asked.sent).toEqual([]);
    const id = await keep(job, "mine", { meta: { uploadedBy: me.id } });
    expect(await ensureProductPhotos(job)).toEqual({ physical: true, photos: 1 });
    expect(await planPhotos(job)).toMatchObject({ state: "ready", pictures: [{ id }] });
  });

  it("are looked for again after a page that did not open", async () => {
    const job = await shop();
    asked.broken = true;
    expect((await ensureProductPhotos(job)).photos).toBe(0);
    expect([await found(job), (await planPhotos(job))?.state]).toEqual(["failed", "missing"]);
    await askForPhotos(job); await askForPhotos(job);
    expect(new Set(asked.sent.map((s) => s.id)).size).toBe(1);
    asked.broken = false;
    expect((await ensureProductPhotos(job)).photos).toBe(3);
  });

  it("are waited for while the website scan is saving them", async () => {
    const job = await shop(), line = (step: string, status: string) => admin.from("progress_events").insert({ workspace_id: job.workspaceId, subject_type: "brand", subject_id: job.brandId, step, label: step, status }).then(ok);
    await line("scan", "running"); await line("photos", "running");
    const looking = ensureProductPhotos(job);
    await new Promise((r) => setTimeout(r, 900));
    expect(asked.pages).toHaveLength(0);
    await keep(job, "one"); await keep(job, "two"); await line("photos", "done");
    expect(await looking).toEqual({ physical: true, photos: 2 });
    expect(asked.pages).toHaveLength(0);
  });

  it("are never asked for when there is nothing to photograph", async () => {
    const job = await shop({ kind: "service", name: "Bottle engraving" });
    expect(await ensureProductPhotos(job)).toEqual({ physical: false, photos: 0 });
    await askForPhotos(job);
    expect([await planPhotos(job), asked.pages.length, asked.sent.length, (await lines(job)).length]).toEqual([null, 0, 0, 0]);
  });

  it("are the person's own when there is no website", async () => {
    const job = await shop({ url: null }, { described: { name: "Kestrel", offer: "Steel bottles I make at home.", at: new Date().toISOString() } });
    const mine = { product_id: null, kind: "photo", meta: { uploadedBy: me.id } };
    const ids = [await keep(job, "bottle", mine), await keep(job, "garden", mine)];
    expect((await planPhotos(job))?.state).toBe("ready");
    asked.verdicts = () => ["pass", "no_product"];
    expect(await ensureProductPhotos(job)).toEqual({ physical: true, photos: 1 });
    expect((await photos(job)).map((a) => [a.id, a.product_id])).toEqual([[ids[0], job.productId], [ids[1], null]]);
    expect(asked.pages).toHaveLength(0);
  });

  it("belong to one workspace only", async () => {
    const job = await shop();
    expect(await ensureProductPhotos({ ...job, workspaceId: "00000000-0000-4000-8000-000000000000" })).toEqual({ physical: false, photos: 0 });
    expect(await planPhotos({ ...job, workspaceId: "00000000-0000-4000-8000-000000000000" })).toBeNull();
  });
});
