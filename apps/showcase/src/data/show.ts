import type { Platform } from "@marketone/core";
import type { Ad, Competitor, Day, Fact, Persona, Phrase, PlanPlatform, Product, Quote } from "../types.ts";

/**
 * Everything the demo shows. Brand, products, prices, facts, buyer phrases and competitors were really read by Lucy from the web on 12 December 2026.
 * Results, the test audience and the ad accounts are simulated, and the screens say so.
 */
export const brand = {
  name: "IKEA", url: "https://www.ikea.com/gb/en", short: "ikea.com/gb", logo: "media/brand/logo.png", accent: "#0058a3",
  oneLiner: "Low-priced Swedish flat-pack furniture and homeware, sold online and in stores across the UK.",
  colors: [{ name: "IKEA yellow", hex: "#ffdb00" }, { name: "IKEA blue", hex: "#0058a3" }, { name: "White", hex: "#ffffff" }, { name: "Near black", hex: "#111111" }, { name: "Price red", hex: "#cc0008" }],
  font: "Noto IKEA", voice: ["homely", "price-led", "plainspoken", "warm"],
  voiceLine: "Short, warm, everyday sentences that talk to you about life at home, usually with a clear price or saving.",
  voiceExample: "You can still get your sofa in time for Christmas",
  audience: ["Students and young renters", "First homes", "Families", "Christmas hosts"],
};

/** In the order they were read. The scan took 76 real seconds; the demo plays it in about 12. */
export const pages = [
  "Affordable furniture and home inspiration", "Products, the full range", "BILLY bookcase, white", "KALLAX cube storage unit, white", "KALLAX desk, black-brown", "ALEX drawer unit, white", "MICKE desk, white",
  "Desks and computer desks", "Assembly by Taskrabbit", "Click and collect", "Returns and claims", "Store locator", "Our history and values", "Questions and answers",
];
export const scan = { pages: 14, products: 20, facts: 79, seconds: 76 };

export const products: Product[] = [
  { id: "kallax-desk", name: "KALLAX desk", detail: "Black-brown, 111x39 cm", price: "£45", was: "£55", photo: "media/products/kallax-desk.webp" },
  { id: "kallax-unit", name: "KALLAX shelving unit", detail: "White, 77x147 cm", price: "£49", photo: "media/products/kallax-unit.webp" },
  { id: "billy", name: "BILLY bookcase", detail: "White, 80x28x202 cm", price: "£55", photo: "media/products/billy.webp" },
  { id: "alex", name: "ALEX drawer unit", detail: "White, 36x70 cm", price: "£55", was: "£70", photo: "media/products/alex.webp" },
  { id: "micke", name: "MICKE desk", detail: "White, 105x50 cm", price: "£79", photo: "media/products/micke.webp" },
  { id: "valevag", name: "VALEVÅG mattress", detail: "Medium firm, Standard King", price: "£229", was: "£299", photo: "media/products/valevag.webp" },
];
export const facts: Fact[] = [
  { text: "The KALLAX desk is £45, down from £55", source: "KALLAX desk page", kind: "price" },
  { text: "The KALLAX shelving unit is rated 4.7 out of 5 from 8,326 reviews", source: "KALLAX shelving unit page", kind: "review" },
  { text: "Any product can go back within 365 days", source: "Returns page", kind: "returns" },
  { text: "Click and collect from a store is free", source: "Click and collect page", kind: "delivery" },
  { text: "Assembly by Taskrabbit starts at £33", source: "Assembly page", kind: "service" },
  { text: "The ALEX drawer unit is £55, down from £70", source: "ALEX drawer unit page", kind: "price" },
  { text: "The KALLAX desk is 39 cm deep", source: "KALLAX desk page", kind: "spec" },
];
export const phrases: Phrase[] = [
  { text: "Good quality bookcase that is easy to assemble. Works well for small spaces.", from: "IKEA product review", kind: "wants" },
  { text: "It is solid and doesn't feel flimsy at all.", from: "IKEA product review", kind: "worries" },
  { text: "Where to buy good quality cheap furniture on sale?", from: "Reddit, r/interiordecorating", kind: "wants" },
  { text: "Lovely finish and very easy to build. Looks stylish and is very functional.", from: "IKEA product review", kind: "wants" },
  { text: "Now houses many, many boxes of shoes in a nice tidy manner.", from: "IKEA product review", kind: "moment" },
  { text: "Some reviewers were not happy with missing or incomplete items.", from: "Trustpilot, Habitat", kind: "worries" },
];
export const personas: Persona[] = [
  { id: "renters", name: "Moving into a small rented room", why: "Students and young renters who just got the keys and need a desk and storage this week.", chosen: true },
  { id: "sofa", name: "A new sofa before Christmas guests", why: "Other shops make to order. IKEA can still deliver in time." },
  { id: "mattress", name: "Afraid of picking the wrong mattress", why: "You can't try before you buy online. IKEA gives 365 nights." },
  { id: "kitchen", name: "A new kitchen, and no idea where to start", why: "Free planning appointments, online and in store." },
];
export const competitors: Competitor[] = [
  { name: "Habitat", says: "Warm and modern, with star ratings on sofas", gap: "Nobody talks about small rented rooms" },
  { name: "The Range", says: "Loud deals and urgent offers", gap: "No help with putting things together" },
  { name: "Cheap Furniture Warehouse", says: "Up to 60% off, low stock counts", gap: "No long returns promise" },
];

export const sentence = "Get students in London to furnish their room with our desks and storage before term starts";
export const PLATFORMS: Platform[] = ["meta", "tiktok", "snapchat", "reddit", "x"];
export const accounts: Record<Platform, string> = { meta: "IKEA UK", tiktok: "IKEA UK", snapchat: "IKEA United Kingdom", reddit: "u/IKEA_UK", x: "@IKEAUK" };

export const plan = {
  name: "Student rooms, London", goal: "Sales", audience: "Students and renters setting up a small room", ages: "18 to 30", place: "London",
  starts: "2026-12-14", ends: "2027-01-10", days: 28, total: 5600, daily: 200, target: 25, expectLow: 190, expectHigh: 320,
  promoted: "KALLAX desk, £45", support: "KALLAX and BILLY storage",
  assumptions: ["Term starts in January, so ads run for the four weeks before it.", "The £45 KALLAX desk leads. KALLAX and BILLY storage support it.", "London only, so free click and collect is always close."],
  platforms: [
    { platform: "meta", daily: 70, goal: "Sales", formats: ["Image", "Carousel"], reason: "The strongest place for sales, and it can show the desk next to the shelves." },
    { platform: "tiktok", daily: 50, goal: "Website conversions", formats: ["Video"], reason: "Room makeovers are what students already watch here." },
    { platform: "snapchat", daily: 30, goal: "Sales", formats: ["Image", "Video"], reason: "Under-25s in London, at a low cost to reach them." },
    { platform: "reddit", daily: 30, goal: "Conversions", formats: ["Image"], reason: "Renters ask here where to find cheap furniture that isn't flimsy." },
    { platform: "x", daily: 20, goal: "Website conversions", formats: ["Image"], reason: "A small test, to learn whether students respond here." },
  ] satisfies PlanPlatform[],
};

export const concepts = {
  tonight: { name: "Keys today, desk tonight", idea: "The first evening in a new room, with one thing already sorted." },
  "small-room": { name: "Small room, big plans", idea: "A room that fits a whole life, because everything has a place." },
  "not-flimsy": { name: "Not flimsy", idea: "Answers the worry renters type themselves, with 8,326 reviews." },
} as const;

const img = (id: string) => `media/ads/${id}.jpg`;
export const ads: Ad[] = [
  { id: "meta-tonight", platform: "meta", concept: "tonight", aspect: "4:5", placement: "feed", kind: "image", src: img("meta-tonight"), alt: "A black-brown KALLAX desk in a small student room in the evening", headline: "Keys today. Desk tonight.", body: "The KALLAX desk is now £45, down from £55. Click and collect is free.", button: "Shop now", score: 84, picked: true },
  { id: "tiktok-tonight", platform: "tiktok", concept: "tonight", aspect: "9:16", placement: "feed", kind: "video", src: "media/ads/tiktok-tonight.mp4", poster: img("tiktok-tonight"), alt: "A student room coming together around a KALLAX desk", headline: "day 1 in the new room", body: "£45 desk, sorted before bedtime", button: "Shop now", score: 88, picked: true },
  { id: "snapchat-tonight", platform: "snapchat", concept: "tonight", aspect: "9:16", placement: "story", kind: "video", src: "media/ads/snapchat-tonight.mp4", poster: img("snapchat-tonight"), alt: "A desk and boxes on moving day", headline: "moving day: done", body: "KALLAX desk, £45", button: "Shop now", score: 79, picked: true },
  { id: "reddit-not-flimsy", platform: "reddit", concept: "not-flimsy", aspect: "1:1", placement: "feed", kind: "image", src: img("reddit-not-flimsy"), alt: "A full KALLAX shelving unit in a rented room", headline: "Cheap shelves that aren't flimsy: 8,326 reviews, 4.7 out of 5", body: "KALLAX. Don't like it? Bring it back within 365 days.", button: "Shop now", score: 81, picked: true },
  { id: "x-small-room", platform: "x", concept: "small-room", aspect: "16:9", placement: "feed", kind: "image", src: img("x-small-room"), alt: "A slim desk along the wall of a small room", headline: "39 cm deep. £45. Fits the room you actually got.", body: "Meet the KALLAX desk.", button: "Shop now", score: 72, picked: true },
  { id: "meta-small-room", platform: "meta", concept: "small-room", aspect: "1:1", placement: "feed", kind: "image", src: img("meta-small-room"), alt: "A small room with KALLAX and BILLY storage", headline: "Small room. Big plans.", body: "Desks and storage that give everything a place. Back within 365 days if it doesn't fit.", button: "Shop now", score: 77, picked: true },
  { id: "tiktok-small-room", platform: "tiktok", concept: "small-room", aspect: "9:16", placement: "feed", kind: "image", src: img("tiktok-small-room"), alt: "A small rented room with shelves used in clever ways", headline: "pov: your room is tiny", body: "and somehow everything fits", button: "Shop now", score: 74, picked: true },
  { id: "snapchat-small-room", platform: "snapchat", concept: "small-room", aspect: "9:16", placement: "story", kind: "image", src: img("snapchat-small-room"), alt: "Shelves filled with a student's things", headline: "it all fits", body: "KALLAX shelves", button: "Shop now", score: 70, picked: true },
  { id: "reddit-tonight", platform: "reddit", concept: "tonight", aspect: "1:1", placement: "feed", kind: "image", src: img("reddit-tonight"), alt: "A plain photo of the KALLAX desk with a lamp", headline: "Moving into a room this week? The KALLAX desk is £45", body: "Click and collect in London is free.", button: "Shop now", score: 68, picked: false },
  { id: "x-not-flimsy", platform: "x", concept: "not-flimsy", aspect: "1:1", placement: "feed", kind: "image", src: img("x-not-flimsy"), alt: "Close view of a filled KALLAX unit", headline: "4.7 out of 5. From 8,326 reviews.", body: "KALLAX.", button: "Shop now", score: 63, picked: false },
];
export const adById = (id: string): Ad => { const ad = ads.find((a) => a.id === id); if (!ad) throw new Error(`No ad ${id}`); return ad; };

/** "Ask for a change" on the first Meta ad: the second picture is ready in advance. */
export const change = { adId: "meta-tonight", ask: "Make the room feel more lived in", src: img("meta-tonight-v2") };
/** The ad that gets turned down in the publish scene, and its fix. */
export const rejection = { adId: "snapchat-tonight", reason: "The price needs to match the page it links to.", fix: "Lucy changed the link to the KALLAX desk page, where the £45 price is shown." };

/** Simulated people from the Brox test audience. Not real customers. */
export const quotes: Quote[] = [
  { adId: "meta-tonight", person: "Amira, 19, first-year student", text: "That's literally my first night. I'd tap just to check the desk fits.", tone: "good", reaction: "Would click" },
  { adId: "tiktok-tonight", person: "Josh, 21, house share in Leyton", text: "Doesn't feel like an ad until the price shows up. And the price is good.", tone: "good", reaction: "Watched to the end" },
  { adId: "reddit-not-flimsy", person: "Priya, 26, renting in Walthamstow", text: "The review count is what gets me. Everyone says cheap shelves wobble.", tone: "good", reaction: "Would click" },
  { adId: "x-not-flimsy", person: "Tom, 24, moving in January", text: "Nice number, but I don't know what I'm looking at.", tone: "warn", reaction: "Scrolled past" },
];
/** Vasa PANO references behind the ads. The asset builder fills in the real ones it looked at. */
export const vasa: { title: string; lesson: string }[] = [
  { title: "Minimal modern home office desk setup", lesson: "A dark desk needs low warm light and a bare wall behind it" },
  { title: "Minimalist Interior with Floor Lamp", lesson: "One lamp and one thing to look at. Leave the rest of the room empty" },
  { title: "IKEA PS 2026 motion graphics ad", lesson: "Plain background, the product does the talking, very few words" },
];

// ── Results: 14 simulated days ───────────────────────────────
const SHAPE: Record<Platform, { cost: number; cpm: number; ctr: number; order: number }> = {
  meta: { cost: 20.5, cpm: 9.4, ctr: 0.0148, order: 118 }, tiktok: { cost: 16.9, cpm: 6.2, ctr: 0.0112, order: 104 }, snapchat: { cost: 23.6, cpm: 5.1, ctr: 0.0094, order: 92 },
  reddit: { cost: 24.8, cpm: 5.8, ctr: 0.0071, order: 131 }, x: { cost: 46, cpm: 6.9, ctr: 0.0058, order: 88 },
};
const wobble = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
export const DAYS = 14;
export const dayAt = (i: number): string => new Date(Date.UTC(2026, 11, 14 + i)).toISOString().slice(0, 10);
export const days: Day[] = (() => {
  const sold = new Map<Platform, number>(), out: Day[] = [];
  for (let d = 0; d < DAYS; d++) PLATFORMS.forEach((platform, p) => {
    const shape = SHAPE[platform], budget = plan.platforms[p]!.daily;
    const spend = Math.round(budget * (0.94 + wobble(d * 7 + p * 31 + 3) * 0.06) * 100) / 100;
    // The first days cost more while each platform learns
    const learning = 1 + 0.75 * Math.exp(-d / 2.6);
    const impressions = Math.round((spend / shape.cpm) * 1000), clicks = Math.round(impressions * shape.ctr * (0.9 + wobble(d + p * 11) * 0.2));
    const before = sold.get(platform) ?? 0, after = before + (spend / (shape.cost * learning)) * (0.85 + wobble(d * 3 + p) * 0.3);
    sold.set(platform, after);
    const sales = Math.floor(after) - Math.floor(before);
    out.push({ date: dayAt(d), platform, spend, impressions, clicks, sales, revenue: sales * shape.order });
  });
  return out;
})();

/** Totals for the first n days, for one platform or all of them. */
export function totals(n: number, platform?: Platform) {
  const t = { spend: 0, impressions: 0, clicks: 0, sales: 0, revenue: 0 };
  const until = dayAt(Math.max(0, Math.min(DAYS, n)) - 1);
  if (n <= 0) return { ...t, cost: null as number | null, returned: null as number | null };
  for (const d of days) if (d.date <= until && (!platform || d.platform === platform)) { t.spend += d.spend; t.impressions += d.impressions; t.clicks += d.clicks; t.sales += d.sales; t.revenue += d.revenue; }
  return { ...t, cost: t.sales ? t.spend / t.sales : null, returned: t.spend ? t.revenue / t.spend : null };
}
/** The main suggestion on the results page. */
export const move = { from: "x" as Platform, to: "tiktok" as Platform, amount: 15, why: "A sale costs about three times as much on X as on TikTok.", gain: "About 4 more sales a week for the same money" };
export const learned = [
  { text: "Videos that start on moving day beat tidy room photos.", use: "The next student campaign starts from moving day." },
  { text: "The exact price in the first line brings cheaper sales than a general line.", use: "Prices go first from now on." },
  { text: "Review counts work best on Reddit.", use: "Reddit ads lead with the rating." },
  { text: "X is expensive for students in London.", use: "X starts as a small test next time." },
];
export const nextIdea = { title: "Small kitchens for shared houses", why: "The same renters searched for kitchen storage after buying a desk.", sentence: "Help house shares in London sort out a small kitchen in January" };
/** Results scene: how each platform's simulated spend and sales split between its ads. */
export const adShares: Record<string, { spend: number; sales: number }> = {
  "meta-tonight": { spend: 0.58, sales: 0.65 }, "meta-small-room": { spend: 0.42, sales: 0.35 }, "tiktok-tonight": { spend: 0.62, sales: 0.75 }, "tiktok-small-room": { spend: 0.38, sales: 0.25 },
  "snapchat-tonight": { spend: 0.55, sales: 0.6667 }, "snapchat-small-room": { spend: 0.45, sales: 0.3333 }, "reddit-not-flimsy": { spend: 1, sales: 1 }, "x-small-room": { spend: 1, sales: 1 },
};

// ── New campaign: ideas made from real products ──────────────
/** `fits`: the product belongs to the sentence about desks and storage. */
export const ideas = [
  { id: "kallax-desk", title: "KALLAX desk, now £45", why: "It was £55. A lower price is worth telling people.", sentence: "Sell more KALLAX desks now they are £45", fits: true },
  { id: "kallax-unit", title: "KALLAX shelves, 4.7 out of 5", why: "8,326 reviews back it up.", sentence: "Show people why 8,326 reviews give KALLAX shelves 4.7 out of 5", fits: true },
  { id: "billy", title: "BILLY bookcase, £55", why: "80 cm wide, so it fits a small room.", sentence: "Sell BILLY bookcases to people with a small room", fits: true },
  { id: "alex", title: "ALEX drawers, now £55", why: "They were £70.", sentence: "Sell more ALEX drawer units now they are £55", fits: true },
  { id: "valevag", title: "VALEVÅG mattress, now £229", why: "It was £299.", sentence: "Sell more VALEVÅG mattresses now they are £229", fits: false },
];

/** What Lucy changed by itself so each platform accepts the ads (publish scene). */
export const platformFixes: Record<Platform, string> = {
  meta: "Nothing to change. Both ads already fit.",
  tiktok: "Left out the headline field, which TikTok does not use.",
  snapchat: "Kept headlines under Snapchat's 34 characters.",
  reddit: "Left out the age range, which Reddit does not offer.",
  x: "Set ages to 18 to 34, the closest range X has.",
};
