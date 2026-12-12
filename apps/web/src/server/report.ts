import "server-only";
import * as Sentry from "@sentry/nextjs";

/** Logs an unexpected error and sends it to Sentry when a DSN is set. */
export function reportError(e: unknown, where: string, detail: Record<string, string> = {}): void {
  console.error(`[${where}]`, e, Object.keys(detail).length ? detail : "");
  Sentry.captureException(e, { tags: { where, ...detail } });
}
