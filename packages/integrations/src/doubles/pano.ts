import recorded from "../../../../docs/pano-tools.json" with { type: "json" };
import { callVendor } from "../lib/call.ts";
import { IntegrationError, type CallContext, type DesignReference, type IntegrationConfig, type IntegrationDeps, type PanoClient } from "../types.ts";

type Row = [id: string, title: string, summary: string, styles: string[], colors: string[], typography: string[], moods: string[], industries: string[], layout: string, hierarchy: string, takeaway: string, palette: string[], category?: string];

const ROWS: Row[] = [
  ["split-shot", "Bottle on split colour", "One product stands on the line where two flat colours meet.", ["photographic", "minimal"], ["high-contrast", "warm"], ["sans-serif", "oversized"], ["confident", "bold"], ["ecommerce", "retail"], "Split vertical, product centred on the seam", "Product first, five-word headline above, price small at the foot", "Let the colour split do the work of a background and keep the headline under six words.", ["#1F4D3F", "#F2E3C6", "#D98A2B"]],
  ["receipt", "The receipt", "A shop receipt lists what the buyer no longer pays for.", ["typographic", "flat"], ["neutral", "light"], ["monospace"], ["playful", "friendly"], ["fintech", "retail"], "Single narrow column on a wide plain field", "Receipt total is the largest figure, logo last", "Turn a saving into an object people already read line by line.", ["#FFFFFF", "#1C1C1A", "#E4DFD3"]],
  ["night-desk", "Desk at 11pm", "A phone glows on a dark desk with one line of type beside it.", ["cinematic", "dark-mode"], ["dark", "cool"], ["sans-serif"], ["calm", "technical"], ["saas", "productivity"], "Subject lower right, type upper left, half the frame empty", "Light source pulls the eye to the product, then the line of text", "One light source in a dark frame makes a small product feel important.", ["#0B0F1A", "#2E4A7D", "#DDE6F5"]],
  ["before-after", "Tuesday and Wednesday", "Two identical frames a day apart show one visible change.", ["editorial", "photographic"], ["light", "neutral"], ["serif", "mixed-serif-sans"], ["trustworthy", "calm"], ["beauty", "health"], "Two equal panels with a hairline between", "Day labels lead, then the difference, then the product", "Keep both photos in the same light so the change is believed.", ["#F7F2EC", "#B98B73", "#3A2E28"]],
  ["hand-note", "Note on the fridge", "A handwritten note is taped over a kitchen photo.", ["organic", "photographic"], ["warm", "earthy"], ["handwritten"], ["warm", "friendly"], ["food", "family"], "Full-bleed photo with a paper note off-centre", "Note reads first, product is found second", "A note in plain words feels like it came from someone, not a brand.", ["#EADBC8", "#8C5A3C", "#4F6D57"]],
  ["big-number", "41 percent", "One huge number fills the frame and the proof sits in a small line below.", ["typographic", "infographic"], ["high-contrast", "vibrant"], ["oversized", "condensed"], ["bold", "professional"], ["b2b", "analytics"], "Number fills 70 percent of the frame, footnote strip at the foot", "Number, then what it measures, then the source", "A real number with its source beats three adjectives.", ["#FF5A36", "#111111", "#FFFFFF"]],
  ["flat-lay", "Everything in the bag", "A neat overhead layout of a day bag with the product in the middle.", ["photographic", "minimal"], ["muted", "neutral"], ["sans-serif"], ["calm", "sophisticated"], ["travel", "ecommerce"], "Grid of objects with even gaps, product larger than the rest", "Product by size, then neighbours that tell the story", "Choose the objects around the product to say who it is for.", ["#D8D2C4", "#5B6B5F", "#22302A"]],
  ["comic-strip", "Three panels", "Three drawn panels follow a spill, a sigh and a fix.", ["illustrated", "playful"], ["pastel", "vibrant"], ["handwritten", "display"], ["playful", "fun"], ["family", "food"], "Three equal panels read left to right", "Story first, product only in the last panel", "Show the annoying moment before the product appears.", ["#FFD9A0", "#7FB7BE", "#2B2D42"]],
  ["chat-bubble", "Sent at 08:12", "A chat between two friends ends with a link to the product.", ["flat", "light-mode"], ["light", "cool"], ["sans-serif"], ["friendly", "energetic"], ["apps", "saas"], "Message bubbles stacked, last one highlighted", "Last bubble carries the offer", "Write it the way a friend would type it, with no full stops at the end.", ["#E8F0FE", "#1A73E8", "#202124"]],
  ["macro-detail", "The seal, up close", "An extreme close-up shows one part most people never notice.", ["photographic", "cinematic"], ["dark", "monochrome"], ["sans-serif", "all-caps"], ["premium", "dramatic"], ["hardware", "automotive"], "Detail fills the frame, caption runs along the edge", "Texture first, caption second", "Show the part that fails on cheaper products.", ["#16181B", "#6E7781", "#C9CED4"]],
  ["poster-type", "Monday needs this", "A poster built from three lines of heavy type and a tiny product.", ["typographic", "retro"], ["warm", "duotone"], ["display", "oversized"], ["bold", "energetic"], ["events", "education"], "Type runs edge to edge, product in the lower third", "Line one, line two, product, button", "Make the product tiny when the words are the joke.", ["#E94F37", "#F6F7EB", "#393E41"]],
  ["window-light", "Morning by the window", "A person uses the product in soft window light, face turned away.", ["photographic", "editorial"], ["warm", "light"], ["serif"], ["calm", "elegant"], ["home", "beauty"], "Subject on the right third, open space on the left for type", "Hands and product, then the light, then the words", "Hands in use say more than a portrait looking at the camera.", ["#FBF3E4", "#C7A27C", "#54483A"], "photography"],
];

const REFERENCES: DesignReference[] = ROWS.map(([id, title, summary, styles, colors, typography, moods, industries, layout, hierarchy, takeaway, palette, category = "ad-creatives"]) =>
  ({ id: `sample/${id}`, title, url: null, summary, styles, colors, typography, moods, industries, category, layout, hierarchy, takeaway, palette }));

const all = (pick: (r: DesignReference) => string[]) => [...new Set(REFERENCES.flatMap(pick))].sort();
const tagsOf = (r: DesignReference) => [...r.styles, ...r.colors, ...r.typography, ...r.moods, ...r.industries];
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);

/** Twelve invented references, ranked by shared words and tags, so the same question always gets the same answer. */
export function createPanoDouble(_config: IntegrationConfig, deps: IntegrationDeps): PanoClient {
  const run = async <T>(task: string, ctx: CallContext, make: () => T): Promise<T> => (await callVendor(deps, { vendor: "pano", task, ctx, timeoutMs: 5_000, retries: 0, run: async () => ({ value: make() }) })).value;
  const find = (id: string) => {
    const hit = REFERENCES.find((r) => r.id === id);
    if (!hit) throw new IntegrationError({ vendor: "pano", kind: "not_found", message: `No reference ${id}`, plain: "That reference could not be found." });
    return hit;
  };
  return {
    facets: (ctx) => run("facets", ctx, () => ({
      categories: ["ad-creatives", "photography", "branding", "website-styles"], styles: all((r) => r.styles), colors: all((r) => r.colors), typography: all((r) => r.typography), moods: all((r) => r.moods), industries: all((r) => r.industries),
    })),
    search: ({ query, category, styles = [], colors = [], typography = [], moods = [], industries = [], limit = 12, ctx }) => run("search", ctx, () => {
      const asked = new Set(words(query));
      const wanted = new Set([...styles, ...colors, ...typography, ...moods, ...industries].map((t) => t.toLowerCase()));
      const score = (r: DesignReference) => tagsOf(r).filter((t) => wanted.has(t)).length * 3 + words(`${r.title} ${r.summary} ${tagsOf(r).join(" ")}`).filter((w) => asked.has(w)).length + (category && r.category === category.toLowerCase().replace(/\s+/g, "-") ? 1 : 0);
      return REFERENCES.map((r, at) => ({ r, s: score(r), at })).sort((a, b) => b.s - a.s || a.at - b.at).slice(0, limit).map(({ r }) => ({ ...r }));
    }),
    describe: (id, ctx) => run("describe", ctx, () => ({ ...find(id) })),
    similar: (id, ctx) => run("similar", ctx, () => {
      const tags = new Set(tagsOf(find(id)));
      return REFERENCES.filter((r) => r.id !== id).map((r) => ({ r, s: tagsOf(r).filter((t) => tags.has(t)).length })).sort((a, b) => b.s - a.s).slice(0, 6).map(({ r }) => ({ ...r }));
    }),
    palette: (hexes, ctx) => run("palette", ctx, () => {
      const roles = ["primary", "accent", "background", "text", "secondary"];
      return { notes: `${hexes.length} colours checked. Use the darkest for text and the lightest behind it, and keep the accent for one element per ad.`, pairings: hexes.map((hex, i) => ({ hex: hex.toUpperCase(), role: roles[i] ?? "other" })) };
    }),
    tools: async () => Object.values(recorded.tools).map((t) => ({ name: t.name, description: "", inputSchema: { type: "object", properties: {} } })),
  };
}
