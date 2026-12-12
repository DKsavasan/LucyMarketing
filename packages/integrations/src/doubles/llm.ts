import { createHash } from "node:crypto";
import { z } from "zod";
import { callVendor } from "../lib/call.ts";
import { fillPrompt, jsonSchemaOf, type JsonSchema } from "../llm.ts";
import { IntegrationError, type CallContext, type IntegrationConfig, type IntegrationDeps, type LlmClient } from "../types.ts";

export interface LlmDoubleCall { kind: "object" | "text" | "stream"; task: string; promptKey: string; schemaName?: string; vars: Record<string, string>; cacheable?: string; ctx: CallContext }
/** A fixed answer, or a function of the call. Return undefined from the function to get the built answer instead. */
export type LlmOverride = unknown | ((call: LlmDoubleCall) => unknown);
export interface LlmDoubleOptions {
  /** Looked up by prompt key, then schema name, then task. */
  overrides?: Record<string, LlmOverride>;
}

const MODEL_ID = "double";
const TOPICS = ["the daily routine", "the first order", "the weekly plan", "a quieter morning", "the long weekend", "the small details", "a faster start", "the busy season"];
const LINES = ["Made for the days that run long", "See what changes in the first week", "A simpler way to get it done", "Everything you need, nothing to chase", "Start with the part that matters", "Built to be used, not shelved", "Less waiting, more doing", "The easy choice for a full calendar"];
const REASONS = ["It answers the main worry early", "It shows the product in use", "The claim can be checked on the site", "It speaks to a moment people recognise", "It stays clear on a small screen", "It gives one reason to act now"];
const ACTIONS = ["Learn more", "Shop now", "Get started", "Book now", "Sign up", "See the range"];
const WORDS = ["warm", "direct", "clean", "calm", "bold", "friendly", "plain", "bright"];
/** Values tried when a schema asks for a pattern. */
const PATTERN_CANDIDATES = ["#3a6ea5", "#e0b080", "2026-01-15", "09:30", "en", "en-GB", "GB", "GBP", "sample_key", "sample-key", "sample", "SAMPLE", "a1b2c3d4", "1", "100", "https://example.com/page", "person@example.com", "+441234567890"];
const YES_NAMES = /^(ok|pass|passed|valid|approved|keep|relevant|selected|enabled|grounded|matches|readable|legible|supported|consent)/i;
const GOOD_OUTCOMES = /^(pass|passed|approve|approved|keep|ok|good|yes|ready|strong|high)$/i;

type Pick = <T>(list: readonly T[], salt: string) => T;

interface Source { pick: Pick; number(salt: string): number; known: Map<string, string[]>; urls: string[]; subject: string | null }

function sourceFor(call: LlmDoubleCall): Source {
  const material = [...Object.values(call.vars), call.cacheable ?? ""].join("\n");
  const seed = createHash("sha256").update(JSON.stringify([call.promptKey, call.schemaName ?? "", call.vars, call.cacheable ?? ""])).digest("hex");
  const number = (salt: string) => createHash("sha256").update(`${seed}:${salt}`).digest().readUInt32BE(0) / 2 ** 32;
  // Ids and keys in the prompt are reused in the answer, so linked records still line up.
  const known = new Map<string, string[]>();
  for (const m of material.matchAll(/"([A-Za-z_]\w*)"\s*:\s*"((?:[^"\\]|\\.){1,200})"/g)) {
    const list = known.get(m[1]!) ?? [];
    if (!list.includes(m[2]!)) list.push(m[2]!);
    known.set(m[1]!, list);
  }
  const named = Object.entries(call.vars).find(([k, v]) => /name|brand|product|business/i.test(k) && v.length > 0 && v.length <= 60 && !/[{}\n]/.test(v));
  return { number, pick: (list, salt) => list[Math.floor(number(salt) * list.length)]!, known, urls: [...new Set(material.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? [])], subject: named?.[1] ?? null };
}

const typesOf = (n: JsonSchema) => (Array.isArray(n.type) ? n.type : n.type ? [n.type] : []);

/** Builds a value that satisfies a JSON Schema. The same call always gives the same value. */
function build(n: JsonSchema, path: string[], s: Source, root: JsonSchema, depth = 0): unknown {
  const salt = path.join(".");
  const name = [...path].reverse().find((p) => !/^\d+$/.test(p)) ?? "";
  if (n.$ref) {
    const target = n.$ref === "#" ? root : n.$ref.split("/").slice(1).reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], root);
    return build((target ?? {}) as JsonSchema, path, s, root, depth + 1);
  }
  if (n.const !== undefined) return n.const;
  if (n.enum) return n.enum.find((e) => typeof e === "string" && GOOD_OUTCOMES.test(e)) ?? s.pick(n.enum.filter((e) => e !== null), salt) ?? null;
  const union = n.anyOf ?? n.oneOf;
  if (union) {
    const real = union.filter((b) => b.type !== "null");
    if (!real.length || depth > 6) return null;
    // An optional link to a record nobody mentioned stays empty, so saved rows never point at nothing.
    if (real.length < union.length && /Id$/.test(name) && !s.known.has(name) && !s.known.has("id")) return null;
    return build(s.pick(real, `${salt}|branch`), path, s, root, depth + 1);
  }
  if (n.allOf) return Object.assign({}, ...n.allOf.map((part) => build(part, path, s, root, depth + 1)));
  const types = typesOf(n);
  if (types.includes("object")) {
    const out: Record<string, unknown> = {};
    const required = new Set(n.required ?? []);
    for (const [key, prop] of Object.entries(n.properties ?? {})) if (required.has(key) || depth < 6) out[key] = build(prop, [...path, key], s, root, depth + 1);
    if (!n.properties && n.additionalProperties && typeof n.additionalProperties === "object") {
      const keys = (n.propertyNames?.enum as string[] | undefined) ?? ["first", "second"];
      for (const key of keys) out[key] = build(n.additionalProperties, [...path, key], s, root, depth + 1);
    }
    return out;
  }
  if (types.includes("array")) {
    if (Array.isArray(n.items)) return n.items.map((item, i) => build(item, [...path, String(i)], s, root, depth + 1));
    const item = n.items ?? { type: "string" };
    const least = n.minItems ?? 0;
    const distinct = item.enum?.length ?? Infinity;
    const count = Math.max(least, Math.min(n.maxItems ?? Infinity, distinct, depth > 5 ? least : 2 + Math.floor(s.number(`${salt}|count`) * 2)));
    if (item.enum) { const from = Math.floor(s.number(salt) * item.enum.length); return Array.from({ length: count }, (_, i) => item.enum![(from + i) % item.enum!.length]); }
    return Array.from({ length: count }, (_, i) => build(item, [...path, String(i)], s, root, depth + 1));
  }
  if (types.includes("integer") || types.includes("number")) return buildNumber(n, name, salt, s, types.includes("integer"));
  if (types.includes("boolean")) return YES_NAMES.test(name);
  if (types.includes("string")) return buildString(n, name, salt, path, s);
  return types.includes("null") ? null : buildString(n, name, salt, path, s);
}

function buildNumber(n: JsonSchema, name: string, salt: string, s: Source, whole: boolean): number {
  const step = n.multipleOf ?? (whole ? 1 : 0.01);
  const bounded = n.maximum !== undefined && n.maximum < Number.MAX_SAFE_INTEGER;
  const low = Math.max(n.minimum ?? -Infinity, n.exclusiveMinimum !== undefined ? n.exclusiveMinimum + step : -Infinity);
  const min = Number.isFinite(low) && low > Number.MIN_SAFE_INTEGER ? low : /age/i.test(name) ? 25 : 1;
  const max = Math.min(bounded ? n.maximum! : min + (/age/i.test(name) ? 20 : 9), n.exclusiveMaximum !== undefined ? n.exclusiveMaximum - step : Infinity);
  const share = /score|confidence|quality|fit|strength/i.test(name) ? 0.75 + s.number(salt) * 0.2 : s.number(salt);
  const value = min + Math.floor(((max - min) * share) / step) * step;
  return Number(Math.min(max, value).toFixed(6));
}

const uuidFrom = (text: string) => { const h = createHash("sha256").update(text).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

function buildString(n: JsonSchema, name: string, salt: string, path: string[], s: Source): string {
  const index = Number([...path].reverse().find((p) => /^\d+$/.test(p)) ?? 0);
  if (n.format === "uuid") { const ids = (s.known.get(name) ?? s.known.get("id") ?? []).filter((v) => /^[0-9a-f]{8}-/.test(v)); return ids[index % (ids.length || 1)] ?? uuidFrom(salt); }
  if (n.format === "date") return `2026-0${1 + Math.floor(s.number(salt) * 8)}-15`;
  if (n.format === "date-time") return `2026-0${1 + Math.floor(s.number(salt) * 8)}-15T09:00:00Z`;
  if (n.format === "email") return "person@example.com";
  if (n.format === "time") return "09:30:00";
  if (n.pattern) {
    const re = new RegExp(n.pattern, "u");
    const matching = PATTERN_CANDIDATES.filter((c) => re.test(c));
    if (matching.length) return matching[(index + Math.floor(s.number(salt) * matching.length)) % matching.length]!;
  }
  if (n.format === "uri" || n.format === "url" || /url$|^url|website|link$/i.test(name)) return s.urls[index % (s.urls.length || 1)] ?? `https://example.com/page-${index + 1}`;
  const isKey = /(Id|Key|Ref)s?$|^(id|key|ref)s?$/.test(name);
  const reused = s.known.get(name) ?? (isKey ? (s.known.get(name.replace(/s$/, "")) ?? s.known.get("id") ?? s.known.get("key")) : undefined);
  if (reused && (isKey || /^(name|industry|sector)$/.test(name))) return fitLength(reused[index % reused.length]!, n, false);
  if (isKey) return `${name.replace(/s$/, "").replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}_${index + 1}`;
  if (/^(brandName|advertiser)$/i.test(name)) return fitLength(s.subject ?? "Sample brand", n, true);
  if (/^(industry|sector)$/.test(name)) return "other";
  if (/family/i.test(name)) return ["Inter", "Georgia", "Arial"][index % 3]!;
  if (/adjective|style|mood|tone|typograph/i.test(name)) return fitLength(WORDS[(index + Math.floor(s.number(name) * WORDS.length)) % WORDS.length]!, n, true);
  if (/price/i.test(name)) return fitLength(`${15 + Math.floor(s.number(salt) * 60)}.00`, n, true);
  if (/hex|colou?r/i.test(name) && (n.maxLength ?? 99) <= 9) return s.pick(["#3a6ea5", "#e0b080", "#2f4f4f", "#b5533c"], salt);
  if (/language|locale/i.test(name)) return "en";
  if (/countr/i.test(name)) return "GB";
  if (/currency/i.test(name)) return "GBP";
  return fitLength(phrase(name, salt, index, s), n, true);
}

function phrase(name: string, salt: string, index: number, s: Source): string {
  const at = (list: readonly string[]) => list[(Math.floor(s.number(salt) * list.length) + index) % list.length]!;
  const about = s.subject ?? at(TOPICS);
  if (/cta|button|action/i.test(name)) return at(ACTIONS);
  if (/reason|why|evidence|rationale|because|note|explan/i.test(name)) return `${at(REASONS)}.`;
  if (/^(name|title|label)$/i.test(name)) return at(LINES).split(" ").slice(0, 4).join(" ");
  if (/headline|hook|angle|promise|tagline/i.test(name)) return at(LINES);
  if (/body|text|summary|description|script|prompt|message|brief|situation|narration|primary/i.test(name)) return `${at(LINES)}. Written with ${about} in mind.`;
  return at([...LINES, ...REASONS]);
}

function fitLength(text: string, n: JsonSchema, grow: boolean): string {
  let out = text;
  while (grow && out.length < (n.minLength ?? 0)) out += `${/[.!?]$/.test(out) ? "" : "."} ${LINES[out.length % LINES.length]}.`;
  if (n.maxLength !== undefined && out.length > n.maxLength) { const cut = out.slice(0, n.maxLength); const word = cut.replace(/\s+\S*$/, ""); out = word.length >= (n.minLength ?? 1) ? word : cut; }
  return out;
}

/** A plain object that passes the schema, for tests that need sample data without a client. */
export function sampleFor<S extends z.ZodType>(schema: S, seed = "sample"): z.infer<S> {
  const json = jsonSchemaOf(schema);
  return schema.parse(build(json, [], sourceFor({ kind: "object", task: "page_sort", promptKey: seed, vars: {}, ctx: { workspaceId: null } }), json)) as z.infer<S>;
}

export function createLlmDouble(_config: IntegrationConfig, deps: IntegrationDeps, options: LlmDoubleOptions = {}): LlmClient {
  const overrideFor = (call: LlmDoubleCall): unknown => {
    for (const key of [call.promptKey, call.schemaName, call.task]) {
      if (!key || !options.overrides || !Object.hasOwn(options.overrides, key)) continue;
      const found = options.overrides[key];
      const value = typeof found === "function" ? (found as (c: LlmDoubleCall) => unknown)(call) : found;
      if (value !== undefined) return value;
    }
    return undefined;
  };
  /** Prompts are still looked up and filled, so a missing or misspelt variable fails here the way it would with a real model. */
  const run = async <T>(call: LlmDoubleCall, answer: () => T) => {
    const prompt = await deps.prompts.get(call.promptKey);
    fillPrompt(prompt, call.vars);
    const r = await callVendor(deps, { vendor: "llm", task: call.task, modelId: MODEL_ID, ctx: call.ctx, timeoutMs: 10_000, retries: 0, paid: true, run: async () => ({ value: answer() }) });
    return { value: r.value, prompt };
  };
  const writeText = (call: LlmDoubleCall) => {
    const given = overrideFor(call);
    if (given !== undefined) return typeof given === "string" ? given : JSON.stringify(given);
    const s = sourceFor(call);
    return `${phrase("body", "first", 0, s)} ${phrase("reason", "second", 1, s)}`;
  };
  const callOf = (kind: LlmDoubleCall["kind"], i: { task: string; promptKey: string; vars: Record<string, string>; ctx: CallContext; cacheable?: string }, schemaName?: string): LlmDoubleCall => ({ kind, task: i.task, promptKey: i.promptKey, vars: i.vars, ctx: i.ctx, cacheable: i.cacheable, schemaName });

  return {
    async object(i) {
      const call = callOf("object", i, i.schemaName);
      const { value, prompt } = await run(call, () => {
        const json = jsonSchemaOf(i.schema);
        return overrideFor(call) ?? build(json, [], sourceFor(call), json);
      });
      const checked = await i.schema.safeParseAsync(value);
      if (!checked.success) throw new IntegrationError({ vendor: "llm", kind: "invalid_output", retryable: false, message: `The LLM double could not satisfy ${i.schemaName} for ${i.promptKey}. Add an override for "${i.promptKey}".\n${z.prettifyError(checked.error)}`, plain: "The answer came back in the wrong shape. Trying again usually works." });
      return { object: checked.data as never, promptVersion: { templateKey: prompt.key, version: prompt.version }, modelId: MODEL_ID, costUsd: 0 };
    },
    async text(i) {
      const call = callOf("text", i);
      const { value } = await run(call, () => writeText(call));
      return { text: value, modelId: MODEL_ID, costUsd: 0 };
    },
    async stream(i) {
      const call = callOf("stream", i);
      const { value } = await run(call, () => writeText(call));
      async function* words() { for (const part of value.match(/\S+\s*/g) ?? []) { await new Promise((r) => setTimeout(r, 5)); yield part; } }
      return { textStream: words(), done: Promise.resolve({ text: value, costUsd: 0 }) };
    },
  };
}
