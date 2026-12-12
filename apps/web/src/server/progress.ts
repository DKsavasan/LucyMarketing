import "server-only";
import type { Json } from "@marketone/core/db";
import { ok, serviceDb } from "./db.ts";

/** Appends one line to the live progress a screen is following. */
export async function progress(i: { workspaceId: string; subject: { type: "brand" | "campaign" | "ad" | "demo"; id: string }; step: string; label: string; status?: "running" | "done" | "failed" | "info"; detail?: Json }): Promise<void> {
  ok(await serviceDb().from("progress_events").insert({
    workspace_id: i.workspaceId, subject_type: i.subject.type, subject_id: i.subject.id, step: i.step, label: i.label, status: i.status ?? "running", detail: i.detail ?? {},
  }));
}
