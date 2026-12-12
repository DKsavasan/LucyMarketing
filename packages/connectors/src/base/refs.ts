import type { PlannedRequest, SentRequest } from "../types.ts";

/** Step keys every platform uses, so a saved ref means the same thing everywhere. Extra steps add a suffix of their own. */
export const KEY = {
  campaign: "campaign",
  group: (groupId: string): string => `group:${groupId}`,
  media: (assetId: string): string => `media:${assetId}`,
  creative: (adId: string): string => `creative:${adId}`,
  ad: (adId: string): string => `ad:${adId}`,
};
/** The step that made the object this one sits in. */
export const parentKey = (step: Pick<PlannedRequest, "level" | "groupId">): string | null =>
  step.level === "group" ? KEY.campaign : step.level === "ad" && step.groupId ? KEY.group(step.groupId) : null;

const REF = /\{\{ref:([^}]+)\}\}/g;

/** Placeholder for the external ID an earlier step will return. */
export const ref = (key: string): string => `{{ref:${key}}}`;

export class MissingRefError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(`The step "${key}" has not returned an ID yet`);
    this.name = "MissingRefError";
    this.key = key;
  }
}

export function refsIn(value: unknown): string[] {
  const found = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") for (const m of v.matchAll(REF)) found.add(m[1] ?? "");
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => { walk(k); walk(x); });
  };
  walk(value);
  return [...found];
}

function fill<T>(value: T, refs: Record<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(REF, (_, key: string) => { const id = refs[key]; if (!id) throw new MissingRefError(key); return id; });
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [walk(k) as string, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** The request exactly as it goes out, with every {{ref:key}} replaced. */
export function fillRefs(step: PlannedRequest, refs: Record<string, string>): SentRequest {
  return { method: step.method, url: fill(step.url, refs), body: fill(step.body, refs) };
}
