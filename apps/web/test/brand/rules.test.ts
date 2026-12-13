import { describe, expect, it } from "vitest";
import { roundSteps, whatItBuys, type PlatformCost } from "@/server/brand/budgets.ts";
import { applies } from "@/server/brand/connections.ts";
import { correctionsOf, withCorrection, withoutCorrection, withScraped } from "@/server/brand/corrections.ts";
import { firstLook, fontName, nameFrom, toHex } from "@/server/brand/first-look.ts";
import { largestImageUrl } from "@/server/brand/images.ts";
import { checkedProducts, mergeProducts, structuredProducts } from "@/server/brand/offers.ts";
import { isOwnSite } from "@/server/brand/competitors.ts";
import { withKnownNumbers } from "@/server/brand/market.ts";
import { rankPlatforms } from "@/server/brand/recommend.ts";
import { inChunks, isSupported, readable, tidyMarkdown } from "@/server/brand/text.ts";
import { plainPick } from "@/server/brand/pages.ts";
import { cleanUrl, pageKey, publicSiteUrl, sameSite } from "@/server/brand/urls.ts";
import type { BrandRow } from "@/server/brand/store.ts";

describe("evidence", () => {
  const page = "Rated 4.7 out of 5 from 1,284 reviews. Handmade in Braga by a family factory since 2019.";
  it.each([
    [{ text: "Rated 4.7 out of 5 by 1,284 buyers", quote: null }, true], [{ text: "Rated 4.9 out of 5", quote: null }, false], [{ text: "Made in a family factory in Braga", quote: null }, true],
    [{ text: "Loved by professional athletes worldwide", quote: null }, false], [{ text: "Reviews are good", quote: "from 1,284 reviews" }, true], [{ text: "Reviews are good", quote: "the best reviews anywhere" }, false],
  ])("%o is %s", (claim, ok) => expect(isSupported(claim, page)).toBe(ok));
  it("reads a quote that runs across a link, and drops repeated menus", () => {
    expect(readable("Buy [a lid](https://x.com/lid), not a ![](https://x.com/i.png) bottle")).toBe("Buy a lid, not a bottle");
    const menu = "[Shop everything we make today](/shop)";
    expect(tidyMarkdown(`${menu}\n\nHello\n\n${menu}`).split(menu)).toHaveLength(2);
  });
  it("fills each group without splitting a page", () => expect(inChunks([{ text: "aaaa" }, { text: "bb" }, { text: "cccccc" }, { text: "d" }], 6).map((g) => g.length)).toEqual([2, 1, 1]));
});

describe("addresses", () => {
  it("gives one spelling per page", () => {
    expect(cleanUrl("https://shop.com/a/?utm_source=x&b=2#top")).toBe("https://shop.com/a?b=2");
    expect([sameSite("https://www.shop.com", "https://shop.com/x"), sameSite("https://blog.shop.com", "https://shop.com"), sameSite("https://myshop.com", "https://shop.com")]).toEqual([true, true, false]);
  });
  it("knows a page under its www address, so the home page is not read twice", () => {
    expect([pageKey("http://www.shop.com/"), pageKey("https://www.shop.com/a/?b=2")]).toEqual([pageKey("https://shop.com"), pageKey("https://shop.com/a?b=2")]);
    expect(plainPick(["https://www.shop.com/", "https://www.shop.com/a"], "https://shop.com").map((p) => p.url)).toEqual(["https://www.shop.com/a"]);
  });
  it("accepts what people type and refuses what we must not open", async () => {
    expect(await publicSiteUrl(" Shop.com/ ")).toBe("https://shop.com");
    for (const bad of ["", "hello", "localhost", "http://127.0.0.1", "http://169.254.169.254/latest", "file:///etc/passwd", "http://[::1]/"]) await expect(publicSiteUrl(bad), bad).rejects.toThrow();
  });
  it("asks image services for the full size", () => {
    expect(largestImageUrl("https://cdn.com/a.jpg?v=1&width=200")).toBe("https://cdn.com/a.jpg?v=1");
    expect(largestImageUrl("https://shop.com/_next/image?url=%2Fimg%2Fa.png&w=640&q=75")).toBe("https://shop.com/img/a.png");
  });
});

describe("the first look", () => {
  it("reads colours, fonts and the name from the page's code", () => {
    const look = firstLook({ branding: { colors: { primary: "#1F4D3F", accent: "rgb(217, 138, 43)", background: "rgba(0,0,0,0)" }, typography: { fontFamilies: { heading: "__Work_Sans_a1b2c3, serif", primary: "Inter" } } }, title: "Built to last | Kestrel Bottles", images: [] }, "https://kestrelbottles.com");
    expect(look).toMatchObject({ name: "Kestrel Bottles", colors: [{ hex: "#1f4d3f", role: "primary" }, { hex: "#d98a2b", role: "accent" }], fonts: [{ family: "Work Sans", role: "display" }, { family: "Inter", role: "body" }] });
    expect([toHex("#abc"), toHex("transparent"), fontName("'Open Sans', sans-serif"), nameFrom(null, "Home", "https://x.com")]).toEqual(["#aabbcc", null, "Open Sans", "Home"]);
  });
});

describe("products", () => {
  it("takes exact prices from the page's code and adds what only the text says", () => {
    const [bottle] = structuredProducts([{ title: "Bottle", url: "https://s.com/b", variants: [{ price: { amount: 30, currency: "usd", formatted: "$30.00" } }, { price: { amount: 40, currency: "usd", formatted: "$40.00" } }] }], "https://s.com/b");
    expect(bottle).toMatchObject({ price: 30, currency: "USD", priceText: "from $30.00" });
    const priced = (currency: string, formatted: string | null, amount = 105) => structuredProducts([{ title: "Lamp", variants: [{ price: { amount, currency, formatted } }] }], "https://s.com/l")[0]!.priceText;
    expect([priced("GBP", "105.00 GBP"), priced("EUR", null, 12.5), priced("GBP", "£105.00"), priced("USD", "$40.00 a month")]).toEqual(["£105", "€12.50", "£105.00", "$40.00 a month"]);
    const written = checkedProducts({ products: [{ name: "Bottle", kind: "product", description: "Steel", price: 99, currency: "USD", priceText: "$99", url: null, category: null, features: ["Cold 24 hours"], imageUrls: [], bestSeller: true }], offers: [], terms: [] }, [{ url: "https://s.com/b", text: "Bottle. Cold 24 hours." }]);
    expect(written[0]).toMatchObject({ price: null, priceText: null, features: ["Cold 24 hours"] });
    expect(mergeProducts([bottle!], written)).toMatchObject([{ price: 30, bestSeller: true, features: ["Cold 24 hours"] }]);
  });
  it("keeps a name that had a badge stuck to it, and drops one that is not there", () => {
    const p = (name: string) => ({ name, kind: "product" as const, description: null, price: null, currency: null, priceText: null, url: null, category: null, features: [], imageUrls: [], bestSeller: false });
    const text = "## [Garden Shears Lleft-handed](https://s.com/gs)";
    expect(checkedProducts({ products: [p("Garden Shears left-handed"), p("Garden Shears right-handed"), p("Shears Garden")], offers: [], terms: [] }, [{ url: "https://s.com", text }]).map((x) => x.name)).toEqual(["Garden Shears left-handed"]);
  });
});

describe("the market", () => {
  it.each([
    ["Corto Olive Co.", "https://www.tasteatlas.com/best-olive-oils", "Best olive oils", false], ["Corto Olive Co.", "https://corto-olive.com", "Corto", true], ["Texas Hill Country Olive Co.", "https://texashillcountryoliveco.com/shop", null, true],
    ["H&M", "https://www2.hm.com/en", "H&M", true], ["Wild & Stone", "https://wildandstone.co.uk", "Home", true], ["Fellow", "https://amazon.com/stores/fellow", "Fellow: buy online", false], ["Corto Olive Co.", "https://theoliveoilshop.com", "The Olive Oil Shop", false], ["Texas Hill Country Olive Co.", "https://texasmonthly.com", "Texas Monthly", false], ["Oliviers & Co", "https://oliviersandco.com", null, true], ["Nanu", "https://getnow.app", "Nanu | Sleep better", true],
  ])("%s at %s", (name, url, title, ok) => expect(isOwnSite(name, url, title)).toBe(ok));
  it("blanks cells and drops openings with numbers nobody published", () => {
    const row = { company: "A", isBrand: true, promise: null, style: null };
    const map = withKnownNumbers({ grid: [{ ...row, price: "From $16", proof: "4.9 from 9,999 reviews" }], sameness: [], gaps: [{ title: "Cheaper", evidence: "$16 against $37.90", angle: "Say it." }, { title: "Faster", evidence: "Arrives in 2 days", angle: "Say it." }], summary: "" }, "Sizzle $16. Theirs is $37.90. Rated 4.9.");
    expect(map.grid[0]).toMatchObject({ price: "From $16", proof: null });
    expect(map.gaps.map((g) => g.title)).toEqual(["Cheaper"]);
  });
});

describe("edits on top of the website", () => {
  const brand = { name: "Old", card: { name: "Old", oneLiner: "Site line", voice: { adjectives: ["plain"], do: ["a"] } }, corrections: {}, positioning: null, design_profile: null } as unknown as BrandRow;
  it("keeps the edit through a new reading and remembers the newest website value", () => {
    const edited = { ...brand, ...withCorrection(brand, "card.voice.adjectives", ["bold"], null) } as BrandRow;
    const read = { ...edited, ...withScraped(edited, "card", { name: "New", voice: { adjectives: ["calm"], do: ["b"] } }) } as BrandRow;
    expect(read).toMatchObject({ name: "New", card: { oneLiner: "Site line", voice: { adjectives: ["bold"], do: ["b"] } } });
    expect(correctionsOf(read)["card.voice.adjectives"]).toMatchObject({ value: ["bold"], was: ["calm"] });
    expect(withoutCorrection(read, "card.voice.adjectives")).toMatchObject({ card: { voice: { adjectives: ["calm"] } }, corrections: {} });
  });
  it("refuses a value that does not fit the line", () => expect(() => withCorrection(brand, "card.name", " ", null)).toThrow(/empty/));
});

describe("budgets, platforms and setup steps", () => {
  const costs: PlatformCost[] = [{ platform: "meta", name: "Meta", perAudience: 30 }, { platform: "reddit", name: "Reddit", perAudience: 150 }, { platform: "tiktok", name: "TikTok", perAudience: 600 }];
  it.each([[20, 1, /short test on Meta/], [50, 1, /one group of people/], [400, 2, /2 platforms, such as Meta and Reddit/], [5000, 3, /all 3 platforms/]])("%d a month buys %d platforms", (amount, count, text) => {
    const r = whatItBuys(amount, costs, ["meta", "reddit", "tiktok"]);
    expect(r.platforms).toHaveLength(count);
    expect(r.buys).toMatch(text);
  });
  it("names amounts a person would say, in any currency", () => {
    expect(roundSteps([1.5, 3.9, 7.7, 15.4, 38.5])).toEqual([2, 5, 10, 20, 50]);
    expect(roundSteps([300, 750, 1500, 3000, 7500])).toEqual([200, 1000, 2000, 5000, 10000]);
    expect(roundSteps([1, 1, 1])).toEqual([1, 2, 5]);
  });
  it("puts platforms first where the buyers are", () => {
    const platforms = [{ key: "meta", name: "Meta", feed_style: "feed" }, { key: "tiktok", name: "TikTok", feed_style: "vertical_video" }, { key: "reddit", name: "Reddit", feed_style: "thread" }];
    const fits = platforms.map((p) => ({ platform: p.key, base_weight: p.key === "meta" ? 1.2 : 1, needs_app: false, reason: "Usual reason." }));
    const rank = (audience: { ageMin: number; ageMax: number; communities: string[] }) => rankPlatforms({ platforms, fits, audiences: [audience], hasApp: false });
    expect(rank({ ageMin: 18, ageMax: 28, communities: [] })[0]).toMatchObject({ platform: "tiktok", startHere: true, reason: expect.stringContaining("under 35") });
    expect(rank({ ageMin: 30, ageMax: 55, communities: ["espresso", "coffee"] })[0]).toMatchObject({ platform: "reddit", reason: "Your buyers talk in r/espresso and r/coffee." });
    expect(rank({ ageMin: 45, ageMax: 65, communities: [] }).map((r) => r.platform)).toEqual(["meta", "reddit", "tiktok"]);
  });
  it("shows a step only when every answer fits", () => {
    expect([applies(undefined, {}), applies({ a: ["yes"] }, {}), applies({ a: ["yes"] }, { a: "no" }), applies({ a: ["yes"], goals: ["sales", "leads"] }, { a: "yes", goals: ["sales"] }), applies({ goals: ["sales"] }, { goals: ["traffic"] })]).toEqual([true, true, false, true, false]);
  });
});
