import { IntegrationError, type ErrorKind } from "@marketone/integrations";
import { reportError } from "@/server/report.ts";

/** What the pipelines need from a durable runner. Inngest provides it in the app; tests provide one that can crash and replay. */
export interface Steps {
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
  sleep(id: string, seconds: number): Promise<void>;
  /** Branches move on independently: a slow one never holds back a fast one. */
  parallel<T>(branches: (() => Promise<T>)[]): Promise<T[]>;
  /** Waits for fal to call back about one job. Null when nothing came in time. */
  falEvent(id: string, requestId: string, seconds: number): Promise<{ status: "OK" | "ERROR"; error: string | null } | null>;
}

export type FailureKind = ErrorKind | "error";
export interface Failure { ok: false; kind: FailureKind; plain: string }
export type Attempt<T> = { ok: true; value: T } | Failure;

const GENERIC = "That step did not work after several tries.";
/** Vendor errors that ran out of retries come back from the runner as PlainError, with wording that is safe to show. */
export function failureOf(e: unknown): Failure {
  if (e instanceof IntegrationError) return { ok: false, kind: e.kind, plain: e.plain };
  const err = e as { name?: string; message?: string } | null;
  return { ok: false, kind: "error", plain: err?.name === "PlainError" && err.message ? err.message : GENERIC };
}

/** Runs a step whose failure the pipeline can live with. Permanent errors come back at once; temporary ones are retried by the runner first. */
export async function attempt<T>(steps: Steps, id: string, fn: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return await steps.run<Attempt<T>>(id, async () => {
      try { return { ok: true, value: await fn() }; }
      catch (e) { if (e instanceof IntegrationError && !e.retryable) return failureOf(e); throw e; }
    });
  } catch (e) {
    // The pipeline goes on without this step, so the reason would otherwise be lost
    if (!(e instanceof IntegrationError) && (e as Error | null)?.name !== "PlainError") reportError(e, `generation step ${id}`);
    return failureOf(e);
  }
}

/** The service cannot make anything more until someone acts: no key, no credit or no budget left. */
export const outOfService = (kind: FailureKind): boolean => kind === "quota" || kind === "auth" || kind === "not_configured" || kind === "budget";

export async function mapLimit<A, B>(items: readonly A[], limit: number, fn: (item: A, index: number) => Promise<B>): Promise<B[]> {
  const out = new Array<B>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i] as A, i);
  }));
  return out;
}
