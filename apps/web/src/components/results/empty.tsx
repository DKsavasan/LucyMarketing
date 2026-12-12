import Link from "next/link";
import { Button, EmptyState, formatRange, PlatformMark, StatusMark, ToneShape } from "@marketone/ui";
import type { ResultsView } from "@/server/results/types.ts";
import { routes } from "@/lib/routes.ts";
import { WiderDates } from "./wider.tsx";

export function EmptyResults({ kind }: { kind: "no_campaigns" | "not_found" }) {
  if (kind === "no_campaigns") {
    return (
      <EmptyState title="Your results will stand here" action={<Button asChild variant="primary"><Link href={routes.newCampaign}>Make your first campaign</Link></Button>} secondary={<Button asChild variant="ghost"><Link href={routes.campaigns}>See campaigns</Link></Button>}>
        Once an ad is running, this page says whether it works, what to change next, and why.
      </EmptyState>
    );
  }
  return (
    <EmptyState title="This is not here any more" action={<Button asChild variant="primary"><Link href={routes.results}>See all results</Link></Button>}>
      The campaign or ad in this link was removed, or it belongs to another business.
    </EmptyState>
  );
}

/** Running, but nothing counted yet for these days. Where every platform stands is the useful thing to know. */
export function NoNumbers({ view }: { view: ResultsView }) {
  const known = view.platforms.filter((p) => p.status && p.status !== "ended"), waiting = known.some((p) => p.status === "in_review" || p.status === "submitted" || p.status === "learning");
  return (
    <section className="flex flex-col gap-9">
      <div>
        <p className="mb-3 text-ink-2">{formatRange({ from: view.range.since, to: view.range.until })}</p>
        <h1 className="type-verdict max-w-[25ch]"><ToneShape tone="learning" className="mr-[0.3em] size-[0.62em] align-[0.02em]" />{waiting ? "Your ads are being checked. The first numbers come once they run." : "No numbers for these days."}</h1>
        <p className="mt-4 max-w-reading text-ink-2">{waiting ? "Platforms look at every new ad before showing it. Most are through within a day. This page updates by itself." : "Nothing ran in this time, or the platforms have not sent it yet. Pick a longer time to see what came before."}</p>
        <WiderDates className="mt-5" />
      </div>
      {known.length > 0 && (
        <ul className="max-w-[560px] divide-y divide-line border-y border-line">
          {known.map((p) => <li key={p.platform} className="flex items-center justify-between gap-4 py-3"><PlatformMark platform={p.platform} size={22} withName className="font-[560]" /><StatusMark size="sm" status={p.status!} /></li>)}
        </ul>
      )}
    </section>
  );
}
