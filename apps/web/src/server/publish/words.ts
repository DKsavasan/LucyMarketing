import type { EntityLevel, PlainStatus, Platform } from "@marketone/core";
import { UserError } from "@/server/errors.ts";
import { NotEnabledError } from "@marketone/connectors";

const PLAIN_WORDS: Record<string, string> = {
  planned: "Ready to publish", publishing: "Creating", in_review: "In review", live: "Live", paused: "Paused", failed: "Not published", ended: "Ended", excluded: "Left out",
  created: "Created, switched off", submitted: "Submitted", learning: "Live, still learning", rejected: "Rejected", error: "Needs attention",
};
export const plainWord = (status: string): string => PLAIN_WORDS[status] ?? status;

const READ_FROM = ["word", "effective_status", "secondary_status", "review_status", "delivery_status", "entity_status", "configured_status"];
/** The platform's own word for where an object is, read out of the status it returned. The statuses rows say which field holds it. */
export function platformWord(status: unknown, plain: string, rows: unknown): string | null {
  const values = status && typeof status === "object" && !Array.isArray(status) ? (status as Record<string, unknown>) : {};
  const known = (Array.isArray(rows) ? rows : []) as { word?: string; field?: string; plain?: string }[];
  const flat = new Set(Object.values(values).filter((v): v is string => typeof v === "string"));
  const match = known.find((r) => r.plain === plain && r.word && (flat.has(r.word) || values[r.field?.split(".").at(-1) ?? ""] === r.word));
  if (match?.word) return match.word;
  for (const key of READ_FROM) if (typeof values[key] === "string") return values[key];
  return flat.values().next().value ?? null;
}

const OBJECT: Record<EntityLevel, string> = { campaign: "campaign", group: "audience", ad: "ad" };
export const objectName = (level: EntityLevel, name: string): string => (level === "campaign" ? "the campaign" : `the ${OBJECT[level]} "${name}"`);

/** Refusals that will not go away by trying again: something the person has to settle, or a platform that cannot be used like this. */
export const isFinal = (e: unknown): boolean => e instanceof UserError || e instanceof NotEnabledError || undeclarable(e);
const undeclarable = (e: unknown): boolean => e instanceof Error && e.name === "UnknownCategoryError";

/** What went wrong, in words the person can act on. Nothing internal gets through. */
export function plainFailure(e: unknown, platformName: string): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof NotEnabledError) return `Publishing to ${platformName} for real is not switched on yet, so nothing was sent. Switch ${platformName} back to demo data in Settings to try the whole flow.`;
  if (undeclarable(e)) return `We could not declare the special category of these ads to ${platformName}, so nothing was sent. Leave ${platformName} out of this campaign.`;
  return `We could not reach ${platformName} just now. Nothing is spending. Try again in a moment.`;
}
export const platformIn = (value: string): Platform => value as Platform;
export const SETTLED: ReadonlySet<PlainStatus> = new Set<PlainStatus>(["live", "learning", "rejected", "paused", "ended", "error"]);
export const RUNNING: ReadonlySet<PlainStatus> = new Set<PlainStatus>(["live", "learning"]);
