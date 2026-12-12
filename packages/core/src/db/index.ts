import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types.ts";

export type { Database, Json } from "./database.types.ts";
export type Db = SupabaseClient<Database>;
export type Row<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
export type Insert<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Insert"];
export type Update<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Update"];

/** While Next.js renders a page it answers a repeated read from memory, so a read after a write would return the old rows. A request with a signal is always sent. */
const alwaysAsk: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? new AbortController().signal });

/** Server only. Bypasses row-level security, so callers must check workspace access first. */
export function createServiceDb(url: string, serviceRoleKey: string): Db {
  return createClient<Database>(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: alwaysAsk } });
}

/** Unwrap a Supabase result or throw a useful error. */
export function must<T>(res: { data: T; error: { message: string; code?: string; details?: string | null } | null }): NonNullable<T> {
  if (res.error) throw new Error(`Database: ${res.error.message}${res.error.details ? ` (${res.error.details})` : ""}`);
  if (res.data === null || res.data === undefined) throw new Error("Database: not found");
  return res.data as NonNullable<T>;
}
/** Like must, for writes and lists where null is fine. */
export function ok<T>(res: { data: T; error: { message: string; details?: string | null } | null }): T {
  if (res.error) throw new Error(`Database: ${res.error.message}${res.error.details ? ` (${res.error.details})` : ""}`);
  return res.data;
}
