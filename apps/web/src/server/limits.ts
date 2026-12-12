import "server-only";
import { rpc } from "./rpc.ts";

/** Counts requests per key in a fixed window, in Postgres, so every server instance shares the count. */
export async function rateLimit(key: string, max: number, seconds: number): Promise<{ allowed: boolean; retryAfter: number }> {
  const [row] = await rpc("take_rate_limit", { p_key: key, p_limit: max, p_window_seconds: seconds });
  if (!row) throw new Error("Rate limit: no answer from the database");
  return { allowed: row.allowed, retryAfter: row.allowed ? 0 : Math.max(1, Math.ceil((new Date(row.resets_at).getTime() - Date.now()) / 1000)) };
}

/** The sender's address as the host reports it, for limits on pages that work signed out. */
export function clientAddress(headers: Headers): string {
  if (process.env.LUCY_TUNNEL) return headers.get("cf-connecting-ip") ?? "unknown";
  return headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
