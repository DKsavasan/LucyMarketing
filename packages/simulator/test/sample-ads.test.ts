import { describe, expect, it } from "vitest";
import { planHistory, type HistoryAd, type HistoryCampaign, type HistoryInput } from "../src/index.ts";
import { promiseIn } from "../src/promises.ts";
import { feature, warm } from "../src/safe.ts";
import { nameIn, praiseIn, sayName, sayPrice, sentencesOf } from "../src/selling.ts";
import { NEVER, SHOPS, cafe, course, furniture, hostile, plumber, thin } from "./shops.ts";

const SEEDS = Array.from({ length: 25 }, (_, n) => n * 7 + 1);
type Plans = { campaigns: HistoryCampaign[]; ads: HistoryAd[] }[];
const planned = new Map<HistoryInput, Plans>();
/** Every test looks at the same plans, so they are made once. */
const all = (i: HistoryInput): Plans => { const known = planned.get(i) ?? make(i); planned.set(i, known); return known; };
const make = (i: HistoryInput): Plans => SEEDS.map((seed) => planHistory({ ...i, seed })).map(({ campaigns }) => ({ campaigns, ads: campaigns.flatMap((c) => c.groups.flatMap((g) => g.ads)) }));
/** Every text somebody sees in an ad. */
const wordsIn = (a: HistoryAd): string[] => [a.name, a.copy.overlay.headline, a.copy.overlay.sub ?? "", ...Object.values(a.copy.platforms).flatMap((p) => [p!.headline, p!.body])].filter(Boolean);
const plain = (t: string): string => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
/** Long enough to have been cut out of a longer text, which is what went wrong before. */
const cutFrom = (line: string, sources: string[]): string | undefined => {
  const t = plain(line);
  // Said again in a fixed form on purpose, so it may be the start of what the website says
  if (t === "free click and collect") return undefined;
  return t.split(" ").length < 4 ? undefined : sources.find((s) => s.startsWith(`${t} `));
};

describe("the words of sample ads", () => {
  const runs = Object.entries(SHOPS).map(([name, input]) => ({ name, input, plans: all(input) }));

  it.each(runs)("never cuts a sentence of the $name", ({ input, plans }) => {
    const sources = [input.brand.oneLiner, input.brand.whatTheySell, ...input.products.map((p) => p.description ?? ""), ...input.facts.flatMap((f) => [f.text, f.quote ?? ""]), ...input.personas.flatMap((p) => [p.brief.situation, p.brief.desiredResult, ...p.brief.pains, ...p.brief.phrases])].flatMap((t) => sentencesOf(t).map(plain));
    for (const { ads } of plans) for (const a of ads) for (const line of [a.copy.overlay.headline, a.copy.overlay.sub ?? "", ...Object.values(a.copy.platforms).flatMap((p) => [p!.headline, ...p!.body.split(/(?<=[.!?”])\s/)])]) {
      expect(cutFrom(line, sources), line).toBeUndefined();
      expect(line, line).not.toMatch(/[,:;(]$|…|\.\.\./);
    }
  });
  it.each(runs)("keeps to the text limits of every platform for the $name", ({ input, plans }) => {
    for (const { ads } of plans) for (const a of ads) {
      for (const [p, t] of Object.entries(a.copy.platforms)) {
        const max: { headline?: number; body?: number } = input.limits![p as "meta"]!;
        expect(t!.headline.length, t!.headline).toBeLessThanOrEqual(max.headline ?? 60);
        expect(t!.body.length, t!.body).toBeLessThanOrEqual(max.body ?? 260);
        expect(t!.headline.length).toBeGreaterThan(1);
        expect(t!.body.length).toBeGreaterThan(1);
      }
      expect(a.copy.overlay.headline.length).toBeLessThanOrEqual(50);
    }
  });
  it.each(runs)("never says the same in headline and text, or in two ads, for the $name", ({ plans }) => {
    for (const { ads } of plans) {
      for (const a of ads) for (const p of Object.values(a.copy.platforms)) {
        expect(plain(p!.body).includes(plain(p!.headline)) && plain(p!.headline).split(" ").length > 2, `${p!.headline} / ${p!.body}`).toBe(false);
        expect(plain(p!.body)).not.toBe(plain(p!.headline));
        const said = p!.body.split(/(?<=[.!?”])\s/).map(plain);
        expect(new Set(said).size, p!.body).toBe(said.length);
      }
      expect(new Set(ads.map((a) => plain(a.copy.overlay.headline))).size).toBe(ads.length);
    }
  });
  it.each(runs)("gives the campaigns of the $name short names that differ", ({ plans }) => {
    for (const { campaigns } of plans) {
      expect(new Set(campaigns.map((c) => c.name)).size).toBe(campaigns.length);
      for (const c of campaigns) { expect(c.name.length, c.name).toBeLessThanOrEqual(46); if (campaigns.every((x) => x === c || x.productId !== c.productId)) expect(c.name).not.toContain(","); expect(c.name).not.toMatch(/\d+\s*(?:x|cm|m²)|[()|[\]]|20\d\d|inkl|\bwhite\b|Notdienst/); }
    }
  });
  it("leaves out legal notes, fees, bad reviews, low ratings, old offers and other brands", () => {
    const never: [HistoryInput, RegExp][] = [
      [furniture, /withdrawal|unused|packaging|does not cover|scratches|APR|pay later|Members|supplies last|WARNING|anchored|broken|screws|expensive|3\.1|1 star|2 stars|reviewer|Oakmere|1987|polyester|£5\b|late though|landlord|terrible/i],
      [plumber, /Widerruf|Geschäftsbedingungen|MwSt|The company|Leider|zu spät|They do not|radiator|who to call/i],
      [course, /Refunds are not|viewed|EARLY20|March|not typical|never answered|Edition|From Zero|From zero|1 sketchbook PDF|podcasts/],
      [cafe, /koşul|iade|soğuk|kötü|The cafe|Sunday|Neighbours|Kişilik/],
    ];
    for (const [input, banned] of never) for (const { ads } of all(input)) for (const a of ads) for (const t of wordsIn(a)) expect(t).not.toMatch(banned);
  });
  it("makes ads from names, prices and true promises when everything else is a complaint, a limit, a warning or a claim", () => {
    const plans = all(hostile), texts = new Set(plans.flatMap((p) => p.ads.flatMap(wordsIn)));
    for (const t of texts) for (const n of NEVER) expect(plain(t).includes(plain(n)) || plain(n).includes(plain(t)) && plain(t).split(" ").length > 2, `${t} / ${n}`).toBe(false);
    // Whole lines and nothing else: the list says what may be said, so a new kind of bad sentence cannot slip in
    for (const t of texts) expect(["Kestrel", "Trail bottle", "Trail bottle, £24", "Kestrel: Trail bottle", "Trail bottle, Kestrel.", "Steel bottles for long walks", "Steel bottles for long walks.", "Steel bottles", "10 year guarantee", "10 year guarantee."]).toContain(t);
    expect(plans.every((p) => p.campaigns.length === 1 && p.ads.length >= 3)).toBe(true);
  });
  it("shows stars only with how many people gave them, and only good ones", () => {
    const shop = (text: string, rating: number): HistoryInput => ({ ...thin, products: [{ id: "c", name: "Candle", priceText: "€18" }], facts: [{ id: "r", kind: "rating", text, rating }] });
    const said = (text: string, rating: number): string[] => planHistory(shop(text, rating)).campaigns.flatMap((c) => c.groups.flatMap((g) => g.ads.flatMap(wordsIn))).filter((t) => /rated|stars|\d\.\d/i.test(t));
    expect(new Set(said("The candle is rated 4.7 out of 5 from 212 reviews.", 4.7))).toContain("Rated 4.7 out of 5 from 212 reviews");
    for (const [text, rating] of [["The candle is rated 4.7 out of 5.", 4.7], ["The candle is rated 4.1 out of 5 from 900 reviews.", 4.1], ["The candle is rated 5 out of 5 from 2 reviews.", 5]] as const) expect(said(text, rating), text).toEqual([]);
  });
  it("does not use the words of somebody who wants another product, and no fact of one product for another", () => {
    for (const { campaigns } of all(furniture)) for (const c of campaigns) {
      const text = c.groups.flatMap((g) => g.ads.flatMap(wordsIn)).join(" ");
      if (c.productId) expect(["shelf", "bed"]).toContain(c.productId); // Nobody here is looking for a lamp
      if (c.productId !== "bed") expect(text).not.toMatch(/HÖGVIK|partner|stiff back|sleep/i);
      if (c.productId !== "shelf") expect(text).not.toMatch(/SKÄRNÄS|books|4\.6/i);
    }
  });
  it("makes enough of a past from a handful of good facts, and shows prices the way people write them", () => {
    for (const [input, price] of [[furniture, "£49"], [plumber, "89 €"], [course, "$149"], [cafe, /₺850|240 TL/]] as const) {
      const plans = all(input);
      for (const { campaigns, ads } of plans) { expect(campaigns.length).toBeGreaterThanOrEqual(2); expect(ads.length).toBeGreaterThanOrEqual(6); }
      expect(plans.flatMap((p) => p.ads).some((a) => wordsIn(a).some((t) => (typeof price === "string" ? t.includes(price) : price.test(t))))).toBe(true);
    }
  });
  it("marks an ad with a price, a proof or an offer only when it shows one", () => {
    for (const { input, plans } of runs) for (const { ads } of plans) for (const a of ads) {
      const shown = [a.copy.overlay.headline, a.copy.overlay.price ?? "", ...Object.values(a.copy.platforms).flatMap((p) => [p!.headline, p!.body])].join(" ");
      if (a.traits.hasPrice) expect(shown, `${input.brand.name}: ${shown}`).toMatch(/[£$€₺]|TL/);
      if (a.copy.overlay.price) expect(a.traits.hasPrice).toBe(true);
    }
  });
  it("makes fewer ads when less is known, and none from legal notes and complaints alone", () => {
    expect(planHistory(thin).campaigns).toEqual([]);
    expect(planHistory({ ...thin, language: "not a language" }).campaigns).toEqual([]);
    const some = planHistory({ ...thin, facts: [...thin.facts, { id: "x", kind: "benefit", text: "Each candle burns for 50 hours." }, { id: "y", kind: "delivery", text: "Free delivery over €30." }], products: [{ id: "c", name: "Candle", priceText: "€18" }] }).campaigns;
    expect(some).toHaveLength(1);
    expect(some[0]!.groups.flatMap((g) => g.ads.map((a) => a.copy.overlay.headline)).sort()).toEqual(expect.arrayContaining(["Each candle burns for 50 hours"]));
    expect(some[0]!.groups.flatMap((g) => g.ads).length).toBeLessThanOrEqual(4);
  });
});

describe("the parts", () => {
  it("says a product the way a person would", () => {
    const names: [string, string, string?][] = [
      ["BILLO Bookcase - white 80x28x202 cm", "BILLO Bookcase"], ["Oak side table, natural, 45 x 45 cm", "Oak side table"], ["10″ Tailor Shears", "Tailor Shears"], ["Crème brûlée (4 x 100 g)", "Crème brûlée"], ["Merino-Pullover Größe M, dunkelblau", "Merino-Pullover"], ["Everyday Bottle 500 ml", "Everyday Bottle"],
      ["Kestrel 500", "Kestrel 500"], ["Flat White", "Flat White"], ["Red Velvet Cake", "Red Velvet Cake"], ["1:1 coaching", "1:1 coaching"], ["Web design for restaurants and cafes in Manchester", "Web design for restaurants"], ["WINTER SALE BLANKET", "Winter sale blanket"], ["Acme | Garden chair", "Garden chair", "Acme"], ["Course: Learn to bake sourdough bread at home", "Learn to bake sourdough bread at home"],
      ["Kahve Makinesi - Siyah 1.2 L", "Kahve Makinesi"], ["Harlow - Kitchen Scissors", "Harlow Kitchen Scissors"], ["Harlow - Black / White", "Harlow"], ["Oak shelf now £25 in store", "Oak shelf"], ["Tom &amp; Daughter™ Soap", "Tom & Daughter Soap"],
    ];
    for (const [full, short, brand] of names) expect(sayName(full, brand), full).toBe(short);
  });
  it("says one price, and none when there are several or no currency", () => {
    const prices: [string | null, string, string | null][] = [
      ["55.00 GBP", "en", "£55"], ["starting at £33", "en", "from £33"], ["£12 a month", "en", "£12 a month"], ["1.299,00 €", "de", "1.299 €"], ["ab 120 €", "de", "ab 120 €"], ["₺850", "tr", "₺850"], ["$34 or $60 for two", "en", null], ["Ask us", "en", null], [null, "en", null], ["249", "en", null],
    ];
    for (const [text, language, said] of prices) expect(sayPrice(text, language), String(text)).toBe(said);
  });
  it("takes praise only from people who were happy", () => {
    expect(praiseIn("Sturdy and easy to build. The box was dented.", 5)).toEqual(["Sturdy and easy to build."]);
    expect(praiseIn("Great quality, lovely colour.", 3)).toEqual([]);
    expect(praiseIn("Lovely to sit on. Arrived broken.", null)).toEqual([]);
    expect(praiseIn("Not bad at all.", 5)).toEqual([]);
    expect(nameIn("Verified buyer")).toBeNull();
    expect(nameIn("Zoë")).toBe("Zoë");
  });
  it("repeats praise only when there are stars behind it and something good in it", () => {
    for (const [t, stars] of [["Great bottle, if you like waiting.", null], ["Lovely colour.", null], ["Wash at 30 degrees.", 5], ["It finally helped with my back pain.", 5], ["Works better than my Oakmere.", 5]] as const) expect(praiseIn(t, stars).filter((s) => warm(s)), t).toEqual([]);
    for (const t of ["Sturdy and easy to build.", "I finally draw every day!", "My daughter loves hers."]) expect(praiseIn(t, 5).filter((s) => warm(s)), t).toEqual([t]);
  });
  it("lets a feature through only when it says what a thing does, holds or is made of", () => {
    const good: [string, string][] = [
      ["en", "Keeps drinks hot for 12 hours."], ["en", "Made by hand in Sheffield since 1912."], ["en", "Holds up to 13 kg per shelf."], ["en", "Folds flat in 10 seconds."], ["en", "Comes with three brushes and a pad."], ["en", "Every lid is dishwasher safe."], ["en", "Soles are sewn by hand."], ["en", "More than 8,000 students have finished the course."],
      ["de", "Jede Tasche ist von Hand genäht, aus Leder gefertigt."], ["fr", "Cousu main à Lyon."], ["es", "Hecho a mano en Sevilla."], ["it", "Fatto a mano in Toscana."], ["nl", "Met de hand gemaakt in Gent."], ["pt", "Feito à mão em Lisboa."], ["tr", "Kahvemizi her sabah kendimiz kavuruyoruz."],
    ];
    for (const [l, t] of good) expect(feature(t, l), t).toBe(true);
    const bad = [
      ...NEVER, "Holds your back straight all day.", "Made with magnesium to calm your nerves.", "Lose 5 kg in two weeks.", "Earn £500 a week from home.", "Dishwasher safe, except the lid.", "Made in a kitchen that handles sesame.", "Lasts 3 times longer than other bottles.", "Same quality as Dyson at half the price.", "Comes with a 2 year guarantee on parts.", "Comes without batteries.", "Batteries sold separately.", "Works with some kettles.", "Made to order in 8 weeks.", "Comes in a box with 3 scratches.",
      "The right of withdrawal does not apply to", "Orders cannot be returned once opened.", "Valid until 31 March.", "Yes, within 30 days, even if you have used it.", "A reviewer says it is made of steel.", "Call us on +44 20 7946 0958.", "Tested to EN 12520.", "We opened our first shop in 1987.", "Cheaper than Oakmere on every shelf.", "Anything we have never read before.",
      "Nicht für Kinder unter 3 Jahren geeignet.", "Nur noch 3 Stück auf Lager.", "Hilft gegen Rückenschmerzen.", "Der Deckel ist nicht spülmaschinenfest.", "Günstiger als Möbelhaus Nord.", "Ne convient pas aux enfants de moins de 3 ans.", "Contient des noix et du gluten.", "Plus que 3 en stock.", "No apto para menores de 3 años.", "Solo quedan 3 unidades.", "Kapağı bulaşık makinesinde yıkanmaz.", "Bel ağrısına iyi gelir.", "İlk dükkanımızı 1998'de açtık.",
    ];
    for (const t of bad) for (const l of ["en", "de", "fr", "es", "it", "nl", "pt", "tr", "fi"]) expect(feature(t, l), `${l}: ${t}`).toBe(false);
  });
  it("says a promise again only when it understood every word of it", () => {
    const said: [string, string, string, string | null][] = [
      ["delivery", "en", "Free next day delivery on all orders over £30.", "Free next-day delivery over £30"], ["delivery", "de", "Kostenloser Versand ab 50 €", "Kostenloser Versand ab 50 €"], ["delivery", "tr", "200 TL üzeri ücretsiz kargo", "200 TL üzeri ücretsiz kargo"],
      ["delivery", "en", "Free delivery to members.", null], ["delivery", "en", "Free delivery over £50 excluding the Highlands.", null], ["delivery", "en", "Delivery costs £3, free over £50.", null],
      ["guarantee", "en", "The bottle comes with a 10-year guarantee.", "10 year guarantee"], ["guarantee", "de", "5 Jahre Garantie auf jede Reparatur.", "5 Jahre Garantie auf jede Reparatur"], ["guarantee", "en", "10 year guarantee on the steel body.", null], ["guarantee", "en", "Lifetime guarantee against leaks.", null], ["guarantee", "en", "Guarantee is void if the bottle is dropped.", null],
      ["returns", "en", "Return within 365 days for a full refund.", "365 days to change your mind"], ["returns", "en", "Return unopened items within 30 days.", null], ["returns", "en", "Returns accepted within 7 days.", null],
      ["offer", "en", "15% off your first order.", "15% off your first order"], ["offer", "en", "20% off everything this weekend.", null], ["offer", "en", "Save £10 with code TEN.", null], ["offer", "en", "Only 3 left in stock.", null],
    ];
    for (const [kind, language, text, out] of said) expect(promiseIn({ kind, text, language, names: new Set(["trail", "bottle"]), trade: new Set(["reparatur", "bottles"]) }), text).toBe(out);
  });
});
