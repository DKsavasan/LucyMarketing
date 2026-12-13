import type { LlmDoubleCall, LlmDoubleOptions } from "@marketone/integrations";

/**
 * Answers for development, when a stand-in plays the language model, so every screen shows sentences a person could have read
 * on the stand-in website. They are taken from the pages in the prompt. A question this file does not know gets the general stand-in's answer.
 */
const pagesOf = (text: string | undefined) => (text ?? "").split(/<(?:page|source) /).slice(1).map((p) => ({ url: /url="([^"]+)"/.exec(p)?.[1] ?? "", title: /title="([^"]+)"/.exec(p)?.[1] ?? "", text: p }));
const holding = (text: string | undefined, words: string) => pagesOf(text).find((p) => p.text.includes(words))?.url;
/** The one shop the website stand-in serves, whatever its address. */
const isShop = (text: string | undefined) => /Everyday Bottle/.test(text ?? "");
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.replace(/^[#>\-*\s]+/, "").trim()).filter((s) => s.length > 3);
/** The shorter side of a page title, such as "Reviews | Name" or "Name | What it sells". */
const nameIn = (c: LlmDoubleCall) => { const home = pagesOf(c.vars.pages).find((p) => /^[^|]+\|[^|]+$/.test(p.title))?.title.split("|").map((x) => x.trim()).sort((a, b) => a.length - b.length)[0]; return home || /^# (.+)$/m.exec(c.vars.pages ?? "")?.[1] || "This business"; };
const brief = (situation: string, jobToBeDone: string, pains: string[], desiredResult: string, objections: string[], phrases: string[] = []) => ({ situation, jobToBeDone, pains, desiredResult, objections, phrases });

const told = (c: LlmDoubleCall) => sentences(pagesOf(c.vars.pages)[0]?.text.replace(/^[^>]*>/, "").replace(/<\/page>[\s\S]*$/, "") ?? "").slice(1);
const LOOK = { colors: [], fonts: [], languages: ["en"], countries: [], industry: "other", people: [], toCheck: [] };

export const rehearsal: NonNullable<LlmDoubleOptions["overrides"]> = {
  page_sort: (c: LlmDoubleCall) => ({ pages: [...new Set(c.vars.pages?.match(/https?:\/\/[^\s|"<>)]+/g) ?? [])].map((url) => ({ url, kind: /products/.test(url) ? "product" : /pricing/.test(url) ? "pricing" : /about/.test(url) ? "about" : /reviews/.test(url) ? "reviews" : /faq/.test(url) ? "faq" : "other" })) }),
  brand_card: (c: LlmDoubleCall) => {
    if (!isShop(c.vars.pages) && !/repair at home|repaired at home/.test(c.vars.pages ?? "")) {
      const said = told(c); if (!said.length) return undefined;
      return { ...LOOK, name: nameIn(c), whatTheySell: said.slice(0, 2).join(" "), whoItsFor: ["People near you who already look for this"], oneLiner: said[0], voice: { examples: said.slice(0, 2), adjectives: ["plain", "friendly"], summary: "Short sentences, the way you wrote it.", do: ["Say what happens"], dont: ["Big promises"] } };
    }
    return {
      ...LOOK, name: nameIn(c), whatTheySell: "Steel bottles and lunch boxes, with every lid, seal and handle sold on its own.", whoItsFor: ["People who carry lunch to work", "Cyclists and walkers", "Workplaces ordering ten or more"],
      oneLiner: "Steel bottles you can repair at home, for people who carry lunch to work.",
      voice: { examples: ["Lose a lid? Buy a lid, not a bottle.", "Built to be dropped"], adjectives: ["plain", "dry", "practical"], summary: "Short sentences with a dry joke now and then. Numbers instead of big words.", do: ["Use numbers", "Keep sentences short"], dont: ["Shout"] },
      people: /Ana Ruiz/.test(c.vars.pages ?? "") ? [{ name: "Ana Ruiz", role: "Founder", photoUrl: null }] : [], toCheck: [{ line: "Countries", reason: "The site names the United States and Europe, but not which countries." }],
    };
  },
  offer_extract: (c: LlmDoubleCall) => {
    const at = (words: string) => holding(c.vars.pages, words);
    if (!isShop(c.vars.pages)) return { products: [], offers: [], terms: [] };
    return {
      products: at("Two-Tier Lunch Box") ? [{ name: "Two-Tier Lunch Box", kind: "product", description: "A lunch box with two levels that fits a proper lunch.", price: 46, currency: "USD", priceText: "$46", url: null, category: "Lunch boxes", features: ["Two levels"], imageUrls: [], bestSeller: true }] : [],
      offers: at("get 15% off") ? [{ title: "15% off for workplaces", detail: "Orders of 10 or more get 15% off and free engraving.", code: null, endsOn: null, conditions: "10 or more", sourceUrl: at("get 15% off") }] : [],
      terms: at("30 days to change your mind") ? [{ kind: "returns", text: "30 days to change your mind", sourceUrl: at("30 days to change your mind") }] : [],
    };
  },
  facts_extract: (c: LlmDoubleCall) => {
    const pages = pagesOf(c.vars.pages);
    const said = (words: string, fact: Record<string, unknown>) => { const url = holding(c.vars.pages, words); return url ? [{ sourceUrl: url, quote: null, value: null, rating: null, attribution: null, productName: null, ...fact }] : []; };
    if (!isShop(c.vars.pages) && !/10-year guarantee|18,400|still rattling/.test(c.vars.pages ?? "")) return { facts: told(c).filter((s) => /\d/.test(s)).slice(0, 5).map((s) => ({ sourceUrl: pages[0]?.url ?? "", quote: null, kind: "number", text: s, value: null, rating: null, attribution: null, productName: null })) };
    return { facts: [
      ...said("Rated 4.7 out of 5 from 1,284 reviews", { kind: "rating", text: "Rated 4.7 out of 5 from 1,284 reviews", value: "4.7", rating: 4.7 }),
      ...said("10-year guarantee on the steel body", { kind: "guarantee", text: "10-year guarantee on the steel body", value: "10 years" }),
      ...said("cold for 24 hours", { kind: "benefit", text: "Keeps drinks cold for 24 hours and hot for 12", value: "24 hours" }),
      ...said("sold on its own, from $4", { kind: "benefit", text: "Every seal, lid and handle is sold on its own, from $4", value: "$4" }),
      ...said("Ice still rattling", { kind: "review", quote: "Ice still rattling at 6pm. I fill it at 7 in the morning.", text: "A buyer fills it at 7 in the morning and still has ice at 6pm", attribution: "Priya" }),
      ...said("18,400 spare parts", { kind: "number", text: "Sold 18,400 spare parts in 2025", value: "18,400" }),
    ] };
  },
  positioning: (c: LlmDoubleCall) => (!/bottle/i.test(`${c.vars.brandContext} ${c.vars.pages}`) ? undefined : {
    promise: "A bottle you only have to buy once.", differentiators: ["Every part is sold on its own", "A 10-year guarantee on the steel body"], priceTier: "mid", businessModel: "online_shop", likelyGoals: ["sales", "traffic"],
    seasonality: [{ when: "September", why: "People go back to work and school" }], searchCategory: "steel water bottle", problemSearches: ["bottle lid keeps leaking", "replacement bottle lid", "bottle that does not leak"],
  }),
  competitor_find: (c: LlmDoubleCall) => {
    const RIVALS: [RegExp, string, string][] = [[/coldwell\./, "Coldwell", "Sells steel bottles to the same buyers, from $45."], [/trailpour\./, "Trailpour", "Sells a lighter steel bottle for $29."], [/boxwright\./, "Boxwright", "Sells bottles and lunch boxes together, from $19."]];
    const found = [...new Set(c.vars.searchResults?.match(/https?:\/\/[^\s"'<>)\]|]+/g) ?? [])];
    return { competitors: !/bottle/i.test(c.vars.brandContext ?? "") ? [] : RIVALS.flatMap(([host, name, reason]) => { const url = found.find((u) => host.test(u)); return url ? [{ name, url, evidence: reason, overlap: "same_thing_same_buyer", reason }] : []; }) };
  },
  competitor_card: (c: LlmDoubleCall) => {
    const lines = sentences(pagesOf(c.vars.pages)[0]?.text.replace(/^[^>]*>/, "") ?? ""), prices = lines.filter((l) => /\$\d/.test(l) && l.length < 90).slice(0, 2);
    return { name: c.vars.competitorName, offer: lines[1] ?? lines[0] ?? "Bottles and lunch boxes", pricePoints: prices, promise: lines[0] ?? null, differentiators: lines.slice(2, 4), proof: lines.filter((l) => /warranty|guarantee|trusted/i.test(l)).slice(0, 2), visualStyle: "One large photo of the product on a plain colour.", tone: "Short and sporty." };
  },
  buyer_voice: (c: LlmDoubleCall) => {
    const heard: [string, string, string][] = [["I just want something that does not leak in my laptop bag", "desire", "community"], ["I would pay twice as much for one I can fix", "desire", "community"], ["Convince me it is not just a logo", "objection", "community"], ["I am too tired in the morning to pack five little pots", "pain", "community"], ["I have thrown away so many bottles because of the lid", "pain", "own_reviews"]];
    return { phrases: heard.flatMap(([text, kind, sourceType]) => { const url = holding(c.vars.sources, text); return url ? [{ sourceUrl: url, text, kind, sourceType, aboutCategory: true }] : []; }) };
  },
  market_map: (c: LlmDoubleCall) => {
    const rivals = (c.vars.competitorCards ?? "").split("\n\n").flatMap((l) => { try { return [JSON.parse(l) as { name: string; pricePoints?: string[]; promise?: string | null; proof?: string[]; tone?: string | null }]; } catch { return []; } });
    if (!rivals.length) return undefined;
    const names = new Intl.ListFormat("en-GB").format(rivals.map((r) => r.name));
    return {
      grid: [{ company: "You", isBrand: true, price: "Bottle for $34", promise: "Repair it, do not replace it", proof: "4.7 out of 5 from 1,284 reviews", style: "Plain and dry" }, ...rivals.map((r) => ({ company: r.name, isBrand: false, price: r.pricePoints?.[0] ?? null, promise: r.promise ?? null, proof: r.proof?.[0] ?? null, style: r.tone ?? null }))],
      sameness: ["How long drinks stay cold", "A photo of the bottle alone"],
      gaps: [{ evidence: `${names} do not mention spare parts anywhere on their sites.`, title: "Nobody else sells the lid on its own", angle: "Show one lid being swapped in seconds, with its price next to it." }, { evidence: "Buyers complain about leaks more than anything else.", title: "Leaks are the real worry", angle: "Open with a bag and a laptop, then show the seal." }],
      summary: "Everyone talks about cold drinks. You are the one whose bottle can be repaired.",
    };
  },
  personas: (c: LlmDoubleCall) => {
    const shop = /bottle/i.test(c.vars.brandContext ?? ""), heard = (words: string) => (c.vars.buyerPhrases?.includes(words) ? [words] : []);
    const targeting = { countries: [], cities: [], ageMin: 25, ageMax: 54, genders: ["all"], languages: ["en"], interests: shop ? ["cycling", "packed lunches", "sustainable living"] : ["local events", "gift ideas"], keywords: shop ? ["steel bottle", "replacement lid"] : ["near me"], communities: shop ? ["bikecommuting"] : [], broad: true };
    return { personas: shop ? [
      { name: "Commuters tired of leaks", description: "They carry a bottle and a laptop in the same bag.", why: "Leaks are the complaint that comes up most.", brief: brief("On the train with a wet bag", "Carry a drink without thinking about it", ["Lids that leak", "Nobody sells the seal"], "A dry bag", ["Is it worth the price?"], heard("I just want something that does not leak in my laptop bag")), targeting },
      { name: "People who hate throwing things away", description: "They would rather fix a thing than buy it again.", why: "Spare parts are what sets you apart.", brief: brief("The lid broke and the bottle is fine", "Keep using what they have", ["Whole bottles in the bin for one broken part"], "One bottle for years", ["Will spare parts still be there later?"], heard("I would pay twice as much for one I can fix")), targeting },
    ] : [{ name: "People nearby who want this now", description: "They are looking for exactly this and want to know who is behind it.", why: "They are the closest to buying.", brief: brief("Planning their week", "Find someone they can trust for this", ["Hard to tell who is good"], "It is booked and off their mind", ["They do not know you yet"]), targeting }] };
  },
  /** Only for a platform's rejection: the rest of the text without its first sentence, so the offer on the publish page has real words. */
  ad_edit: (c: LlmDoubleCall) => {
    const platform = /^platforms\.([a-z]+)$/.exec(c.vars.selected ?? "")?.[1];
    if (!platform) return undefined;
    const text = (JSON.parse(c.vars.ad ?? "{}") as { platforms?: Record<string, { headline?: string; body?: string }> }).platforms?.[platform], said = sentences(text?.body ?? "");
    const value = said.length > 1 ? said.slice(1).join(" ") : text?.headline && text.headline !== text.body ? text.headline : said[0]?.split(" ").slice(0, 6).join(" ");
    return value ? { changes: [{ path: `platforms.${platform}.body`, value }], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "Shorter text." } : undefined;
  },
  campaign_plan: (c: LlmDoubleCall) => {
    const asked = c.vars.sentence ?? "", goal = c.vars.goalChip && c.vars.goalChip !== "none" ? c.vars.goalChip : /book|buy|sell|sale|order|fill|seat|ticket|class/i.test(asked) ? "sales" : /sign|enquir|quote/i.test(asked) ? "leads" : "traffic";
    const people = [...(c.vars.personas ?? "").matchAll(/^- \[([0-9a-f-]{36})\] (.+?): (.*?) Situation: (.*?) Wants: /gm)].slice(0, 2);
    if (!people.length) return undefined;
    const platforms = [...(c.vars.platforms ?? "").matchAll(/^- ([a-z]+) \((.+?)\): (.+)\n {2}State: (.+)$/gm)].sort((a, b) => Number(/^connected,/.test(b[4]!)) - Number(/^connected,/.test(a[4]!)));
    const product = [...(c.vars.brandContext ?? "").matchAll(/\[([0-9a-f-]{36})\] ([^\n:,(]{3,60})/g)].find((m) => asked.toLowerCase().includes(m[2]!.trim().toLowerCase()) || /bottle/i.test(asked) && /bottle/i.test(m[2]!));
    const said = { startsOn: null, endsOn: null, budgetAmount: null, budgetPeriod: null, targetCost: null, countries: [], cities: [] };
    return {
      fromTheSentence: said, goal, goalReason: "It is what you asked for in your sentence.", landingUrl: null, learned: [], size: "standard", assumptions: [],
      promoted: { kind: product ? "product" : "brand", productId: product?.[1] ?? null, title: product?.[2]?.trim() || asked.slice(0, 60), detail: null },
      groups: people.map((m, i) => ({ personaId: m[1], name: m[2], description: m[3], reason: "They have the problem this solves.", isTest: i > 0, newAudience: null })),
      platforms: platforms.slice(0, 3).map((m) => ({ platform: m[1], reason: sentences(m[3]!)[0] ?? "These people are there every day.", formats: [] })),
      name: asked.replace(/\s*\([^)]*\)/g, "").replace(/[.,].*$/, "").replace(/ (with|for) [£$€].*$/, "").replace(/^(?=.{61})(.{20,60})\s.*$/, "$1") || "New campaign",
    };
  },
};
