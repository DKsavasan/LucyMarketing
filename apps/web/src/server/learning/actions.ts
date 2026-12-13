"use server";
import { z } from "zod";
import { action, UserError } from "@/server/action.ts";
import { send } from "@/inngest/client.ts";
import { must, ok } from "@/server/db.ts";
import { workspaceNow } from "@/server/clock.ts";
import { writeWithMemory, type RowWrite } from "@/server/outbox.ts";
import { hasNews, weekOf } from "./digest.ts";
import { insightRow } from "./lessons.ts";
import { learningDb } from "./tables.ts";

/** Switches a lesson on or off. Off means the planner, the writer and the memory graph all stop using it. */
export const toggleLesson = action({ name: "lesson.toggled", input: z.object({ lessonId: z.uuid(), enabled: z.boolean() }) }, async (i, { workspace, db }) => {
  const lesson = ok(await learningDb(db).from("lessons").select("*").eq("id", i.lessonId).eq("workspace_id", workspace.id).maybeSingle());
  if (!lesson) throw new UserError("That lesson is gone. Reload the page to see the current list.");
  if (lesson.enabled === i.enabled) return { enabled: lesson.enabled };
  // Someone who switches a stopped lesson back on knows better than the numbers did
  const next = { ...lesson, enabled: i.enabled, updated_at: new Date().toISOString(), ...(i.enabled ? { retired_at: null, retired_reason: null } : {}) };
  await writeWithMemory([{ table: "lessons", op: "update", match: { id: lesson.id, workspace_id: workspace.id }, values: { enabled: next.enabled, updated_at: next.updated_at, retired_at: next.retired_at, retired_reason: next.retired_reason } } as unknown as RowWrite<"lessons">], [insightRow(next)]);
  return { enabled: i.enabled };
});

/** Writes this week's summary now instead of waiting for the day it normally comes. */
export const requestDigest = action({ name: "digest.requested", input: z.object({}), limit: { max: 4, seconds: 3600 } }, async (_, { workspace, brand, db }) => {
  if (!brand) throw new UserError("Set up your brand first.");
  if (!(await hasNews({ workspaceId: workspace.id, brandId: brand.id }))) throw new UserError("No ads ran in the last seven days, so there is nothing to sum up yet.");
  const { weekStart } = weekOf(await workspaceNow(workspace.id), workspace.timezone), before = must(await db.from("digests").select("id").eq("brand_id", brand.id).eq("week_start", weekStart));
  await send("digest/requested", { workspaceId: workspace.id, brandId: brand.id });
  return { weekStart, replaces: before.length > 0 };
});
