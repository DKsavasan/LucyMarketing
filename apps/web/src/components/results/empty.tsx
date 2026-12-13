import Link from "next/link";
import { Button, DayRange, EmptyState, PlatformMark, StatusMark, ToneShape } from "@marketone/ui";
import type { PlainStatus } from "@marketone/core";
import type { PlatformRow, ResultsView } from "@/server/results/types.ts";
import { routes } from "@/lib/routes.ts";
import type { AheadOffer } from "@/server/demo/ahead.ts";
import type { SampleOffer } from "@/server/demo/sample.ts";
import { Ahead } from "./ahead.tsx";
import { SampleButton } from "./sample.tsx";
import { WiderDates } from "./wider.tsx";

const SAMPLE: Record<SampleOffer["state"], string> = {
  ready: "Want to look around first? Lucy can make up a few past campaigns from your own products. They are marked as examples.",
  account: "Want to look around first? Lucy can connect a sample ad account and make up a few past campaigns from your own products. They are marked as examples, and nothing is spent.",
  adding: "Making a few past campaigns from your own products. This takes about a minute, and the page updates by itself.",
  failed: "The sample results could not be added. Nothing of yours has changed.",
  little: "There is too little about your brand yet to make good sample ads. Add what you sell, with a price or a customer quote, under Brand. Then try again.",
};

export function EmptyResults({ kind, campaignId = null, sample = null }: { kind: "no_campaigns" | "not_found" | "not_run"; /** The one that has not run yet. */ campaignId?: string | null; sample?: SampleOffer | null }) {
  if (kind === "no_campaigns") {
    return (
      <EmptyState title="Your results will stand here" action={<Button asChild variant="primary"><Link href={routes.newCampaign}>Make your first campaign</Link></Button>} secondary={sample ? <SampleButton offer={sample} /> : <Button asChild variant="ghost"><Link href={routes.campaigns}>See campaigns</Link></Button>}>
        <p>Once an ad is running, this page says whether it works, what to change next, and why.</p>
        {sample && <p className="mt-3">{SAMPLE[sample.state]}</p>}
      </EmptyState>
    );
  }
  if (kind === "not_run" && campaignId) {
    return (
      <EmptyState title="This campaign has not run yet" action={<Button asChild variant="primary"><Link href={routes.campaign(campaignId)}>Open the campaign</Link></Button>} secondary={<Button asChild variant="ghost"><Link href={routes.results}>See all results</Link></Button>}>
        Its results stand here once its first ad is running.
      </EmptyState>
    );
  }
  return (
    <EmptyState title="This is not here any more" action={<Button asChild variant="primary"><Link href={routes.results}>See all results</Link></Button>}>
      The campaign or ad in this link was removed, or it belongs to another account.
    </EmptyState>
  );
}

const NOTHING_YET = {
  live: ["Your ads are live. The first numbers are on their way.", "Give it a few hours. People have to see the ads first, then the platforms send the numbers. This page updates by itself."],
  checked: ["Your ads are being checked. The first numbers come once they run.", "Platforms look at every new ad before showing it. Most are through within a day. This page updates by itself."],
  none: ["No numbers for these days.", "Nothing ran in this time, or the platforms have not sent it yet. Pick a longer time to see what came before."],
  ended: ["This campaign has ended. There are no numbers for these days.", "Its ads are off, so nothing more is spent. Pick a longer time to see how it did. If it only just ran, the last numbers can take a day to come in."],
  paused: ["This campaign is paused. There are no numbers for these days.", "Nothing is spent while it is paused. Once you start it again, the first numbers follow within a few hours."],
} as const;
/** The same when the page shows more than one campaign. */
const ALL = { ended: "Your campaigns have ended. There are no numbers for these days.", paused: "Your campaigns are paused. There are no numbers for these days." } as const;

/** Running, but nothing counted yet for these days. Where every platform stands is the useful thing to know. */
export function NoNumbers({ view, ahead }: { view: ResultsView; ahead: AheadOffer | null }) {
  // The ads themselves may still say live after the campaign above them was switched off
  const off = view.ended ? "ended" : view.paused ? "paused" : null, known = view.platforms.flatMap((p): (PlatformRow & { status: PlainStatus })[] => (off ? [{ ...p, status: off }] : p.status && p.status !== "ended" ? [{ ...p, status: p.status }] : [])), at = (...list: string[]) => known.some((p) => list.includes(p.status));
  const kind = off ?? (at("live", "learning") ? "live" : at("in_review", "submitted", "created") ? "checked" : "none"), start = view.startsOn;
  const [title, text] = start && kind === "live" ? [<>Your ads are ready. They start on <DayRange from={start} to={start} />.</>, "Nothing is spent before that day. The first numbers come a few hours after the start, and this page updates by itself."] : off && view.level === "workspace" ? [ALL[off], off === "ended" ? "Nothing more is spent. Pick a longer time to see how they did." : "Nothing is spent while they are paused. Pick a longer time to see how they did."] : NOTHING_YET[kind];
  return (
    <section className="flex flex-col gap-9">
      <div>
        <p className="mb-3 text-ink-2"><DayRange from={view.range.since} to={view.range.until} /></p>
        <h1 className="type-verdict max-w-[25ch]"><ToneShape tone={kind === "live" ? "good" : "learning"} className="mr-[0.3em] size-[0.62em] align-[0.02em]" />{title}</h1>
        <p className="mt-4 max-w-reading text-ink-2">{text}</p>
        {(kind === "none" || off) && <WiderDates className="mt-5" />}
      </div>
      {ahead && !off && <Ahead offer={ahead} look="panel" />}
      {known.length > 0 && (
        <ul className="max-w-[560px] divide-y divide-line border-y border-line">
          {known.map((p) => <li key={p.platform} className="flex items-center justify-between gap-4 py-3"><PlatformMark platform={p.platform} size={22} withName className="font-[560]" /><StatusMark size="sm" status={p.status} /></li>)}
        </ul>
      )}
    </section>
  );
}
