import { cron, type InngestFunction } from "inngest";
import { sendOutboxBatch } from "@/server/outbox-sender.ts";
import { remindToReconnect } from "@/server/reconnect.ts";
import { inngest, on } from "../client.ts";

const MAX_BATCHES = 50;
const oneSender: NonNullable<InngestFunction.Options["concurrency"]> = { limit: 1, key: '"memory-outbox"', scope: "env" };

async function drain(run: (id: string, fn: () => ReturnType<typeof sendOutboxBatch>) => Promise<{ claimed: number; sent: number; failed: number; waiting: number }>) {
  let sent = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const r = await run(`send-batch-${i + 1}`, () => sendOutboxBatch());
    sent += r.sent;
    if (r.claimed === 0 || (r.sent === 0 && r.failed === 0)) break;
  }
  return { sent };
}

/** A burst of new rows becomes one run. */
const sendMemory = inngest.createFunction(
  { id: "memory-outbox-send", triggers: [on("memory/outbox.added")], retries: 2, debounce: { period: "1s", timeout: "10s" }, concurrency: oneSender },
  ({ step }) => drain((id, fn) => step.run(id, fn)),
);

/** Safety net: retries that are due, and rows whose event never arrived. */
const sweepMemory = inngest.createFunction(
  { id: "memory-outbox-sweep", triggers: [cron("* * * * *")], retries: 0, concurrency: oneSender },
  ({ step }) => drain((id, fn) => step.run(id, fn)),
);

const reconnectReminder = inngest.createFunction(
  { id: "reconnect-reminder", triggers: [cron("0 9 * * 1")], retries: 3 },
  ({ step }) => step.run("remind", () => remindToReconnect()),
);

export const functions: InngestFunction.Any[] = [sendMemory, sweepMemory, reconnectReminder];
