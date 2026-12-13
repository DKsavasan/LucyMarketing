"use server";

import { Goal, Platform } from "@marketone/core";
import { z } from "zod";
import { action, UserError } from "@/server/action.ts";
import { notTwice } from "@/server/limits.ts";
import { AdvancedInput } from "./advanced.ts";
import { PlanChange } from "./change.ts";
import { duplicate, removeOrArchive, saveTemplate, unarchive, fromTemplate } from "./copies.ts";
import { addPersona, approve, changeAdvanced, changePlan, dropGroup, includePlatform, rename, replan } from "./edit.ts";
import { startCampaign } from "./pipeline.ts";
import { chooseCountries, Countries } from "./places.ts";

const campaignId = z.uuid();
const name = z.string().trim().min(1, "Give the campaign a name.").max(120, "Keep the name under 120 letters.");
const request = z.string().trim().min(3, "Say in one sentence what you want to advertise.").max(1000, "Keep it under 1,000 letters.");
const perDay = { max: 60, seconds: 86_400 };

export const createCampaign = action({
  name: "campaign.created", limit: perDay,
  input: z.object({ request, productId: z.uuid().nullish(), goal: Goal.nullish(), budget: z.number("Enter the budget as a number.").positive("Set a budget above zero.").max(1_000_000_000).nullish() }),
}, async (i, ctx) => {
  if (!ctx.brand) throw new UserError("Tell us about your work first, so we know what to advertise.");
  await notTwice(`campaign:${ctx.workspace.id}:${ctx.user.id}`, [i.request, i.productId ?? null, i.goal ?? null, i.budget ?? null]);
  return startCampaign({ workspaceId: ctx.workspace.id, brandId: ctx.brand.id, request: i.request, goal: i.goal, budget: i.budget, productId: i.productId, createdBy: ctx.user.id });
});

/** Plans the same request again, or a reworded one. Only before any ads exist. */
export const planAgain = action({ name: "campaign.planned_again", limit: perDay, input: z.object({ campaignId, request: request.optional() }) }, (i, ctx) => replan({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }, i.request));

/** Any field on the plan card. Returns the new plan with its split, warnings and cost estimate. */
export const updatePlan = action({ name: "campaign.plan_changed", input: z.object({ campaignId, change: PlanChange }) }, (i, ctx) => changePlan({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }, i.change));
export const setPlatformIncluded = action({ name: "campaign.platform_set", input: z.object({ campaignId, platform: Platform, included: z.boolean() }) }, (i, ctx) => includePlatform({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }, i.platform, i.included));
export const addGroup = action({ name: "campaign.group_added", input: z.object({ campaignId, personaId: z.uuid(), isTest: z.boolean().default(false) }) }, (i, ctx) => addPersona({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }, i.personaId, i.isTest));
export const removeGroup = action({ name: "campaign.group_removed", input: z.object({ campaignId, groupId: z.uuid() }) }, (i, ctx) => dropGroup({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }, i.groupId));
export const renameCampaign = action({ name: "campaign.renamed", input: z.object({ campaignId, name }) }, (i, ctx) => rename({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }, i.name));

/** Where the ads run, for a plan that has no country yet. Works after the ads are made too, because nothing about them changes. */
export const setCountries = action({ name: "campaign.countries_set", input: z.object({ campaignId, countries: Countries }) }, async (i, ctx) => { await chooseCountries({ workspaceId: ctx.workspace.id, campaignId: i.campaignId, countries: i.countries, userId: ctx.user.id }); return { countries: i.countries }; });

/** `settings` is per platform; null puts a field back to the platform's own choice. `generationCapUsd` is the most this campaign may spend on making ads. */
export const setAdvanced = action({ name: "campaign.advanced_set", input: z.object({ campaignId, settings: AdvancedInput.default({}), generationCapUsd: z.number().positive("Set a limit above zero.").max(1000, "1,000 dollars is the most one campaign can spend on making ads.").nullish() }) },
  (i, ctx) => changeAdvanced({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }, i.settings, i.generationCapUsd));

/** The "Make my ads" button. */
export const approvePlan = action({ name: "campaign.plan_approved", limit: perDay, input: z.object({ campaignId }) }, (i, ctx) => approve({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }));

/** Without `keep` everything is taken over. Dropping audiences, platforms or budget plans the same request again. */
export const duplicateCampaign = action({
  name: "campaign.duplicated", limit: perDay,
  input: z.object({ campaignId, name: name.optional(), keep: z.object({ audiences: z.boolean(), platforms: z.boolean(), budget: z.boolean(), advanced: z.boolean() }).partial().optional() }),
}, (i, ctx) => duplicate({ workspaceId: ctx.workspace.id, fromId: i.campaignId, name: i.name, keep: i.keep, createdBy: ctx.user.id }));
export const saveAsTemplate = action({ name: "campaign.saved_as_template", limit: perDay, input: z.object({ campaignId, name: name.optional() }) }, (i, ctx) => saveTemplate({ workspaceId: ctx.workspace.id, fromId: i.campaignId, name: i.name, createdBy: ctx.user.id }));
export const createFromTemplate = action({ name: "campaign.created_from_template", limit: perDay, input: z.object({ templateId: z.uuid(), name: name.optional() }) }, (i, ctx) => fromTemplate({ workspaceId: ctx.workspace.id, templateId: i.templateId, name: i.name, createdBy: ctx.user.id }));

/** Deletes a campaign or template that never ran, and archives one that did. */
export const removeCampaign = action({ name: "campaign.removed", input: z.object({ campaignId }) }, (i, ctx) => removeOrArchive({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }));
export const restoreCampaign = action({ name: "campaign.restored", input: z.object({ campaignId }) }, (i, ctx) => unarchive({ workspaceId: ctx.workspace.id, campaignId: i.campaignId }));
