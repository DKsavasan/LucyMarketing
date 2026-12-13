"use server";
import { cookies } from "next/headers";
import { z } from "zod";
import { AutopilotSettings } from "@marketone/core";
import { serverEnv } from "@/env.ts";
import { WORKSPACE_COOKIE } from "@/server/access.ts";
import { action, UserError } from "@/server/action.ts";
import { audit } from "@/server/audit.ts";
import { must, ok } from "@/server/db.ts";
import { revokeInvite } from "@/server/invites.ts";
import { asJson } from "@/server/results/util.ts";
import { money, siteSpending } from "@/server/spending.ts";
import { broxSheet, importBrox } from "./brox-import.ts";
import { changeMember, inviteMember } from "./members.ts";
import { Preferences, preferencesOf } from "./preferences.ts";
import { deleteWorkspace as removeEverything } from "./remove.ts";
import { currencyChoices, hasResults, isTimeZone, patchSettings } from "./store.ts";

const line = (max: number, message: string) => z.string().trim().min(1, { error: message }).max(max, { error: `Keep it under ${max} characters.` });
const usd = z.number({ error: "Enter an amount." }).min(0, { error: "Enter an amount of 0 or more." }).max(100_000, { error: "That is more than we can allow here." });

/* ---------- The workspace ---------- */

export const saveWorkspace = action({ name: "workspace.saved", minRole: "admin", input: z.object({ name: line(120, "Give the workspace a name."), currency: z.string().trim().toUpperCase().length(3, { error: "Choose a currency." }), timezone: z.string().trim().max(80) }) }, async (i, { workspace, db }) => {
  if (!isTimeZone(i.timezone)) throw new UserError("Choose a time zone from the list.", "timezone");
  if (i.currency !== workspace.currency) {
    if (!(await currencyChoices()).some((c) => c.code === i.currency)) throw new UserError("We cannot convert that currency yet. Choose one from the list.", "currency");
    if (await hasResults(workspace.id)) throw new UserError(`Your results are already counted in ${workspace.currency}, so the currency cannot change any more.`, "currency");
  }
  ok(await db.from("workspaces").update({ name: i.name, currency: i.currency, timezone: i.timezone }).eq("id", workspace.id));
  return { name: i.name, currency: i.currency, timezone: i.timezone };
});

/** Opens another workspace this person belongs to. */
export const switchWorkspace = action({ name: "workspace.opened", minRole: "viewer", audit: false, input: z.object({ workspaceId: z.uuid() }) }, async ({ workspaceId }, { user, db }) => {
  if (!ok(await db.from("workspace_members").select("role").eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle())) throw new UserError("You are not in that workspace any more.");
  (await cookies()).set(WORKSPACE_COOKIE, workspaceId, { httpOnly: true, sameSite: "lax", secure: serverEnv().NEXT_PUBLIC_APP_URL.startsWith("https:"), path: "/", maxAge: 365 * 86_400 });
  return {};
});

export const deleteWorkspace = action({ name: "workspace.deleted", minRole: "owner", audit: false, input: z.object({ confirm: z.string().trim().max(200) }) }, async ({ confirm }, { workspace }) => {
  if (confirm !== workspace.name.trim()) throw new UserError(`Type ${workspace.name} to confirm.`, "confirm");
  await removeEverything(workspace.id);
  (await cookies()).delete(WORKSPACE_COOKIE);
  return {};
});

/* ---------- People ---------- */

/** `link` is shown once. It works for that address only, so it is safe to pass on by hand when no email went out. */
export const invitePerson = action({ name: "member.invited", minRole: "admin", limit: { max: 20, seconds: 3600 }, input: z.object({ email: z.email({ error: "Enter an email address." }).max(254), role: z.enum(["admin", "editor", "viewer"]) }) },
  (i, { workspace, user, role }) => inviteMember({ workspaceId: workspace.id, actorId: user.id, actorRole: role, actorEmail: user.email, workspaceName: workspace.name, ...i }));

export const withdrawInvite = action({ name: "member.invite_withdrawn", minRole: "admin", input: z.object({ id: z.uuid() }) }, async ({ id }, { workspace }) => {
  if (!(await revokeInvite(workspace.id, id))) throw new UserError("That invite was already used or withdrawn.");
  return {};
});

export const changeMemberRole = action({ name: "member.role_changed", minRole: "admin", input: z.object({ userId: z.uuid(), role: z.enum(["owner", "admin", "editor", "viewer"]) }) }, async (i, { workspace, user, role }) => {
  await changeMember({ workspaceId: workspace.id, actorId: user.id, actorRole: role, userId: i.userId, role: i.role });
  return {};
});

/** Also how someone leaves: with their own id. */
export const removeMember = action({ name: "member.removed", minRole: "viewer", input: z.object({ userId: z.uuid() }) }, async ({ userId }, { workspace, user, role }) => {
  await changeMember({ workspaceId: workspace.id, actorId: user.id, actorRole: role, userId, role: null });
  if (userId === user.id) (await cookies()).delete(WORKSPACE_COOKIE);
  return { left: userId === user.id };
});

/* ---------- Limits ---------- */

const Autopilot = z.object({ enabled: z.boolean(), maxDailyMovePerPlatform: z.number({ error: "Enter an amount." }).positive({ error: "Enter an amount above 0." }).max(1_000_000), canPauseAds: z.boolean(), canMoveBudget: z.boolean() });
/** `maxDailyMovePerPlatform` is in the workspace currency. */
export const saveAutopilot = action({ name: "autopilot.saved", minRole: "admin", input: Autopilot }, async (i, { workspace, db }) => {
  const saved = AutopilotSettings.parse(i);
  if (saved.enabled && !saved.canPauseAds && !saved.canMoveBudget) throw new UserError("Autopilot needs at least one thing it may do. Allow pausing ads or moving budget.");
  ok(await db.from("workspaces").update({ autopilot: asJson(saved) }).eq("id", workspace.id));
  return { autopilot: saved };
});

/** What making ads may cost, in US dollars. A campaign's own limit, set in its plan, still wins over `campaignUsd`. */
export const saveCaps = action({ name: "caps.saved", minRole: "admin", input: z.object({ monthlyUsd: usd, campaignUsd: usd.positive({ error: "Enter an amount above 0, or leave it empty." }).nullable() }) }, async (i, { workspace, db }) => {
  const { maxWorkspaceMonth } = await siteSpending();
  if (i.monthlyUsd > maxWorkspaceMonth) throw new UserError(`The most a workspace can spend here is ${money(maxWorkspaceMonth)} a month.`, "monthlyUsd");
  if (i.campaignUsd !== null && i.campaignUsd > i.monthlyUsd) throw new UserError("The limit for one campaign cannot be higher than the limit for the month.", "campaignUsd");
  ok(await db.from("workspaces").update({ monthly_generation_cap_usd: i.monthlyUsd }).eq("id", workspace.id));
  await patchSettings(workspace.id, { campaignGenerationCapUsd: i.campaignUsd });
  return i;
});

/* ---------- Words ---------- */

export const addBannedPhrase = action({ name: "banned_phrase.added", input: z.object({ phrase: line(120, "Type a word or phrase."), reason: z.string().trim().max(300).nullish() }) }, async (i, { workspace, db }) => {
  const phrase = i.phrase.toLowerCase(), count = must(await db.from("banned_phrases").select("id, phrase").eq("workspace_id", workspace.id).limit(500));
  if (count.some((c) => c.phrase.toLowerCase() === phrase)) throw new UserError("That one is already on the list.", "phrase");
  if (count.length >= 300) throw new UserError("The list is full. Remove a few you no longer need.");
  const row = must(await db.from("banned_phrases").insert({ workspace_id: workspace.id, phrase, kind: "phrase", scope: "generic", reason: i.reason || null }).select("id, phrase, scope, reason, learned_from").single());
  return { id: row.id, phrase: row.phrase, scope: row.scope, reason: row.reason, learnedFrom: row.learned_from };
});

export const removeBannedPhrase = action({ name: "banned_phrase.removed", input: z.object({ id: z.uuid() }) }, async ({ id }, { workspace, db }) => {
  if (must(await db.from("banned_phrases").delete().eq("id", id).eq("workspace_id", workspace.id).select("id")).length === 0) throw new UserError("That one is already gone.");
  return {};
});

/* ---------- Audience test ---------- */

export const setJudgeSource = action({ name: "judge.source_set", minRole: "admin", input: z.object({ source: z.enum(["simulated", "brox_demo_import", "brox_live"]) }) }, async ({ source }, { workspace, db }) => {
  if (source === "brox_live" && !serverEnv().BROX_MCP_TOKEN) throw new UserError("Brox is not connected to this app yet. Upload a results file instead.", "source");
  ok(await db.from("workspaces").update({ judge_adapter: source }).eq("id", workspace.id));
  return { source };
});

/** `text` is the content of the uploaded file. Read it in the browser; nothing but the scores and the anonymous answers is kept. */
export const importBroxResults = action({ name: "judge.results_imported", audit: false, limit: { max: 20, seconds: 3600 }, input: z.object({ campaignId: z.uuid({ error: "Choose a campaign." }), text: z.string().min(1, { error: "That file is empty." }).max(1_500_000, { error: "That file is too large. Export the summary instead of every answer." }) }) }, async (i, { workspace, user, db }) => {
  if (!ok(await db.from("campaigns").select("id").eq("id", i.campaignId).eq("workspace_id", workspace.id).maybeSingle())) throw new UserError("That campaign could not be found.", "campaignId");
  const done = await importBrox({ workspaceId: workspace.id, campaignId: i.campaignId, text: i.text });
  await audit({ workspaceId: workspace.id, actorId: user.id, action: "judge.results_imported", targetType: "campaign", targetId: i.campaignId, detail: { matched: done.matched, unmatched: done.unmatched.length } });
  return done;
});

/** A CSV of a campaign's finished ads, with the ids a results file has to use. */
export const downloadBroxSheet = action({ name: "judge.sheet_downloaded", audit: false, input: z.object({ campaignId: z.uuid() }) }, async ({ campaignId }, { workspace, db }) => {
  const campaign = ok(await db.from("campaigns").select("name").eq("id", campaignId).eq("workspace_id", workspace.id).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found.", "campaignId");
  return { name: `${campaign.name.replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "campaign"}-for-brox.csv`, csv: await broxSheet({ workspaceId: workspace.id, campaignId }) };
});

/* ---------- Messages ---------- */

export const savePreferences = action({ name: "preferences.saved", minRole: "admin", input: z.object({ weeklyDigest: z.boolean(), digestEmail: z.boolean(), alertEmail: z.boolean() }).partial() }, async (i, { workspace }) => {
  const next = Preferences.parse({ ...preferencesOf(workspace), ...i });
  await patchSettings(workspace.id, { notifications: next });
  return { preferences: next };
});
