import "server-only";
import { IntegrationError } from "@marketone/integrations";
import { ok, serviceDb } from "./db.ts";
import { integrationsFor } from "./integrations.ts";
import { reportError } from "./report.ts";
import { rpc, type OutboxRow } from "./rpc.ts";

const BATCH = 100;
const MAX_ATTEMPTS = 12;
/** 10 s, 20 s, 40 s and so on, up to an hour. */
const backoffMs = (attempts: number) => Math.min(3_600_000, 10_000 * 2 ** (attempts - 1));

export interface SendResult { claimed: number; sent: number; failed: number; waiting: number }

/**
 * Sends one batch of due rows to the memory service. Rows of one workspace go in order, because later facts build on earlier ones,
 * so a row that has to wait holds back the rest of its workspace. Workspaces go side by side.
 * Pass a workspace to send only its rows.
 */
export async function sendOutboxBatch(workspaceId: string | null = null): Promise<SendResult> {
  const rows = (await rpc("claim_memory_outbox", { p_limit: BATCH, p_lease_seconds: 180, p_workspace: workspaceId })).sort((a, b) => a.seq - b.seq);
  const workspaces = [...new Set(rows.map((r) => r.workspace_id))];
  const results = await Promise.all(workspaces.map((id) => sendInOrder(rows.filter((r) => r.workspace_id === id))));
  const total = (key: keyof Omit<SendResult, "claimed">) => results.reduce((sum, r) => sum + r[key], 0);
  return { claimed: rows.length, sent: total("sent"), failed: total("failed"), waiting: total("waiting") };
}

const answering = (workspaceId: string) => integrationsFor(workspaceId).then(({ memory }) => memory.health()).then((h) => h.ok, () => false);

async function sendInOrder(rows: OutboxRow[]): Promise<Omit<SendResult, "claimed">> {
  const out = { sent: 0, failed: 0, waiting: 0 };
  const db = serviceDb();
  let told = false;
  for (const [i, row] of rows.entries()) {
    try {
      const { memory } = await integrationsFor(row.workspace_id);
      // Real results have a branch of their own, and the service only uses it once it has been told
      if (row.source === "real" && !told) { await memory.setMode(row.workspace_id, "main"); told = true; }
      await memory.send({ idempotencyKey: row.idempotency_key, workspaceId: row.workspace_id, source: row.source, kind: row.kind, payload: row.payload, occurredAt: row.created_at });
      ok(await db.from("memory_outbox").update({ status: "done", sent_at: new Date().toISOString(), error: null }).eq("id", row.id));
      out.sent++;
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const hopeless = e instanceof IntegrationError && !e.retryable && e.kind === "invalid_input";
      // While the service itself is away nothing is given up: the row is fine and goes out when the service is back
      if (hopeless || (row.attempts >= MAX_ATTEMPTS && (await answering(row.workspace_id)))) {
        ok(await db.from("memory_outbox").update({ status: "failed", error }).eq("id", row.id));
        reportError(e, "memory outbox", { kind: row.kind, row: row.id });
        out.failed++;
        continue;
      }
      ok(await db.from("memory_outbox").update({ error, next_attempt_at: new Date(Date.now() + backoffMs(row.attempts)).toISOString() }).eq("id", row.id));
      // The rest were claimed but never tried, so they get their attempt back
      for (const rest of rows.slice(i + 1)) ok(await db.from("memory_outbox").update({ attempts: rest.attempts - 1, next_attempt_at: new Date().toISOString() }).eq("id", rest.id));
      out.waiting += rows.length - i;
      break;
    }
  }
  return out;
}
