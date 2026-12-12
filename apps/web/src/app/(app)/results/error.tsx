"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Button, ErrorState } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";

export default function ResultsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) void import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error));
  }, [error]);
  return (
    <ErrorState title="Your results did not load" reference={error.digest} action={<Button variant="primary" onClick={reset}>Try again</Button>} secondary={<Button asChild variant="ghost"><Link href={routes.campaigns}>Go to campaigns</Link></Button>}>
      Your campaigns keep running and nothing is lost. This is only about showing the numbers.
    </ErrorState>
  );
}
