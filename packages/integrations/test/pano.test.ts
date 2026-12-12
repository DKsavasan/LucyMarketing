import { afterEach, describe, expect, it } from "vitest";
import recordedTools from "../../../docs/pano-tools-recorded.json" with { type: "json" };
import mapping from "../../../docs/pano-tools.json" with { type: "json" };
import { buildArgs, resolveTool, type McpTool, type Synonyms, type ToolMapping } from "../src/lib/mcp.ts";
import { createPano } from "../src/pano.ts";
import replies from "./fixtures/pano-replies.json" with { type: "json" };
import { ctx, webConfig, webDeps } from "./support/deps.ts";
import { startMcp, type FakeTool } from "./support/mcp-server.ts";

const str = { type: "string" };
const strs = { type: "array", items: str };
let stop: (() => Promise<void>) | null = null;
afterEach(async () => { await stop?.(); stop = null; });

async function pano(tools: () => FakeTool[], key = "pano-key") {
  const server = await startMcp("pano-key", tools);
  stop = server.stop;
  const deps = webDeps();
  return { server, deps, client: createPano(webConfig({ panoApiKey: key }), deps, { url: server.url }) };
}

const recorded = (name: string, run: FakeTool["run"]): FakeTool => ({ ...(recordedTools.tools.find((t) => t.name === name) as unknown as FakeTool), run });
const real = (): FakeTool[] => [
  recorded("list_facets", () => replies.facets),
  recorded("search_inspiration", () => ({ structuredContent: replies.search })),
  recorded("get_inspiration", () => replies.describe),
  recorded("similar_items", () => ({ structuredContent: replies.similar })),
  recorded("analyze_palette", () => ({ structuredContent: replies.palette })),
  recorded("save_to_board", () => { throw new Error("must never be called"); }),
];

describe("PANO with its real tools and real answers", () => {
  it("searches with filters in PANO's own shape", async () => {
    const { client, server } = await pano(real);
    const found = await client.search({ query: "bold product ad", category: "Ad Creatives", styles: ["dark-mode"], moods: ["bold"], limit: 3, ctx });
    expect(server.calls[0]).toEqual({ name: "search_inspiration", args: { query: "bold product ad", category: "ad-creatives", limit: 3, filters: { style: ["dark-mode"], mood: ["bold"] }, verbose: true, diversify: true } });
    expect(found).toHaveLength(3);
    expect(found[0]).toMatchObject({ id: "ad-creatives/meta-1085959307649152-75a39714", title: "Hera prompt and ad examples", category: "ad-creatives", styles: ["dark-mode", "typographic", "playful"], industries: ["ai", "design", "marketing"], palette: ["#090909", "#A89B9B", "#98C42C", "#615B61", "#DC3807"] });
    expect(found[0]!.url).toMatch(/^https:\/\/images\.vasa\.works\//);
    expect(found[0]!.summary.length).toBeGreaterThan(20);
  });

  it("reads the takeaway and the visual description out of the markdown body", async () => {
    const { client } = await pano(real);
    const ref = await client.describe("ad-creatives/meta-1085959307649152-75a39714", ctx);
    expect(ref.takeaway).toBe("Maintain a stable headline and input field while colorful examples supply the main visual change.");
    expect(ref.hierarchy).toMatch(/bold white headline/);
    expect(ref.layout).toBe("centered, stacked, overlapping");
  });

  it("reads facets, similar items and palettes", async () => {
    const { client } = await pano(real);
    const facets = await client.facets(ctx);
    expect(facets.styles[0]).toBe("photographic");
    expect(facets.categories).toContain("ad-creatives");
    expect(facets.categories).toHaveLength(18);
    expect((await client.similar("ad-creatives/meta-1085959307649152-75a39714", ctx)).map((r) => r.title)).toContain("Crossed-Out Time and Colorful Ad Cards");
    const palette = await client.palette(["#0F2A43", "#F4B942", "#FFFFFF"], ctx);
    expect(palette.pairings).toEqual([{ hex: "#0F2A43", role: "secondary" }, { hex: "#F4B942", role: "primary" }, { hex: "#FFFFFF", role: "text" }]);
    expect(palette.notes).toContain("#0F2A43 on #FFFFFF (14.66 to 1)");
  });
});

describe("PANO after its tools change", () => {
  const renamed = (): FakeTool[] => [
    { name: "save_items", description: "Save search results to a board", annotations: { readOnlyHint: false, destructiveHint: true }, inputSchema: { type: "object", properties: { query: str, limit: { type: "integer" } } }, run: () => { throw new Error("must never be called"); } },
    { name: "findReferences", description: "Natural language search over design references", inputSchema: { type: "object", properties: { text: str, visual_style: str, mood: strs, max_results: str }, required: ["text"] }, run: () => "Here you go:\n```json\n{\"matches\":[{\"reference_id\":\"r1\",\"name\":\"Poster\",\"facets\":{\"style\":\"bold, flat\"},\"swatches\":[\"#abc\",\"not a colour\"]}]}\n```" },
    { name: "reference_details", description: "Full record for an item", inputSchema: { type: "object", properties: { ids: strs }, required: ["ids"] }, run: (a) => ({ items: [{ id: (a.ids as string[])[0], title: "Poster", key_takeaway: "One idea", description: "Big type" }] }) },
    { name: "related_items", description: "Items like this one", inputSchema: { type: "object", properties: { item_id: str }, required: ["item_id"] }, run: () => ({ result: [{ id: "r2", title: "Second" }] }) },
    { name: "colour_palette_check", description: "Contrast and roles for hex colours", inputSchema: { type: "object", properties: { colours: strs }, required: ["colours"] }, run: () => ({ notes: "Good contrast.", pairings: { primary: "#112233", text: { hex: "#fff" } } }) },
    { name: "filter_vocabulary", description: "Facet values you can filter on", inputSchema: { type: "object", properties: {} }, run: () => ({ styles: ["flat"], moods: [{ value: "calm", count: 3 }], categories: ["posters"] }) },
  ];

  it("finds the new tools, fits the arguments and still reads the answers", async () => {
    const { client, server } = await pano(renamed);
    expect(await client.search({ query: "poster", styles: ["flat", "bold"], moods: ["calm"], colors: ["warm"], limit: 1, ctx })).toEqual([
      { id: "r1", title: "Poster", url: null, summary: "bold, flat", styles: ["bold", "flat"], colors: [], typography: [], moods: [], industries: [], category: null, layout: null, hierarchy: null, takeaway: null, palette: ["#AABBCC"] },
    ]);
    expect(server.calls[0]).toEqual({ name: "findReferences", args: { text: "poster", visual_style: "flat", mood: ["calm"], max_results: "1" } });
    expect(await client.describe("r1", ctx)).toMatchObject({ id: "r1", takeaway: "One idea", summary: "Big type" });
    expect(await client.similar("r1", ctx)).toMatchObject([{ id: "r2" }]);
    expect(await client.palette(["#112233"], ctx)).toEqual({ notes: "Good contrast.", pairings: [{ hex: "#112233", role: "primary" }, { hex: "#FFFFFF", role: "text" }] });
    expect(await client.facets(ctx)).toMatchObject({ styles: ["flat"], moods: ["calm"], categories: ["posters"] });
  });

  it("looks again when a remembered tool has gone", async () => {
    let tools = real();
    const { client, server } = await pano(() => tools);
    await client.describe("a", ctx);
    tools = renamed();
    expect((await client.search({ query: "poster", limit: 1, ctx }))[0]!.id).toBe("r1");
    expect(server.seen.lists).toBe(2);
    expect(server.calls.map((c) => c.name)).toEqual(["get_inspiration", "search_inspiration", "findReferences"]);
  });

  it("never picks a tool that changes data, and gives up when nothing fits", () => {
    const tools = recordedTools.tools as unknown as McpTool[];
    const { name: _name, ...search } = mapping.tools.search;
    const synonyms = mapping.synonyms as Synonyms;
    const without = (names: string[]) => tools.filter((t) => !names.includes(t.name));
    for (const [job, m] of Object.entries(mapping.tools)) {
      const guess = resolveTool(tools, { ...(m as unknown as ToolMapping), name: "gone" }, synonyms);
      expect(guess?.name, job).toBe(m.name);
    }
    expect(resolveTool(without(["search_inspiration"]), { ...(search as unknown as ToolMapping), name: "gone" }, synonyms)?.annotations?.readOnlyHint).not.toBe(false);
    expect(resolveTool([], mapping.tools.search as unknown as ToolMapping, synonyms)).toBeNull();
  });
});

describe("PANO calls", () => {
  it("caches per workspace for a day", async () => {
    const { client, server, deps } = await pano(real);
    await client.describe("x", ctx); await client.describe("x", ctx);
    expect(server.calls).toHaveLength(1);
    await client.describe("x", { workspaceId: "ws2" });
    expect(server.calls).toHaveLength(2);
    expect([...deps.store.values()].every((v) => v.ttl === 86_400)).toBe(true);
    expect(deps.usage.filter((u) => u.cached && u.task === "describe")).toHaveLength(1);
  });

  it("widens a search that its filters emptied", async () => {
    const search = recorded("search_inspiration", (a) => ("filters" in a ? { returned: 0, results: [], suggestions: ["try fewer filters"] } : { results: replies.search.results }));
    const { client, server } = await pano(() => [search]);
    expect(await client.search({ query: "soap ad", moods: ["serene"], ctx })).toHaveLength(3);
    expect(server.calls[1]!.args).toMatchObject({ query: "soap ad serene" });
  });

  it("counts calls, and gives them a cost only when the price of one is known", async () => {
    const { client, deps } = await pano(real);
    await client.search({ query: "one", ctx });
    expect(deps.usage.at(-1)).toMatchObject({ task: "search", units: { calls: 1 }, costUsd: 0, workspaceId: "ws1" });
    deps.unitPrice = async (vendor, unit) => (vendor === "pano" && unit === "calls" ? 0.25 : null);
    await client.search({ query: "two", ctx });
    expect(deps.usage.at(-1)).toMatchObject({ units: { calls: 1 }, costUsd: 0.25 });
    await client.search({ query: "two", ctx });
    expect(deps.usage.at(-1)).toMatchObject({ cached: true, costUsd: 0 });
  });

  it("gives plain errors for a missing key, a refused key and an error answer", async () => {
    const refused = await pano(real, "wrong");
    await expect(refused.client.facets(ctx)).rejects.toMatchObject({ vendor: "pano", kind: "auth" });
    await expect(createPano(webConfig(), webDeps()).facets(ctx)).rejects.toMatchObject({ kind: "not_configured" });
    await refused.server.stop();
    const { client } = await pano(() => [recorded("get_inspiration", () => ({ error: "not_found", message: "No item nope" }))]);
    await expect(client.describe("nope", ctx)).rejects.toMatchObject({ kind: "not_found", retryable: false });
  });
});

it("fits object arguments to a schema that spells its names another way", () => {
  const tool: McpTool = { name: "t", description: "", inputSchema: { type: "object", properties: { audience: { type: "object", properties: { age_min: { type: "integer" }, countries: strs } } } } };
  const m: ToolMapping = { name: "t", args: { audience: "audience" }, match: { name: [], about: [] } };
  expect(buildArgs(tool, m, { audience: { ageMin: 25, countries: "US", secret: 1 } })).toEqual({ audience: { age_min: 25, countries: ["US"] } });
});
