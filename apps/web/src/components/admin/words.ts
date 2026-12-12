import { routes } from "@/lib/routes.ts";

/** Addresses under /admin. */
export const adminRoutes = {
  table: (name: string) => `${routes.admin}/tables/${name}`, prompts: `${routes.admin}/prompts`, prompt: (key: string) => `${routes.admin}/prompts/${encodeURIComponent(key)}`,
  costs: `${routes.admin}/costs`, jobs: `${routes.admin}/jobs`, job: (type: string, id: string) => `${routes.admin}/jobs/${type}/${id}`, memory: `${routes.admin}/memory`,
};
/** Times in admin are UTC, like the logs. */
export const at = (iso: string | null): string => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }) : "Never");
export const usd = (n: number): string => `$${n.toLocaleString("en-US", { minimumFractionDigits: n !== 0 && Math.abs(n) < 1 ? 3 : 2, maximumFractionDigits: n !== 0 && Math.abs(n) < 1 ? 3 : 2 })}`;
export const span = (seconds: number | null): string => (seconds === null ? "" : seconds < 1 ? "under 1 s" : seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : seconds < 172_800 ? `${Math.round(seconds / 3600)} h` : `${Math.round(seconds / 86_400)} days`);
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** "best_goals" becomes "Best goals". */
export const label = (key: string): string => { const s = key.replace(/_/g, " ").replace(/\b(url|id|api)\b/g, (x) => x.toUpperCase()); return s ? s[0]!.toUpperCase() + s.slice(1) : s; };
