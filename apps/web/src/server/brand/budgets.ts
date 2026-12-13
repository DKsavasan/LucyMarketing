import "server-only";
import { formatMoney, type Goal, type Platform } from "@marketone/core";
import { rulesFor } from "@/server/connectors.ts";
import { must, serviceDb } from "@/server/db.ts";
import { convert, usdRates } from "@/server/plan/fx.ts";
import { cached } from "@/server/reference.ts";

export interface BudgetRange { min: number; max: number | null; currency: string; label: string; buys: string; platforms: Platform[] }
export interface PlatformCost { platform: Platform; name: string; /** Least a month for one audience, in the workspace's currency. */ perAudience: number }

const MONTH = 30;
/** Where the ranges start and end, in US dollars a day: what one person can spend, not a company. What each one buys is worked out from the platforms' own minimums. */
const EDGES = [2, 5, 10, 20, 50] as const;
/** Amounts a person would name in any currency: 1, 2 or 5, with as many zeros as it takes. */
const ROUND = Array.from({ length: 8 }, (_, i) => [1, 2, 5].map((n) => n * 10 ** i)).flat();
/** The nearest of those for each edge, never the same one twice. */
export function roundSteps(amounts: number[]): number[] {
  const out: number[] = [];
  for (const a of amounts) {
    const near = ROUND.filter((r) => r > (out.at(-1) ?? 0));
    out.push(near.reduce((best, r) => (Math.abs(Math.log(r / a)) < Math.abs(Math.log(best / a)) ? r : best), near[0]!));
  }
  return out;
}
const AUDIENCES = 2;

const rates = () => cached("brand:fx", async () => usdRates(must(await serviceDb().from("fx_rates").select("base, quote, date, rate").order("date", { ascending: false }).limit(2000))));
export const platformRows = () => cached("brand:platforms", async () => must(await serviceDb().from("platforms").select("key, name, color, character, feed_style, launch_order, connection_lasts_days, account_id_format").eq("enabled", true).order("launch_order")));

/** What a month on each platform costs at the very least, from the minimum daily budgets in platform_rules. */
export async function platformCosts(currency: string): Promise<PlatformCost[]> {
  const [rows, fx] = await Promise.all([platformRows(), rates()]);
  return Promise.all(rows.map(async (p) => {
    const rules = (await rulesFor(p.key as Platform)).filter((r) => r.kind === "min_value" && r.field === "group.dailyBudget" && r.goal === null);
    const daily = Math.max(0, ...rules.map((r) => {
      const own = (r.params.by_currency as Record<string, number> | undefined)?.[currency];
      return own ?? convert(Number(r.params.min ?? 0), (r.params.currency as string | undefined) ?? currency, currency, fx) ?? Number(r.params.min ?? 0);
    }));
    return { platform: p.key as Platform, name: p.name, perAudience: daily * MONTH };
  }));
}

const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** In plain words, what an amount a month pays for. `order` puts the platforms that fit this business first. */
export function whatItBuys(amount: number, costs: PlatformCost[], order: Platform[] = []): { buys: string; platforms: Platform[] } {
  const rank = (p: PlatformCost) => { const at = order.indexOf(p.platform); return at < 0 ? 99 : at; };
  const ranked = [...costs].sort((a, b) => rank(a) - rank(b) || a.perAudience - b.perAudience);
  const picked: PlatformCost[] = [];
  let left = amount;
  for (const p of ranked) if (p.perAudience * AUDIENCES <= left) { picked.push(p); left -= p.perAudience * AUDIENCES; }
  const platforms = picked.map((p) => p.platform);
  const names = list(picked.map((p) => p.name));
  if (picked.length === 0) {
    const one = ranked.find((p) => p.perAudience <= amount) ?? [...costs].sort((a, b) => a.perAudience - b.perAudience)[0];
    return one ? { platforms: [one.platform], buys: one.perAudience <= amount ? `Enough for ${one.name} and one group of people.` : `Enough for a short test on ${one.name}, not a full month.` } : { platforms: [], buys: "Enough for a first test." };
  }
  if (picked.length === costs.length) return { platforms, buys: `Enough for all ${costs.length} platforms, with room to show each ad more often.` };
  return { platforms, buys: picked.length === 1 ? `Enough to do one platform well, such as ${names}.` : `Enough for ${picked.length} platforms, such as ${names}.` };
}

/** The ranges for the budget question, in the workspace's currency. People think about ads by the day; the answer is kept as a month. */
export async function budgetRanges(currency: string, order: Platform[] = []): Promise<BudgetRange[]> {
  const [costs, fx] = await Promise.all([platformCosts(currency), rates()]);
  const edges = roundSteps(EDGES.map((usd) => convert(usd, "USD", currency, fx) ?? usd));
  const money = (n: number) => formatMoney(n, currency).replace(/[.,]00(?!\d)/, "");
  return edges.map((min, i) => {
    const max = edges[i + 1] ?? null;
    const label = max === null ? `More than ${money(min)} a day` : i === 0 ? `Less than ${money(max)} a day` : `${money(min)} to ${money(max)} a day`, { buys, platforms } = whatItBuys(min * MONTH, costs, order);
    return { min: min * MONTH, max: max && max * MONTH, currency, label, buys: `${max === null ? `${money(min * MONTH)} a month or more` : i === 0 ? `Up to ${money(max * MONTH)} a month` : `About ${money(min * MONTH)} to ${money(max * MONTH)} a month`}. ${buys}`, platforms };
  });
}

export const goalRows = () => cached("brand:goals", async () => must(await serviceDb().from("goals").select("key, label, description").order("sort")).map((g) => ({ ...g, key: g.key as Goal })));
export const goalPlatformRows = () => cached("brand:goal-platforms", async () => must(await serviceDb().from("goal_platforms").select("goal, platform, base_weight, needs_pixel, needs_app, reason")));
export const categoryRows = () => cached("brand:categories", async () => must(await serviceDb().from("special_categories").select("key, label, description").order("label")));
