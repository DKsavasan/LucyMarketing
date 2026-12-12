import type { LlmOverride } from "@marketone/integrations";

type Vars = Record<string, string>;
const call = (fn: (vars: Vars) => unknown): LlmOverride => ((c: { vars: Vars }) => fn(c.vars)) as LlmOverride;
const urls = (text: string) => [...text.matchAll(/https?:\/\/[^\s|"<>)]+/g)].map((m) => m[0]);
const pageWith = (pages: string, words: string) => pages.split("<page ").find((p) => p.includes(words))?.match(/url="([^"]+)"/)?.[1];

/** What a careful model would answer about the invented shop, plus the mistakes the app has to catch. */
export const answers: Record<string, LlmOverride> = {
  page_sort: call(({ pages }) => ({ pages: urls(pages!).map((url) => ({ url, kind: /products/.test(url) ? "product" : /pricing/.test(url) ? "pricing" : /about/.test(url) ? "about" : /reviews/.test(url) ? "reviews" : /faq/.test(url) ? "faq" : "other" })) })),
  brand_card: call(() => ({
    name: "Kestrel", whatTheySell: "Steel bottles and lunch boxes with parts sold on their own.", whoItsFor: ["People who carry lunch to work"], oneLiner: "Steel bottles you can repair, for people who carry lunch to work.",
    voice: { examples: ["Lose a lid? Buy a lid, not a bottle."], adjectives: ["plain", "dry", "practical"], summary: "Short and dry.", do: ["Use numbers"], dont: ["Hype"] },
    colors: [{ hex: "#1F4D3F", role: "primary", name: "forest" }], fonts: [{ family: "Work Sans", role: "display", source: "google", fallback: null }],
    languages: ["en"], countries: ["us"], industry: "other", people: [{ name: "Ana Ruiz", role: "Founder", photoUrl: null }], toCheck: [{ line: "countries", reason: "The site names two regions." }],
  })),
  offer_extract: call(({ pages }) => ({
    products: [
      { name: "Two-Tier Lunch Box", kind: "product", description: "A lunch box with two levels.", price: 46, currency: "USD", priceText: "$46", url: null, category: null, features: ["Two levels", "Keeps food warm for 99 hours"], imageUrls: ["https://elsewhere.example/made-up.jpg"], bestSeller: true },
      { name: "The Titanium Flask", kind: "product", description: "Not on this site.", price: 99, currency: "USD", priceText: "$99", url: null, category: null, features: [], imageUrls: [], bestSeller: false },
    ],
    offers: pageWith(pages!, "15% off") ? [{ title: "15% off for workplaces", detail: "Orders of 10 or more get 15% off and free engraving.", code: null, endsOn: null, conditions: "10 or more", sourceUrl: pageWith(pages!, "15% off") }] : [],
    terms: pageWith(pages!, "Free over $50") ? [{ kind: "delivery", text: "Free delivery over $50", sourceUrl: pageWith(pages!, "Free over $50") }] : [],
  })),
  facts_extract: call(({ pages }) => ({
    facts: [
      ...(pageWith(pages!, "Ice still rattling") ? [
        { sourceUrl: pageWith(pages!, "Ice still rattling"), quote: "Ice still rattling at 6pm. I fill it at 7 in the morning.", kind: "review", text: "A buyer says ice is still there at 6pm after filling at 7 in the morning", value: null, rating: null, attribution: "Priya", productName: null },
        { sourceUrl: pageWith(pages!, "Ice still rattling"), quote: "The best bottle I have ever owned in my life.", kind: "review", text: "A buyer calls it the best bottle", value: null, rating: 5, attribution: "Sam", productName: null },
      ] : []),
      ...(pageWith(pages!, "10-year guarantee") ? [
        { sourceUrl: pageWith(pages!, "10-year guarantee"), quote: null, kind: "guarantee", text: "10-year guarantee on the steel body", value: "10 years", rating: null, attribution: null, productName: "The Everyday Bottle" },
        { sourceUrl: pageWith(pages!, "10-year guarantee"), quote: null, kind: "number", text: "Used by 250,000 commuters", value: "250,000", rating: null, attribution: null, productName: null },
        { sourceUrl: "https://elsewhere.example/page", quote: null, kind: "benefit", text: "Keeps drinks cold for 24 hours", value: null, rating: null, attribution: null, productName: null },
      ] : []),
    ],
  })),
  positioning: call(() => ({ promise: "A bottle you only buy once.", differentiators: ["Every part is sold on its own"], priceTier: "mid", businessModel: "online_shop", likelyGoals: ["sales"], seasonality: [{ when: "September", why: "Back to work" }], searchCategory: "steel water bottle", problemSearches: ["bottle lid keeps leaking"] })),
  competitor_find: call(({ searchResults }) => ({
    competitors: [
      ...urls(searchResults!).filter((u) => /coldwell|trailpour/.test(u)).map((url) => ({ name: /coldwell/.test(url) ? "Coldwell" : "Trailpour", url, evidence: "Sells bottles", overlap: "same_thing_same_buyer", reason: "Sells steel bottles to the same buyers." })),
      { name: "Invented Rival", url: "https://not-in-results.example", evidence: "None", overlap: "same_thing_same_buyer", reason: "Made up." },
    ],
  })),
  competitor_card: call(({ competitorName, pages }) => ({ name: competitorName, offer: "Steel bottles.", pricePoints: pages!.includes("$45") ? ["Classic 24 oz $45", "Mega 99 oz $999"] : ["Ultralight $29"], promise: "Hydration, perfected", differentiators: ["Light"], proof: ["Trusted by 40 college teams"], visualStyle: "Dark blue", tone: "Sporty" })),
  competitor_change: call(() => ({ changes: [{ kind: "price", before: "$45", after: "$39", matters: true }], worthTelling: true, what: "Coldwell cut the Classic 24 oz to $39.", why: "It is now closer to your $34 bottle.", idea: "Say in ads that your lids are sold on their own." })),
  buyer_voice: call(({ sources }) => ({
    phrases: [
      ...(sources!.includes("leaking-lids") ? [
        { sourceUrl: "https://community.example/threads/leaking-lids", text: "I just want something that does not leak in my laptop bag", kind: "desire", sourceType: "own_reviews", aboutCategory: true },
        { sourceUrl: "https://community.example/threads/leaking-lids", text: "Lids always break when I need them", kind: "pain", sourceType: "community", aboutCategory: true },
      ] : []),
      ...(sources!.includes("thrown away so many bottles") ? [{ sourceUrl: pageWith(sources!.replaceAll("<source ", "<page "), "thrown away so many bottles"), text: "I have thrown away so many bottles because of the lid.", kind: "pain", sourceType: "own_reviews", aboutCategory: true }] : []),
    ],
  })),
  market_map: call(() => ({
    grid: [{ company: "Kestrel", isBrand: true, price: "From $34", promise: "Repairable", proof: "4.7 from 1,284", style: "Plain" }, { company: "Coldwell", isBrand: false, price: "From $45", promise: "Perfect hydration", proof: "40 teams", style: "Sporty" }],
    sameness: ["Cold for many hours"], gaps: [{ evidence: "Nobody else sells lids on their own.", title: "Only one with spare parts", angle: "Show a lid being replaced." }], summary: "You are the repairable one.",
  })),
  personas: call(() => ({
    personas: ["Commuters tired of leaks", "People who hate waste", "Cyclists on long rides"].map((name, i) => ({
      name, description: `${name}, in one line.`, why: "Reviews say so.",
      brief: { situation: "On the train", jobToBeDone: "Carry coffee", pains: ["Leaks"], desiredResult: "A dry bag", objections: ["Price"], phrases: i === 0 ? ["I just want something that does not leak in my laptop bag", "A phrase nobody said"] : [] },
      targeting: { countries: ["US"], cities: [], ageMin: 25, ageMax: 54, genders: ["all"], languages: ["en"], interests: ["cycling"], keywords: ["steel bottle"], communities: ["r/bikecommuting"], broad: true },
    })),
  })),
};
