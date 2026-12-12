/** Small readers for JSON whose shape is not known at compile time. */
export const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const asText = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : null);
export const at = (v: unknown, path: string): unknown => path.split(".").reduce<unknown>((o, k) => (Array.isArray(o) ? o[Number(k)] : asObject(o)[k]), v);

/** Drops keys with nothing in them, so bodies hold only what is sent. */
export const compact = <T extends Record<string, unknown>>(o: T): { [K in keyof T]: Exclude<T[K], undefined | null> } =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as never;

/** The first of these dot paths that is empty in the body, or null when all are there. */
export function firstMissing(body: unknown, paths: readonly string[]): string | null {
  return paths.find((p) => { const v = at(body, p); return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0); }) ?? null;
}

export const text = (v: unknown, fallback = ""): string => asText(v) ?? fallback;
export const param = (params: Record<string, unknown>, key: string): string | null => asText(params[key]);
