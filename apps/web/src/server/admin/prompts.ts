import "server-only";
import { audit } from "@/server/audit.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { learningRpc } from "@/server/learning/tables.ts";
import { reference } from "@/server/reference.ts";
import type { Editor } from "./edit.ts";

export interface PromptSummary { key: string; task: string; activeVersion: number | null; versions: number; updatedAt: string; notes: string | null }
export interface PromptVersion { version: number; system: string; template: string; active: boolean; notes: string | null; createdAt: string; placeholders: string[] }

/** The same form the app looks for when it fills a prompt in. */
export const placeholdersOf = (...parts: string[]): string[] => [...new Set(parts.flatMap((p) => [...p.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]!)))].sort();

export async function promptList(): Promise<PromptSummary[]> {
  const rows = must(await serviceDb().from("prompt_templates").select("key, version, task, active, notes, created_at").order("key").order("version", { ascending: false }).limit(1000));
  return [...new Set(rows.map((r) => r.key))].map((key) => { const own = rows.filter((r) => r.key === key), active = own.find((r) => r.active); return { key, task: own[0]!.task, activeVersion: active?.version ?? null, versions: own.length, updatedAt: own[0]!.created_at, notes: active?.notes ?? null }; });
}

export async function promptVersions(key: string): Promise<PromptVersion[]> {
  const rows = must(await serviceDb().from("prompt_templates").select("*").eq("key", key).order("version", { ascending: false }).limit(200));
  return rows.map((r) => ({ version: r.version, system: r.system, template: r.template, active: r.active, notes: r.notes, createdAt: r.created_at, placeholders: placeholdersOf(r.system, r.template) }));
}

/** The code fills in a fixed set of values. A prompt that asks for another one, or leaves one out, would stop every campaign. */
function checkPlaceholders(now: PromptVersion, next: string[]): void {
  const missing = now.placeholders.filter((p) => !next.includes(p)), extra = next.filter((p) => !now.placeholders.includes(p)), list = (p: string[]) => p.map((x) => `{{${x}}}`).join(", ");
  if (missing.length) throw new UserError(`Put back ${list(missing)}. The app always fills ${missing.length === 1 ? "it" : "them"} in.`, "template");
  if (extra.length) throw new UserError(`The app has nothing to fill in for ${list(extra)}.`, "template");
}

export async function savePrompt(i: { key: string; system: string; template: string; notes: string | null; activate: boolean }, by: Editor): Promise<{ version: number; active: boolean }> {
  const versions = await promptVersions(i.key), now = versions.find((v) => v.active) ?? versions[0];
  if (!now) throw new UserError("That prompt could not be found. Reload the page.");
  checkPlaceholders(now, placeholdersOf(i.system, i.template));
  if (now.system === i.system && now.template === i.template) throw new UserError("Nothing changed, so there is no new version to save.");
  const saved = await learningRpc(serviceDb(), "save_prompt_version", { p_key: i.key, p_system: i.system, p_template: i.template, p_notes: i.notes, p_activate: i.activate });
  await audit({ workspaceId: by.workspaceId, actorId: by.userId, action: "admin.prompt_saved", targetType: "prompt", targetId: i.key, detail: { version: saved.version, active: i.activate, notes: i.notes } });
  reference.clear();
  return { version: saved.version, active: saved.active };
}

/** Switches to any version, newer or older. Going back is the same as going forward. */
export async function activatePrompt(i: { key: string; version: number }, by: Editor): Promise<void> {
  const versions = await promptVersions(i.key), next = versions.find((v) => v.version === i.version), now = versions.find((v) => v.active);
  if (!next) throw new UserError("That version could not be found. Reload the page.");
  if (now) checkPlaceholders(now, next.placeholders);
  if (!(await learningRpc(serviceDb(), "activate_prompt_version", { p_key: i.key, p_version: i.version }))) throw new UserError("That version could not be found. Reload the page.");
  await audit({ workspaceId: by.workspaceId, actorId: by.userId, action: "admin.prompt_activated", targetType: "prompt", targetId: i.key, detail: { version: i.version, before: now?.version ?? null } });
  reference.clear();
}

/** How each framework and version of a prompt is used is on the usage page; this only says which task runs it. */
export async function promptTasks(): Promise<string[]> { return (ok(await serviceDb().from("model_registry").select("task").order("task")) ?? []).map((r) => r.task); }
