import type { EventName } from "@marketone/core";
import type { EventInput } from "@/inngest/client.ts";
import { readCompetitorSafely } from "./read-competitor.ts";
import type { Steps } from "./steps.ts";

export interface PlainOptions { onSend?: (name: EventName, data: EventInput<EventName>) => void | Promise<void>; pauseMs?: number }

/** Runs the brand jobs in this process, for tests and scripts. Answers go through JSON, as they do between real steps. */
export function plainSteps(o: PlainOptions = {}): Steps & { took: { id: string; ms: number }[] } {
  const took: { id: string; ms: number }[] = [];
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, o.pauseMs ?? ms)));
  return {
    took,
    run: async (id, fn) => {
      const from = Date.now();
      const value = await fn();
      took.push({ id, ms: Date.now() - from });
      return value === undefined ? value : JSON.parse(JSON.stringify(value));
    },
    pause: (_id, ms) => wait(ms),
    batchMessage: async (_id, _jobId, ms) => { await wait(ms); return false; },
    sideBySide: (fn) => fn(),
    send: async (_id, name, data) => { await o.onSend?.(name, data as EventInput<EventName>); },
    readCompetitor: (_id, job) => readCompetitorSafely(job),
  };
}
