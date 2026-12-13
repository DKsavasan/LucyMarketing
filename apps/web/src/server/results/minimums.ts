import "server-only";
import type { Platform } from "@marketone/core";
import { connectionsFor, rulesFor } from "@/server/connectors.ts";
import { floorOf } from "@/server/publish/floor.ts";
import { ratesOn } from "./reference.ts";

/**
 * Least one audience may spend a day on a platform, from platform_rules, in the given currency. It is the rule publishing goes by, so nothing is
 * ever suggested that a platform then refuses. `account` is the currency the ad account is paid in, which can have a minimum of its own.
 */
export async function minimumBudget(platform: Platform, currency: string, date: string, account: string = currency): Promise<number> {
  const rules = await rulesFor(platform), { known, all } = await ratesOn(date);
  return floorOf(rules, account, currency, known, date) ?? floorOf(rules, account, currency, all, date) ?? 0;
}

/** The same for the account this workspace has connected. */
export async function accountMinimum(workspaceId: string, platform: Platform, currency: string, date: string): Promise<number> {
  return minimumBudget(platform, currency, date, (await connectionsFor(workspaceId)).find((c) => c.platform === platform)?.currency ?? currency);
}
