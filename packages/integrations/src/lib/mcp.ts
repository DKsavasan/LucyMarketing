import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema, ErrorCode, ListToolsResultSchema, McpError, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { IntegrationError, type Vendor } from "../types.ts";

export interface McpTool {
  name: string; description: string; inputSchema: JsonSchema; title?: string; outputSchema?: unknown;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; [k: string]: unknown };
}
export interface JsonSchema {
  type?: string | string[]; properties?: Record<string, JsonSchema>; required?: string[]; enum?: unknown[]; items?: JsonSchema;
  anyOf?: JsonSchema[]; oneOf?: JsonSchema[]; allOf?: JsonSchema[]; additionalProperties?: boolean | JsonSchema; [k: string]: unknown;
}
export interface McpConnection {
  listTools(signal: AbortSignal, timeoutMs: number): Promise<McpTool[]>;
  /**
   * Calls a tool and returns its answer as plain data. Throws an IntegrationError when the tool reports a failure.
   * `isReport` recognises answers that may carry an `error` of their own, such as a study that failed: the call itself went well.
   */
  callTool(name: string, args: Record<string, unknown>, signal: AbortSignal, timeoutMs: number, isReport?: (data: unknown) => boolean): Promise<unknown>;
  instructions(signal: AbortSignal, timeoutMs: number): Promise<string | null>;
  close(): Promise<void>;
}

type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

/** One lazily opened MCP session over streamable HTTP. A session that fails is dropped, so the next attempt starts clean. */
export function createMcpConnection(o: { vendor: Vendor; url: string; token: string; fetch?: Fetch }): McpConnection {
  let open: Promise<Client> | null = null;
  const send: Fetch = async (url, init) => {
    // The SDK opens a long-lived GET stream for server messages. Nothing here listens for them, and it would keep short jobs alive.
    if ((init?.method ?? "GET").toUpperCase() === "GET") return new Response(null, { status: 405 });
    return (o.fetch ?? fetch)(url, init);
  };
  const connect = async (signal: AbortSignal, timeoutMs: number) => {
    const client = new Client({ name: "app", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(o.url), { fetch: send, requestInit: { headers: { Authorization: `Bearer ${o.token}` } } });
    await client.connect(transport, { signal, timeout: timeoutMs });
    return client;
  };
  const session = async <T>(signal: AbortSignal, timeoutMs: number, run: (c: Client) => Promise<T>): Promise<T> => {
    const mine = (open ??= connect(signal, timeoutMs));
    try { return await run(await mine); } catch (e) {
      if (e instanceof IntegrationError) throw e;
      if (open === mine) open = null;
      void mine.then((c) => c.close()).catch(() => undefined);
      throw fromMcpError(o.vendor, e) ?? e;
    }
  };
  return {
    listTools: (signal, timeoutMs) => session(signal, timeoutMs, async (c) => {
      const tools: McpTool[] = [];
      let cursor: string | undefined;
      do {
        const page = await c.request({ method: "tools/list", params: cursor ? { cursor } : {} }, ListToolsResultSchema, { signal, timeout: timeoutMs });
        tools.push(...page.tools.map((t) => ({ ...t, description: t.description ?? "", inputSchema: inlineRefs(t.inputSchema) as JsonSchema })));
        cursor = page.nextCursor;
      } while (cursor && tools.length < 500);
      return tools;
    }),
    // client.callTool() rejects answers that break the tool's own output schema. A plain request leaves the reading to us.
    callTool: (name, args, signal, timeoutMs, isReport) => session(signal, timeoutMs, async (c) => {
      const result = await c.request({ method: "tools/call", params: { name, arguments: args } }, CallToolResultSchema, { signal, timeout: timeoutMs });
      const data = readToolResult(result);
      const flagged = result.isError === true;
      const failure = !flagged && isReport?.(data) ? null : toolFailure(o.vendor, name, flagged, data);
      if (failure) throw failure;
      return data;
    }),
    instructions: (signal, timeoutMs) => session(signal, timeoutMs, async (c) => c.getInstructions() ?? null),
    async close() { const mine = open; open = null; if (mine) await mine.then((c) => c.close()).catch(() => undefined); },
  };
}

function fromMcpError(vendor: Vendor, e: unknown): IntegrationError | null {
  if (!(e instanceof McpError)) return null;
  const make = (kind: IntegrationError["kind"], plain: string) => new IntegrationError({ vendor, kind, message: e.message, plain, cause: e });
  if (e.code === ErrorCode.RequestTimeout) return make("timeout", "That took too long. Trying again usually works.");
  if (e.code === ErrorCode.MethodNotFound || /(unknown tool|tool .* not found)/i.test(e.message)) return make("not_found", "That could not be found.");
  if (e.code === ErrorCode.InvalidParams || e.code === ErrorCode.InvalidRequest) return make("invalid_input", "The request was not accepted.");
  return make("unavailable", "This service is not responding right now.");
}

/** Some servers flag a failure with isError, others answer normally with {error, message}. Both end up here. */
function toolFailure(vendor: Vendor, tool: string, flagged: boolean, data: unknown): IntegrationError | null {
  const row = isRecord(data) ? data : {};
  const code = typeof row.error === "string" ? row.error : isRecord(row.error) ? String(row.error.code ?? row.error.message ?? "error") : null;
  if (!flagged && !code) return null;
  const text = typeof data === "string" ? data : typeof row.message === "string" ? row.message : JSON.stringify(data ?? null);
  const about = `${code ?? ""} ${text}`.toLowerCase();
  const kind: IntegrationError["kind"] =
    /unknown tool|not.?found|no such|missing item/.test(about) ? "not_found"
    : /unauth|forbidden|invalid.?(api.?)?key|invalid.?token/.test(about) ? "auth"
    : /quota|subscription|upgrade|plan.?required|payment/.test(about) ? "quota"
    : /rate.?limit|too many/.test(about) ? "rate_limited"
    : /invalid|validation|required|must be|unexpected/.test(about) ? "invalid_input"
    : "unavailable";
  const plain = { not_found: "That could not be found.", auth: "The key for this service was not accepted. Check it in your settings.", quota: "The plan for this service does not cover that.", rate_limited: "This service is busy. Trying again shortly.", invalid_input: "The request was not accepted.", unavailable: "This service is not responding right now." }[kind as "auth"];
  return new IntegrationError({ vendor, kind, message: `${tool}: ${code ? `${code}: ` : ""}${text}`.slice(0, 500), plain });
}

/** Reads structuredContent first, then JSON inside text blocks, then plain text. */
export function readToolResult(r: Pick<CallToolResult, "content" | "structuredContent">): unknown {
  if (r.structuredContent && Object.keys(r.structuredContent).length > 0) return unwrap(r.structuredContent);
  const texts = (r.content ?? []).flatMap((b) => (b.type === "text" ? [b.text] : b.type === "resource" && "text" in b.resource ? [String(b.resource.text)] : []));
  if (texts.length === 0) return null;
  const whole = parseJson(texts.join("\n"));
  if (whole !== undefined) return unwrap(whole);
  const parts = texts.map(parseJson);
  const good = parts.filter((p) => p !== undefined);
  if (good.length === 1) return unwrap(good[0]);
  if (good.length > 1) return good.length === texts.length || good.every(isRecord) ? good : good[0];
  return texts.join("\n");
}

function unwrap(v: unknown): unknown {
  if (!isRecord(v)) return v;
  const keys = Object.keys(v);
  if (keys.length !== 1 || keys[0] !== "result") return v;
  return typeof v.result === "string" ? (parseJson(v.result) ?? v.result) : v.result;
}

export function parseJson(text: string): unknown {
  const body = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text;
  const t = body.trim();
  if (!/^[[{"]/.test(t)) return undefined;
  try { return JSON.parse(t); } catch { return undefined; }
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/* Mapping: which tool does a job, and how our argument names become the tool's. */

export interface ToolMapping {
  name: string;
  /** Our argument name to the tool's property. A dot reaches inside an object property. */
  args: Record<string, string>;
  /** Extra arguments sent as they are, when the tool has that property. */
  constants?: Record<string, unknown>;
  /** Our field name to a dot path in the tool's answer. */
  result?: Record<string, string>;
  /** Words that identify the tool when its name has changed. */
  match: { name: string[]; about: string[]; avoid?: string[] };
}
export type Synonyms = Record<string, string[]>;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const tokens = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const sameWord = (a: string, b: string) => a === b || `${a}s` === b || a === `${b}s`;

/** The mapped tool when it still exists, otherwise the best match by name, description and inputs. Tools that change data are never picked by guesswork. */
export function resolveTool(tools: McpTool[], m: ToolMapping, synonyms: Synonyms = {}): McpTool | null {
  const exact = tools.find((t) => t.name === m.name);
  if (exact) return exact;
  let best: { tool: McpTool; score: number } | null = null;
  for (const tool of tools) {
    if (tool.annotations?.readOnlyHint === false && tool.annotations.destructiveHint !== false) continue;
    const reachable = new Set(Object.keys(m.args).map((a) => findPath(tool.inputSchema, m.args[a], [a, ...(synonyms[a] ?? [])])?.split(".")[0]).filter(Boolean));
    if ((tool.inputSchema.required ?? []).some((p) => !reachable.has(p) && !(p in (m.constants ?? {})))) continue;
    const name = tokens(tool.name);
    const about = tokens(tool.description);
    const nameHits = m.match.name.filter((w) => name.some((n) => sameWord(n, w))).length;
    const aboutHits = m.match.about.filter((w) => about.some((n) => sameWord(n, w))).length;
    const avoided = (m.match.avoid ?? []).filter((w) => name.some((n) => sameWord(n, w))).length;
    const score = nameHits * 5 + aboutHits * 2 + reachable.size - avoided * 8;
    if (nameHits + aboutHits > 0 && score >= 4 && (!best || score > best.score)) best = { tool, score };
  }
  return best?.tool ?? null;
}

/** Builds the call from properties the tool really has. Anything it does not know is left out. */
export function buildArgs(tool: McpTool, m: ToolMapping, values: Record<string, unknown>, synonyms: Synonyms = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [ours, raw] of Object.entries(values)) {
    if (raw === undefined || raw === null || raw === "" || (Array.isArray(raw) && raw.length === 0)) continue;
    const path = findPath(tool.inputSchema, m.args[ours], [ours, ...(synonyms[ours] ?? [])]);
    if (!path) continue;
    const value = coerce(schemaAt(tool.inputSchema, path), raw, synonyms);
    if (value !== undefined) setPath(out, path, value);
  }
  for (const [name, value] of Object.entries(m.constants ?? {})) if (tool.inputSchema.properties?.[name] && !(name in out)) out[name] = value;
  return out;
}

const variants = (s: JsonSchema): JsonSchema[] => [s, ...[...(s.anyOf ?? []), ...(s.oneOf ?? []), ...(s.allOf ?? [])].flatMap(variants)];
const typesOf = (s: JsonSchema | undefined) => new Set(s ? variants(s).flatMap((v) => (Array.isArray(v.type) ? v.type : v.type ? [v.type] : [])) : []);
const enumOf = (s: JsonSchema | undefined) => (s ? variants(s).flatMap((v) => v.enum ?? []).filter((e): e is string => typeof e === "string") : []);
const propsOf = (s: JsonSchema) => Object.assign({}, ...variants(s).map((v) => v.properties ?? {})) as Record<string, JsonSchema>;
const isOpenObject = (s: JsonSchema) => variants(s).some((v) => v.type === "object" && !v.properties && v.additionalProperties !== false);

function findPath(schema: JsonSchema, preferred: string | undefined, names: string[]): string | undefined {
  const props = propsOf(schema);
  const match = (from: Record<string, JsonSchema>, name: string) => (name in from ? name : Object.keys(from).find((k) => sameWord(flat(k), flat(name))));
  const [head, leaf] = preferred?.split(".") ?? [];
  if (preferred && head && !leaf && head in props) return head;
  if (head && leaf && props[head]) {
    const inner = match(propsOf(props[head]), leaf);
    if (inner) return `${head}.${inner}`;
    if (isOpenObject(props[head])) return `${head}.${leaf}`;
  }
  const wanted = [...(leaf ? [leaf] : head ? [head] : []), ...names];
  for (const n of wanted) { const hit = match(props, n); if (hit) return hit; }
  for (const [outer, s] of Object.entries(props)) for (const n of wanted) { const hit = match(propsOf(s), n); if (hit) return `${outer}.${hit}`; }
  return undefined;
}

function schemaAt(schema: JsonSchema, path: string): JsonSchema | undefined {
  return path.split(".").reduce<JsonSchema | undefined>((s, key) => (s ? propsOf(s)[key] : undefined), schema);
}

/** Shapes a value to what the property accepts. Object keys are matched loosely, so ageMin fills age_min. Returns undefined when it cannot fit. */
function coerce(schema: JsonSchema | undefined, value: unknown, synonyms: Synonyms): unknown {
  const types = typesOf(schema);
  const scalar = ["string", "number", "integer", "boolean"].some((t) => types.has(t));
  if (Array.isArray(value)) {
    if (types.size > 0 && !types.has("array")) return scalar ? coerce(schema, value[0], synonyms) : undefined;
    const itemSchema = schema ? variants(schema).find((v) => v.items)?.items : undefined;
    return itemSchema ? value.map((v) => coerce(itemSchema, v, synonyms)).filter((v) => v !== undefined) : value;
  }
  if (isRecord(value)) {
    if (types.has("array") && !types.has("object")) { const one = coerce(schema ? variants(schema).find((v) => v.items)?.items : undefined, value, synonyms); return one === undefined ? undefined : [one]; }
    if (types.size > 0 && !types.has("object")) return undefined;
    const props = schema ? propsOf(schema) : {};
    if (Object.keys(props).length === 0) return value;
    const out: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value)) {
      const name = key in props ? key : [key, ...(synonyms[key] ?? [])].flatMap((n) => Object.keys(props).filter((k) => flat(k) === flat(n)))[0];
      const fitted = name && raw !== undefined ? coerce(props[name], raw, synonyms) : undefined;
      if (name && fitted !== undefined && !(name in out)) out[name] = fitted;
    }
    return out;
  }
  if (types.size > 0 && !scalar && !types.has("array") && value !== null) return undefined;
  const options = enumOf(schema);
  const one = options.length && typeof value === "string" ? fromEnum(options, value) : types.has("string") && typeof value === "number" && !types.has("number") && !types.has("integer") ? String(value)
    : (types.has("integer") || types.has("number")) && typeof value === "string" && value.trim() && !Number.isNaN(Number(value)) ? Number(value) : value;
  return one !== undefined && types.has("array") && !scalar ? [one] : one;
}

/** Replaces local $ref pointers with the schema they point at, so the rest of this file never meets one. */
function inlineRefs(node: unknown, root: unknown = node, depth = 0): unknown {
  if (depth > 12) return {};
  if (Array.isArray(node)) return node.map((n) => inlineRefs(n, root, depth + 1));
  if (!isRecord(node)) return node;
  if (typeof node.$ref === "string" && node.$ref.startsWith("#/")) return inlineRefs(getPath(root, node.$ref.slice(2).replace(/\//g, ".")) ?? {}, root, depth + 1);
  return Object.fromEntries(Object.entries(node).filter(([k]) => k !== "$defs" && k !== "definitions").map(([k, v]) => [k, inlineRefs(v, root, depth + 1)]));
}

function fromEnum(options: string[], value: unknown): string | undefined {
  const want = slug(String(value));
  return options.find((o) => o === value) ?? options.find((o) => slug(o) === want) ?? options.find((o) => sameWord(slug(o), want));
}

function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split(".");
  let at = target;
  for (const k of keys.slice(0, -1)) at = (at[k] ??= {}) as Record<string, unknown>;
  at[keys.at(-1)!] = value;
}

/* Reading answers whose exact shape may change. */

/** Reads a field by any of its names, ignoring case and underscores. */
export function loose(row: unknown, ...names: string[]): unknown {
  if (!isRecord(row)) return undefined;
  for (const n of names) {
    const key = n in row ? n : Object.keys(row).find((k) => flat(k) === flat(n));
    if (key !== undefined && row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

export function getPath(v: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((at, key) => (isRecord(at) ? at[key] : Array.isArray(at) ? at[Number(key)] : undefined), v);
}

export function firstOf(v: unknown, paths: (string | undefined)[]): unknown {
  for (const p of paths) {
    if (!p) continue;
    const hit = getPath(v, p);
    if (hit !== undefined && hit !== null && hit !== "" && !(Array.isArray(hit) && hit.length === 0)) return hit;
  }
  return undefined;
}

export const asText = (v: unknown): string | null => {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(asText).filter(Boolean).join(", ") || null;
  if (isRecord(v)) return asText(firstOf(v, ["text", "name", "label", "title", "value", "summary", "description"]));
  return null;
};

export const asList = (v: unknown): string[] => {
  if (v === undefined || v === null) return [];
  if (typeof v === "string") return v.split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(v)) return [...new Set(v.map(asText).filter((s): s is string => Boolean(s)))];
  if (isRecord(v)) return Object.keys(v);
  return [asText(v)].filter((s): s is string => Boolean(s));
};

/** The rows in an answer: the mapped path, the answer itself, a usual key, or the first list of objects found inside it. */
export function rowsOf(data: unknown, path?: string): Record<string, unknown>[] {
  const asRows = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);
  const direct = path ? asRows(getPath(data, path)) : [];
  if (direct.length) return direct;
  if (Array.isArray(data)) {
    const nested = data.filter(isRecord);
    return nested.length === 1 && nested[0] && !("id" in nested[0]) ? rowsOf(nested[0]) : nested;
  }
  if (!isRecord(data)) return [];
  for (const key of ["results", "items", "references", "similar", "matches", "data"]) { const hit = asRows(data[key]); if (hit.length) return hit; }
  for (const value of Object.values(data)) { const hit = Array.isArray(value) ? asRows(value) : isRecord(value) ? rowsOf(value) : []; if (hit.length) return hit; }
  return [];
}
