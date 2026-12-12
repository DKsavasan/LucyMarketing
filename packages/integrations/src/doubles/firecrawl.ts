import { assertPublicUrl, verifyFirecrawlSignature } from "../firecrawl.ts";
import { callVendor } from "../lib/call.ts";
import { IntegrationError, type CallContext, type FirecrawlClient, type IntegrationConfig, type IntegrationDeps, type ScrapedPage, type SearchHit } from "../types.ts";

/** Small real PNGs, so code that downloads a screenshot or a logo has something to store. */
const SCREENSHOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAGQCAIAAABQzC7SAAAFs0lEQVR42u3bsQ1AUBSGUXOIxACGMIHFjGQDhfYlJqDVqC2goCB5953km+DPPeWt2qGXlGmVCSSAJQEsCWAJYEkASwJYEsASwJIAlgSwBLAkgCUBLOkXwOexRcpBCGCAJYABlgAGWAADLAEMsAQwwBLAAAtggCWAAZYABlgASwJYEsCSAJYAlgSwJIAlgE0gASwJYEkASwBLAlgSwJJuAAf7B5SKCmAJYEkASwJYAlgSwJIAlgSwBLAkgCUBLAEsCWBJAEsCWAJYEsCSAJYEsATwg5qmlnIJYIAFMMASwABLAAMsgAGWAAZYAhhgCWCABTDAEsAASwADLIABBlgAAywBDLAEMMACGGAJYIAlgAGWAAZYAAMsAQywBDDAAhhggAUwwBLAAEsAAyyAAZYABlgCGGAJYIAFMMASwABLAAMsgAGWAAZYAhhgCWCABTDAEsAASwBLAlgSwJIAlgCWBLAkgCUBLAEsCWBJAEsASwJYEsCSAJYAlgSwJIAlASwBLCkk4HXs9CSHKIABFsAAAyyAAQZYAAMsAQywAAYYYAEsgAUwwBLAAAtggAEWwABLAAMsgAEGWADDCbAABlgCGGABDDDAAlgAC2CABTDAAAtggAEWwABLAAMsgAEGWAALYGUIWBLAkgCWAJYEsCSAJYAlASwJYEkASwBLAlgSwJIAlgCWBLAkgCWAJQEsCWBJAEsASwJYEsCSAJYAlgSwJIAlgCUBLAlgSQBLAEsCWFIGgOe0FNWrcfY0FdWrcaY5FRXAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMcEzAkr4OYAlgSQBLAlgCWBLAkgCWBLAEsCSAJQEsASwJYEkASwJYAlgSwJIAlgSwBLAkgCUBLAEsCWBJAEsCWAJYEsCSAJYEsASwJIAlASwBLAlgSQBLAlgCWBLAkgCWALaCBLAkgCUBLAEsCWBJAEsCWAJYEsCSAJYAlgSwJIAlASwBLAlgSQBLAlgK0QW1FdpBeUNOYgAAAABJRU5ErkJggg==";
const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAA0klEQVR42u3a2xGFIBRD0XRiKVZw+y9HO/CCHjDEzfiNWc74guhYfAhAEGD77e2HEaArd7lEb+Wuksgk/W2DTKLfZsgtfa9BbtF7GbJN32iQc/oWg8zT/zXIP/21IRcw7rarnVnl137oU+EbgNFP7tr5VX7jTnixALAFzPl6qT0LAB/AtA/g2hMBAAAAAAAAAAAAAOAA4IcGwHMAyyoAngOWXxtled0DsPwODZt8HoDl94kTduoTuhIJbZWEvlBIYyuhMxfSWkzojeY0d3O606+ME5Xz2QhYLpWpAAAAAElFTkSuQmCC";

type PageKey = "/" | "/products/everyday-bottle" | "/pricing" | "/about" | "/reviews" | "/faq";
interface Site { name: string; description: string; colors: Record<string, string>; font: string; tone: string; pages: Partial<Record<PageKey, { title: string; markdown: string }>>; product: { title: string; price: number; was?: number; description: string } | null }

const titleCase = (s: string) => s.split(/[-_]/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");

/** The invented shop. It takes its name from whatever address was asked for, so any URL gives a complete business to work with. */
function shop(host: string): Site {
  const name = titleCase(host.replace(/^www\./, "").split(".")[0] ?? "Shop") || "Shop";
  return {
    name, description: `${name} makes steel bottles and lunch boxes that survive a commute and can be repaired at home.`,
    colors: { primary: "#1F4D3F", secondary: "#F6F1E7", accent: "#D98A2B", background: "#FFFFFF", textPrimary: "#1C1C1A", link: "#1F4D3F" }, font: "Work Sans", tone: "plain and dry-humoured",
    product: { title: "The Everyday Bottle", price: 34, was: 42, description: "600 ml steel bottle. Keeps drinks cold for 24 hours and hot for 12. Every part can be replaced." },
    pages: {
      "/": { title: `${name} | Bottles and lunch boxes you can repair`, markdown: `Free delivery over $50. 30 days to change your mind.\n\n# Built to be dropped\n\nSteel bottles and lunch boxes for people who carry lunch to work. Lose a lid? Buy a lid, not a bottle.\n\n[Shop the Everyday Bottle](/products/everyday-bottle)\n\n## Why people switch\n\n- Keeps drinks cold for 24 hours and hot for 12\n- Every seal, lid and handle is sold on its own, from $4\n- 10-year guarantee on the steel body\n\n> "Dropped it down two flights of stairs. One dent, zero leaks." Maya, verified buyer\n\nRated 4.7 out of 5 from 1,284 reviews.\n\n## Best sellers\n\nThe Everyday Bottle, $34. The Two-Tier Lunch Box, $46. The Commuter Set, $72.` },
      "/products/everyday-bottle": { title: `The Everyday Bottle | ${name}`, markdown: `# The Everyday Bottle\n\n**$34.00** ~~$42.00~~\n\n600 ml steel bottle in forest, sand and slate. Weighs 310 g. Fits a car cup holder and a bike cage.\n\n- Cold for 24 hours, hot for 12\n- 18/8 steel, no plastic touches your drink\n- Dishwasher safe, including the lid\n- 10-year guarantee on the body, 2 years on the seal\n\n## What you get\n\nOne bottle, one spare seal and a repair card that shows how to change every part.\n\nIn stock. Ships within 1 working day.` },
      "/pricing": { title: `Prices and sets | ${name}`, markdown: `# Prices\n\n| Item | Price |\n| --- | --- |\n| Everyday Bottle, 600 ml | $34 |\n| Two-Tier Lunch Box | $46 |\n| Commuter Set, bottle and lunch box | $72, saves $8 |\n| Spare lid | $9 |\n| Spare seal | $4 |\n\nOrders of 10 or more for a workplace get 15% off and free engraving.` },
      "/about": { title: `About us | ${name}`, markdown: `# We got tired of throwing bottles away\n\n${name} started in 2019 when Ana Ruiz, a bike courier, broke her fourth bottle in a year because of a lid nobody sold on its own.\n\nWe are a team of 11. We design everything in Lisbon and make it in a family factory in Braga. In 2025 we sold 18,400 spare parts, which means 18,400 bottles that did not go in the bin.` },
      "/reviews": { title: `Reviews | ${name}`, markdown: `# What buyers say\n\n4.7 out of 5 from 1,284 reviews.\n\n> "I have thrown away so many bottles because of the lid. Being able to buy just the lid for nine dollars is the whole reason I bought this." Jonas\n\n> "Ice still rattling at 6pm. I fill it at 7 in the morning." Priya\n\n> "Heavier than my old plastic one, but it does not taste of anything." Sam\n\n> "I wish it came in a bigger size for long rides." Leo\n\n> "The lunch box actually fits a proper lunch, not three crackers." Maya` },
      "/faq": { title: `Questions and answers | ${name}`, markdown: `# Questions\n\n## How long does delivery take?\n\n2 to 4 working days in the United States, 3 to 6 in Europe. Free over $50, otherwise $5.\n\n## Can I send it back?\n\nYes, within 30 days, even if you have used it.\n\n## What does the guarantee cover?\n\nLeaks, rust and loss of insulation for 10 years. Dents are normal and do not count.\n\n## Can I put fizzy drinks in it?\n\nYes. Open the lid slowly.` },
    },
  };
}

const COMPETITORS: Record<string, Site> = {
  "coldwell.example": {
    name: "Coldwell", description: "Premium insulated bottles in 24 colours.", colors: { primary: "#12284C", secondary: "#E9EEF5", accent: "#5AA9E6", background: "#FFFFFF", textPrimary: "#12284C" }, font: "Poppins", tone: "polished and sporty",
    product: { title: "Coldwell Classic 24 oz", price: 45, description: "Triple-wall insulation, 24 colours, lifetime warranty." },
    pages: { "/": { title: "Coldwell | Hydration, perfected", markdown: "# Hydration, perfected\n\nTriple-wall insulation in 24 colours. From $45.\n\n- Cold for 36 hours\n- Limited lifetime warranty\n- Trusted by 40 college teams\n\nFree shipping over $75." }, "/pricing": { title: "Shop all | Coldwell", markdown: "# Shop all\n\nClassic 24 oz $45. Trail 32 oz $55. Kids 12 oz $28." } },
  },
  "trailpour.example": {
    name: "Trailpour", description: "Lightweight bottles for hikers and runners.", colors: { primary: "#C8452D", secondary: "#FFF3E8", accent: "#2E2E2E", background: "#FFF3E8", textPrimary: "#2E2E2E" }, font: "Barlow", tone: "energetic and outdoorsy",
    product: { title: "Trailpour Ultralight", price: 29, description: "190 g, the lightest steel bottle we could make." },
    pages: { "/": { title: "Trailpour | Carry less, go further", markdown: "# Carry less, go further\n\nThe Ultralight weighs 190 g. $29.\n\n- Cold for 12 hours\n- Clips to any pack\n- 1% of sales goes to trail repair\n\n\"Forgot it was in my bag.\" Trail runner, Boulder" } },
  },
  "boxwright.example": {
    name: "Boxwright", description: "Budget lunch boxes and bottles for families.", colors: { primary: "#F2B705", secondary: "#FFFFFF", accent: "#0F7173", background: "#FFFFFF", textPrimary: "#222222" }, font: "Nunito", tone: "cheerful and family-friendly",
    product: { title: "Boxwright School Set", price: 19, description: "Bottle and lunch box for school. Leak-tested." },
    pages: { "/": { title: "Boxwright | Lunch sorted", markdown: "# Lunch sorted from $19\n\nBottle and box sets for school mornings.\n\n- Dishwasher safe\n- Name labels included\n- 1-year guarantee\n\nBuy 2 sets, save 10%." } },
  },
};

const COMMUNITY: SearchHit[] = [
  { url: "https://community.example/threads/leaking-lids", title: "Why does every insulated bottle die at the lid?", snippet: "Third bottle this year. The steel is fine, the seal goes and nobody sells the seal.", markdown: "Third bottle this year. The steel is fine, the seal goes and nobody sells the seal. I would pay twice as much for one I can fix.\n\n- Reply: same here, I just want something that does not leak in my laptop bag.\n- Reply: I gave up and went back to a cheap plastic one." },
  { url: "https://community.example/threads/worth-the-money", title: "Are $40 bottles actually worth it?", snippet: "It is a bottle. Convince me it is not just a logo.", markdown: "It is a bottle. Convince me it is not just a logo.\n\n- Reply: mine has lasted six years so it works out cheaper.\n- Reply: the colour choice is what you pay for.\n- Reply: check the warranty, half of them do not cover the lid." },
  { url: "https://community.example/threads/work-lunch", title: "Lunch box that fits a real meal?", snippet: "Everything I find is made for a toddler or a bodybuilder.", markdown: "Everything I find is made for a toddler or a bodybuilder. I want leftovers and a fork, in one box, without sauce on my notebook.\n\n- Reply: two-tier ones are the answer.\n- Reply: I am too tired in the morning to pack five little pots." },
  { url: "https://reviews.example/steel-bottles", title: "Steel bottle reviews: what 300 buyers complain about", snippet: "Leaks (41%), heavy (22%), taste (14%), price (12%).", markdown: "What 300 buyers complain about: leaks (41%), heavy (22%), metallic taste (14%), price (12%). What they praise: cold drinks at the end of the day, survives drops." },
];

const jobs = new Map<string, ScrapedPage[]>();

/** Same calls, no network. Every URL serves the invented shop, except the three invented competitors. */
export function createFirecrawlDouble(config: IntegrationConfig, deps: IntegrationDeps): FirecrawlClient {
  const run = async <T>(task: string, ctx: CallContext, make: () => T): Promise<T> =>
    (await callVendor(deps, { vendor: "firecrawl", task, ctx, timeoutMs: 5_000, retries: 0, run: async () => ({ value: make(), units: { credits: 0 } }) })).value;
  return {
    map: ({ url, limit = 200, search, ctx }) => run("map", ctx, () => {
      const { origin, host } = assertPublicUrl(url);
      const site = siteFor(host);
      const pages = Object.entries(site.pages).map(([path, p]) => ({ url: `${origin}${path === "/" ? "" : path}`, title: p.title, description: path === "/" ? site.description : null }));
      return pages.filter((p) => !search || `${p.url} ${p.title}`.toLowerCase().includes(search.toLowerCase())).slice(0, limit);
    }),
    scrape: ({ url, formats, ctx }) => run("scrape", ctx, () => pageFor(url, formats)),
    startBatch: ({ urls, formats, ctx }) => run("batch", ctx, () => {
      const jobId = `double-${jobs.size + 1}-${urls.length}`;
      jobs.set(jobId, urls.map((u) => pageFor(u, formats)));
      return { jobId };
    }),
    batchResult: (jobId, ctx = { workspaceId: null }) => run("batch_status", ctx, () => {
      const pages = jobs.get(jobId);
      if (!pages) throw new IntegrationError({ vendor: "firecrawl", kind: "not_found", message: `No batch ${jobId}`, plain: "That could not be found." });
      return { status: "done" as const, completed: pages.length, total: pages.length, pages };
    }),
    search: ({ query, limit = 10, includeDomains, read, ctx }) => run("search", ctx, () => {
      const rivals = Object.entries(COMPETITORS).map(([host, s]): SearchHit => ({ url: `https://${host}/`, title: s.pages["/"]!.title, snippet: s.description, markdown: s.pages["/"]!.markdown }));
      const voices = Boolean(includeDomains?.length) || /review|reddit|forum|complain|opinion|worth it|problem|hate|love/i.test(query);
      return (voices ? COMMUNITY : [...rivals, ...COMMUNITY]).slice(0, limit).map((h) => ({ ...h, markdown: read ? h.markdown : null }));
    }),
    verifyWebhook: (headers, rawBody) => verifyFirecrawlSignature(config.firecrawlWebhookSecret, headers, rawBody),
  };
}

const siteFor = (host: string) => COMPETITORS[host.replace(/^www\./, "")] ?? shop(host);

function pageFor(url: string, formats: Parameters<FirecrawlClient["scrape"]>[0]["formats"]): ScrapedPage {
  const at = assertPublicUrl(url);
  const site = siteFor(at.host);
  const wanted = at.pathname.replace(/\/$/, "") || "/";
  const guess = wanted in site.pages ? wanted : /product|shop|store/.test(wanted) ? "/products/everyday-bottle" : /price|pricing|plan/.test(wanted) ? "/pricing" : /about|story|team/.test(wanted) ? "/about" : /review|testimonial/.test(wanted) ? "/reviews" : /faq|help|deliver|return/.test(wanted) ? "/faq" : "/";
  const page = site.pages[guess as PageKey] ?? site.pages["/"]!;
  const has = (f: (typeof formats)[number]) => formats.includes(f);
  const { product } = site;
  const price = (amount: number) => ({ amount, currency: "USD", formatted: `$${amount.toFixed(2)}` });
  return {
    url: at.href, title: page.title, description: site.description, markdown: has("markdown") ? page.markdown : "",
    screenshotUrl: has("screenshot") ? SCREENSHOT : null,
    images: has("images") ? ["hero", "everyday-bottle-forest", "everyday-bottle-sand", "lunch-box"].map((n) => `${at.origin}/images/${n}.jpg`) : [],
    links: has("links") ? Object.keys(site.pages).map((p) => `${at.origin}${p === "/" ? "/" : p}`) : [],
    branding: has("branding") ? {
      colorScheme: "light", brandName: site.name, logo: LOGO, colors: site.colors, fonts: [{ family: site.font, role: "heading" }, { family: "Inter", role: "body" }],
      typography: { fontFamilies: { primary: "Inter", heading: site.font } }, images: { logo: LOGO, favicon: LOGO, ogImage: `${at.origin}/images/hero.jpg` }, tone: { voice: site.tone },
    } : null,
    products: has("product") && product && /product/.test(guess) ? [{
      title: product.title, brand: site.name, category: "Drinkware", url: at.href, description: product.description,
      variants: ["Forest", "Sand", "Slate"].map((title, i) => ({ id: `v${i + 1}`, title, values: { colour: title }, price: price(product.price), ...(product.was ? { sale: { originalPrice: price(product.was) } } : {}), availability: { inStock: true, text: "In stock" }, images: [{ url: `${at.origin}/images/everyday-bottle-${title.toLowerCase()}.jpg` }] })),
    }] : [],
    json: null, language: "en", statusCode: 200,
  };
}
