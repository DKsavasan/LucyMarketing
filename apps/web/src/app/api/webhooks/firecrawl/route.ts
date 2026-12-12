import { createHash } from "node:crypto";
import { z } from "zod";
import { systemIntegrations } from "@/server/integrations.ts";
import { handleWebhook } from "@/server/webhooks.ts";

const Payload = z.object({ id: z.string().min(1), type: z.string().min(1), success: z.boolean(), metadata: z.record(z.string(), z.unknown()).nullish() });

export async function POST(request: Request): Promise<Response> {
  return handleWebhook(request, {
    provider: "firecrawl",
    verify: async (headers, body) => (await systemIntegrations()).firecrawl.verifyWebhook(headers, body),
    read: (raw, body) => {
      const p = Payload.parse(raw);
      const metadata = Object.fromEntries(Object.entries(p.metadata ?? {}).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
      // One job sends many page events, so the content is part of the identity
      const digest = createHash("sha256").update(body).digest("hex").slice(0, 32);
      return { eventId: `${p.id}:${p.type}:${digest}`, event: "firecrawl/webhook.received", data: { jobId: p.id, type: p.type, success: p.success, metadata } };
    },
  });
}
