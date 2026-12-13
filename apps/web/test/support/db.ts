import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServiceDb, type Database, type Db } from "@marketone/core/db";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
/** These tests make and delete real rows, so they only ever run against the database on this machine. */
export const hasLocalDb = /^http:\/\/(127\.0\.0\.1|localhost):/.test(url) && Boolean(anon && process.env.SUPABASE_SERVICE_ROLE_KEY);
if (!hasLocalDb) console.warn("No local database in the environment. Run: bash -c 'source scripts/env.sh && cd apps/web && npx vitest run'");

export const admin: Db = hasLocalDb ? createServiceDb(url, process.env.SUPABASE_SERVICE_ROLE_KEY!) : (null as unknown as Db);
export const anonymous = (): Db => createClient<Database>(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

export interface Person { id: string; email: string; password: string; db: Db; workspaceId: string }
const made: string[] = [];

/** A throwaway user with a session and their own workspace. */
export async function makePerson(label: string): Promise<Person> {
  const email = `test-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const password = randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  made.push(data.user.id);
  const db = anonymous();
  const signedIn = await db.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  const ws = await (admin.rpc.bind(admin) as unknown as (n: string, a: object) => PromiseLike<{ data: string; error: { message: string } | null }>)("create_first_workspace", {
    p_user: data.user.id, p_name: `Test ${label}`, p_currency: "GBP", p_timezone: "Europe/London", p_settings: {},
  });
  if (ws.error) throw new Error(ws.error.message);
  return { id: data.user.id, email, password, db, workspaceId: ws.data };
}

/** For someone who signed up through the app itself, so they are cleaned up too. */
export const alsoRemove = (userId: string): void => { made.push(userId); };

export async function removePeople(): Promise<void> {
  if (made.length === 0) return;
  const { data } = await admin.from("workspaces").select("id").in("created_by", made);
  for (const w of data ?? []) {
    await admin.from("workspaces").delete().eq("id", w.id);
    // Spending is kept when a workspace goes, so it has to be taken away by hand
    await admin.from("spending_days" as "workspaces").delete().eq("workspace_id" as "id", w.id);
  }
  for (const id of made.splice(0)) await admin.auth.admin.deleteUser(id);
}
