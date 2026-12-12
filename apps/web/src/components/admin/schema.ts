/** Reads one field of a row's JSON Schema and says which control fits it. */
export interface FieldShape { key: string; control: "text" | "long" | "number" | "switch" | "choice" | "choices" | "lines" | "json"; nullable: boolean; options: string[] }
type Schema = { type?: string | string[]; enum?: unknown[]; const?: unknown; anyOf?: Schema[]; items?: Schema; maxLength?: number; properties?: Record<string, Schema> };

const isNull = (s: Schema) => s.type === "null" || s.const === null;
const strings = (s: Schema): string[] | null => (Array.isArray(s.enum) && s.enum.every((x) => typeof x === "string") ? (s.enum as string[]) : typeof s.const === "string" ? [s.const] : null);

export function fieldsOf(schema: Record<string, unknown>): FieldShape[] {
  return Object.entries((schema as Schema).properties ?? {}).map(([key, raw]) => {
    const parts = raw.anyOf ?? [raw], real = parts.filter((p) => !isNull(p)), nullable = parts.length !== real.length || (Array.isArray(raw.type) && raw.type.includes("null")), s = real.length === 1 ? real[0]! : raw, type = Array.isArray(s.type) ? s.type.find((t) => t !== "null") : s.type;
    const shape = (control: FieldShape["control"], options: string[] = []): FieldShape => ({ key, control, nullable, options });
    const own = strings(s) ?? (real.length > 1 && real.every((p) => strings(p)) ? real.flatMap((p) => strings(p)!) : null);
    if (own) return shape("choice", own);
    if (type === "boolean") return shape("switch");
    if (type === "number" || type === "integer") return shape("number");
    if (type === "string") return shape((s.maxLength ?? 0) > 120 ? "long" : "text");
    if (type === "array" && s.items) { const each = strings(s.items); if (each) return shape("choices", each); if (s.items.type === "string") return shape("lines"); }
    return shape("json");
  });
}

/** What a form field holds while it is edited. */
export type Draft = string | boolean | string[] | null;
export function toDraft(f: FieldShape, value: unknown): Draft {
  if (f.control === "switch") return value === true;
  if (f.control === "choices") return Array.isArray(value) ? value.map(String) : [];
  if (f.control === "lines") return Array.isArray(value) ? value.map(String).join("\n") : "";
  if (f.control === "json") return value === null || value === undefined ? "" : JSON.stringify(value, null, 2);
  return value === null || value === undefined ? (f.control === "choice" ? null : "") : String(value);
}
export function fromDraft(f: FieldShape, draft: Draft): { ok: true; value: unknown } | { ok: false; message: string } {
  if (f.control === "switch" || f.control === "choices") return { ok: true, value: draft };
  const text = typeof draft === "string" ? draft : "";
  if (f.control === "lines") return { ok: true, value: text.split("\n").map((l) => l.trim()).filter(Boolean) };
  if (!text.trim() && f.nullable) return { ok: true, value: null };
  if (f.control === "number") { const n = Number(text.trim()); return text.trim() && Number.isFinite(n) ? { ok: true, value: n } : { ok: false, message: "Enter a number." }; }
  if (f.control === "json") { try { return { ok: true, value: JSON.parse(text) as unknown }; } catch (e) { return { ok: false, message: `This is not valid JSON. ${e instanceof Error ? e.message : ""}`.trim() }; } }
  return { ok: true, value: f.control === "choice" && draft === null ? null : text };
}
/** Same content, whatever order the keys come in. */
export const same = (a: unknown, b: unknown): boolean => order(a) === order(b);
const order = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x)) ?? "null";
export const brief = (v: unknown): string => (v === null || v === undefined || v === "" ? "" : Array.isArray(v) ? (v.every((x) => typeof x !== "object") ? v.join(", ") : `${v.length} parts`) : typeof v === "object" ? Object.entries(v).sort(([a], [b]) => Number(b === "kind") - Number(a === "kind")).map(([k, x]) => `${k} ${typeof x === "object" && x ? "…" : String(x)}`).join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));
