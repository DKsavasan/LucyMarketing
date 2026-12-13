"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import type { Platform } from "@marketone/core";
import { Button, ChoiceCards, cn, DemoBadge, ErrorState, Field, Input, Lineup, money, PageHeader, PLATFORM_NAMES, PlatformMark, toast, ToneShape, useDates, WorkingMark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { answerQuestion, preflight } from "@/server/publish/actions.ts";
import type { Fix, PreflightResult, PublishView, Question } from "@/server/publish/types.ts";
import { CountryPicker } from "../plan/country-picker.tsx";
import { type Accounts, Connect } from "./connect.tsx";
import { Crumbs } from "./launch.tsx";
import { isConnect, openCheck } from "./open-check.ts";
import { Standings } from "./picture.tsx";
import { type LaunchPictures, pictureOf } from "./pictures.ts";
import { listOf, OFFLINE, plural, totalLine, whenLine } from "./words.ts";

/** The last look before anything leaves the app: the ads on one line, what each platform gets a day, and one button. The rules are checked again every time the page opens. */
export function Check({ view, pictures, accounts, onPublish }: { view: PublishView; pictures: LaunchPictures; /** For connecting an ad account right here. Null when they could not be read. */ accounts: Accounts | null; onPublish: (result: PreflightResult) => Promise<void> }) {
  const { campaign, canEdit } = view;
  const [result, setResult] = useState<PreflightResult | null>(view.preflight);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(canEdit), dates = useDates();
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

  const crumbs = <Crumbs campaign={campaign} />;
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
        <PageHeader breadcrumb={crumbs} title="Getting your ads ready" description="Lucy holds every ad against the rules of each platform. This takes a few seconds." />
        <Lineup mode="loading" height={170} label="Checking the ads" />
      </div>
    );
  }

  const { platforms, questions, fixes, notes, currency, dailyTotal } = result;
  const demo = platforms.length > 0 && platforms.every((p) => p.mode === "demo");
  const lanes = platforms.map((p) => ({ ...p, ids: (pictures.planned[p.platform] ?? []).slice(0, p.ads), fixes: fixes.filter((f) => f.platform === p.platform) }));
  const count = new Set(lanes.flatMap((l) => l.ids)).size || Math.max(0, ...platforms.map((p) => p.ads));
  const { missing, out, daily } = openCheck(result);
  const title = missing.length ? `Connect ${listOf(missing.map((p) => PLATFORM_NAMES[p]))} to publish` : questions.length ? (questions.length === 1 ? "One question before this goes out" : `${plural(questions.length, "question")} before this goes out`)
    : platforms.length ? (count === 1 ? "1 ad is ready" : `${count} ads are ready`) : "Every platform has been left out";
  const publish = async () => { setSending(true); await onPublish(result); setSending(false); };
  const grid = "grid grid-cols-1 gap-x-7 md:grid-cols-[repeat(var(--n),minmax(0,1fr))]";

  return (
    <div className="flex flex-1 flex-col [--H:112px] md:[--H:clamp(104px,min(calc(62vw/max(var(--n),3)),30dvh),230px)]" style={{ "--n": Math.max(1, lanes.length) } as CSSProperties}>
      {crumbs}
      <h1 className="type-verdict mt-2.5">{title}</h1>
      <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-lg text-ink-2">{campaign.name.replace(/[.,]+$/, "")}. {whenLine(campaign, 0, currency, dates)}{demo && <DemoBadge title="These are simulated ad accounts, so nothing is really spent" />}</p>

      {questions.length > 0 && (
        <section aria-label="Questions" className="mt-9 flex max-w-reading flex-col gap-9">
          {questions.map((q) => <Ask key={q.id} question={q} campaignId={campaign.id} runId={result.runId} disabled={!canEdit} accounts={accounts} onConnected={() => void check()} onAnswered={setResult} />)}
        </section>
      )}

      {lanes.length > 0 ? (
        <div className={cn(grid, "relative mt-9 gap-y-9 md:mt-[5dvh]")}>
          {lanes.map((l) => (
            <section key={l.platform} aria-label={PLATFORM_NAMES[l.platform]} className="min-w-0">
              {l.ids.length > 0 && <Standings ads={l.ids.map((id) => ({ key: id, picture: pictureOf(pictures, id, l.platform) }))} nameOf={(a) => `ad-${l.platform}-${a.key}`} />}
              <div className="border-t-2 border-ink pt-4 md:border-0 md:pt-[18px]">
                <p className="flex items-center gap-2.5"><PlatformMark platform={l.platform} size={24} decorative /><span className="type-subheading">{PLATFORM_NAMES[l.platform]}</span></p>
                <p className="mt-3"><span className="type-figure tabular text-3xl">{money(l.dailyBudget, currency)}</span><span className="text-ink-2"> a day</span></p>
                <p className="type-note mt-1.5 truncate text-ink-2">{plural(l.ads, "ad")}{l.accountName && ` on ${l.accountName}`}</p>
              </div>
            </section>
          ))}
          {lanes.some((l) => l.ids.length > 0) && <span aria-hidden className="absolute -right-8 left-0 hidden h-[2px] bg-ink md:block xl:-right-10" style={{ top: "var(--H)" }} />}
        </div>
      ) : out && <p className="mt-4 text-ink-2">Your answers took every platform out, so there is nothing to publish.</p>}

      {lanes.length > 0 && (
        <section className="mt-10 md:mt-[4.4dvh]">
          <h2 className="type-heading">{fixes.length ? `Lucy made every ad fit ${lanes.length === 1 ? "the platform" : "its platform"}` : "Every ad already fits"}</h2>
          {fixes.length ? (
            <div className={cn(grid, "mt-4 gap-y-6")}>{lanes.map((l) => <div key={l.platform} className="min-w-0"><Fixes fixes={l.fixes} platform={lanes.length > 1 ? l.platform : null} /></div>)}</div>
          ) : <p className="mt-1.5 text-ink-2">Text lengths, shapes, links and budgets are all inside the rules.</p>}
        </section>
      )}
      {notes.length > 0 && !out && (
        <section className="mt-9 max-w-reading">
          <h2 className="type-heading">Good to know</h2>
          <ul className="mt-2 flex flex-col gap-2 text-ink-2">{notes.map((n, i) => <li key={i}>{n.text}</li>)}</ul>
        </section>
      )}
      {Object.keys(result.answers).length > 0 && canEdit && !out && <Button variant="ghost" size="sm" className="-ml-3 mt-5 self-start" loading={checking} onClick={() => void check(true)}>Forget my answers and check again</Button>}

      <div className="min-h-9 flex-1" />
      <div data-action-bar className="sticky bottom-[var(--tab-bar,0px)] z-30 -mx-4 -mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 bg-ground px-4 py-4 shadow-[0_-1px_0_var(--line)] md:-mx-8 md:-mb-10 md:px-8 md:py-5 xl:-mx-10 xl:px-10">
        <div className="min-w-0 flex-1 basis-60">
          {!out && <p className="type-title tabular md:type-verdict">{money(daily, currency)} a day</p>}
          <p className="mt-1 text-ink-2 max-md:type-note">{!canEdit ? "Only an editor can publish." : out ? "Nothing goes out until a platform is back in." : missing.length ? `Nothing is spent until you press Publish.` : questions.length ? `Answer the ${questions.length === 1 ? "question" : "questions"} above first.` : `${totalLine(campaign, dailyTotal, currency, dates) || "Everything is created paused first, then switched on."} You can stop any time.`}</p>
        </div>
        {out && canEdit ? <Button variant="primary" size="lg" className="max-md:w-full" loading={checking} loadingLabel="Checking" onClick={() => void check(true)}>Forget my answers and check again</Button> : <Button variant={missing.length ? "quiet" : "primary"} size="lg" className="max-md:w-full md:h-[68px] md:rounded-panel md:px-10 md:text-[21px]" disabled={!canEdit || !result.ready} loading={sending || (checking && !sending)} loadingLabel={sending ? "Publishing" : "Checking"} onClick={() => void publish()}>{platforms.length > 1 ? `Publish to ${platforms.length} platforms` : platforms.length ? `Publish to ${PLATFORM_NAMES[platforms[0]!.platform]}` : "Publish"}</Button>}
      </div>
    </div>
  );
}

/** Asked once for the whole campaign, so no platform's mark belongs next to it. */
const SHARED = /\|(campaign\.specialCategories|campaign\.advertiserLegalName|ad\.link|targeting\.countries)$/;

function Ask({ question: q, campaignId, runId, disabled, accounts, onConnected, onAnswered }: { question: Question; campaignId: string; runId: string; disabled: boolean; accounts: Accounts | null; onConnected: () => void; onAnswered: (r: PreflightResult) => void }) {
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
  const here = isConnect(q) && accounts !== null && q.href !== null;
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
      {here && <Connect platform={q.platform} label={q.href!.label} accounts={accounts} disabled={disabled || picked !== null} onConnected={onConnected} />}
      {q.input?.kind === "countries" ? (
        <div className="mt-4"><CountryPicker label={q.input.label} suggested={q.input.suggested} disabled={disabled} onSave={async (countries) => {
          const answer = await answerQuestion({ campaignId, runId, questionId: q.id, value: countries.join(",") }).catch(() => null);
          if (answer?.ok) onAnswered(answer.data);
          return answer ? (answer.ok ? null : answer.error.message) : OFFLINE;
        }} /></div>
      ) : q.input && (
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void send(typed.trim()); else setWrong("Type an answer first."); }}>
          <div className="min-w-0 flex-1 basis-64"><Field label={q.input.label} error={wrong ?? undefined}><Input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode={q.input.kind === "url" ? "url" : "text"} disabled={disabled} /></Field></div>
          <Button type="submit" variant="primary" loading={picked !== null && picked === typed.trim()} disabled={disabled}>Save</Button>
        </form>
      )}
      {q.options.length > 0 && <ChoiceCards aria-label={q.text} className="mt-4" columns={q.options.length > 3 ? 2 : 1} options={q.options.map((o) => ({ value: o.value, title: o.label, reason: o.detail ?? undefined }))} value={picked} disabled={disabled || picked !== null} onChange={(v) => void send(v)} />}
      {picked !== null && !q.input && <p className="type-note mt-3 flex items-center gap-2 text-ink-2"><WorkingMark className="text-[12px] text-accent-ink" />Checking again with your answer.</p>}
      {q.href && !here && picked === null && <Button asChild variant="ghost" size="sm" className="-ml-3 mt-2"><Link href={q.href.to}>{q.href.label}</Link></Button>}
    </div>
  );
}

const SHOWN = 1;
function Fixes({ fixes, platform }: { fixes: Fix[]; platform: Platform | null }) {
  const [all, setAll] = useState(false);
  return (
    <>
      {platform && <h3 className="type-label mb-2 flex items-center gap-2 md:sr-only"><PlatformMark platform={platform} size={18} decorative />{PLATFORM_NAMES[platform]}</h3>}
      {fixes.length
        ? <ul className="flex flex-col gap-3">{(all ? fixes : fixes.slice(0, SHOWN)).map((f) => <FixLine key={f.id} fix={f} />)}</ul>
        : <p className="flex items-start gap-2.5 text-ink-2"><ToneShape tone="good" className="mt-[6px]" />Already fits</p>}
      {fixes.length > SHOWN && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="type-note mt-2.5 rounded-[4px] pl-6 text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink">{all ? "Show fewer" : `${fixes.length - SHOWN} more`}</button>}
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
