import { createHash } from "node:crypto";
import { addDays } from "@marketone/core";

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DATE = "\\d{4}-\\d{2}-\\d{2}(?:T[\\d:.]+(?:Z|[+-]\\d{2}:?\\d{2})?)?";
const MOVING = new RegExp(`${ID}|${DATE}`, "gi");
const DAYS = /\d{4}-\d{2}-\d{2}/g;

export const sha = (v: string | Uint8Array): string => createHash("sha256").update(v).digest("hex");

/** Ids and dates differ from run to run. Each becomes its place in the request, so the same request is recognised after a reset or on another day. */
export function places(text: string): { same: string; was: string[] } {
  const was: string[] = [];
  const same = text.replace(MOVING, (v) => { const key = v.toLowerCase(); let at = was.indexOf(key); if (at < 0) at = was.push(key) - 1; return `{@${at}}`; });
  return { same, was };
}

/** An answer with the request's own ids and dates taken out. */
export const hide = (answer: string, was: string[]): string => answer.replace(MOVING, (v) => { const at = was.indexOf(v.toLowerCase()); return at < 0 ? v : `{@${at}}`; });

/** The answer again, with this run's ids and dates. A date the model worked out itself moves by as many days as have passed since. */
export function show(answer: string, now: string[], keptOn: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(keptOn)) / 86_400_000);
  const moved = days === 0 ? answer : answer.replace(DAYS, (d) => (Number.isNaN(Date.parse(d)) ? d : addDays(d, days)));
  return moved.replace(/\{@(\d+)\}/g, (all, n: string) => now[Number(n)] ?? all);
}
