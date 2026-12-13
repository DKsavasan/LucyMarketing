import "server-only";
import { ok, type Json } from "@marketone/core/db";
import { serviceDb } from "./db.ts";

/** Database functions from the app_helpers migration, with their types written here until the generated types include them. */
interface Functions {
  create_first_workspace: { args: { p_user: string; p_name: string; p_currency: string; p_timezone: string; p_settings: Json }; returns: string };
  generation_spend: { args: { p_workspace: string; p_campaign: string | null }; returns: { workspace_month: number; campaign_total: number }[] };
  site_spending: { args: Record<string, never>; returns: { daily_cap: number; spent_today: number; new_workspace_month: number; max_workspace_month: number }[] };
  write_with_outbox: { args: { p_writes: Json; p_outbox: Json }; returns: Json[][] };
  claim_memory_outbox: { args: { p_limit: number; p_lease_seconds: number; p_workspace: string | null }; returns: OutboxRow[] };
  take_rate_limit: { args: { p_key: string; p_limit: number; p_window_seconds: number }; returns: { allowed: boolean; remaining: number; resets_at: string }[] };
}
export interface OutboxRow { id: string; seq: number; workspace_id: string; kind: string; payload: Json; source: "real" | "simulated"; idempotency_key: string; status: string; attempts: number; next_attempt_at: string; created_at: string }

type Rpc = <N extends keyof Functions>(name: N, args: Functions[N]["args"]) => PromiseLike<{ data: Functions[N]["returns"]; error: { message: string; details?: string | null } | null }>;

export async function rpc<N extends keyof Functions>(name: N, args: Functions[N]["args"]): Promise<Functions[N]["returns"]> {
  const db = serviceDb();
  return ok(await (db.rpc.bind(db) as unknown as Rpc)(name, args));
}
