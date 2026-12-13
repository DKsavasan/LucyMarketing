import type { EventData, EventName } from "@marketone/core";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import { reportError } from "@/server/report.ts";
import { PLAIN_ERROR } from "./client.ts";

/** How many calls may be running at once per outside service, across every job and workspace. */
const PROVIDER_LIMITS = { llm: 40, fal: 20, firecrawl: 20, pano: 4, memory: 10, brox: 10 } as const;
interface Limit { limit: number; key: string; scope: "fn" | "env" }
export type Provider = keyof typeof PROVIDER_LIMITS;

/**
 * Retries and fairness for a job: `inngest.createFunction({ id, triggers, ...jobDefaults({ provider: "fal" }) }, handler)`.
 * `perWorkspace` is how many steps of this job one workspace may run at once. It needs event.data.workspaceId, so cron jobs pass null.
 */
export function jobDefaults(o: { perWorkspace?: number | null; provider?: Provider; retries?: 0 | 1 | 2 | 3 | 4 | 5 } = {}) {
  const workspace: Limit | null = o.perWorkspace === null ? null : { limit: o.perWorkspace ?? 10, key: "event.data.workspaceId", scope: "fn" };
  const provider: Limit | null = o.provider ? { limit: PROVIDER_LIMITS[o.provider], key: `"provider-${o.provider}"`, scope: "env" } : null;
  const concurrency: [Limit, Limit] | Limit | undefined = workspace && provider ? [workspace, provider] : (workspace ?? provider ?? undefined);
  return { retries: o.retries ?? 3, ...(concurrency ? { concurrency } : {}) };
}

export interface FailureOptions<N extends EventName> {
  /** The progress step that shows as failed. */
  step: string;
  /** Title of the notification and the failed line, for example "The brand scan stopped". */
  title: string;
  subject(data: EventData<N>): { type: "brand" | "campaign" | "ad" | "demo"; id: string };
  href?(data: EventData<N>): string;
  /** The press this job came from, when one press starts several jobs. They leave one notification together. */
  together?(eventId: string | undefined, data: EventData<N>): { key: string; title: string; href: string } | null;
  /** Mark the job's own rows as failed. `message` is safe to show. */
  mark?(data: EventData<N>, message: string): Promise<void>;
}

/** `onFailure` for a job, run once when every retry is used up: marks the rows, ends the live progress and leaves a notification. */
export function onFailed<N extends EventName>(_event: N, o: FailureOptions<N>) {
  return async ({ event, error }: { event: { data: { run_id?: string; event: { id?: string; data?: unknown } } }; error: Error }): Promise<void> => {
    const data = event.data.event.data as EventData<N>;
    const message = plainMessage(error);
    const workspaceId = (data as { workspaceId: string }).workspaceId, all = o.together?.(event.data.event.id, data) ?? null;
    const results = await Promise.allSettled([
      o.mark?.(data, message),
      progress({ workspaceId, subject: o.subject(data), step: o.step, label: o.title, status: "failed", detail: { message } }),
      notify({ workspaceId, kind: "job_failed", title: all?.title ?? o.title, body: message, href: all?.href ?? o.href?.(data), dedupeKey: all ? `failed:${all.key}` : event.data.run_id ? `failed:${event.data.run_id}` : undefined }),
    ]);
    for (const r of results) if (r.status === "rejected") reportError(r.reason, `onFailed ${o.step}`);
  };
}

/** Only messages written for people are shown; the rest is in the logs. */
export function plainMessage(error: unknown): string {
  let e = error as { name?: string; message?: string; cause?: unknown } | undefined;
  for (let i = 0; e && i < 5; i++, e = e.cause as typeof e) if ((e.name === PLAIN_ERROR || e.name === "UserError") && e.message) return e.message;
  return "Something went wrong on our side. Try again in a moment.";
}
