import type { HistoryFact, HistoryInput, HistoryPersona } from "../src/index.ts";
import { TARGETING } from "./fixtures.ts";

/** Made-up businesses with the kind of facts a website really gives: useful ones between legal notes, bad reviews and long shop names. */
const facts = (list: [kind: string, text: string, o?: Partial<HistoryFact>][]): HistoryFact[] => list.map(([kind, text, o], n) => ({ id: `f${n}`, kind, text, ...o }));
const buyer = (name: string, o: Partial<HistoryPersona["brief"]> = {}): HistoryPersona => ({ id: null, name, description: name, targeting: TARGETING, brief: { situation: "", jobToBeDone: "", pains: [], desiredResult: "", objections: [], phrases: [], ...o } });
const LIMITS = { meta: { headline: 40, body: 125 }, tiktok: { body: 100 }, snapchat: { headline: 34 }, reddit: { headline: 150, body: 40_000 }, x: { headline: 70, body: 255 } } as const;
const base = { platforms: ["meta", "tiktok", "snapchat", "reddit", "x"], goals: ["sales", "traffic"], dailyBudget: 250, timezone: "Europe/London", seed: 11, now: "2026-12-12T15:00:00Z", days: 80, judgeAccuracy: 0.8, limits: LIMITS } satisfies Partial<HistoryInput>;

export const furniture: HistoryInput = {
  ...base, currency: "GBP", language: "en", avoid: ["Oakmere"],
  brand: { name: "Fjällbo", oneLiner: "Simple furniture for small flats", whatTheySell: "Shelves, desks and beds that fit small rooms", website: "https://fjallbo.example" },
  products: [
    { id: "shelf", name: "SKÄRNÄS Shelving unit - white stained oak effect 77x147 cm", priceText: "49.00 GBP", description: "A shelving unit that stands upright or lies on its side. Two people can put it together in half an hour.", url: "https://fjallbo.example/skarnas", bestSeller: true },
    { id: "bed", name: "HÖGVIK Pocket sprung mattress - medium firm/light blue Standard King", priceText: "£229", description: "Pocket springs that move on their own, so one sleeper does not wake the other." },
    { id: "lamp", name: "Tindra LED table lamp, brass-colour/black, 35 cm", priceText: "starting at £33" },
  ],
  facts: facts([
    ["returns", "The right of withdrawal does not apply to mattresses, cut-to-size worktops and goods made to the customer's specifications."],
    ["returns", "Return within 365 days for a full refund."], ["returns", "Items must be unused and in their original packaging to be exchanged."],
    ["price", "SKÄRNÄS Shelving unit, white stained oak effect, 77x147 cm costs £49.00.", { productId: "shelf" }],
    ["spec", "SKÄRNÄS Shelving unit, white stained oak effect, 77x147 cm holds up to 13 kg per shelf.", { productId: "shelf" }],
    ["rating", "SKÄRNÄS Shelving unit is rated 4.6 out of 5 from 1,204 reviews.", { rating: 4.6, productId: "shelf" }], ["rating", "The Tindra lamp is rated 3.1 out of 5 from 88 reviews.", { rating: 3.1, productId: "lamp" }],
    ["review", "A customer gave the shelving unit 1 star and said it arrived broken.", { quote: "Arrived broken and the second one had no screws.", rating: 1, productId: "shelf" }],
    ["review", "A reviewer gave 2 stars.", { quote: "Good quality but too expensive.", rating: 2 }],
    ["review", "A buyer was happy with the shelving unit.", { quote: "Sturdy and very easy to build!", rating: 5, attribution: "Anonymous reviewer", productId: "shelf" }],
    ["review", "A buyer sleeps well.", { quote: "Best sleep in years. Delivery was late though.", rating: 5, attribution: "Maja", productId: "bed" }],
    ["guarantee", "The HÖGVIK mattress has a 10 year guarantee.", { productId: "bed" }], ["guarantee", "Guarantee does not cover normal wear, cuts or scratches."],
    ["delivery", "Delivery costs from £5 for small parcels."], ["delivery", "Free click and collect from every store."], ["benefit", "The HÖGVIK mattress arrives rolled up, so it fits in a small car.", { productId: "bed" }],
    ["spec", "The mattress cover is made of 64% polyester, 36% cotton, 220 g/m², quilted, with a wadding of recycled polyester."], ["benefit", "WARNING: Furniture must be anchored to the wall to prevent tipping over."],
    ["offer", "Members pay £39 until 24 December 2026, while supplies last."], ["other", "Buy now, pay later with 0% APR representative."], ["number", "Fjällbo opened its first store in Malmö in 1987."], ["benefit", "Cheaper than Oakmere on every shelf."],
  ]),
  personas: [
    buyer("People who need shelves in a small rented room", { situation: "Boxes still stacked by the door", pains: ["Their landlord does not allow drilling", "Nowhere to put my books"], desiredResult: "A tidy room by Sunday", phrases: ["Will it fit through my stairwell?", "arrived with a dent, terrible customer service"] }),
    buyer("Couples whose mattress is worn out", { situation: "Waking up with a stiff back", pains: ["I feel every move my partner makes", "Unsure which firmness to choose"], desiredResult: "Sleeping through the night", phrases: ["can I try it at home first?"] }),
  ],
};

/** A service, written about in German, with prices the German way. */
export const plumber: HistoryInput = {
  ...base, currency: "EUR", language: "de", timezone: "Europe/Berlin", goals: ["leads"],
  brand: { name: "Rohrfuchs", oneLiner: "Installateur für Altbauwohnungen in Leipzig", whatTheySell: "Reparatur von Heizung, Bad und Rohren", website: "https://rohrfuchs.example" },
  products: [{ id: "check", name: "Heizungs-Check für Altbauwohnungen (inkl. Anfahrt, bis 80 m²)", priceText: "89,00 €", description: "Wir prüfen Ihre Heizung an einem Vormittag." }, { id: "drain", name: "Rohrreinigung | Notdienst Leipzig & Umgebung", priceText: "ab 120 €" }],
  facts: facts([
    ["benefit", "Wir kommen innerhalb von 2 Stunden."], ["guarantee", "5 Jahre Garantie auf jede Reparatur."], ["offer", "Die Anfahrt ist kostenlos."], ["number", "Über 1.400 Wohnungen seit 2009 betreut."], ["rating", "4,8 von 5 Sternen bei 212 Bewertungen.", { rating: 4.8 }],
    ["returns", "Das Widerrufsrecht erlischt, wenn die Leistung vollständig erbracht wurde."], ["other", "Es gelten unsere Allgemeinen Geschäftsbedingungen."], ["price", "Preise zzgl. MwSt. und Material."], ["benefit", "The company says it is available on weekends."],
    ["review", "Kunde war zufrieden.", { quote: "Freundlich, pünktlich und sauber gearbeitet.", rating: 5, attribution: "Jörg" }], ["review", "Kunde war unzufrieden.", { quote: "Leider zwei Stunden zu spät.", rating: 2, attribution: "Anna" }],
  ]),
  personas: [buyer("Tenants in old buildings", { situation: "The radiator stays cold", pains: ["They do not know who to call"], desiredResult: "A warm flat", phrases: ["Was kostet das ungefähr?"] }), buyer("Landlords", { phrases: ["Kommen Sie auch am Samstag?"] })],
};

/** One person who sells a course, with prices in dollars and a name nobody would say in full. */
export const course: HistoryInput = {
  ...base, currency: "USD", language: "en", timezone: "America/New_York",
  brand: { name: "Inés Draws", oneLiner: "I teach people to draw their own neighbourhood", whatTheySell: "Online drawing courses", website: "https://inesdraws.example" },
  products: [{ id: "c", name: "The Complete Urban Sketching Masterclass: From Zero to a Full Sketchbook in 30 Days (2026 Edition)", priceText: "$149.00 USD", description: "Thirty short lessons you can do on a lunch break. You keep every lesson for good." }, { id: "m", name: "Sketch Club", priceText: "$12 a month" }],
  facts: facts([
    ["number", "More than 8,000 students have finished the course."], ["guarantee", "14 day money back guarantee."], ["benefit", "Every lesson takes ten minutes."], ["spec", "30 lessons, 4 live calls, 1 sketchbook PDF, a private group, a certificate and lifetime updates."],
    ["review", "A student liked it.", { quote: "I finally draw every day! Honestly the best money I spent this year, and I have tried a lot of other courses before this one.", attribution: "Noor", rating: 5 }], ["review", "A student did not like it.", { quote: "The videos are great but support never answered.", attribution: "Tom" }],
    ["returns", "Refunds are not available after 14 days or if more than 30% of the course has been viewed."], ["offer", "Use code EARLY20 before March 31 for 20% off."], ["other", "Results are not typical and depend on practice."], ["press", "Inés was a guest on three drawing podcasts in 2025."],
    ["benefit", "You only need a pencil and any paper you have at home."],
  ]),
  personas: [buyer("Beginners who stopped drawing at school", { situation: "A sketchbook with two pages filled", pains: ["I never know what to draw"], desiredResult: "A full sketchbook in a month", phrases: ["Is this for total beginners?"] }), buyer("Travellers", { pains: ["All my trips look the same in photos"], desiredResult: "Trips you remember by drawing them" })],
};

/** A cafe in Turkish, with lira and dotted letters. */
export const cafe: HistoryInput = {
  ...base, currency: "TRY", language: "tr", timezone: "Europe/Istanbul", goals: ["awareness"],
  brand: { name: "Çınaraltı Kahve", oneLiner: "Kadıköy'de kendi kavurduğu kahveyi sunan küçük bir kafe", whatTheySell: "Kahve, kahvaltı ve ev yapımı tatlılar", website: "https://cinaralti.example" },
  products: [{ id: "k", name: "Serpme Kahvaltı (2 Kişilik) - Hafta İçi", priceText: "₺850", description: "Reçellerimizi kendimiz yapıyoruz." }, { id: "s", name: "San Sebastian Cheesecake", priceText: "240 TL" }],
  facts: facts([
    ["benefit", "Kahvemizi her sabah kendimiz kavuruyoruz."], ["number", "2014'ten beri aynı köşedeyiz."], ["offer", "İkinci çay bizden, ücretsiz."], ["rating", "Google'da 5 üzerinden 4,7 puan, 930 yorum.", { rating: 4.7 }],
    ["other", "Kampanya koşulları değişebilir, stoklarla sınırlıdır."], ["returns", "Açılmış ürünlerde iade edilmez."], ["review", "Bir müşteri memnun kaldı.", { quote: "Peynirli börek harika, çalışanlar çok güler yüzlü.", attribution: "Elif", rating: 5 }],
    ["review", "Bir müşteri memnun kalmadı.", { quote: "Kahve soğuktu, servis çok kötü.", attribution: "Can", rating: 1 }], ["benefit", "The cafe has outdoor seating under a plane tree."],
  ]),
  personas: [buyer("Neighbours who want a slow breakfast", { situation: "Sunday morning with nothing in the fridge", phrases: ["Rezervasyon gerekiyor mu?"] })],
};

/** Nearly everything on this website is a legal note or a complaint. */
export const thin: HistoryInput = {
  ...base, currency: "EUR", language: "en", brand: { name: "Lumo", oneLiner: "", whatTheySell: "Candles", website: "https://lumo.example" }, products: [{ id: "c", name: "Candle", priceText: null }],
  facts: facts([["returns", "The right of withdrawal does not apply to opened candles."], ["review", "One star.", { quote: "The glass was cracked.", rating: 1 }], ["spec", "Never leave a burning candle unattended, keep it away from children, pets, curtains and other flammable objects."]]),
  personas: [buyer("People who like candles")],
};
/** Sentences that may never be in an ad, in no field and under no kind: complaints, limits, safety notes, stock, time, health, income and other brands. */
export const NEVER = [
  "Would give zero stars if I could.", "Guarantee is void if the bottle is dropped.", "Not suitable for children under 3.", "Sale ends Sunday.", "The lid is not dishwasher safe.", "Contains nuts and gluten.", "Only 3 left in stock.", "Cures back pain.", "The only bottle that beats the big brands.",
  "The handle came off after a week.", "Support never replied.", "I want my money back.", "Batteries sold separately.", "Hand wash recommended.", "Selling fast, get yours now.", "Helps you fall asleep in ten minutes.", "Our buyers earn £500 a week.", "Keep out of reach of children.", "Twice as light as any other flask.", "Offer closes at midnight.",
];
/** A shop where every free text is one of those, whatever the website reader took it for. */
export const hostile: HistoryInput = {
  ...base, currency: "GBP", language: "en", brand: { name: "Kestrel", oneLiner: "Steel bottles for long walks", whatTheySell: "Steel bottles", website: "https://kestrel.example" },
  products: [{ id: "b", name: "Trail bottle 500 ml", priceText: "£24", description: NEVER.slice(0, 9).join(" ") }],
  facts: facts([...NEVER.flatMap((text, n) => ["benefit", "spec", "guarantee", "offer", "delivery", "number"].map((kind): [string, string, Partial<HistoryFact>] => [kind, text, n % 2 ? { productId: "b" } : {}])), ...NEVER.map((quote, n): [string, string, Partial<HistoryFact>] => ["review", "What a buyer wrote.", { quote, rating: n % 3 ? 5 : null }]), ["guarantee", "10 year guarantee."]]),
  personas: [buyer("Walkers", { situation: NEVER[9]!, pains: NEVER, desiredResult: NEVER[15]!, phrases: NEVER }), buyer("Campers", { pains: NEVER, phrases: NEVER.map((t) => t.replace(/\.$/, "?")) })],
};
export const SHOPS = { furniture, plumber, course, cafe, thin };
