import "server-only";
import { IntegrationError } from "@marketone/integrations";
import { progress } from "@/server/progress.ts";
import { markUnread, readCompetitor } from "./competitors.ts";
import type { CompetitorJob, CompetitorRead } from "./steps.ts";

/** Reads a competitor and records the outcome in plain words. Only errors worth another try are thrown. */
export async function readCompetitorSafely(job: CompetitorJob): Promise<CompetitorRead> {
  const say = (label: string, status: "running" | "done" | "failed") => progress({ workspaceId: job.workspaceId, subject: { type: "brand", id: job.brandId }, step: `competitor-${job.competitorId}`, label, status });
  let read: CompetitorRead;
  try { read = await readCompetitor(job); } catch (e) {
    if (!(e instanceof IntegrationError) || e.retryable) throw e;
    read = { competitorId: job.competitorId, ok: false, name: "", reason: e.plain };
  }
  if (read.ok) await say(`Read ${read.name}`, "done");
  else if (read.reason) { await markUnread(job, read.reason); await say(read.reason, "failed"); }
  return read;
}
