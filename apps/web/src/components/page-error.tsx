"use client";
import { useEffect } from "react";
import { Button, ErrorState } from "@marketone/ui";

/** Shown in place of a page that failed. The digest is the same reference the server log has. */
export function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) void import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error));
  }, [error]);
  return (
    <ErrorState title="This page did not load" reference={error.digest} action={<Button variant="primary" onClick={reset}>Try again</Button>}>
      Something went wrong on our side. Your work is saved. If it keeps happening, send us the reference below.
    </ErrorState>
  );
}
