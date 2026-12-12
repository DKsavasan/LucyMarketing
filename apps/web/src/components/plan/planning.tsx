"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import type { Row } from "@marketone/core/db";
import { Button, cn, ErrorState, Lineup, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { routes } from "@/lib/routes.ts";
import { planAgain } from "@/server/plan/actions.ts";
import type { PlanScreen } from "@/server/plan/screen.ts";
import { carry, SentenceLine } from "./plan-loading.tsx";
import { RewordDialog } from "./reword.tsx";

type Campaign = PlanScreen["campaign"];
const SLOW_AFTER = 15_000;
/** planAgain takes over a plan that has been going for two minutes. */
const STUCK_AFTER = 120_000;

/** The sentence stays where it was typed while the plan is made under it. */
export function Planning({ campaign, row, steps }: { campaign: Campaign; row: Row<"campaigns">; steps: Row<"progress_events">[] }) {
  const router = useRouter();
  const first = useMemo(() => [row], [row]);
  const { rows: [live] } = useRealtimeRows({ table: "campaigns", filter: { column: "id", value: campaign.id }, initial: first, pollMs: 1500 });
  const { rows: events } = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: campaign.id }, initial: steps, order: { column: "created_at", ascending: true }, pollMs: 1500 });
  const status = live?.status ?? campaign.status;
  useEffect(() => carry(null), []);
  useEffect(() => { if (status !== "planning" && status !== "draft") router.refresh(); }, [status, router]);

  const since = Date.parse(campaign.updatedAt);
  const [now, setNow] = useState(since);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const [restarting, restart] = useTransition();
  const stuck = now - since > STUCK_AFTER, slow = now - since > SLOW_AFTER;

  // One line per step, with the newest words for it. Lines from an earlier try are left out
  const lines = useMemo(() => {
    const mine = events.filter((e) => Date.parse(e.created_at) >= since - 5_000), latest = new Map<string, Row<"progress_events">>();
    for (const e of mine) latest.set(e.step, e);
    return [...latest.values()];
  }, [events, since]);

  return (
    <div className="flex flex-1 flex-col">
      <h1 className="type-subheading text-ink-2">Planning your campaign</h1>
      <SentenceLine text={campaign.request ?? campaign.name} />
      <div className="mt-9 grid items-end gap-x-16 gap-y-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <ul aria-live="polite" className="flex min-h-[132px] flex-col gap-3.5">
            {lines.length === 0 && <Step label="Getting started" status="running" />}
            {lines.map((e) => <Step key={e.step} label={e.label} status={e.status} />)}
          </ul>
          <p className="type-note mt-5 min-h-10 text-ink-2">
            {stuck ? "This has stopped. Your sentence is saved, so you can start the plan again." : slow ? "Still working. It can take up to a minute, and you can leave this page." : "This usually takes about ten seconds."}
          </p>
          {stuck && (
            <Button variant="primary" loading={restarting} className="mt-3" onClick={() => restart(async () => {
              const result = await planAgain({ campaignId: campaign.id }).catch(() => null);
              if (!result?.ok) toast.bad(result ? result.error.message : "That did not go through. Try again."); else router.refresh();
            })}>Plan it again</Button>
          )}
        </div>
        <Lineup mode="loading" height={150} label="Making your plan" className="max-md:order-first" />
      </div>
    </div>
  );
}

function Step({ label, status }: { label: string; status: string }) {
  const done = status === "done", failed = status === "failed";
  return (
    <li className="flex animate-fade-in items-center gap-3">
      <span className="flex size-5 shrink-0 items-center justify-center">
        {done ? <ToneShape tone="good" /> : failed ? <ToneShape tone="bad" /> : <WorkingMark className="text-[14px] text-accent-ink" />}
      </span>
      <span className={cn(done ? "text-ink-2" : "type-subheading")}>{label}</span>
    </li>
  );
}

export function PlanFailed({ campaign }: { campaign: Campaign }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const again = () => start(async () => {
    const result = await planAgain({ campaignId: campaign.id }).catch(() => null);
    if (!result?.ok) toast.bad(result ? result.error.message : "That did not go through. Try again."); else router.refresh();
  });
  return (
    <ErrorState
      title="This plan could not be made"
      action={<Button variant="primary" loading={busy} onClick={again}>Plan it again</Button>}
      secondary={campaign.request ? <RewordDialog campaignId={campaign.id} request={campaign.request} trigger={<Button>Change the sentence</Button>} /> : <Button onClick={() => router.push(routes.newCampaign)}>Start over</Button>}
    >
      {campaign.error ?? "Something went wrong on our side."} {campaign.request && <>You asked for: “{campaign.request}”</>}
    </ErrorState>
  );
}
