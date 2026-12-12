import "server-only";
import { Platform, type Goal } from "@marketone/core";
import type { Db } from "@marketone/core/db";
import { z } from "zod";
import { must, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { cached } from "@/server/reference.ts";

export const ADVANCED_FIELDS = ["bidStrategy", "attributionWindow", "frequencyCap", "excludedAudiences", "placements", "dayparting"] as const;
export type AdvancedField = (typeof ADVANCED_FIELDS)[number];
/** One thing the Advanced drawer offers on one platform. */
export interface AdvancedOption {
  platform: Platform; field: AdvancedField; kind: "choice" | "number" | "ids";
  /** The platform's own word, sent back as it is. Empty for a number or a list of ids. */
  value: string; label: string; detail: string; min: number | null; max: number | null; isDefault: boolean; needsAmount: boolean;
}

/** Typed here until the generated database types include this area's table. */
interface OptionRow { platform: string; field: string; value: string; kind: string; label: string; detail: string; goals: string[]; min: number | null; max: number | null; is_default: boolean; needs_amount: boolean }
type Reader = { from(table: "advanced_options"): { select(columns: string): { eq(column: "enabled", value: true): { order(column: string): { order(column: string): { order(column: string): PromiseLike<{ data: OptionRow[] | null; error: { message: string } | null }> } } } } } };
const rows = () => cached("plan:advanced-options", async () => must(await (serviceDb() as Db as unknown as Reader).from("advanced_options").select("platform, field, value, kind, label, detail, goals, min, max, is_default, needs_amount").eq("enabled", true).order("platform").order("field").order("position")));

/** What can be set for this goal. A platform without a row for a field decides by itself. */
export async function advancedOptions(goal: Goal, platforms?: readonly Platform[]): Promise<AdvancedOption[]> {
  return (await rows()).filter((r) => (!platforms || platforms.includes(r.platform as Platform)) && (r.goals.length === 0 || r.goals.includes(goal))).map((r) => ({
    platform: r.platform as Platform, field: r.field as AdvancedField, kind: r.kind as AdvancedOption["kind"], value: r.value, label: r.label, detail: r.detail,
    min: r.min === null ? null : Number(r.min), max: r.max === null ? null : Number(r.max), isDefault: r.is_default, needsAmount: r.needs_amount,
  }));
}

/** Null puts a field back to the platform's own choice. A field left out stays as it is. */
export const PlatformAdvanced = z.object({
  bidStrategy: z.string().max(80).nullish(),
  /** Goes with a bid choice that needs an amount, in the campaign's currency. */
  bidAmount: z.number().positive("Enter an amount above zero.").max(1_000_000).nullish(),
  attributionWindow: z.string().max(80).nullish(),
  frequencyCap: z.number().positive().nullish(),
  excludedAudiences: z.array(z.string().trim().regex(/^[A-Za-z0-9_-]{3,64}$/, "Audience ids only have letters, numbers and dashes.")).max(50).nullish(),
});
export type PlatformAdvanced = z.infer<typeof PlatformAdvanced>;
export const AdvancedInput = z.partialRecord(Platform, PlatformAdvanced);
export type AdvancedInput = z.infer<typeof AdvancedInput>;

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** What was chosen so far, per platform. */
export function advancedChoices(advanced: unknown): AdvancedInput {
  return Object.fromEntries(Object.entries(asObject(asObject(advanced).platforms)).flatMap(([p, v]) => { const platform = Platform.safeParse(p).data, set = PlatformAdvanced.safeParse(v).data; return platform && set ? [[platform, set]] : []; }));
}

/** Lays a change over what was chosen, and refuses anything the platform does not offer for this goal. */
export function mergeAdvanced(before: AdvancedInput, change: AdvancedInput, options: readonly AdvancedOption[], nameOf: (p: Platform) => string): AdvancedInput {
  const out: AdvancedInput = { ...before };
  for (const [key, edit] of Object.entries(change) as [Platform, PlatformAdvanced][]) {
    const mine = options.filter((o) => o.platform === key), next: PlatformAdvanced = { ...out[key], ...edit };
    const offered = (field: AdvancedField) => mine.filter((o) => o.field === field);
    for (const field of ["bidStrategy", "attributionWindow"] as const) {
      const value = edit[field];
      if (value && !offered(field).some((o) => o.value === value)) throw new UserError(`${nameOf(key)} does not offer that for this goal.`, `${key}.${field}`);
    }
    const bid = offered("bidStrategy").find((o) => o.value === next.bidStrategy);
    if (bid?.needsAmount && !next.bidAmount) throw new UserError(`Enter the amount for "${bid.label}".`, `${key}.bidAmount`);
    if (!bid?.needsAmount) next.bidAmount = null;
    if (edit.frequencyCap) {
      const limit = offered("frequencyCap")[0];
      if (!limit) throw new UserError(`${nameOf(key)} does not offer that for this goal.`, `${key}.frequencyCap`);
      if (!Number.isInteger(edit.frequencyCap) || edit.frequencyCap < (limit.min ?? 1) || edit.frequencyCap > (limit.max ?? Infinity)) throw new UserError(`Pick a whole number from ${limit.min ?? 1} to ${limit.max ?? "any"}.`, `${key}.frequencyCap`);
    }
    if (edit.excludedAudiences?.length && !offered("excludedAudiences").length) throw new UserError(`${nameOf(key)} does not take audiences to leave out yet.`, `${key}.excludedAudiences`);
    out[key] = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0))) as PlatformAdvanced;
    if (!Object.keys(out[key] ?? {}).length) delete out[key];
  }
  return out;
}

/**
 * campaigns.advanced as one platform's connector reads it: its own choices on top, with nothing meant for another platform.
 * `toAccount` turns the bid amount from the campaign's currency into the ad account's.
 */
export function advancedFor(advanced: unknown, platform: Platform, toAccount: (amount: number) => number = (n) => n): Record<string, unknown> {
  const { platforms: _platforms, planning: _planning, generationCapUsd: _cap, ...shared } = asObject(advanced), own = advancedChoices(advanced)[platform] ?? {};
  return { ...shared, ...own, ...(own.bidAmount ? { bidAmount: toAccount(own.bidAmount) } : {}) };
}
