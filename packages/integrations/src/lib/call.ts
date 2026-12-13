import { IntegrationError, type CallContext, type IntegrationDeps, type Vendor } from "../types.ts";

export interface CallOptions<T> {
  vendor: Vendor; task: string | null; modelId?: string | null; ctx: CallContext; timeoutMs: number; retries?: number;
  run(signal: AbortSignal): Promise<{ value: T; units?: Record<string, number>; costUsd?: number; modelId?: string }>;
  /** Turns a vendor's own error into ours. Return null to use the default reading. */
  toError?(e: unknown): IntegrationError | null;
  cache?: { key: string; ttlSeconds: number | null };
  /** Paid work is checked against the spending cap first. */
  paid?: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const LONGEST_WAIT_MS = 45_000;
/** A service that counts requests per minute says when to come back. Asking sooner only uses up the tries. Null when it did not say, or when it is too long to wait for. */
export function askedToWait(error: IntegrationError): number | null {
  const said = error.kind === "rate_limited" ? /(?:retry|try again)[^.\d]{0,20}(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds)\b/i.exec(error.message) : null;
  const ms = said ? Number(said[1]) * (said[2]!.toLowerCase() === "ms" ? 1 : 1000) : null;
  return ms !== null && ms <= LONGEST_WAIT_MS ? ms : null;
}

export function classify(vendor: Vendor, e: unknown, timedOut: boolean): IntegrationError {
  if (e instanceof IntegrationError) return e;
  const err = e as { status?: number; statusCode?: number; code?: string | number; message?: string; name?: string };
  const status = err?.status ?? err?.statusCode ?? (typeof err?.code === "number" ? err.code : undefined);
  const message = err?.message ?? String(e);
  const make = (kind: IntegrationError["kind"], plain: string) => new IntegrationError({ vendor, kind, message, plain, status, cause: e });
  if (timedOut || err?.name === "AbortError" || err?.name === "TimeoutError") return make("timeout", "That took too long. Trying again usually works.");
  if (status === 401 || status === 403) return make("auth", "The key for this service was not accepted. Check it in your settings.");
  if (status === 402) return make("quota", "This service has run out of credit. Top it up to carry on.");
  if (status === 404) return make("not_found", "That could not be found.");
  if (status === 429) return make("rate_limited", "This service is busy. Trying again shortly.");
  if (status !== undefined && status >= 400 && status < 500) return make("invalid_input", "The request was not accepted.");
  return make("unavailable", "This service is not responding right now.");
}

/** What the units come to, for services that do not report a cost. Nothing is guessed: no known price means 0, and a price that cannot be read never fails the call it belongs to. */
async function costOf(deps: IntegrationDeps, vendor: Vendor, units: Record<string, number>): Promise<number> {
  if (!deps.unitPrice) return 0;
  const costs = await Promise.all(Object.entries(units).filter(([, n]) => n > 0).map(async ([unit, n]) => n * ((await deps.unitPrice!(vendor, unit).catch(() => null)) ?? 0)));
  return costs.reduce((a, b) => a + b, 0);
}

/** Every vendor call goes through here: cache, cap, timeout, backoff, cost and latency logging. */
export async function callVendor<T>(deps: IntegrationDeps, o: CallOptions<T>): Promise<{ value: T; costUsd: number; cached: boolean; modelId: string | null }> {
  const now = deps.now ?? Date.now;
  if (o.cache) {
    const hit = await deps.cache.get(o.cache.key);
    if (hit !== null && hit !== undefined) {
      await deps.recordUsage({ ...o.ctx, vendor: o.vendor, task: o.task, modelId: o.modelId ?? null, units: {}, costUsd: 0, latencyMs: 0, cached: true, ok: true });
      return { value: hit as T, costUsd: 0, cached: true, modelId: o.modelId ?? null };
    }
  }
  if (o.paid) await deps.assertBudget?.(o.ctx);
  const attempts = (o.retries ?? 2) + 1;
  for (let attempt = 1; ; attempt++) {
    const started = now();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(new DOMException("Timed out", "TimeoutError")); }, o.timeoutMs);
    try {
      const r = await Promise.race([
        o.run(controller.signal),
        new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true })),
      ]);
      const latencyMs = now() - started;
      const modelId = r.modelId ?? o.modelId ?? null;
      const costUsd = r.costUsd ?? await costOf(deps, o.vendor, r.units ?? {});
      await deps.recordUsage({ ...o.ctx, vendor: o.vendor, task: o.task, modelId, units: r.units ?? {}, costUsd, latencyMs, cached: false, ok: true });
      if (o.cache) await deps.cache.set(o.cache.key, o.vendor, r.value, o.cache.ttlSeconds);
      return { value: r.value, costUsd, cached: false, modelId };
    } catch (e) {
      const error = (e instanceof IntegrationError ? e : o.toError?.(e)) ?? classify(o.vendor, e, timedOut);
      await deps.recordUsage({ ...o.ctx, vendor: o.vendor, task: o.task, modelId: o.modelId ?? null, units: {}, costUsd: 0, latencyMs: now() - started, cached: false, ok: false, error: error.message.slice(0, 500) });
      if (!error.retryable || attempt >= attempts) throw error;
      const asked = askedToWait(error);
      await sleep(asked === null ? Math.min(8000, 500 * 2 ** (attempt - 1)) * (0.75 + Math.random() * 0.5) : asked + 500 + Math.random() * 2500);
    } finally { clearTimeout(timer); }
  }
}

export async function hashKey(...parts: unknown[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
