import "server-only";
import { IntegrationError, type Vendor } from "@marketone/integrations";
import { serverEnv } from "@/env.ts";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { ok, serviceDb } from "./db.ts";
import { UserError } from "./errors.ts";
import { memo } from "./memo.ts";
import { cached } from "./reference.ts";
import { reportError } from "./report.ts";
import { rpc } from "./rpc.ts";

/** Limits for the whole site, from the `spending_limits` table. Days are counted in UTC. */
export interface SiteSpending { dailyCap: number; spentToday: number; newWorkspaceMonth: number; maxWorkspaceMonth: number }
export async function siteSpending(): Promise<SiteSpending> {
  const [row] = await rpc("site_spending", {});
  if (!row) throw new Error("site_spending gave no answer");
  return { dailyCap: Number(row.daily_cap), spentToday: Number(row.spent_today), newWorkspaceMonth: Number(row.new_workspace_month), maxWorkspaceMonth: Number(row.max_workspace_month) };
}

export const money = (usd: number): string => `$${usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
export const DAY_REACHED = `${PRODUCT_NAME} has reached its limit for today, for everyone who uses it. Nothing you made is lost. You can carry on tomorrow.`;
export const budgetError = (plain: string): IntegrationError => new IntegrationError({ vendor: "llm", kind: "budget", message: plain, plain, retryable: false });

const told = memo<true>(6 * 3_600_000);
function dayIsOver(s: SiteSpending): boolean {
  // Free stand-ins cost nothing, so on a developer's machine the day never runs out
  if (serverEnv().INTEGRATION_DOUBLES === true || s.spentToday < s.dailyCap) return false;
  // Once per day and server, so the person who pays hears of it
  void told.get(new Date().toISOString().slice(0, 10), async () => {
    reportError(new Error(`The site reached its daily limit: ${money(s.spentToday)} of ${money(s.dailyCap)}`), "spending");
    return true;
  });
  return true;
}

/** Before every paid call. Returns the most one workspace may spend in a month. */
export async function checkSiteBudget(): Promise<number> {
  const site = await siteSpending();
  if (dayIsOver(site)) throw budgetError(DAY_REACHED);
  return site.maxWorkspaceMonth;
}

/** When someone presses a button that starts paid work, so they hear it at once and not from a job that stops later. */
export async function mustBeOpenToday(): Promise<void> {
  if (dayIsOver(await siteSpending())) throw new UserError(DAY_REACHED);
}

interface PriceRow { vendor: string; unit: string; usd: number }
/** What one unit costs at a service that does not report a price itself. Null when the `service_prices` table has no row for it. */
export async function unitPrice(vendor: Vendor, unit: string): Promise<number | null> {
  const prices = await cached("service-prices", async () => {
    const db = serviceDb() as unknown as { from(table: string): { select(columns: string): PromiseLike<{ data: PriceRow[] | null; error: { message: string } | null }> } };
    return new Map((ok(await db.from("service_prices").select("vendor, unit, usd")) ?? []).map((r) => [`${r.vendor}:${r.unit}`, Number(r.usd)]));
  });
  return prices.get(`${vendor}:${unit}`) ?? null;
}
