import "server-only";
import { z } from "zod";
import type { Json } from "@marketone/core/db";
import { audit } from "@/server/audit.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { reference } from "@/server/reference.ts";
import { pages } from "@/server/results/rpc.ts";
import { asJson, asObject } from "@/server/results/util.ts";
import { ADMIN_TABLES, checkRow, type AdminTable, type AdminTableName } from "./tables.ts";

export type AdminRow = Record<string, Json>;
/** Who is editing. The log of changes is kept with the workspace they have open. */
export interface Editor { userId: string; workspaceId: string }
export interface AdminTableView { name: AdminTableName; label: string; about: string; canAdd: boolean; canRemove: boolean; idColumns: string[]; /** JSON Schema of one row, for building the form. */ schema: Record<string, unknown>; rows: { id: Record<string, string>; values: AdminRow }[] }

/** The tables are named in code, never by the browser, so one loosely typed client serves all of them. */
type AnyTable = { select(c: string): Query; insert(v: unknown): Query; update(v: unknown): Query; delete(): Query };
interface Query extends PromiseLike<{ data: AdminRow[] | null; error: { message: string; code?: string } | null }> { eq(c: string, v: unknown): Query; is(c: string, v: null): Query; order(c: string): Query; range(a: number, b: number): Query; select(c: string): Query }
const from = (name: AdminTableName): AnyTable => (serviceDb() as unknown as { from(t: string): AnyTable }).from(name);
/** A banned phrase with a workspace belongs to that workspace and is edited in its settings. */
const shared = (name: AdminTableName, q: Query): Query => (name === "banned_phrases" ? q.is("workspace_id", null) : q);
const table = (name: AdminTableName): AdminTable => ADMIN_TABLES[name];

function idOf(name: AdminTableName, given: Record<string, unknown>): Record<string, string> {
  const id = Object.fromEntries(table(name).id.map((c) => [c, String(given[c] ?? "")]));
  if (Object.values(id).some((v) => !v) || (id.id !== undefined && !z.uuid().safeParse(id.id).success)) throw new UserError("That row could not be found. Reload the page.");
  return id;
}
const matching = (q: Query, id: Record<string, string>): Query => Object.entries(id).reduce((all, [c, v]) => all.eq(c, v), q);
const editable = (name: AdminTableName, row: AdminRow): AdminRow => Object.fromEntries(Object.keys(table(name).row.shape).map((c) => [c, row[c] ?? null]));
const read = async (name: AdminTableName, id: Record<string, string>): Promise<AdminRow | null> => (ok(await shared(name, matching(from(name).select("*"), id))) ?? [])[0] ?? null;

export async function adminRows(name: AdminTableName): Promise<AdminTableView> {
  const t = table(name), rows = await pages<AdminRow>((a, b) => [...t.order, ...t.id].reduce((q, c) => q.order(c), shared(name, from(name).select("*"))).range(a, b));
  return { name, label: t.label, about: t.about, canAdd: t.add, canRemove: t.remove, idColumns: t.id, schema: z.toJSONSchema(t.row, { io: "input", unrepresentable: "any" }) as Record<string, unknown>, rows: rows.map((r) => ({ id: idOf(name, r), values: editable(name, r) })) };
}

const told = (error: { message: string; code?: string } | null) => {
  if (!error) return;
  if (error.code === "23505") throw new UserError("There is already a row like this one. Change that one instead.");
  if (error.code === "23503") throw new UserError("This points at something that does not exist. Check the names you used.");
  throw new Error(`Database: ${error.message}`);
};

/** Saves one row after checking its shape. Every change is logged with the row as it was, so it can be put back. */
export async function saveRow(name: AdminTableName, given: Record<string, string> | null, values: unknown, by: Editor): Promise<{ id: Record<string, string>; values: AdminRow }> {
  const t = table(name), checked = checkRow(name, values);
  if (!checked.ok) throw new UserError(checked.issues[0]!.message, checked.issues[0]!.path || undefined);
  if (!given && !t.add) throw new UserError("Rows cannot be added here.");
  const id = given ? idOf(name, given) : null, before = id ? await read(name, id) : null;
  if (id && !before) throw new UserError("That row could not be found. Reload the page.");
  const row = { ...checked.row } as Record<string, unknown>;
  // A name that other rows point at stays as it is
  if (before) for (const c of t.id) if (c in row && row[c] !== before[c]) throw new UserError("The key of a row cannot change. Add a new one instead.", c);
  if (name === "frameworks" && before) row.version = Number(before.version ?? 1) + 1;
  const { data, error } = await (id ? shared(name, matching(from(name).update(row), id)).select("*") : from(name).insert(name === "banned_phrases" ? { ...row, workspace_id: null } : row).select("*"));
  told(error);
  const saved = must({ data: data?.[0] ?? null, error: null });
  await log(name, idOf(name, saved), before ? editable(name, before) : null, editable(name, saved), by);
  reference.clear();
  return { id: idOf(name, saved), values: editable(name, saved) };
}

export async function removeRow(name: AdminTableName, given: Record<string, string>, by: Editor): Promise<void> {
  if (!table(name).remove) throw new UserError("Switch this one off instead. Earlier ads still point at it.");
  const id = idOf(name, given), before = await read(name, id);
  if (!before) throw new UserError("That row is already gone.");
  told((await shared(name, matching(from(name).delete(), id)).select("*")).error);
  await log(name, id, editable(name, before), null, by);
  reference.clear();
}

const log = (name: AdminTableName, id: Record<string, string>, before: AdminRow | null, after: AdminRow | null, by: Editor) =>
  audit({ workspaceId: by.workspaceId, actorId: by.userId, action: "admin.row_saved", targetType: name, targetId: Object.values(id).join(":"), detail: asJson({ id, before, after }) });

export interface RowChange { id: number; table: AdminTableName; row: string; at: string; by: string; kind: "added" | "changed" | "removed"; fields: string[]; canRestore: boolean }
/** Earlier versions of admin rows, newest first. */
export async function rowHistory(o: { table?: AdminTableName; row?: Record<string, string>; limit?: number } = {}): Promise<RowChange[]> {
  let q = serviceDb().from("audit_log").select("id, actor_id, target_type, target_id, detail, created_at").eq("action", "admin.row_saved").order("id", { ascending: false }).limit(Math.min(o.limit ?? 50, 200));
  if (o.table) q = q.eq("target_type", o.table);
  if (o.table && o.row) q = q.eq("target_id", Object.values(idOf(o.table, o.row)).join(":"));
  const rows = must(await q), ids = [...new Set(rows.flatMap((r) => r.actor_id ?? []))], people = ids.length ? must(await serviceDb().from("profiles").select("id, email").in("id", ids)) : [];
  return rows.filter((r) => r.target_type && r.target_type in ADMIN_TABLES).map((r) => {
    const d = asObject(r.detail), before = d.before ? asObject(d.before) : null, after = d.after ? asObject(d.after) : null;
    return {
      id: r.id, table: r.target_type as AdminTableName, row: r.target_id ?? "", at: r.created_at, by: people.find((p) => p.id === r.actor_id)?.email ?? "someone who has left", kind: !before ? "added" : !after ? "removed" : "changed",
      fields: before && after ? Object.keys(after).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) : [], canRestore: before !== null,
    };
  });
}

/** Puts a row back the way it was before one logged change, including one that was removed. */
export async function restoreRow(changeId: number, by: Editor): Promise<{ table: AdminTableName }> {
  const change = ok(await serviceDb().from("audit_log").select("target_type, detail").eq("id", changeId).eq("action", "admin.row_saved").maybeSingle()), name = change?.target_type as AdminTableName | undefined;
  const d = asObject(change?.detail), before = d.before ? asObject(d.before) : null;
  if (!name || !(name in ADMIN_TABLES) || !before) throw new UserError("There is no earlier version to go back to.");
  const id = asObject(d.id) as Record<string, string>;
  await saveRow(name, (await read(name, idOf(name, id))) ? id : null, before, by);
  return { table: name };
}
