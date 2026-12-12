import "server-only";
import type { Json } from "@marketone/core/db";
import { serviceDb } from "./db.ts";

const SECRET = /token|secret|password|api_?key|authorization|cookie/i;
const MAX_TEXT = 500;

/** Keeps the log readable and free of secrets: hides values by key name and cuts long text. */
export function redact(value: unknown, depth = 0): Json {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}...` : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array || typeof value !== "object") return `[${typeof value}]`;
  if (depth >= 5) return "[nested]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) ? "[hidden]" : redact(v, depth + 1)]));
}

export async function audit(i: { workspaceId: string; actorId?: string | null; actor?: "user" | "autopilot" | "system"; action: string; targetType?: string; targetId?: string; detail?: Json }): Promise<void> {
  const { error } = await serviceDb().from("audit_log").insert({
    workspace_id: i.workspaceId, actor_id: i.actorId ?? null, actor: i.actor ?? (i.actorId ? "user" : "system"),
    action: i.action, target_type: i.targetType ?? null, target_id: i.targetId ?? null, detail: redact(i.detail ?? {}) ?? {},
  });
  if (error) throw new Error(`Audit log: ${error.message}`);
}
