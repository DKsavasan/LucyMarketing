"use server";

import { AutopilotSettings } from "@marketone/core";
import { z } from "zod";
import { send } from "@/inngest/client.ts";
import { parseResults } from "@/lib/results-params.ts";
import { action, UserError } from "@/server/action.ts";
import { workspaceNow } from "@/server/clock.ts";
import { must, ok, userDb } from "@/server/db.ts";
import { askAboutResults } from "./chat.ts";
import { opensPage } from "./links.ts";
import { readPayload } from "./store.ts";
import { readUndo } from "./undo.ts";

const actionId = z.uuid();

/** The button on an action card. The change runs in the background; the card shows "applying" until it is done. */
export const applySuggestion = action({ name: "results.suggestion_applied", input: z.object({ actionId }), limit: { max: 60, seconds: 3600 } }, async (i, ctx) => {
  const row = ok(await ctx.db.from("suggested_actions").select("id, payload, status").eq("workspace_id", ctx.workspace.id).eq("id", i.actionId).maybeSingle());
  const payload = row ? readPayload(row.payload) : null;
  if (!row || !payload) throw new UserError("That suggestion is no longer there. The numbers have moved on.");
  if (opensPage(payload)) throw new UserError("Open the page to finish this one.");
  const claimed = must(await ctx.db.from("suggested_actions").update({ status: "applying", applied_by: "user", applied_user: ctx.user.id, error: null }).eq("id", row.id).in("status", ["proposed", "failed"]).select("id"));
  if (claimed.length === 0) throw new UserError(row.status === "applying" ? "This is already being done." : "This has already been dealt with.");
  await send("action/apply.requested", { workspaceId: ctx.workspace.id, actionId: row.id, by: "user" });
  return { status: "applying" as const };
});

/** Not now: the card goes away and only comes back if much more money is at stake. */
export const dismissSuggestion = action({ name: "results.suggestion_dismissed", input: z.object({ insightId: z.uuid() }) }, async (i, ctx) => {
  const gone = must(await ctx.db.from("insights").update({ status: "dismissed" }).eq("workspace_id", ctx.workspace.id).eq("id", i.insightId).eq("status", "open").select("id"));
  if (gone.length) ok(await ctx.db.from("suggested_actions").update({ status: "dismissed" }).eq("workspace_id", ctx.workspace.id).eq("insight_id", i.insightId).in("status", ["proposed", "failed"]));
  return { dismissed: gone.length > 0 };
});

export const undoChange = action({ name: "results.undo_requested", input: z.object({ actionId }) }, async (i, ctx) => {
  const row = ok(await ctx.db.from("suggested_actions").select("id, status, undo").eq("workspace_id", ctx.workspace.id).eq("id", i.actionId).maybeSingle());
  if (!row) throw new UserError("That change could not be found.");
  if (row.status === "undone") throw new UserError("This has already been undone.");
  if (row.status !== "applied" || !readUndo(row.undo)) throw new UserError("There is nothing to undo here.");
  await send("action/undo.requested", { workspaceId: ctx.workspace.id, actionId: row.id });
  return { status: "undoing" as const };
});

/** Asks every platform for yesterday and today again, without waiting for the next hour. */
export const refreshNumbers = action({ name: "results.refreshed", input: z.object({ campaignId: z.uuid().nullish() }), minRole: "viewer", limit: { max: 6, seconds: 600 }, audit: false }, async (i, ctx) => {
  if (i.campaignId && !ok(await ctx.db.from("campaigns").select("id").eq("workspace_id", ctx.workspace.id).eq("id", i.campaignId).maybeSingle())) throw new UserError("That campaign could not be found.");
  const now = (await workspaceNow(ctx.workspace.id)).getTime(), day = (back: number) => new Date(now - back * 86_400_000).toISOString().slice(0, 10);
  const base = { workspaceId: ctx.workspace.id, campaignId: i.campaignId ?? null, since: day(2), until: day(-1) };
  for (const kind of ["status", "daily", "hourly"] as const) await send("metrics/pull.requested", { ...base, kind });
  return { started: true };
});

/** Autopilot never goes past these. The daily limit is in the workspace currency, per platform. */
export const saveAutopilot = action({
  name: "results.autopilot_saved", minRole: "admin",
  input: z.object({ enabled: z.boolean(), maxDailyMovePerPlatform: z.number("Enter the limit as a number.").positive("Set a limit above zero.").max(1_000_000), canPauseAds: z.boolean(), canMoveBudget: z.boolean() }),
}, async (i, ctx) => {
  const autopilot = AutopilotSettings.parse(i);
  ok(await ctx.db.from("workspaces").update({ autopilot }).eq("id", ctx.workspace.id));
  return autopilot;
});

const Turn = z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(4000) });
/**
 * A question about the numbers on screen, answered as a stream of text. `search` is the query string of the results address.
 * Read `data` with a reader, or `for await (const part of data)`.
 */
export const dashboardChat = action({
  name: "results.question_asked", minRole: "viewer", limit: { max: 30, seconds: 3600 }, audit: false,
  input: z.object({ search: z.string().max(2000), question: z.string().trim().min(2, "Type a question first.").max(500, "Keep the question under 500 letters."), history: z.array(Turn).max(20).default([]) }),
}, async (i, ctx) => askAboutResults({ access: ctx, db: await userDb(), state: parseResults(new URLSearchParams(i.search)), question: i.question, history: i.history.slice(-8) }));
