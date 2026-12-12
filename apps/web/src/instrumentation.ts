import type { Instrumentation } from "next";
import { serverEnv } from "@/env.ts";
import { sentryOptions } from "@/lib/sentry.ts";

/** Runs once when the server starts. Wrong or dangerous settings stop it here. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const env = serverEnv();
  const dsn = env.SENTRY_DSN ?? env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init(sentryOptions(dsn));
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!process.env.SENTRY_DSN && !process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  (await import("@sentry/nextjs")).captureRequestError(...args);
};
