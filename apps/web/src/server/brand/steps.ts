import type { EventName } from "@marketone/core";
import { IntegrationError } from "@marketone/integrations";
import type { EventInput } from "@/inngest/client.ts";
import { plainMessage } from "@/inngest/defaults.ts";
import { progress } from "@/server/progress.ts";
import { UserError } from "@/server/errors.ts";
import type { BrandRef } from "./assets.ts";

export interface CompetitorJob extends BrandRef { competitorId: string }
export interface CompetitorRead { competitorId: string; ok: boolean; name: string; reason: string | null }

/** What the brand jobs need from whatever runs them: Inngest in the app, plain calls in tests and scripts. */
export interface Steps {
  /** Runs once and remembers the answer, so a retry of the job never pays for it twice. */
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
  pause(id: string, ms: number): Promise<void>;
  /** Waits for the scraper to say a batch is finished. False when no message came in time. */
  batchMessage(id: string, jobId: string, ms: number): Promise<boolean>;
  /** Inside, every chain of steps moves at its own pace instead of waiting for the slowest one at each stage. */
  sideBySide<T>(fn: () => Promise<T>): Promise<T>;
  send<N extends EventName>(id: string, name: N, data: EventInput<N>): Promise<void>;
  readCompetitor(id: string, job: CompetitorJob): Promise<CompetitorRead>;
}

type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string };

export interface Problems { add(reason: string): void; list(): string[] }
export function createProblems(): Problems {
  const all: string[] = [];
  return { add: (r) => { if (!all.includes(r)) all.push(r); }, list: () => [...all] };
}

/**
 * One step with live progress. When it cannot succeed, the rest of the job carries on without it: the result is null and the
 * reason is kept in plain words. Errors worth another try are thrown, so the runner retries them first.
 */
export async function attempt<T>(s: Steps, b: BrandRef, o: { id: string; label: string; done?: string | ((value: T) => string); problems?: Problems; instead?: string; quiet?: boolean }, fn: () => Promise<T>): Promise<T | null> {
  const subject = { type: "brand" as const, id: b.brandId };
  const say = (label: string, status: "running" | "done" | "failed") => (o.quiet ? Promise.resolve() : progress({ workspaceId: b.workspaceId, subject, step: o.id, label, status }));
  let outcome: Outcome<T>;
  try {
    outcome = await s.run<Outcome<T>>(o.id, async () => {
      await say(o.label, "running");
      try {
        const value = await fn();
        if (o.done) await say(typeof o.done === "function" ? o.done(value) : o.done, "done"); else await say(o.label, "done");
        return { ok: true, value };
      } catch (e) {
        if (e instanceof UserError) return { ok: false, reason: e.message };
        if (e instanceof IntegrationError && !e.retryable) return { ok: false, reason: e.plain };
        throw e;
      }
    });
  } catch (e) {
    outcome = { ok: false, reason: plainMessage(e) };
  }
  if (outcome.ok) return outcome.value;
  const { reason } = outcome;
  await s.run(`${o.id}-missed`, () => say(o.instead ?? `${o.label}: ${reason}`, "failed"));
  o.problems?.add(o.instead ?? reason);
  return null;
}
