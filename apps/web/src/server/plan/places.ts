import "server-only";
import { AudienceTargeting, type CampaignStatus, type Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { z } from "zod";
import { answersOf } from "@/server/brand/context.ts";
import { countriesOf, moveBuyers, sellsIn } from "@/server/brand/places.ts";
import { patchBrand } from "@/server/brand/store.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { applyLimits } from "./categories.ts";
import { declared, specialCategoryRows } from "./inputs.ts";
import { panelKeyFor, planOf } from "./save.ts";

/*
 * Ads without a country are shown to nobody, and no platform takes them. The country belongs to the business and not to one set of ads, so it can be
 * given after the ads are made: it fills what is empty and changes nothing that was chosen.
 */

/** What a person picks from the list of countries. */
export const Countries = z.array(z.string().regex(/^[A-Z]{2}$/, "Pick countries from the list.")).min(1, "Pick at least one country.").max(60, "Pick 60 countries at most.");

/** Campaigns that still have to go out. */
const WAITING: CampaignStatus[] = ["plan_ready", "generating", "review", "failed"];
const TRIES = 4;
const BUSY = "Someone else changed this plan at the same moment. Reload the page and try again.";
/** The note that goes away once there is a country. */
export const NO_COUNTRY = "no_country";

/** Puts these countries in every audience that has none, in one campaign or in all of the brand's that are not out yet. */
export async function fillPlans(i: { workspaceId: string; brandId: string; countries: string[]; campaignId?: string }): Promise<void> {
  if (!i.countries.length) return;
  const db = serviceDb();
  let find = db.from("campaigns").select("id").eq("workspace_id", i.workspaceId).eq("brand_id", i.brandId).in("status", WAITING);
  if (i.campaignId) find = find.eq("id", i.campaignId);
  const [campaigns, brand, categories] = await Promise.all([find.then(must), db.from("brands").select("answers").eq("id", i.brandId).eq("workspace_id", i.workspaceId).single().then(must), specialCategoryRows()]);
  const special = declared(categories, answersOf(brand).specialCategories ?? []);
  for (const { id } of campaigns) await fillOne(id);

  async function fillOne(campaignId: string): Promise<void> {
    for (let tries = 0; tries < TRIES; tries++) {
      const campaign = must(await db.from("campaigns").select("id, plan, status, updated_at").eq("id", campaignId).single()), plan = planOf(campaign);
      if (!WAITING.includes(campaign.status as CampaignStatus)) return;
      const platforms = plan?.platforms.map((p) => p.platform as Platform) ?? [];
      const placed = (t: AudienceTargeting): AudienceTargeting => (t.countries.length ? t : applyLimits({ ...t, countries: i.countries }, special, platforms));
      const rows = must(await db.from("audience_groups").select("id, targeting, brief").eq("campaign_id", campaignId));
      for (const g of rows) {
        const targeting = AudienceTargeting.safeParse(g.targeting).data;
        if (!targeting || targeting.countries.length) continue;
        // Ads that were judged already keep the panel they were judged by
        const panel = campaign.status === "plan_ready" ? { panel_key: panelKeyFor(placed(targeting), { situation: String((g.brief as { situation?: unknown } | null)?.situation ?? "") }) } : {};
        ok(await db.from("audience_groups").update({ targeting: placed(targeting) as unknown as NonNullable<Json>, ...panel }).eq("id", g.id));
      }
      if (!plan || plan.groups.every((g) => g.targeting.countries.length) && !plan.warnings.some((w) => w.code === NO_COUNTRY)) return;
      const next = { ...(campaign.plan as Record<string, Json>), groups: plan.groups.map((g) => ({ ...g, targeting: placed(g.targeting) })), warnings: plan.warnings.filter((w) => w.code !== NO_COUNTRY) };
      if (ok(await db.from("campaigns").update({ plan: next as unknown as NonNullable<Json> }).eq("id", campaignId).eq("updated_at", campaign.updated_at).select("id").maybeSingle())) return;
    }
    throw new UserError(BUSY);
  }
}

/** The person said where the ads of one campaign run. A brand without a country learns it too, so the next campaign does not ask again. */
export async function chooseCountries(i: { workspaceId: string; campaignId: string; countries: string[]; userId: string | null }): Promise<void> {
  const campaign = ok(await serviceDb().from("campaigns").select("brand_id, status").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  if (!WAITING.includes(campaign.status as CampaignStatus)) throw new UserError("This campaign has already gone out, so its countries can no longer be changed here.");
  const job = { workspaceId: i.workspaceId, brandId: campaign.brand_id, countries: i.countries };
  let first = false;
  await patchBrand(i.workspaceId, campaign.brand_id, (now) => { first = !countriesOf(now).length; return first ? sellsIn(now, i.countries, i.userId) : null; });
  await fillPlans({ ...job, campaignId: i.campaignId });
  if (first) { await moveBuyers({ ...job, all: false }); await fillPlans(job); }
}
