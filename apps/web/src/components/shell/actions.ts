"use server";
import { z } from "zod";
import { action } from "@/server/action.ts";
import { ok } from "@/server/db.ts";

export const markNotificationsRead = action({ name: "notifications.read", input: z.object({ upTo: z.iso.datetime({ offset: true }) }), minRole: "viewer", audit: false }, async ({ upTo }, { db, workspace }) => {
  ok(await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("workspace_id", workspace.id).is("read_at", null).lte("created_at", upTo));
});
