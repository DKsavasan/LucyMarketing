import "server-only";
import { must, ok, serviceDb } from "@/server/db.ts";
import { send } from "@/inngest/client.ts";
import { learningRpc, type PipelineSubject } from "@/server/learning/tables.ts";
import { missingKeys, systemIntegrations } from "@/server/integrations.ts";
import { sumBy } from "./sum.ts";

const since = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString(), soon = () => new Date(Date.now() + 3_600_000).toISOString();
type Names = Map<string, string>;
async function namesOf(table: "workspaces" | "campaigns" | "brands" | "ads", ids: (string | null)[]): Promise<Names> {
  const wanted = [...new Set(ids.filter((x): x is string => x !== null))], out: Names = new Map();
  for (let n = 0; n < wanted.length; n += 100) for (const r of must(await serviceDb().from(table).select("id, name").in("id", wanted.slice(n, n + 100))) as { id: string; name: string | null }[]) out.set(r.id, r.name ?? "");
  return out;
}

/* ---------- What it costs ---------- */

export interface CostLine { key: string; label: string; calls: number; failed: number; cached: number; costUsd: number; avgMs: number | null }
export interface UsageView { days: number; totalUsd: number; calls: number; failed: number; byVendor: CostLine[]; byTask: CostLine[]; byModel: CostLine[]; byCampaign: (CostLine & { workspace: string; campaignId: string | null })[]; byDay: { date: string; costUsd: number; calls: number }[] }
export async function usageCosts(days = 30): Promise<UsageView> {
  const db = serviceDb(), range = { p_since: since(days), p_until: soon() };
  const [task, campaign, day] = await Promise.all([learningRpc(db, "usage_summary", { ...range, p_by: ["vendor", "task", "model"] }), learningRpc(db, "usage_summary", { ...range, p_by: ["workspace", "campaign"] }), learningRpc(db, "usage_summary", { ...range, p_by: ["day"] })]);
  const [campaigns, workspaces] = await Promise.all([namesOf("campaigns", campaign.map((c) => c.campaign_id)), namesOf("workspaces", campaign.map((c) => c.workspace_id))]);
  const vendors = sumBy(task, (r) => r.vendor ?? "unknown");
  return {
    days, totalUsd: vendors.reduce((s, v) => s + v.costUsd, 0), calls: vendors.reduce((s, v) => s + v.calls, 0), failed: vendors.reduce((s, v) => s + v.failed, 0), byVendor: vendors, byTask: sumBy(task, (r) => r.task ?? "unknown"), byModel: sumBy(task, (r) => r.model_id ?? "no model"),
    byCampaign: campaign.map((r) => ({ ...sumBy([r], () => r.campaign_id ?? `${r.workspace_id}`)[0]!, label: r.campaign_id ? (campaigns.get(r.campaign_id) ?? "A deleted campaign") : "Not for one campaign", workspace: workspaces.get(r.workspace_id ?? "") ?? "", campaignId: r.campaign_id })).sort((a, b) => b.costUsd - a.costUsd).slice(0, 100),
    byDay: day.map((d) => ({ date: d.day!, costUsd: Number(d.cost_usd), calls: Number(d.calls) })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/* ---------- What ran ---------- */

export interface PipelineRun { workspaceId: string; workspace: string; type: PipelineSubject["subject_type"]; id: string; name: string; startedAt: string; lastAt: string; events: number; failed: number }
export async function pipelineRuns(o: { days?: number; workspaceId?: string | null } = {}): Promise<PipelineRun[]> {
  const rows = await learningRpc(serviceDb(), "pipeline_subjects", { p_since: since(o.days ?? 7), p_limit: 100, p_workspace: o.workspaceId ?? null }), of = (t: PipelineSubject["subject_type"]) => rows.filter((r) => r.subject_type === t).map((r) => r.subject_id);
  const [workspaces, campaigns, brands, ads] = await Promise.all([namesOf("workspaces", rows.map((r) => r.workspace_id)), namesOf("campaigns", of("campaign")), namesOf("brands", of("brand")), namesOf("ads", of("ad"))]), names = { campaign: campaigns, brand: brands, ad: ads, demo: new Map<string, string>() };
  return rows.map((r) => ({ workspaceId: r.workspace_id, workspace: workspaces.get(r.workspace_id) ?? "", type: r.subject_type, id: r.subject_id, name: r.subject_type === "demo" ? "Sample data" : (names[r.subject_type].get(r.subject_id) || "Deleted since"), startedAt: r.started_at, lastAt: r.last_at, events: Number(r.events), failed: Number(r.failed) }));
}

export interface RunStep { step: string; label: string; status: "running" | "done" | "failed" | "info"; startedAt: string; endedAt: string | null; seconds: number | null }
export interface RunCall { at: string; vendor: string; task: string; modelId: string | null; ms: number | null; costUsd: number; cached: boolean; ok: boolean; error: string | null }
export interface RunTimeline { steps: RunStep[]; calls: RunCall[]; totalUsd: number; seconds: number }
/** One job from start to end: what the person saw, next to the paid calls behind it. */
export async function pipelineRun(type: PipelineSubject["subject_type"], id: string): Promise<RunTimeline> {
  const db = serviceDb(), events = must(await db.from("progress_events").select("step, label, status, created_at").eq("subject_type", type).eq("subject_id", id).order("id").limit(1000));
  const base = db.from("usage_costs").select("created_at, vendor, task, model_id, latency_ms, cost_usd, cached, ok, error").order("created_at").limit(1000);
  const calls = type === "campaign" ? must(await base.eq("campaign_id", id)) : type === "ad" ? must(await base.eq("ad_id", id)) : [];
  const steps: RunStep[] = [];
  for (const e of events) {
    const open = steps.findLast((s) => s.step === e.step && s.endedAt === null), status = e.status as RunStep["status"], over = status === "done" || status === "failed";
    if (open && status !== "info") { open.label = e.label; open.status = status; if (over) { open.endedAt = e.created_at; open.seconds = (Date.parse(e.created_at) - Date.parse(open.startedAt)) / 1000; } }
    else steps.push({ step: e.step, label: e.label, status, startedAt: e.created_at, endedAt: over || status === "info" ? e.created_at : null, seconds: null });
  }
  const times = [...events, ...calls].map((x) => Date.parse(x.created_at));
  return {
    steps, calls: calls.map((c) => ({ at: c.created_at, vendor: c.vendor, task: c.task ?? "", modelId: c.model_id, ms: c.latency_ms, costUsd: Number(c.cost_usd), cached: c.cached, ok: c.ok, error: c.error })),
    totalUsd: calls.reduce((s, c) => s + Number(c.cost_usd), 0), seconds: times.length ? (Math.max(...times) - Math.min(...times)) / 1000 : 0,
  };
}

/* ---------- Memory ---------- */

export interface OutboxView { service: { ok: boolean; detail: string }; missingKeys: string[]; workspaces: { workspaceId: string; workspace: string; pending: number; failed: number; done: number; waitingSince: string | null; lastSent: string | null; lastError: string | null }[]; failed: { id: string; workspaceId: string; workspace: string; kind: string; attempts: number; error: string | null; at: string }[] }
export async function outboxHealth(): Promise<OutboxView> {
  const db = serviceDb(), [rows, failed, health] = await Promise.all([
    learningRpc(db, "outbox_health", {}), db.from("memory_outbox").select("id, workspace_id, kind, attempts, error, created_at").eq("status", "failed").order("seq", { ascending: false }).limit(50).then(must),
    systemIntegrations().then(({ memory }) => memory.health()).catch(() => ({ ok: false, turingdb: false, detail: "No answer" })),
  ]);
  const names = await namesOf("workspaces", [...rows.map((r) => r.workspace_id), ...failed.map((f) => f.workspace_id)]);
  return {
    service: { ok: health.ok, detail: health.detail }, missingKeys: missingKeys(),
    workspaces: rows.map((r) => ({ workspaceId: r.workspace_id, workspace: names.get(r.workspace_id) ?? "", pending: Number(r.pending), failed: Number(r.failed), done: Number(r.done), waitingSince: r.oldest_pending, lastSent: r.last_sent, lastError: r.last_error })),
    failed: failed.map((f) => ({ id: f.id, workspaceId: f.workspace_id, workspace: names.get(f.workspace_id) ?? "", kind: f.kind, attempts: f.attempts, error: f.error, at: f.created_at })),
  };
}

/** Gives rows that gave up, and rows that are waiting for their next try, another go right now. */
export async function retryOutbox(workspaceId: string): Promise<{ queued: number }> {
  const db = serviceDb(), at = new Date().toISOString();
  const failed = ok(await db.from("memory_outbox").update({ status: "pending", attempts: 0, next_attempt_at: at }).eq("workspace_id", workspaceId).eq("status", "failed").select("id")) ?? [];
  const waiting = ok(await db.from("memory_outbox").update({ next_attempt_at: at }).eq("workspace_id", workspaceId).eq("status", "pending").gt("next_attempt_at", at).not("error", "is", null).select("id")) ?? [];
  if (failed.length + waiting.length) await send("memory/outbox.added", { workspaceId });
  return { queued: failed.length + waiting.length };
}
