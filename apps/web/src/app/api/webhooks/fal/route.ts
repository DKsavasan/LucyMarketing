import { z } from "zod";
import { systemIntegrations } from "@/server/integrations.ts";
import { handleWebhook } from "@/server/webhooks.ts";

const Payload = z.object({ request_id: z.string().min(1), status: z.enum(["OK", "ERROR"]), payload: z.unknown(), error: z.string().nullish() });

export async function POST(request: Request): Promise<Response> {
  return handleWebhook(request, {
    provider: "fal",
    verify: async (headers, body) => (await systemIntegrations()).fal.verifyWebhook(headers, body),
    read: (raw) => {
      const p = Payload.parse(raw);
      return { eventId: p.request_id, event: "fal/webhook.received", data: { requestId: p.request_id, status: p.status, payload: p.payload ?? null, error: p.error ?? null } };
    },
  });
}
