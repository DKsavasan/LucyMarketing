import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/server/access.ts";
import { serviceDb } from "@/server/db.ts";
import { allFrameworkRates, type WinRate } from "@/server/learning/win-rates.ts";
import { adminRows, rowHistory, type AdminTableView, type RowChange } from "./edit.ts";
import { outboxHealth, pipelineRun, pipelineRuns, usageCosts, type OutboxView, type PipelineRun, type RunTimeline, type UsageView } from "./monitor.ts";
import { promptList, promptVersions, type PromptSummary, type PromptVersion } from "./prompts.ts";
import { ADMIN_TABLES, AdminTableName } from "./tables.ts";

/** Every loader here answers "page not found" to anyone who is not listed in ADMIN_EMAILS. */
export interface AdminHome { tables: { name: AdminTableName; label: string; about: string; rows: number }[]; prompts: number; usage: UsageView; outbox: OutboxView; runs: PipelineRun[]; changes: RowChange[] }
export async function adminHome(): Promise<AdminHome> {
  await requireAdmin();
  const db = serviceDb(), count = async (name: AdminTableName) => { const { count: n, error } = await (db.from(name as "frameworks").select("*", { count: "exact", head: true })); if (error) throw new Error(error.message); return n ?? 0; };
  const names = AdminTableName.options, [rows, prompts, usage, outbox, runs, changes] = await Promise.all([Promise.all(names.map(count)), promptList(), usageCosts(30), outboxHealth(), pipelineRuns({ days: 7 }), rowHistory({ limit: 10 })]);
  return { tables: names.map((name, n) => ({ name, label: ADMIN_TABLES[name].label, about: ADMIN_TABLES[name].about, rows: rows[n]! })), prompts: prompts.length, usage, outbox, runs: runs.slice(0, 10), changes };
}

/** One table with its rows, the form's schema and the latest changes. Frameworks also carry how often they won. Null for an unknown name. */
export async function adminTable(name: string): Promise<(AdminTableView & { changes: RowChange[]; rates: { demo: WinRate[]; live: WinRate[] } | null }) | null> {
  await requireAdmin();
  const known = AdminTableName.safeParse(name);
  if (!known.success) return null;
  const [view, changes, rates] = await Promise.all([adminRows(known.data), rowHistory({ table: known.data, limit: 30 }), known.data === "frameworks" ? Promise.all([allFrameworkRates("demo"), allFrameworkRates("live")]).then(([demo, live]) => ({ demo, live })) : null]);
  return { ...view, changes, rates };
}

export async function adminPrompts(): Promise<PromptSummary[]> { await requireAdmin(); return promptList(); }
export async function adminPrompt(key: string): Promise<PromptVersion[] | null> { await requireAdmin(); const versions = await promptVersions(key.slice(0, 80)); return versions.length ? versions : null; }
export async function adminUsage(days = 30): Promise<UsageView> { await requireAdmin(); return usageCosts(Math.min(365, Math.max(1, Math.round(days) || 30))); }
export async function adminOutbox(): Promise<OutboxView> { await requireAdmin(); return outboxHealth(); }
export async function adminRuns(o: { days?: number; workspaceId?: string | null } = {}): Promise<PipelineRun[]> { await requireAdmin(); return pipelineRuns({ days: Math.min(90, Math.max(1, o.days ?? 7)), workspaceId: z.uuid().safeParse(o.workspaceId).data ?? null }); }
export async function adminRun(type: string, id: string): Promise<RunTimeline | null> {
  await requireAdmin();
  const t = z.enum(["brand", "campaign", "ad", "demo"]).safeParse(type), u = z.uuid().safeParse(id);
  return t.success && u.success ? pipelineRun(t.data, u.data) : null;
}
