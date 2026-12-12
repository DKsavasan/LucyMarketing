import { eventType, Inngest, Middleware, NonRetriableError, type EventType, type StandardSchemaV1 } from "inngest";
import type { z } from "zod";
import { EVENTS, type EventData, type EventName } from "@marketone/core";
import { IntegrationError } from "@marketone/integrations";
import { UserError } from "@/server/errors.ts";
import { reportError } from "@/server/report.ts";

/** Errors with this name carry a message written for the person using the app. */
export const PLAIN_ERROR = "PlainError";

/** Vendor errors and UserError keep their plain wording across retries, and the ones that can never succeed are not tried again. */
class PlainErrors extends Middleware.BaseMiddleware {
  readonly id = "marketone:plain-errors";
  override async wrapStepHandler({ next }: Middleware.WrapStepHandlerArgs): Promise<unknown> {
    return next().catch((e: unknown) => { throw plain(e); });
  }
  override async wrapFunctionHandler({ next }: Middleware.WrapFunctionHandlerArgs): Promise<unknown> {
    return next().catch((e: unknown) => { throw plain(e); });
  }
  override onRunError({ error, fn, ctx, isFinalAttempt }: Middleware.OnRunErrorArgs): void {
    if (isFinalAttempt) reportError(error, `job ${fn.id()}`, { runId: ctx.runId });
  }
}

function plain(e: unknown): unknown {
  if (!(e instanceof IntegrationError || e instanceof UserError)) return e;
  const message = e instanceof UserError ? e.message : e.plain;
  const out = e instanceof IntegrationError && e.retryable ? new Error(message, { cause: e }) : new NonRetriableError(message, { cause: e });
  out.name = PLAIN_ERROR;
  return out;
}

export const inngest = new Inngest({ id: "marketone", middleware: [PlainErrors] });

/** What a sender passes: fields with a default may be left out. */
export type EventInput<N extends EventName> = z.input<(typeof EVENTS)[N]>;
export type AppEvent<N extends EventName> = EventType<N, StandardSchemaV1<EventData<N>>>;
const types = new Map<EventName, unknown>();

/** An event as a trigger or a wait target: `triggers: [on("campaign/ended")]`. The payload is checked again when a job receives it. */
export function on<N extends EventName>(name: N): AppEvent<N> {
  let type = types.get(name) as AppEvent<N> | undefined;
  if (!type) {
    // The schemas fill defaults, which Inngest has no types for; send() has already filled them, so input and output match here
    const schema = EVENTS[name] as unknown as StandardSchemaV1<Record<string, unknown>>;
    type = eventType(name, { schema }) as unknown as AppEvent<N>;
    types.set(name, type);
  }
  return type;
}

/** Checks the payload, fills defaults and sends it. The same id within a day is only handled once. */
export async function send<N extends EventName>(name: N, data: EventInput<N>, opts: { id?: string } = {}): Promise<void> {
  const parsed = EVENTS[name].safeParse(data);
  if (!parsed.success) throw new Error(`Event ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  await inngest.send({ name, data: parsed.data as Record<string, unknown>, ...(opts.id ? { id: opts.id } : {}) });
}
