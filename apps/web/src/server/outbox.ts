import "server-only";
import type { MemoryKind } from "@marketone/core";
import type { Database, Insert, Json, Update } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { sourceFor } from "./clock.ts";
import { ok, serviceDb } from "./db.ts";
import { reportError } from "./report.ts";
import { rpc } from "./rpc.ts";

export interface MemoryWrite { workspaceId: string; kind: MemoryKind; payload: unknown; idempotencyKey: string }
type Table = keyof Database["public"]["Tables"];
export type RowWrite<T extends Table = Table> = T extends Table
  ? | { table: T; op: "insert"; values: Insert<T> | Insert<T>[] }
    | { table: T; op: "upsert"; values: Insert<T> | Insert<T>[]; onConflict: string[] }
    | { table: T; op: "update"; values: Update<T>; match: Partial<Update<T>> }
  : never;

async function toRows(rows: MemoryWrite[]) {
  const ids = [...new Set(rows.map((r) => r.workspaceId))];
  const sources = new Map(await Promise.all(ids.map(async (id) => [id, (await sourceFor(id)) === "demo" ? "simulated" : "real"] as const)));
  return rows.map((r) => ({ workspace_id: r.workspaceId, kind: r.kind, payload: r.payload as NonNullable<Json>, source: sources.get(r.workspaceId)!, idempotency_key: r.idempotencyKey }));
}

/** The rows are already saved, and the job that runs every minute picks up anything this call fails to announce. */
async function announce(rows: MemoryWrite[]) {
  for (const workspaceId of new Set(rows.map((r) => r.workspaceId))) await send("memory/outbox.added", { workspaceId }).catch((e) => reportError(e, "announce memory rows"));
}

/** Queues facts for the memory graph. The same key twice is a no-op. */
export async function enqueueMemory(rows: MemoryWrite[]): Promise<void> {
  if (rows.length === 0) return;
  ok(await serviceDb().from("memory_outbox").upsert(await toRows(rows), { onConflict: "idempotency_key", ignoreDuplicates: true }));
  await announce(rows);
}

/** Runs the row changes and queues the memory rows in one database transaction. Returns the changed rows, one list per write. */
export async function writeWithMemory(writes: RowWrite[], rows: MemoryWrite[]): Promise<Record<string, Json>[][]> {
  const out = await rpc("write_with_outbox", { p_writes: writes as unknown as Json, p_outbox: await toRows(rows) as unknown as Json });
  if (rows.length) await announce(rows);
  return out as Record<string, Json>[][];
}
