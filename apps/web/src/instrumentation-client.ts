import { sentryOptions } from "@/lib/sentry.ts";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) void import("@sentry/nextjs").then((Sentry) => Sentry.init(sentryOptions(dsn)));

export const onRouterTransitionStart = (href: string, type: "push" | "replace" | "traverse"): void => {
  if (dsn) void import("@sentry/nextjs").then((Sentry) => Sentry.captureRouterTransitionStart(href, type));
};
