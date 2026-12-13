import "server-only";
import type { Vendor } from "@marketone/integrations";
import { serverEnv } from "@/env.ts";

const PAID: Vendor[] = ["llm", "fal", "firecrawl", "pano", "brox"];
/**
 * Who a stand-in answers for. INTEGRATION_DOUBLES=1 is there to save money, and the memory service is our own and free, so while the app is being
 * developed it keeps what Lucy learns in the real one. Tests start without it, so there it has a stand-in too.
 */
export function doubles(): Vendor[] {
  const { INTEGRATION_DOUBLES: set, MEMORY_SERVICE_TOKEN: memory } = serverEnv();
  if (Array.isArray(set)) return set;
  return set ? (process.env.NODE_ENV === "development" && memory ? PAID : [...PAID, "memory"]) : [];
}
/** True when a stand-in answers instead of the service. */
export const doubled = (vendor: Vendor): boolean => doubles().includes(vendor);
