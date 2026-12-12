import "server-only";
import type { EventName } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { type EventInput, send } from "@/inngest/client.ts";
import { serviceDb } from "./db.ts";
import { reportError } from "./report.ts";

const MAX_BYTES = 10 * 1024 * 1024;
const answer = (status: number, body: Record<string, unknown>) => Response.json(body, { status });

export interface WebhookDelivery<N extends EventName> { eventId: string; event: N; data: EventInput<N> }
export interface WebhookOptions<N extends EventName> {
  provider: string;
  verify(headers: Headers, body: Uint8Array): Promise<boolean>;
  /** Null for a delivery this app has no use for. */
  read(payload: unknown, body: Uint8Array): WebhookDelivery<N> | null;
}

/** Checks the signature on the raw body, keeps one row per delivery, and hands the rest to a background job. The sender tries again on any 5xx. */
export async function handleWebhook<N extends EventName>(request: Request, o: WebhookOptions<N>): Promise<Response> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return answer(413, { error: "Too large" });
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.byteLength > MAX_BYTES) return answer(413, { error: "Too large" });

  let trusted = false;
  try { trusted = await o.verify(request.headers, body); } catch (e) { reportError(e, `webhook ${o.provider} signature`); return answer(503, { error: "Could not check the signature" }); }
  if (!trusted) return answer(401, { error: "Signature not accepted" });

  let delivery: WebhookDelivery<N> | null;
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
    delivery = o.read(payload, body);
  } catch { return answer(400, { error: "Body not understood" }); }
  if (!delivery) return answer(200, { ignored: true });

  const db = serviceDb();
  const key = { provider: o.provider, event_id: delivery.eventId };
  const stored = await db.from("webhook_events").insert({ ...key, payload: payload as NonNullable<Json> });
  if (stored.error?.code === "23505") return answer(200, { duplicate: true });
  if (stored.error) { reportError(new Error(stored.error.message), `webhook ${o.provider} store`); return answer(503, { error: "Could not store the event" }); }
  try {
    await send(delivery.event, delivery.data, { id: `${o.provider}:${delivery.eventId}` });
  } catch (e) {
    // Forget the delivery so the sender's next try is not mistaken for a repeat
    await db.from("webhook_events").delete().match(key);
    reportError(e, `webhook ${o.provider} send`);
    return answer(503, { error: "Could not pass the event on" });
  }
  return answer(200, { ok: true });
}
