import type { SupabaseClient } from "@supabase/supabase-js";
import type { Db } from "@marketone/core/db";

/** Tables from the results migration, with their types written here until the generated types include them. */
type Table<R, Optional extends keyof R = never> = { Row: R; Insert: Omit<R, Optional> & Partial<Pick<R, Optional>>; Update: Partial<R>; Relationships: [] };
type ReportLimitRow = { platform: string; granularity: string; max_days: number | null; max_ids: number | null; calls: number; per_seconds: number; note: string | null; verified: boolean; checked_at: string };
type LabelRow = { ad_id: string; campaign_id: string; workspace_id: string; label: string; why: string; updated_at: string };
type ReviewRow = { campaign_id: string; workspace_id: string; reviewed_at: string };
type PullRow = { id: string; shown_at: string | null };
type ResultsDatabase = {
  public: {
    Tables: { report_limits: Table<ReportLimitRow, "note" | "verified" | "checked_at">; result_labels: Table<LabelRow, "updated_at">; budget_reviews: Table<ReviewRow>; metric_pulls: Table<PullRow> };
    Views: Record<never, never>; Functions: Record<never, never>; Enums: Record<never, never>; CompositeTypes: Record<never, never>;
  };
};
export const resultsDb = (db: Db) => db as unknown as SupabaseClient<ResultsDatabase>;
