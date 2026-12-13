import { z } from "zod";
import { Platform } from "./platforms.ts";

const ids = { workspaceId: z.string().uuid() };
const campaign = { ...ids, campaignId: z.string().uuid() };

/** Every background job starts from one of these. Names are stable; payloads are checked on send and on receipt. */
export const EVENTS = {
  "brand/scan.requested": z.object({ ...ids, brandId: z.string().uuid(), url: z.string().url(), refresh: z.boolean().default(false) }),
  "brand/market.requested": z.object({ ...ids, brandId: z.string().uuid() }),
  "competitor/added": z.object({ ...ids, brandId: z.string().uuid(), competitorId: z.string().uuid() }),
  "product/photos.requested": z.object({ ...ids, brandId: z.string().uuid(), productId: z.string().uuid(), campaignId: z.string().uuid().nullish() }),
  "campaign/plan.requested": z.object({ ...campaign }),
  "campaign/generate.requested": z.object({ ...campaign }),
  "ad/regenerate.requested": z.object({ ...campaign, adId: z.string().uuid(), instruction: z.string().nullish(), asNewVersion: z.boolean().default(false), hookOnly: z.boolean().default(false) }),
  "ad/variants.requested": z.object({ ...campaign, adId: z.string().uuid(), count: z.number().int().min(1).max(3), instruction: z.string(), publishWhenReady: z.boolean().default(false) }),
  "campaign/generic.requested": z.object({ ...campaign }),
  "campaign/publish.requested": z.object({ ...campaign, runId: z.string().uuid() }),
  "publish/platform.retry": z.object({ ...campaign, runId: z.string().uuid(), platform: Platform }),
  "publish/fix.accepted": z.object({ ...campaign, runId: z.string().uuid(), platform: Platform, rejectedAdId: z.string().uuid(), replacementAdId: z.string().uuid() }),
  "metrics/pull.requested": z.object({ ...ids, campaignId: z.string().uuid().nullish(), platform: Platform.nullish(), kind: z.enum(["daily", "hourly", "breakdown", "reach", "status", "backfill"]), since: z.string(), until: z.string() }),
  "metrics/updated": z.object({ ...ids, campaignIds: z.array(z.string().uuid()), since: z.string(), until: z.string() }),
  "campaign/ended": z.object({ ...campaign }),
  "action/apply.requested": z.object({ ...ids, actionId: z.string().uuid(), by: z.enum(["user", "autopilot"]) }),
  "action/undo.requested": z.object({ ...ids, actionId: z.string().uuid() }),
  "memory/outbox.added": z.object({ ...ids }),
  "demo/history.requested": z.object({ ...ids, brandId: z.string().uuid() }),
  "demo/clock.started": z.object({ ...ids, campaignId: z.string().uuid().nullish(), days: z.number().int().min(1).max(60), realSeconds: z.number().int().min(10).max(900) }),
  "demo/reset.requested": z.object({ ...ids }),
  "digest/requested": z.object({ ...ids, brandId: z.string().uuid() }),
  "fal/webhook.received": z.object({ requestId: z.string(), status: z.enum(["OK", "ERROR"]), payload: z.unknown(), error: z.string().nullish() }),
  "firecrawl/webhook.received": z.object({ jobId: z.string(), type: z.string(), success: z.boolean(), metadata: z.record(z.string(), z.string()).default({}) }),
} as const;
export type EventName = keyof typeof EVENTS;
export type EventData<N extends EventName> = z.infer<(typeof EVENTS)[N]>;
