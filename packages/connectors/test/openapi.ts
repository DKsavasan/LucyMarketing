import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Json = Record<string, unknown>;
const path = fileURLToPath(new URL("../../../docs/api/reddit-ads-v3-openapi.json", import.meta.url));
export const hasSpec = existsSync(path);
const spec = (hasSpec ? JSON.parse(readFileSync(path, "utf8")) : {}) as { paths: Record<string, Record<string, Json>>; components: Json };

const follow = (ref: string): Json => ref.slice(2).split("/").reduce<unknown>((o, k) => (o as Json)[k.replaceAll("~1", "/").replaceAll("~0", "~")], spec) as Json;
const isType = (v: unknown, type: string): boolean =>
  type === "null" ? v === null : type === "array" ? Array.isArray(v) : type === "integer" ? Number.isInteger(v) : type === "object" ? typeof v === "object" && v !== null && !Array.isArray(v) : typeof v === type;

/** What a value gets wrong against a schema in Reddit's spec. Covers the keywords that spec uses. `known` collects properties an allOf allows between its parts. */
function problems(v: unknown, schema: Json, at: string, answer: boolean): string[] {
  const s = typeof schema.$ref === "string" ? { ...follow(schema.$ref), ...Object.fromEntries(Object.entries(schema).filter(([k]) => k !== "$ref")) } as Json : schema;
  if (typeof s.$ref === "string") return problems(v, s, at, answer);
  const out: string[] = [];
  const types = s.type === undefined ? null : [s.type].flat() as string[];
  if (types && !types.some((t) => isType(v, t))) return [`${at} should be ${types.join(" or ")}`];
  if (Array.isArray(s.enum) && !s.enum.includes(v)) out.push(`${at} is ${JSON.stringify(v)}, which is not one of its words`);
  if ("const" in s && s.const !== v) out.push(`${at} should be ${String(s.const)}`);
  if (typeof v === "string") {
    if (typeof s.maxLength === "number" && v.length > s.maxLength) out.push(`${at} is too long`);
    if (typeof s.minLength === "number" && v.length < s.minLength) out.push(`${at} is too short`);
    if (typeof s.pattern === "string" && !new RegExp(s.pattern, "u").test(v)) out.push(`${at} does not match ${s.pattern}`);
    if (s.format === "date" && !/^\d{4}-\d\d-\d\d$/.test(v)) out.push(`${at} is not a date`);
    if (s.format === "date-time" && Number.isNaN(Date.parse(v))) out.push(`${at} is not a time`);
  }
  if (typeof v === "number" && typeof s.minimum === "number" && v < s.minimum) out.push(`${at} is below ${s.minimum}`);
  if (Array.isArray(v)) {
    if (typeof s.minItems === "number" && v.length < s.minItems) out.push(`${at} has too few items`);
    if (typeof s.maxItems === "number" && v.length > s.maxItems) out.push(`${at} has too many items`);
    if (s.items) v.forEach((x, i) => out.push(...problems(x, s.items as Json, `${at}[${i}]`, answer)));
  } else if (v && typeof v === "object") {
    const props = (s.properties ?? {}) as Record<string, Json>;
    for (const name of (s.required ?? []) as string[]) if ((v as Json)[name] === undefined) out.push(`${at}.${name} is missing`);
    for (const [k, x] of Object.entries(v)) {
      const own = props[k];
      if (own) {
        if (!answer && (own.readOnly === true || (typeof own.$ref === "string" && follow(own.$ref).readOnly === true && own.readOnly !== false)) && k !== "id") out.push(`${at}.${k} cannot be sent`);
        out.push(...problems(x, own, `${at}.${k}`, answer));
      } else if (s.additionalProperties === false) out.push(`${at}.${k} is not a field`);
    }
  }
  for (const part of (s.allOf ?? []) as Json[]) out.push(...problems(v, part, at, answer));
  for (const word of ["oneOf", "anyOf"] as const) {
    const options = s[word] as Json[] | undefined;
    if (!options) continue;
    const tries = options.map((o) => problems(v, o, at, answer)).sort((a, b) => a.length - b.length);
    if (tries[0] && tries[0].length > 0) out.push(...tries[0]);
  }
  return out;
}

const content = (o: unknown): Json => ((o as Json).content as Record<string, { schema: Json }>)["application/json"]!.schema;
/** The operation a URL belongs to, with the names between braces matching anything. */
function operation(method: string, url: string): Json {
  const path = new URL(url).pathname.replace(/^\/api\/v3/, "").split("/");
  const name = Object.keys(spec.paths).find((p) => { const parts = p.split("/"); return parts.length === path.length && parts.every((x, i) => x.startsWith("{") || x === path[i]) && spec.paths[p]?.[method.toLowerCase()]; });
  if (!name) throw new Error(`Reddit's spec has no ${method} ${url}`);
  return spec.paths[name]![method.toLowerCase()]!;
}
export const requestProblems = (r: { method: string; url: string; body: unknown }): string[] => { const op = operation(r.method, r.url); return op.requestBody ? problems(r.body, content(op.requestBody), "body", false) : r.body === null ? [] : ["this call takes no body"]; };
export function answerProblems(r: { method: string; url: string }, answer: unknown): string[] {
  const responses = operation(r.method, r.url).responses as Record<string, Json>;
  const ok = responses["200"] ?? responses["201"]!;
  return problems(answer, content(typeof ok.$ref === "string" ? follow(ok.$ref) : ok), "answer", true);
}
export function errorProblems(answer: unknown): string[] {
  const bad = (spec.components.responses as Record<string, Json>).BadRequest!;
  return problems(answer, content(bad), "answer", true);
}
