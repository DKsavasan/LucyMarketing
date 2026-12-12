"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Breadcrumb, Button, ChoiceCards, cn, DemoBadge, ErrorState, Field, Input, Lineup, type LineupFrame, money, PageHeader, PLATFORM_NAMES, PlatformMark, StickyActionBar, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { answerQuestion, preflight } from "@/server/publish/actions.ts";
import type { Fix, PreflightResult, PublishView, Question } from "@/server/publish/types.ts";
import { OFFLINE, planLine, plural, whenLine } from "./words.ts";

/** The last look before anything leaves the app. The rules are checked again every time the page opens. */
export function Check({ view, frames, onPublish }: { view: PublishView; frames: LineupFrame[]; onPublish: (result: PreflightResult) => Promise<void> }) {
  const { campaign, canEdit } = view;
  const [result, setResult] = useState<PreflightResult | null>(view.preflight);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(canEdit);
  const [sending, setSending] = useState(false);

  const check = useCallback(async (restart?: boolean) => {
    setChecking(true);
    setError(null);
    const answer = await preflight({ campaignId: campaign.id, ...(restart && { restart }) }).catch(() => null);
    if (answer?.ok) setResult(answer.data); else { setResult(null); setError(answer ? answer.error.message : OFFLINE); }
    setChecking(false);
  }, [campaign.id]);
  const asked = useRef(false);
  useEffect(() => { if (!canEdit || asked.current) return; asked.current = true; void check(); }, [canEdit, check]);

  const crumbs = <Breadcrumb Link={Link} items={[{ label: "Campaigns", href: routes.campaigns }, { label: campaign.name, href: routes.campaignAds(campaign.id) }, { label: "Publish" }]} />;
  if (error) {
    return (
      <div className="flex flex-col gap-8">
        {crumbs}
        <ErrorState title="This cannot be published yet" action={<Button variant="primary" loading={checking} onClick={() => void check()}>Check again</Button>} secondary={<Button asChild><Link href={routes.campaignAds(campaign.id)}>Go to the ads</Link></Button>}>{error}</ErrorState>
      </div>
    );
  }
  if (!result) {
    if (!canEdit) return <div className="flex flex-col gap-8">{crumbs}<ErrorState title="Nobody has checked this campaign yet">You can look at this page, but only an editor can check and publish a campaign. Ask one of them to open it.</ErrorState></div>;
    return (
      <div className="flex flex-1 flex-col gap-10">
        <PageHeader breadcrumb={crumbs} title={`Checking ${campaign.name}`} description="Every ad is held against the rules of each platform. This takes a few seconds." />
        <Lineup mode="loading" height={170} label="Checking the ads" />
      </div>
    );
  }

  const { platforms, questions, fixes, notes, currency, dailyTotal } = result;
  const demo = platforms.length > 0 && platforms.every((p) => p.mode === "demo");
  const title = questions.length ? (questions.length === 1 ? "One question before this goes out" : `${plural(questions.length, "question")} before this goes out`) : platforms.length ? `${campaign.name} is ready to publish` : "Every platform has been left out";
  const publish = async () => { setSending(true); await onPublish(result); setSending(false); };

  return (
    <div className="flex flex-1 flex-col gap-10">
      <PageHeader breadcrumb={crumbs} title={title} meta={demo && <DemoBadge title="These are simulated ad accounts, so nothing is really spent" />} description={whenLine(campaign, dailyTotal, currency)} />

      {questions.length > 0 && (
        <section aria-label="Questions" className="flex max-w-reading flex-col gap-9">
          {questions.map((q) => <Ask key={q.id} question={q} campaignId={campaign.id} runId={result.runId} disabled={!canEdit} onAnswered={setResult} />)}
        </section>
      )}
      {questions.length === 0 && frames.length > 0 && <Lineup frames={frames} height={190} minHeight={120} label="The ads that will run" />}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section>
          <h2 className="type-heading">Where it goes</h2>
          {platforms.length ? (
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {platforms.map((p) => (
                <li key={p.platform} className="flex items-center gap-3.5 py-3.5">
                  <PlatformMark platform={p.platform} size={26} decorative />
                  <div className="min-w-0 flex-1">
                    <p className="type-subheading">{PLATFORM_NAMES[p.platform]}</p>
                    <p className="type-note truncate text-ink-2">{planLine(p)}{p.accountName && `, on ${p.accountName}`}</p>
                  </div>
                  <p className="type-subheading shrink-0 tabular">{money(p.dailyBudget, currency)}<span className="type-note text-ink-2"> a day</span></p>
                </li>
              ))}
              {platforms.length > 1 && (
                <li className="flex items-baseline justify-between gap-4 py-3.5"><span className="text-ink-2">In total</span><span className="type-subheading tabular">{money(dailyTotal, currency)}<span className="type-note text-ink-2"> a day</span></span></li>
              )}
            </ul>
          ) : <p className="mt-2 text-ink-2">Your answers took every platform out, so there is nothing to publish.</p>}
          {Object.keys(result.answers).length > 0 && canEdit && <Button variant="ghost" size="sm" className="-ml-3 mt-2" loading={checking} onClick={() => void check(true)}>Forget my answers and check again</Button>}
        </section>

        <section>
          <h2 className="type-heading">{fixes.length ? "Fixed for you" : "Nothing needed fixing"}</h2>
          {fixes.length ? <Fixes fixes={fixes} /> : <p className="mt-2 text-ink-2">Every ad already fits the rules of {platforms.length === 1 ? PLATFORM_NAMES[platforms[0]!.platform] : "every platform"}: text lengths, shapes, links and budgets.</p>}
          {notes.length > 0 && (
            <div className="mt-8">
              <h2 className="type-heading">Good to know</h2>
              <ul className="mt-2 flex flex-col gap-2 text-ink-2">{notes.map((n) => <li key={n.text}>{n.text}</li>)}</ul>
            </div>
          )}
        </section>
      </div>

      <div className="flex-1" />
      <StickyActionBar
        action={<Button variant="primary" size="lg" disabled={!canEdit || !result.ready} loading={sending || (checking && !sending)} loadingLabel={sending ? "Publishing" : "Checking"} onClick={() => void publish()}>{platforms.length ? `Publish to ${plural(platforms.length, "platform")}` : "Publish"}</Button>}
        secondary={<Button asChild size="lg" variant="ghost" className="max-md:hidden"><Link href={routes.campaignAds(campaign.id)}>Back to the ads</Link></Button>}
      >
        <p className="type-subheading">{money(dailyTotal, currency)} a day on {plural(platforms.length, "platform")}</p>
        <p className="type-note text-ink-2">{!canEdit ? "Only an editor can publish." : questions.length ? "Answer the questions above first." : demo ? "Simulated accounts, so no money is spent." : "Everything is created paused first, then switched on."}</p>
      </StickyActionBar>
    </div>
  );
}

/** Asked once for the whole campaign, so no platform's mark belongs next to it. */
const SHARED = /\|(campaign\.specialCategories|campaign\.advertiserLegalName|ad\.link)$/;

function Ask({ question: q, campaignId, runId, disabled, onAnswered }: { question: Question; campaignId: string; runId: string; disabled: boolean; onAnswered: (r: PreflightResult) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const send = async (value: string) => {
    setPicked(value);
    setWrong(null);
    const answer = await answerQuestion({ campaignId, runId, questionId: q.id, value }).catch(() => null);
    if (answer?.ok) return onAnswered(answer.data);
    setPicked(null);
    const message = answer ? answer.error.message : OFFLINE;
    if (q.input) setWrong(message); else toast.bad(message, { id: "answer" });
  };
  return (
    <div>
      <div className="flex items-start gap-3">
        {!SHARED.test(q.id) && <PlatformMark platform={q.platform} size={22} className="mt-0.5" />}
        <div className="min-w-0">
          <h2 className="type-heading">{q.text}</h2>
          {q.detail && <p className="mt-1 text-ink-2">{q.detail}</p>}
          <p role="status" className="sr-only">{picked !== null && "Checking again with your answer"}</p>
        </div>
      </div>
      {q.input && (
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void send(typed.trim()); else setWrong("Type an answer first."); }}>
          <div className="min-w-0 flex-1 basis-64"><Field label={q.input.label} error={wrong ?? undefined}><Input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode={q.input.kind === "url" ? "url" : "text"} disabled={disabled} /></Field></div>
          <Button type="submit" variant="primary" loading={picked !== null && picked === typed.trim()} disabled={disabled}>Save</Button>
        </form>
      )}
      {q.options.length > 0 && <ChoiceCards aria-label={q.text} className="mt-4" columns={q.options.length > 3 ? 2 : 1} options={q.options.map((o) => ({ value: o.value, title: o.label, reason: o.detail ?? undefined }))} value={picked} disabled={disabled || picked !== null} onChange={(v) => void send(v)} />}
      {picked !== null && !q.input && <p className="type-note mt-3 flex items-center gap-2 text-ink-2"><WorkingMark className="text-[12px] text-accent-ink" />Checking again with your answer.</p>}
      {q.href && picked === null && <Button asChild variant="ghost" size="sm" className="-ml-3 mt-2"><Link href={q.href.to}>{q.href.label}</Link></Button>}
    </div>
  );
}

const SHOWN = 5;
function Fixes({ fixes }: { fixes: Fix[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? fixes : fixes.slice(0, SHOWN);
  return (
    <>
      <ul className="mt-3 flex flex-col gap-4">{shown.map((f) => <FixLine key={f.id} fix={f} />)}</ul>
      {fixes.length > SHOWN && <Button variant="ghost" size="sm" className="-ml-3 mt-3" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${fixes.length - SHOWN} more`}</Button>}
    </>
  );
}

function FixLine({ fix }: { fix: Fix }) {
  const [open, setOpen] = useState(false);
  const changes = fix.ads.length ? fix.ads.filter((a) => a.before || a.after) : fix.before || fix.after ? [{ id: "all", name: "", before: fix.before, after: fix.after }] : [];
  return (
    <li className="flex items-start gap-3">
      <ToneShape tone="good" className="mt-[5px]" />
      <div className="min-w-0 flex-1">
        <p>{fix.label}{fix.ads.length > 1 && <span className="text-ink-2"> In {plural(fix.ads.length, "ad")}.</span>}</p>
        {changes.length > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="type-note rounded-[4px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink">{open ? "Hide the change" : "See the change"}</button>}
        {open && (
          <ul className="mt-2 flex flex-col gap-3 border-l-2 border-line-strong pl-3.5 animate-fade-in">
            {changes.map((c) => (
              <li key={c.id} className="type-note">
                {c.name && <p className="font-[580]">{c.name}</p>}
                {c.before && <p className={cn("text-ink-2", c.after && "line-through decoration-ink-3")}>{c.before}</p>}
                {c.after && <p>{c.after}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
