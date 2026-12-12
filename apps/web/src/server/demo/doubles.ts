import "server-only";
import type { Vendor } from "@marketone/integrations";
import { serverEnv } from "@/env.ts";

/** True when a stand-in answers instead of the paid service. */
export function doubled(vendor: Vendor): boolean {
  const d = serverEnv().INTEGRATION_DOUBLES;
  return d === true || (Array.isArray(d) && d.includes(vendor));
}
