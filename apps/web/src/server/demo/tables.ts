import type { SupabaseClient } from "@supabase/supabase-js";
import type { Platform } from "@marketone/core";
import { ok, type Db, type Json, type Row } from "@marketone/core/db";

/** Tables and functions from the demo migration, with their types written here until the generated types include them. */
type Table<R, Optional extends keyof R = never> = { Row: R; Insert: Omit<R, Optional> & Partial<Pick<R, Optional>>; Update: Partial<R>; Relationships: [] };

export type EventKind = "submitted" | "in_review" | "learning" | "live" | "rejected" | "paused" | "resumed" | "budget";
export type EntityEventRow = { id: number; workspace_id: string; entity_id: string; kind: string; at: string; reason: string | null; daily_budget: number | null; created_at: string };
export type SimGroupRow = { group_id: string; workspace_id: string; campaign_id: string; campaign_key: string; group_key: string; seed: number; profile: Json; targeting: Json; audience: Json; created_at: string };
/** Everything about the demo of one workspace. `history_plan` holds hidden values: never send this row to the browser. */
export type DemoSettingsRow = Row<"demo_settings"> & { clock_run: Json | null; history_plan: Json | null };

type DemoDatabase = {
  public: {
    Tables: {
      demo_entity_events: Table<EntityEventRow, "id" | "reason" | "daily_budget" | "created_at">; sim_groups: Table<SimGroupRow, "created_at">;
      demo_settings: Table<DemoSettingsRow, Exclude<keyof DemoSettingsRow, "workspace_id" | "seed">>;
    };
    Views: Record<never, never>; Functions: Record<never, never>; Enums: Record<never, never>; CompositeTypes: Record<never, never>;
  };
};
export const demoDb = (db: Db) => db as unknown as SupabaseClient<DemoDatabase>;

export interface ClockRun {
  id: string; status: "playing" | "paused" | "done" | "failed"; campaignId: string | null; days: number; realSeconds: number; ticks: number; tick: number;
  /** Demo time the run starts and ends at. */
  from: string; to: string; startedAt: string; beatAt: string;
}
interface Functions {
  demo_clock_start: { args: { p_workspace: string; p_run: string; p_days: number; p_seconds: number; p_ticks: number; p_campaign: string | null }; returns: ClockRun | null };
  demo_clock_tick: { args: { p_workspace: string; p_run: string; p_tick: number }; returns: (ClockRun & { now: string }) | null };
  demo_clock_stop: { args: { p_workspace: string; p_status: string; p_run: string | null }; returns: string };
  remove_examples: { args: { p_workspace: string }; returns: { campaigns: number; lessons: number } };
  demo_reset: { args: { p_workspace: string; p_keep_scan: boolean; p_keep_connections: boolean }; returns: { campaigns: number; lessons: number } };
}
type Rpc = <N extends keyof Functions>(name: N, args: Functions[N]["args"]) => PromiseLike<{ data: Functions[N]["returns"]; error: { message: string; details?: string | null } | null }>;
export const demoRpc = async <N extends keyof Functions>(db: Db, name: N, args: Functions[N]["args"]): Promise<Functions[N]["returns"]> => ok(await (db.rpc.bind(db) as unknown as Rpc)(name, args));

/** Pinned in sim_groups.profile. Money is in `currency`. */
export interface PinnedProfile { age: "new" | "established"; industry: string | null; country: string | null; aov: number | null; currency: string; startedAt: string | null; fx: Record<string, number> }
/** sim_ads.components. */
export interface PinnedAppeal { key: string; platforms: Partial<Record<Platform, { appeal: number; components: unknown }>> }
