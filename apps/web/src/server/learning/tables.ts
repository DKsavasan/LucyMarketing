import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ok, type Db, type Json, type Row } from "@marketone/core/db";

/** Tables and functions from the learning migration, with their types written here until the generated types include them. */
type Table<R, Optional extends keyof R = never> = { Row: R; Insert: Omit<R, Optional> & Partial<Pick<R, Optional>>; Update: Partial<R>; Relationships: [] };
export type LessonRow = Row<"lessons"> & { next_time: string | null; confidence: "clear" | "early"; updated_at: string; retired_at: string | null; retired_reason: string | null };
/** A lesson as it is used. `example` when it comes from an example campaign and not from ads the brand ran. */
export type KnownLesson = LessonRow & { example?: boolean };
export type CampaignReviewRow = { campaign_id: string; workspace_id: string; verdict: string; to_test: Json; kept: number; refused: number; created_at: string; updated_at: string };
export type LearningRuleRow = { key: string; label: string; params: Json; updated_at: string };
type LearningDatabase = {
  public: {
    Tables: {
      lessons: Table<LessonRow, "audience" | "campaign_id" | "confidence" | "created_at" | "effect" | "enabled" | "evidence" | "graph_commit" | "id" | "next_time" | "platform" | "retired_at" | "retired_reason" | "trait" | "updated_at" | "value">;
      campaign_reviews: Table<CampaignReviewRow, "created_at" | "updated_at" | "to_test" | "kept" | "refused">; learning_rules: Table<LearningRuleRow, "updated_at">;
    };
    Views: Record<never, never>; Functions: Record<never, never>; Enums: Record<never, never>; CompositeTypes: Record<never, never>;
  };
};
export const learningDb = (db: Db) => db as unknown as SupabaseClient<LearningDatabase>;

export interface FrameworkResult { framework: string; goal: string; ads: number; wins: number; avg_index: number }
export interface UsageSum { workspace_id: string | null; campaign_id: string | null; vendor: string | null; task: string | null; model_id: string | null; day: string | null; calls: number; failed: number; cached: number; cost_usd: number; avg_latency_ms: number | null }
export interface PipelineSubject { workspace_id: string; subject_type: "brand" | "campaign" | "ad" | "demo"; subject_id: string; started_at: string; last_at: string; events: number; failed: number }
export interface OutboxHealth { workspace_id: string; pending: number; failed: number; done: number; oldest_pending: string | null; last_sent: string | null; last_error: string | null }
interface Functions {
  framework_results: { args: { p_workspace: string; p_source: string; p_brand?: string | null }; returns: FrameworkResult[] };
  usage_summary: { args: { p_since: string; p_until: string; p_by: ("workspace" | "campaign" | "vendor" | "task" | "model" | "day")[]; p_workspace?: string | null }; returns: UsageSum[] };
  pipeline_subjects: { args: { p_since: string; p_limit?: number; p_workspace?: string | null }; returns: PipelineSubject[] };
  outbox_health: { args: Record<string, never>; returns: OutboxHealth[] };
  workspace_files: { args: { p_workspace: string }; returns: string[] };
  save_prompt_version: { args: { p_key: string; p_system: string; p_template: string; p_notes: string | null; p_activate: boolean }; returns: Row<"prompt_templates"> };
  activate_prompt_version: { args: { p_key: string; p_version: number }; returns: boolean };
  change_member: { args: { p_workspace: string; p_user: string; p_role: string | null }; returns: "ok" | "last_owner" | "missing" };
}
type Rpc = <N extends keyof Functions>(name: N, args: Functions[N]["args"]) => PromiseLike<{ data: Functions[N]["returns"]; error: { message: string; details?: string | null } | null }>;
export async function learningRpc<N extends keyof Functions>(db: Db, name: N, args: Functions[N]["args"]): Promise<Functions[N]["returns"]> {
  return ok(await (db.rpc.bind(db) as unknown as Rpc)(name, args)) as Functions[N]["returns"];
}
