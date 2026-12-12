import { serverEnv } from "@/env.ts";
import { serviceDb } from "@/server/db.ts";
import { missingKeys } from "@/server/integrations.ts";

export const dynamic = "force-dynamic";
interface Check { ok: boolean; detail: string }

const TIMEOUT = 2500;
const failed = (e: unknown): Check => ({ ok: false, detail: e instanceof Error && e.name === "TimeoutError" ? "No answer in time" : "Not reachable" });

async function database(): Promise<Check> {
  const { error } = await serviceDb().from("platforms").select("key", { head: true, count: "exact" }).abortSignal(AbortSignal.timeout(TIMEOUT));
  return error ? { ok: false, detail: "Not reachable" } : { ok: true, detail: "Connected" };
}

async function inngest(): Promise<Check> {
  const env = serverEnv();
  if (env.INNGEST_DEV && env.INNGEST_DEV !== "0" && env.INNGEST_DEV !== "false") {
    const base = /^https?:/.test(env.INNGEST_DEV) ? env.INNGEST_DEV : "http://localhost:8288";
    const r = await fetch(new URL("/health", base), { signal: AbortSignal.timeout(TIMEOUT), cache: "no-store" });
    return { ok: r.ok, detail: r.ok ? "Local server running" : `Answered ${r.status}` };
  }
  const ready = Boolean(env.INNGEST_EVENT_KEY && env.INNGEST_SIGNING_KEY);
  return { ok: ready, detail: ready ? "Keys set" : "Keys missing" };
}

async function memory(): Promise<Check> {
  const env = serverEnv();
  const r = await fetch(new URL("/health", env.MEMORY_SERVICE_URL), { signal: AbortSignal.timeout(TIMEOUT), cache: "no-store", headers: { authorization: `Bearer ${env.MEMORY_SERVICE_TOKEN}` } });
  return { ok: r.ok, detail: r.ok ? "Running" : `Answered ${r.status}` };
}

/** The server only speaks MCP, so any answer below 500 to a plain request shows it is up. */
async function brox(): Promise<Check> {
  const r = await fetch(serverEnv().BROX_MCP_URL, { signal: AbortSignal.timeout(TIMEOUT), cache: "no-store", headers: { accept: "application/json, text/event-stream" } });
  await r.body?.cancel();
  return { ok: r.status < 500, detail: r.status < 500 ? "Running" : `Answered ${r.status}` };
}

/** For uptime checks and the admin page. Says which keys are missing by name, never their values. 503 only when the database is down. */
export async function GET(): Promise<Response> {
  const [db, jobs, mem, judge] = await Promise.all([database, inngest, memory, brox].map((check) => check().catch(failed)));
  const checks = { database: db!, inngest: jobs!, memory: mem!, brox: judge! };
  return Response.json({ ok: Object.values(checks).every((c) => c.ok), checks, missingKeys: missingKeys(), adsMode: serverEnv().ADS_MODE }, { status: db!.ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
