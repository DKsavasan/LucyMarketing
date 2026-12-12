import recorded from "../../../docs/pano-tools.json" with { type: "json" };
import { callVendor, hashKey } from "./lib/call.ts";
import { asList, asText, buildArgs, createMcpConnection, firstOf, getPath, isRecord, resolveTool, rowsOf, type JsonSchema, type McpTool, type Synonyms, type ToolMapping } from "./lib/mcp.ts";
import { IntegrationError, type CallContext, type DesignReference, type IntegrationConfig, type IntegrationDeps, type PanoClient } from "./types.ts";

type Job = "facets" | "search" | "describe" | "similar" | "palette";
type Field = keyof DesignReference | "tags";
export interface PanoMapping { recordedAt: string | null; url: string; tools: Record<Job, ToolMapping>; synonyms: Synonyms; fields: Record<string, string[]> }

const DAY = 86_400;
const TIMEOUT_MS = 30_000;
const CONTEXTLESS: CallContext = { workspaceId: null };

export function createPano(config: IntegrationConfig, deps: IntegrationDeps, options: { url?: string; mapping?: PanoMapping } = {}): PanoClient {
  const mapping = options.mapping ?? (recorded as PanoMapping);
  const url = options.url ?? mapping.url;
  const mcp = createMcpConnection({ vendor: "pano", url, token: config.panoApiKey ?? "" });
  const ready = () => {
    if (!config.panoApiKey) throw new IntegrationError({ vendor: "pano", kind: "not_configured", message: "PANO_API_KEY is not set", plain: "Design references are not set up yet. Add a PANO key in settings." });
  };

  const listTools = async (ctx: CallContext, cacheKey?: string) =>
    (await callVendor<McpTool[]>(deps, {
      vendor: "pano", task: "tools", ctx, timeoutMs: TIMEOUT_MS, cache: cacheKey ? { key: cacheKey, ttlSeconds: DAY } : undefined,
      run: async (signal) => ({ value: await mcp.listTools(signal, TIMEOUT_MS) }),
    })).value;

  let known: Promise<McpTool[]> | null = null;
  const toolFor = async (job: Job, ctx: CallContext, fresh = false): Promise<McpTool> => {
    const key = await hashKey("pano-tools", url);
    if (fresh) known = listTools(ctx).then(async (tools) => { await deps.cache.set(key, "pano", tools, DAY); return tools; });
    known ??= listTools(ctx, key);
    const tools = await known.catch((e) => { known = null; throw e; });
    const tool = resolveTool(tools, mapping.tools[job], mapping.synonyms);
    if (!tool) throw new IntegrationError({ vendor: "pano", kind: "not_found", message: `No PANO tool matches "${job}". Check docs/pano-tools.json.`, plain: "Design references are not available right now." });
    return tool;
  };

  const call = async (job: Job, values: Record<string, unknown>, ctx: CallContext): Promise<unknown> => {
    ready();
    const cacheKey = await hashKey("pano", ctx.workspaceId, job, values);
    const run = async (tool: McpTool) =>
      (await callVendor(deps, {
        vendor: "pano", task: job, ctx, timeoutMs: TIMEOUT_MS, cache: { key: cacheKey, ttlSeconds: DAY },
        run: async (signal) => ({ value: await mcp.callTool(tool.name, buildArgs(tool, mapping.tools[job], values, mapping.synonyms), signal, TIMEOUT_MS), units: { calls: 1 } }),
      })).value;
    const tool = await toolFor(job, ctx);
    try { return await run(tool); } catch (e) {
      // The remembered tool list can be a day old. If the tool has gone, look again once before giving up.
      if (!(e instanceof IntegrationError) || e.kind !== "not_found") throw e;
      const current = await toolFor(job, ctx, true);
      if (current.name === tool.name) throw e;
      return run(current);
    }
  };

  const refs = (job: Job, data: unknown) => rowsOf(data, mapping.tools[job].result?.rows).map((row) => toReference(row, mapping, job)).filter((r): r is DesignReference => r !== null);

  return {
    async facets(ctx) {
      const data = await call("facets", {}, ctx);
      const paths = mapping.tools.facets.result ?? {};
      const read = (ours: string) => vocabulary(firstOf(data, [paths[ours], ...(mapping.fields[ours] ?? [ours]), ours]));
      const categories = read("categories");
      return {
        categories: categories.length ? categories : categoryOptions(await toolFor("search", ctx)),
        styles: read("styles"), colors: read("colors"), typography: read("typography"), moods: read("moods"), industries: read("industries"),
      };
    },
    async search({ ctx, query, limit = 12, category, styles, colors, typography, moods, industries }) {
      const facets = { styles, colors, typography, moods, industries };
      const found = refs("search", await call("search", { query, category, limit, ...facets }, ctx));
      const words = Object.values(facets).flatMap((v) => v ?? []);
      if (found.length >= Math.min(3, limit) || words.length === 0) return found.slice(0, limit);
      // Filters are exact and must all match, so a precise brand profile can leave nothing. The same words in the query rank instead of exclude.
      const wider = refs("search", await call("search", { query: [query, ...new Set(words)].join(" "), category, limit }, ctx));
      const seen = new Set(found.map((r) => r.id));
      return [...found, ...wider.filter((r) => !seen.has(r.id))].slice(0, limit);
    },
    async describe(id, ctx) {
      const data = await call("describe", { id }, ctx);
      const row = isRecord(data) && toReference(data, mapping, "describe") ? data : rowsOf(data, mapping.tools.describe.result?.rows)[0];
      const ref = row ? toReference(row, mapping, "describe") : null;
      if (!ref) throw new IntegrationError({ vendor: "pano", kind: "not_found", message: `PANO has no reference ${id}`, plain: "That reference could not be found." });
      return ref;
    },
    async similar(id, ctx) {
      return refs("similar", await call("similar", { id }, ctx)).filter((r) => r.id !== id);
    },
    async palette(hexes, ctx) {
      return readPalette(await call("palette", { hexes }, ctx), mapping.tools.palette.result?.roles);
    },
    async tools() {
      ready();
      return (await listTools(CONTEXTLESS)).map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
    },
  };
}

/** Facets come back as {value: count}, a list of words, or a list of {value, count}. Most common first. */
function vocabulary(v: unknown): string[] {
  if (isRecord(v)) return Object.entries(v).sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0)).map(([k]) => k);
  return asList(v);
}

function categoryOptions(tool: McpTool): string[] {
  const schema: JsonSchema | undefined = tool.inputSchema.properties?.category;
  return [schema, ...(schema?.anyOf ?? [])].flatMap((s) => s?.enum ?? []).filter((v): v is string => typeof v === "string");
}

/** "body##Key takeaway" reads the section under that heading from the markdown in `body`. */
function readField(row: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  const [at, heading] = path.split("##");
  const value = getPath(row, at!);
  if (!heading) return value;
  if (typeof value !== "string") return undefined;
  const lines = value.split("\n");
  const start = lines.findIndex((l) => /^#{1,4}\s/.test(l) && l.replace(/^#+\s*/, "").trim().toLowerCase() === heading.trim().toLowerCase());
  if (start < 0) return undefined;
  const end = lines.findIndex((l, i) => i > start && /^#{1,4}\s/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join(" ").replace(/\s+/g, " ").trim() || undefined;
}

function toReference(row: Record<string, unknown>, m: PanoMapping, job: Job): DesignReference | null {
  const mapped = m.tools[job].result ?? {};
  const at = (f: Field) => readField(row, mapped[f]) ?? firstOf(row, m.fields[f] ?? [f]);
  const id = asText(at("id"));
  if (!id) return null;
  const styles = asList(at("styles"));
  const moods = asList(at("moods"));
  const layout = asList(at("layout"));
  const tags = asList(at("tags")).slice(0, 6).map((t) => t.replace(/-/g, " "));
  const about = [[...styles.slice(0, 2), ...moods.slice(0, 2)].join(", "), tags.join(", ")].filter(Boolean).join(": ");
  return {
    id, title: asText(at("title")) ?? id, url: asText(at("url")), summary: asText(at("summary")) ?? about,
    styles, colors: asList(at("colors")), typography: asList(at("typography")), moods, industries: asList(at("industries")),
    category: asText(at("category")), layout: layout.join(", ") || null, hierarchy: asText(at("hierarchy")), takeaway: asText(at("takeaway")),
    palette: asList(at("palette")).map(toHex).filter((h): h is string => h !== null),
  };
}

const toHex = (s: string): string | null => {
  const hex = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(s.trim())?.[1];
  return hex ? `#${(hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex).toUpperCase()}` : null;
};

function readPalette(data: unknown, rolesPath = "roles"): { notes: string; pairings: { hex: string; role: string }[] } {
  if (typeof data === "string") return { notes: data, pairings: [] };
  const raw = firstOf(data, [rolesPath, "roles", "pairings", "swatches", "colors", "palette"]);
  const pairings = Array.isArray(raw)
    ? raw.flatMap((p) => { const hex = toHex(asText(firstOf(p, ["hex", "color", "value"])) ?? asText(p) ?? ""); return hex ? [{ hex, role: asText(firstOf(p, ["role", "use", "name", "label"])) ?? "other" }] : []; })
    : isRecord(raw) ? Object.entries(raw).flatMap(([role, v]) => { const hex = toHex(asText(isRecord(v) ? v.hex : v) ?? ""); return hex ? [{ hex, role }] : []; }) : [];
  const given = asText(firstOf(data, ["notes", "summary", "analysis", "advice", "description"]));
  return { notes: given ?? paletteNotes(data), pairings };
}

function paletteNotes(data: unknown): string {
  const best = getPath(data, "contrast.best_text_pair");
  const ratio = (v: unknown) => `${asText(getPath(v, "fg"))} on ${asText(getPath(v, "bg"))} (${asText(getPath(v, "ratio"))} to 1)`;
  const pairs = getPath(data, "contrast.aa_pairs");
  const harmony = asText(getPath(data, "harmony"));
  const temperature = asText(getPath(data, "temperature"));
  const words = asList(getPath(data, "color_descriptors"));
  return [
    harmony || temperature ? `${[harmony, temperature].filter(Boolean).join(", ")} palette.` : null,
    words.length ? `Reads as ${words.join(", ")}.` : null,
    isRecord(best) ? `Strongest text pair: ${ratio(best)}.` : null,
    !Array.isArray(pairs) ? null : pairs.length ? `Readable pairs: ${pairs.slice(0, 4).map(ratio).join("; ")}.` : "No pair in this palette is readable as text, so add black or white for type.",
  ].filter(Boolean).join(" ");
}
