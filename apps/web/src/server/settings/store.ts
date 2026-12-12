import "server-only";
import type { Row } from "@marketone/core/db";
import { must, serviceDb } from "@/server/db.ts";
import { cached } from "@/server/reference.ts";
import { asJson, asObject } from "@/server/results/util.ts";

/** Changes only the keys given. Other parts of the app keep their own settings in the same place. Null removes a key. */
export async function patchSettings(workspaceId: string, change: Record<string, unknown>): Promise<Row<"workspaces">> {
  const db = serviceDb(), row = must(await db.from("workspaces").select("settings").eq("id", workspaceId).maybeSingle());
  const next = Object.fromEntries(Object.entries({ ...asObject(row.settings), ...change }).filter(([, v]) => v !== null && v !== undefined));
  return must(await db.from("workspaces").update({ settings: asJson(next) }).eq("id", workspaceId).select("*").single());
}

/** Currencies the app can convert, with their names. Every saved amount has to be comparable with the published figures, which are in US dollars. */
export const currencyChoices = () => cached("settings:currencies", async (): Promise<{ code: string; name: string }[]> => {
  const rows = must(await serviceDb().from("fx_rates").select("base, quote").order("date", { ascending: false }).limit(1000)), names = new Intl.DisplayNames(["en"], { type: "currency" });
  return [...new Set(["USD", ...rows.flatMap((r) => [r.base, r.quote])])].sort().map((code) => ({ code, name: names.of(code) ?? code }));
});

const zones = new Set(["UTC", ...Intl.supportedValuesOf("timeZone")]);
/** Also takes older names, such as Asia/Calcutta, as long as the clock functions understand them. */
export function isTimeZone(zone: string): boolean {
  if (zones.has(zone)) return true;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return /^[A-Za-z_]+\/[A-Za-z0-9_+\-/]+$/.test(zone); } catch { return false; }
}
export const timeZoneChoices = (): string[] => [...zones].sort();

/** Money already counted cannot change currency, because every total was worked out on the day it came in. */
export async function hasResults(workspaceId: string): Promise<boolean> {
  return must(await serviceDb().from("metrics_daily").select("id").eq("workspace_id", workspaceId).limit(1)).length > 0;
}
