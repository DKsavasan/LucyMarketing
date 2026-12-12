"use server";
import { z } from "zod";
import { requireAdmin } from "@/server/access.ts";
import { action } from "@/server/action.ts";
import { audit } from "@/server/audit.ts";
import type { WorkspaceAccess } from "@/server/contract.ts";
import { rebuildMemory } from "@/server/learning/rebuild.ts";
import { removeRow, restoreRow, saveRow, type Editor } from "./edit.ts";
import { retryOutbox } from "./monitor.ts";
import { activatePrompt as activate, savePrompt as saveVersion } from "./prompts.ts";
import { AdminTableName } from "./tables.ts";

/** Being an admin of the app has nothing to do with a role in a workspace, so it is checked on its own, first, every time. */
const editor = async ({ workspace }: Pick<WorkspaceAccess, "workspace">): Promise<Editor> => ({ userId: (await requireAdmin()).id, workspaceId: workspace.id });
const id = z.record(z.string().max(40), z.string().max(200));

/** `id` null adds a row. The log keeps the row as it was. */
export const saveAdminRow = action({ name: "admin.save", minRole: "viewer", audit: false, input: z.object({ table: AdminTableName, id: id.nullable(), values: z.record(z.string(), z.unknown()) }) }, async (i, ctx) => { const by = await editor(ctx); return saveRow(i.table, i.id, i.values, by); });
export const removeAdminRow = action({ name: "admin.remove", minRole: "viewer", audit: false, input: z.object({ table: AdminTableName, id }) }, async (i, ctx) => { const by = await editor(ctx); await removeRow(i.table, i.id, by); return {}; });
export const restoreAdminRow = action({ name: "admin.restore", minRole: "viewer", audit: false, input: z.object({ changeId: z.number().int().positive() }) }, async (i, ctx) => { const by = await editor(ctx); return restoreRow(i.changeId, by); });

/** Always saves a new version. Earlier ones stay as they were. */
export const savePrompt = action({ name: "admin.prompt_save", minRole: "viewer", audit: false, input: z.object({ key: z.string().max(80), system: z.string().min(20, { error: "Write what the model should know and do." }).max(40_000), template: z.string().min(5, { error: "Write the task." }).max(40_000), notes: z.string().trim().max(500).nullish(), activate: z.boolean() }) }, async (i, ctx) => {
  const by = await editor(ctx);
  return saveVersion({ ...i, notes: i.notes || null }, by);
});
export const activatePrompt = action({ name: "admin.prompt_activate", minRole: "viewer", audit: false, input: z.object({ key: z.string().max(80), version: z.number().int().positive() }) }, async (i, ctx) => { const by = await editor(ctx); await activate(i, by); return {}; });

export const retryMemory = action({ name: "admin.memory_retry", minRole: "viewer", audit: false, input: z.object({ workspaceId: z.uuid() }) }, async ({ workspaceId }, ctx) => {
  const by = await editor(ctx), done = await retryOutbox(workspaceId);
  await audit({ workspaceId: by.workspaceId, actorId: by.userId, action: "admin.memory_retry", targetType: "workspace", targetId: workspaceId, detail: done });
  return done;
});
/** Empties a workspace's sample memory and sends every saved fact again. On real results nothing is emptied and only missing facts are added. */
export const rebuildWorkspaceMemory = action({ name: "admin.memory_rebuild", minRole: "viewer", audit: false, limit: { max: 10, seconds: 3600 }, input: z.object({ workspaceId: z.uuid() }) }, async ({ workspaceId }, ctx) => {
  const by = await editor(ctx), done = await rebuildMemory(workspaceId);
  await audit({ workspaceId: by.workspaceId, actorId: by.userId, action: "admin.memory_rebuilt", targetType: "workspace", targetId: workspaceId, detail: done });
  return done;
});
