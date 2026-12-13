import { z } from "zod";
import {
  AdFormat, AudienceTargeting, BrandCard, BusinessModel, BuyerBrief, CampaignSize, ColorRole, CompetitorCard, DesignProfile, FactDraft, FactKind, Goal, PersonaDraft, Platform, Positioning,
  type BrandCard as BrandCardType, type PlanAudienceGroup,
} from "../domain/index.ts";

/**
 * What the strategy prompts ask the model to return. These schemas are sent to the model, so they only use what structured
 * outputs accept: every field present, null when the material does not say, no limits on numbers, text or list length, and at
 * most 16 fields that can be null. The functions at the end apply the limits and turn a draft into the app's own types.
 */
const text = (d: string) => z.string().describe(d);
const textOrNull = (d: string) => z.string().nullable().describe(d);
const list = (d: string) => z.array(z.string()).describe(d);

// Reading the site

export const PageKind = z.enum(["home", "product", "collection", "pricing", "offer", "about", "team", "reviews", "faq", "delivery_returns", "location", "press", "blog", "contact", "other"]);
export type PageKind = z.infer<typeof PageKind>;

export const PageSort = z.object({
  pages: z.array(z.object({
    url: text("Copied character for character from the list"),
    kind: PageKind,
  })).describe("The pages worth reading, most useful first, 25 at most. The first five are read before anything else is shown, so together they must say who the business is and what it sells"),
});
export type PageSort = z.infer<typeof PageSort>;

export const BrandCardDraft = z.object({
  name: text("The name customers use, without Ltd, Inc, slogans or page-title extras"),
  whatTheySell: text("What a customer actually gets, named concretely, in one or two sentences"),
  whoItsFor: list("Two to four kinds of buyer the site speaks to, each specific enough to picture. Only those the pages support"),
  oneLiner: text("What they sell and to whom, in one plain sentence under 20 words that a stranger would understand"),
  voice: z.object({
    examples: list("Three to six short lines copied word for word from the site that show how it talks. Not menu labels, not legal text"),
    adjectives: list("Three to five words that fit these examples and would not fit most businesses"),
    summary: text("How the brand talks, in one or two sentences a copywriter could work from"),
    do: list("Two to four habits to keep, such as sentence length, humour, how it addresses the reader, how it uses numbers"),
    dont: list("Two to four things this brand never does in its own writing"),
  }),
  colors: z.array(z.object({
    hex: text("Six-digit hex with the leading #"),
    role: ColorRole,
    name: textOrNull("A plain name such as warm cream, or null"),
  })).describe("The brand's own colours, most important first, at most eight. Leave out colours that only come from photos, ads or third-party badges"),
  fonts: z.array(z.object({
    family: text("The font family as given in the site data"),
    role: z.enum(["display", "body", "other"]),
    source: z.enum(["google", "self_hosted", "system", "unknown"]),
    fallback: textOrNull("The closest free font if this one is not freely available, or null"),
  })),
  languages: list("Languages the site is written in, as BCP 47 codes such as en-GB"),
  countries: list("Countries the business sells to or serves, as two-letter ISO codes. Empty when the pages do not show it"),
  industry: text("One key copied exactly from the industry list"),
  people: z.array(z.object({
    name: z.string(),
    role: textOrNull("Their job as the site states it"),
    photoUrl: textOrNull("Copied exactly from the page, or null"),
  })).describe("Founders and team members the site itself presents by name. Not customers, reviewers or authors of quotes"),
  toCheck: z.array(z.object({
    line: text("Which part of the card, in plain words, such as countries"),
    reason: text("What was missing or contradictory, in one sentence to the owner"),
  })).describe("Only lines the owner should look at because the pages were thin or disagreed. Empty when the card is well supported"),
});
export type BrandCardDraft = z.infer<typeof BrandCardDraft>;

export const OfferExtract = z.object({
  products: z.array(z.object({
    name: z.string(),
    kind: z.enum(["product", "service", "plan", "offer", "event", "app"]),
    description: textOrNull("What it is and what it does for the buyer, in one or two plain sentences built from the page"),
    price: z.number().nullable().describe("The current price as a plain number. The lowest one when there are variants. Null when no price is shown"),
    currency: textOrNull("ISO 4217 code. Null when the page does not make it clear"),
    priceText: textOrNull("The price exactly as the page shows it, such as from £12 a month"),
    url: textOrNull("The page for this item, copied exactly"),
    category: textOrNull("The shop's own name for the group it belongs to"),
    features: list("Concrete features, sizes, materials or inclusions stated on the page"),
    imageUrls: list("Photos of this exact item, copied exactly, clearest first, at most six. Not icons, logos or lifestyle banners"),
    bestSeller: z.boolean().describe("True only when the site itself calls it a best seller, most popular or similar"),
  })),
  offers: z.array(z.object({
    title: text("The promotion in a few words, such as 10% off a first order"),
    detail: text("What the buyer gets and what they must do"),
    code: textOrNull("Discount code as shown"),
    endsOn: textOrNull("YYYY-MM-DD. Null when no end date is shown"),
    conditions: textOrNull("Limits stated on the page, such as a minimum spend"),
    sourceUrl: z.string(),
  })).describe("Promotions running now according to the pages"),
  terms: z.array(z.object({
    kind: z.enum(["delivery", "returns", "guarantee", "trial", "payment", "booking"]),
    text: text("The promise with its numbers, such as free delivery over £30"),
    sourceUrl: z.string(),
  })),
});
export type OfferExtract = z.infer<typeof OfferExtract>;

export const ProductPhotoCheck = z.object({
  pictures: z.array(z.object({
    number: z.number().describe("The number of the picture, counted from 1 in the order given"),
    verdict: z.enum(["pass", "other_product", "no_product", "graphic"]).describe("pass: a photo that shows this product, in any colour, from any side, worn or in use. other_product: the main thing in it is something else. no_product: only people, a place or food made with it. graphic: a size chart, comparison, badge, logo or a picture made mostly of writing"),
  })).describe("One entry for every picture"),
});
export type ProductPhotoCheck = z.infer<typeof ProductPhotoCheck>;

export const FactsExtract = z.object({
  facts: z.array(z.object({
    sourceUrl: text("The page this came from, copied exactly"),
    quote: textOrNull("The exact words from the page, unedited. Always filled for a review, testimonial or press line"),
    kind: FactKind,
    text: text("One concrete statement someone could check, complete on its own, with its numbers and units"),
    value: textOrNull("The number, amount or name at the heart of the fact, such as 30 days. Null when there is none"),
    rating: z.number().nullable().describe("Stars out of 5 when the page gives a rating for this review or item"),
    attribution: textOrNull("First name or role only, such as Maya or a nurse in Leeds. Never a surname, handle or contact detail"),
    productName: textOrNull("The product it is about, exactly as in the product list, or null when it is about the whole business"),
  })),
});
export type FactsExtract = z.infer<typeof FactsExtract>;

export const PositioningDraft = z.object({
  promise: text("The main thing a buyer gets from choosing this business, in one sentence, in plain words"),
  differentiators: list("Two to five things that set it apart and that the pages prove. Each one specific enough that most rivals could not say it"),
  priceTier: z.enum(["budget", "mid", "premium", "luxury", "unknown"]).describe("Judged against typical prices for the same thing. unknown when no prices are shown"),
  businessModel: BusinessModel,
  likelyGoals: z.array(Goal).describe("What this business would most want from ads, best fit first, at most three. The owner's own answer, when given, comes first"),
  seasonality: z.array(z.object({
    when: text("A season, month, holiday or recurring moment, such as the two weeks before exam season"),
    why: text("What makes buyers act then, tied to what this business sells"),
  })).describe("At most four. Empty when demand looks even through the year"),
  searchCategory: text("The two to four words a buyer would type to find this kind of business, in the buyer's language. Never the brand's name"),
  problemSearches: list("Three to five searches a buyer types when they have the problem but do not know this brand yet, in the buyer's language"),
});
export type PositioningDraft = z.infer<typeof PositioningDraft>;

export const DesignProfileDraft = z.object({
  styles: list("One to four values copied exactly from the style list, strongest first"),
  colors: list("One to four values copied exactly from the colour list"),
  typography: list("One to three values copied exactly from the typography list"),
  moods: list("One to three values copied exactly from the mood list"),
  industries: list("One or two values copied exactly from the industry list"),
  summary: text("The look in two or three sentences: layout, space, type, colour and what makes it recognisable"),
  photography: text("How pictures are made: subject, setting, light, distance, whether people appear. Say so plainly when the site has none"),
});
export type DesignProfileDraft = z.infer<typeof DesignProfileDraft>;

// The market

export const CompetitorFind = z.object({
  competitors: z.array(z.object({
    name: z.string(),
    url: text("The competitor's own home page, taken from the results. Never an article, directory, marketplace or social page"),
    evidence: text("What in the search results shows they compete, with the detail that proves it"),
    overlap: z.enum(["same_thing_same_buyer", "same_thing_other_buyer", "other_thing_same_need"]),
    reason: text("One sentence to the owner on why this is worth watching, naming what both sell or who both want"),
  })).describe("Best match first, five at most. Fewer is right when the results only support fewer"),
});
export type CompetitorFind = z.infer<typeof CompetitorFind>;

export const CompetitorCardDraft = z.object({
  name: z.string(),
  offer: text("What they sell and to whom, in one or two plain sentences"),
  pricePoints: list("Prices with what they buy, as shown, such as Starter £9 a month. Empty when none are shown"),
  promise: textOrNull("The main promise on their home page, in plain words"),
  differentiators: list("What they say sets them apart, only where the pages back it up"),
  proof: list("Reviews, ratings, customer numbers, press and guarantees they show, with their numbers"),
  visualStyle: textOrNull("How the site looks: colour, type, photos, layout, in one or two sentences"),
  tone: textOrNull("How they talk, in one sentence"),
});
export type CompetitorCardDraft = z.infer<typeof CompetitorCardDraft>;

export const CompetitorChange = z.object({
  changes: z.array(z.object({
    kind: z.enum(["price", "new_product", "removed_product", "offer", "promise", "proof", "look", "other"]),
    before: textOrNull("What the earlier reading said. Null when it is new"),
    after: textOrNull("What the later reading says. Null when it is gone"),
    matters: z.boolean().describe("True only when a buyer comparing the two businesses could now choose differently"),
  })).describe("Real differences only. Empty when the two readings say the same thing in different words"),
  worthTelling: z.boolean().describe("True when at least one change matters enough to interrupt the owner"),
  what: textOrNull("What changed, in one sentence with the names and numbers. Null when nothing is worth telling"),
  why: textOrNull("What it means for the owner's business, in one sentence. Null when nothing is worth telling"),
  idea: textOrNull("One thing the owner's ads could do about it, using only what is true of their business. Null when nothing is worth telling"),
});
export type CompetitorChange = z.infer<typeof CompetitorChange>;

export const BuyerVoice = z.object({
  phrases: z.array(z.object({
    sourceUrl: text("The page the words came from, copied exactly"),
    text: text("The buyer's own words, copied exactly and cut to the useful part, 25 words at most"),
    kind: z.enum(["phrase", "pain", "objection", "desire", "situation"]).describe("pain: what annoys or worries them. objection: why they hesitate to buy. desire: the result they want. situation: the moment the need comes up. phrase: a telling way of describing the thing itself"),
    sourceType: z.enum(["own_reviews", "review_site", "community", "competitor_reviews"]),
    aboutCategory: z.boolean().describe("True when it is about the kind of product in general, false when it is about one named brand"),
  })),
});
export type BuyerVoice = z.infer<typeof BuyerVoice>;

export const MarketMap = z.object({
  grid: z.array(z.object({
    company: z.string(),
    isBrand: z.boolean().describe("True for the owner's business, which is always the first row"),
    price: textOrNull("Price level with a real price as proof, under 12 words"),
    promise: textOrNull("Their main promise, under 12 words"),
    proof: textOrNull("Their strongest proof, with its number, under 12 words"),
    style: textOrNull("How they look and sound, under 12 words"),
  })).describe("One row per company. Null where the cards do not say"),
  sameness: list("Up to four things nearly every company here says, shows or promises, which an ad should therefore avoid leading with"),
  gaps: z.array(z.object({
    evidence: text("What the grid shows, naming the companies and the detail, so the owner can check it"),
    title: text("The opening in under ten words, such as the only one with a free trial"),
    angle: text("How an ad would use it, in one or two sentences, using something true of the owner's business"),
  })).describe("Three to five openings the owner can honestly use, strongest first"),
  summary: text("Where the owner stands in this market, in one or two sentences to the owner"),
});
export type MarketMap = z.infer<typeof MarketMap>;

// The buyers

export const BuyerBriefDraft = z.object({
  situation: text("Where they are and what is happening when the need comes up. A moment, not a demographic"),
  jobToBeDone: text("What they want the product to do for them, as they would put it"),
  pains: list("Two to four, concrete"),
  desiredResult: text("What is different for them afterwards"),
  objections: list("Two to four real reasons they hesitate to buy this from this business"),
  phrases: list("Three to eight phrases copied word for word from the buyer phrases given. Empty when none fit"),
});
export const TargetingDraft = z.object({
  countries: list("Two-letter ISO codes"),
  cities: list("Only when the business serves certain places, otherwise empty"),
  ageMin: z.number().describe("Whole number from 18 to 65, or from 13 when the product is made for teenagers and may be advertised to them"),
  ageMax: z.number().describe("Whole number up to 65, where 65 means 65 and over"),
  genders: z.array(z.enum(["female", "male", "all"])).describe("all, unless the product is made for one"),
  languages: list("Two-letter codes"),
  interests: list("Four to eight interests these people would have, in the plain words ad platforms use, such as home cooking"),
  keywords: list("Five to ten words or short phrases they would search or post"),
  communities: list("Subreddits without the r/, only ones named in the material or that you are sure exist and are active. Empty when unsure"),
  broad: z.boolean().describe("True unless the business only makes sense for a narrow group. Wide groups learn faster on small budgets"),
});
export const PersonaSet = z.object({
  personas: z.array(z.object({
    name: text("Who they are and what marks them out, as a person would say it, such as Parents packing school lunches in a hurry. No invented first names"),
    description: text("One sentence the owner reads on the plan card"),
    why: text("Why this business should reach them, pointing to the fact, review or phrase that shows it"),
    brief: BuyerBriefDraft,
    targeting: TargetingDraft,
  })).describe("Three to five, most promising first. Each must need a different ad from the others"),
});
export type PersonaSet = z.infer<typeof PersonaSet>;

// The plan

export const CampaignPlanDraft = z.object({
  fromTheSentence: z.object({
    startsOn: textOrNull("YYYY-MM-DD, only when the sentence says or clearly implies when, worked out from today's date"),
    endsOn: textOrNull("YYYY-MM-DD, only when the sentence says or clearly implies when"),
    budgetAmount: z.number().nullable().describe("Only an amount the user typed"),
    budgetPeriod: z.enum(["total", "per_day", "per_week", "per_month"]).nullable(),
    targetCost: z.number().nullable().describe("Only a cost per result the user typed, such as 8 in under $8 each"),
    countries: list("Places the sentence names, as two-letter ISO codes. Empty when it names none"),
    cities: list("Cities, towns or areas the sentence names. Empty when it names none"),
  }).describe("What the user said themselves. Never an estimate or a suggestion"),
  goal: Goal,
  goalReason: text("Why this goal, in one short sentence to the user"),
  promoted: z.object({
    kind: z.enum(["product", "offer", "page", "event", "app", "brand"]),
    productId: textOrNull("The id from the product list when it is one of them, copied exactly"),
    title: text("What is promoted, in the brand's own name for it"),
    detail: textOrNull("The price, offer or date that makes it concrete, only if it is in the brand context or the sentence"),
  }),
  landingUrl: textOrNull("The page in the brand context that fits this best, copied exactly. Null when none fits"),
  learned: z.array(z.object({
    evidence: text("The past result behind it, with its numbers copied exactly"),
    lesson: text("What past results taught, in one plain sentence"),
    change: text("What this plan does differently because of it"),
  })).describe("Only lessons from the past results given that really changed a choice below. Empty when there are none"),
  groups: z.array(z.object({
    personaId: textOrNull("The id of a saved persona, copied exactly. Null only when none of them fits the sentence"),
    name: z.string(),
    description: text("Who they are for this campaign, in one sentence"),
    reason: text("Why this group for this goal, in one sentence"),
    isTest: z.boolean().describe("True for a group meant to try something new. Never the only group"),
    newAudience: z.object({ brief: BuyerBriefDraft, targeting: TargetingDraft }).nullable().describe("Only when personaId is null, otherwise null"),
  })).describe("One to three, and never more than the budget guide allows"),
  platforms: z.array(z.object({
    platform: Platform,
    reason: text("One line on why these buyers for this goal, pointing to something specific about them, the product or past results"),
    formats: z.array(AdFormat).describe("One to three, best first"),
  })).describe("Only platforms from the list given, best fit first, and never more than the budget guide allows"),
  size: CampaignSize,
  name: text("A short name the user will recognise in a list, such as Saturday brunch, January"),
  assumptions: list("Up to three things you had to decide because the sentence did not say, each as a short sentence the user can correct"),
});
export type CampaignPlanDraft = z.infer<typeof CampaignPlanDraft>;

// Results and learning

export const InsightTexts = z.object({
  insights: z.array(z.object({
    id: text("Copied exactly from the input"),
    what: text("What happened, in one sentence, with the names and the numbers"),
    why: text("Why it matters in money, in one sentence"),
    actionLabel: text("The button: a verb and its object, under six words, such as Pause this ad"),
    evidence: text("The numbers that show it, in one sentence"),
  })).describe("One entry for every insight in the input, in the same order"),
});
export type InsightTexts = z.infer<typeof InsightTexts>;

export const LessonSet = z.object({
  lessons: z.array(z.object({
    adIds: list("Every ad the lesson rests on, for and against, ids copied exactly"),
    trait: textOrNull("The trait it is about, exactly as named in the table. Null when the lesson is about a platform or group instead"),
    value: textOrNull("That trait's value, exactly as in the table"),
    platform: Platform.nullable().describe("Null when it holds across platforms"),
    audience: textOrNull("The audience group's name, copied exactly. Null when it holds across groups"),
    direction: z.enum(["does_better", "does_worse"]),
    confidence: z.enum(["clear", "early"]).describe("clear: several ads agree and none contradicts. early: it points one way but rests on few ads"),
    text: text("The lesson as one sentence to the owner, saying what did better or worse, by how much, and on how many ads"),
    nextTime: text("What the next campaign should do because of it, in one sentence"),
  })).describe("Strongest first, at most six. Empty when no ad spent enough to judge"),
  outdated: z.array(z.object({
    lessonId: text("Copied exactly from the earlier lessons"),
    reason: text("What in these results contradicts it, with the numbers"),
  })).describe("Earlier lessons these results clearly contradict. Usually empty"),
  toTest: z.array(z.object({
    idea: text("One thing this brand has not tried"),
    why: text("What in the results makes it worth a try"),
  })).describe("One to three"),
  verdict: text("How the campaign did against its goal, in one or two sentences to the owner, with the numbers that matter"),
});
export type LessonSet = z.infer<typeof LessonSet>;

export const WeeklyDigest = z.object({
  verdict: text("How the week went, in one or two sentences, leading with results and cost per result against the target"),
  learned: z.array(z.object({
    lesson: text("What was learned, in one plain sentence"),
    evidence: text("The ads or numbers that show it, in one sentence"),
  })).describe("The biggest lessons of the week, at most three. Empty when nothing new was learned"),
  watch: textOrNull("The one thing to keep an eye on or decide this week. Null when there is nothing"),
  nextCampaign: z.object({
    sentence: text("The request as the owner would type it, naming what to promote, to whom and when"),
    why: text("Why this one next, pointing to a result, a season or a product"),
  }),
  subject: text("The email subject, under 60 characters, with the week's most useful number or lesson in it"),
});
export type WeeklyDigest = z.infer<typeof WeeklyDigest>;

// Checks in code, after the model has answered

/** One page as the model saw it. `text` must hold everything sent for that page, including structured data. */
export interface SourcePage { url: string; text: string }

const unlinked = (s: string) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
const plain = (s: string) => unlinked(s).normalize("NFKC").toLowerCase().replace(/[\u2018\u2019\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u2033]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/[*_`#>\\|]/g, "").replace(/\s+/g, " ").trim();
const sameUrl = (u: string) => u.trim().replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();

function pageIndex(pages: SourcePage[]) {
  const index = new Map<string, SourcePage & { plain: string }>();
  for (const p of pages) {
    const before = index.get(sameUrl(p.url));
    const merged = before ? `${before.text}\n${p.text}` : p.text;
    index.set(sameUrl(p.url), { url: before?.url ?? p.url, text: merged, plain: plain(merged) });
  }
  return (url: string) => index.get(sameUrl(url)) ?? null;
}

/** True when the words are on the page as written. Cuts marked with three dots are allowed. */
export function isVerbatim(quote: string, source: string): boolean {
  const haystack = plain(source);
  const parts = quote.split(/\.{3}|…|\[\.\.\.\]/).map((p) => plain(p).replace(/^["'\s]+|["'\s.,;:!?]+$/g, "")).filter(Boolean);
  return parts.length > 0 && parts.every((p) => haystack.includes(p));
}

function canonicalNumbers(s: string): Set<string> {
  const found = s.match(/\d{1,3}(?:[  ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,']\d+)*/g) ?? [];
  return new Set(found.map((raw) => {
    const decimal = /^(.*\d)[.,](\d{1,2})$/.exec(raw);
    const whole = (decimal?.[1] ?? raw).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    const fraction = (decimal?.[2] ?? "").replace(/0+$/, "");
    return fraction ? `${whole}.${fraction}` : whole;
  }));
}

/** Numbers in `written` that are nowhere in `source`. Empty means the model changed and invented nothing. 1,200 and 1.200 match; so do 6.10 and 6.1. */
export function unknownNumbers(source: string, written: string): string[] {
  const known = canonicalNumbers(source);
  return [...canonicalNumbers(written)].filter((n) => !known.has(n));
}

const PERSONAL = /[\w.+-]+@[\w-]+\.\w{2,}|(?:^|[\s(])@\w{2,}|(?:^|[\s(])\/?u\/[\w-]+|(?:\+|00)\d[\d\s().-]{7,}\d/i;
export const hasPersonalData = (s: string): boolean => PERSONAL.test(s);

const uniqueBy = <T>(items: T[], key: (t: T) => string): T[] => { const seen = new Set<string>(); return items.filter((i) => { const k = key(i); if (seen.has(k)) return false; seen.add(k); return true; }); };
const codes = (items: string[]) => [...new Set(items.map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))];

/** Keeps the pages that were really in the site map, once each. */
export function toPages(sorted: PageSort, known: string[], max = 25): PageSort["pages"] {
  const byUrl = new Map(known.map((u) => [sameUrl(u), u]));
  return uniqueBy(sorted.pages.flatMap((p) => { const url = byUrl.get(sameUrl(p.url)); return url ? [{ ...p, url }] : []; }), (p) => sameUrl(p.url)).slice(0, max);
}

export function toBrandCard(d: BrandCardDraft, known: { sector: string; keyPages: BrandCardType["keyPages"]; logoAssetId?: string | null }): BrandCardType {
  const { toCheck: _toCheck, ...card } = d;
  return BrandCard.parse({
    ...card,
    voice: { ...d.voice, adjectives: d.voice.adjectives.length ? d.voice.adjectives.slice(0, 5) : ["plain"] },
    colors: uniqueBy(d.colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c.hex.trim())).map((c) => ({ ...c, hex: c.hex.trim().toLowerCase() })), (c) => c.hex),
    countries: codes(d.countries), sector: known.sector, keyPages: known.keyPages, logoAssetId: known.logoAssetId ?? null,
  });
}

/** Drops any fact whose page, quote or numbers are not in the material. A review survives only with its exact words. */
export function toFactDrafts(d: FactsExtract, pages: SourcePage[]): FactDraft[] {
  const find = pageIndex(pages);
  return uniqueBy(d.facts.flatMap((f) => {
    const page = find(f.sourceUrl);
    if (!page || unknownNumbers(page.text, f.text.replace(/\bout of (?:5|10|100)\b/gi, "")).length || (f.attribution && hasPersonalData(f.attribution))) return [];
    const quote = f.quote && isVerbatim(f.quote, page.text) ? f.quote.trim() : null;
    if (f.kind === "review" && !quote) return [];
    const rating = f.rating !== null && f.rating >= 0 && f.rating <= 5 ? f.rating : null;
    const checked = FactDraft.safeParse({ ...f, sourceUrl: page.url, quote, rating });
    return checked.success ? [checked.data] : [];
  }), (f) => plain(f.text));
}

export function toPositioning(d: PositioningDraft): Positioning { return Positioning.parse(d); }

/** Keeps only values the reference library knows, in its own spelling. */
export function toDesignProfile(d: DesignProfileDraft, facets: { styles: string[]; colors: string[]; typography: string[]; moods: string[]; industries: string[] }): DesignProfile {
  const keep = (given: string[], known: string[]) => { const m = new Map(known.map((k) => [k.trim().toLowerCase(), k])); return [...new Set(given.flatMap((g) => m.get(g.trim().toLowerCase()) ?? []))]; };
  return DesignProfile.parse({
    ...d, styles: keep(d.styles, facets.styles), colors: keep(d.colors, facets.colors), typography: keep(d.typography, facets.typography),
    moods: keep(d.moods, facets.moods), industries: keep(d.industries, facets.industries),
  });
}

export function toCompetitorCard(d: CompetitorCardDraft, known: { url: string; logoUrl?: string | null }): CompetitorCard {
  const said = (s: string | null) => s ?? "Not stated on their site";
  return CompetitorCard.parse({ ...d, promise: said(d.promise), visualStyle: said(d.visualStyle), tone: said(d.tone), url: known.url, logoUrl: known.logoUrl ?? null });
}

/** Keeps phrases that are word for word on their page and carry no personal details. */
export function toBuyerPhrases(d: BuyerVoice, pages: SourcePage[]): BuyerVoice["phrases"] {
  const find = pageIndex(pages);
  return uniqueBy(d.phrases.flatMap((p) => {
    const page = find(p.sourceUrl);
    return page && isVerbatim(p.text, page.text) && !hasPersonalData(p.text) ? [{ ...p, text: p.text.trim(), sourceUrl: page.url }] : [];
  }), (p) => plain(p.text));
}

export function toTargeting(d: z.infer<typeof TargetingDraft>): AudienceTargeting {
  const age = (n: number) => Math.min(65, Math.max(13, Math.round(n)));
  const genders = [...new Set(d.genders)];
  return AudienceTargeting.parse({
    ...d, countries: codes(d.countries), ageMin: age(Math.min(d.ageMin, d.ageMax)), ageMax: age(Math.max(d.ageMin, d.ageMax)),
    genders: genders.length !== 1 ? ["all"] : genders, communities: [...new Set(d.communities.map((c) => c.trim().replace(/^\/?r\//i, "")).filter((c) => /^\w{2,21}$/.test(c)))],
  });
}

export function toPersonaDrafts(d: PersonaSet): PersonaDraft[] {
  return d.personas.slice(0, 5).map((p) => PersonaDraft.parse({ ...p, targeting: toTargeting(p.targeting) }));
}

export interface SavedPersona { id: string; name: string; description: string; brief: BuyerBrief; targeting: AudienceTargeting }
/** Joins the plan's groups to the saved personas, and narrows every group to places the sentence named. Budget shares are added by the caller. */
export function toPlanGroups(d: CampaignPlanDraft, personas: SavedPersona[], maxGroups = 3): Omit<PlanAudienceGroup, "budgetShare">[] {
  const { countries, cities } = d.fromTheSentence;
  const named = codes(countries);
  const groups = uniqueBy(d.groups.flatMap((g) => {
    const saved = personas.find((p) => p.id === g.personaId);
    const audience = saved ?? (g.newAudience ? { brief: BuyerBrief.parse(g.newAudience.brief), targeting: toTargeting(g.newAudience.targeting) } : null);
    if (!audience) return [];
    const targeting = { ...audience.targeting, ...(named.length ? { countries: named } : {}), ...(cities.length ? { cities } : named.length ? { cities: [] } : {}) };
    return [{ personaId: saved?.id ?? null, name: g.name, description: g.description, brief: audience.brief, targeting, isTest: g.isTest }];
  }), (g) => g.personaId ?? plain(g.name)).slice(0, Math.max(1, maxGroups));
  if (groups.length && groups.every((g) => g.isTest)) groups[0]!.isTest = false;
  return groups;
}
