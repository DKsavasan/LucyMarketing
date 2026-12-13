"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, cn, PLATFORM_NAMES, PlatformMark, toast, ToneShape, useIsMobile, type Tone } from "@marketone/ui";
import type { Platform, Verdict } from "@marketone/core";
import type { ActionCard, Change } from "@/server/results/types.ts";
import { routes } from "@/lib/routes.ts";
import { applySuggestion, dismissSuggestion, undoChange } from "@/server/results/actions.ts";
import { agoWords, changesWords, didWords, roundMoney } from "./words.ts";

const SHOWN = 3;
const TONE: Record<ActionCard["severity"], Tone> = { good: "good", info: "accent", warn: "warn", urgent: "bad" };
type Phase = "applying" | "gone";

/**
 * Up to three moves, the most money first. One tap makes the change; the card then says what was done and offers the way back,
 * in the same place, so nobody has to look for it.
 */
export function Moves({ actions, more, changes, pictures, currency, canEdit, state, ended, paused }: { actions: ActionCard[]; more: ActionCard[]; changes: Change[]; pictures: Record<string, string>; currency: string; canEdit: boolean; state: Verdict["state"]; /** Everything on the page has finished, so nothing can be changed any more. */ ended: boolean; /** Nothing on the page is running now. */ paused: boolean }) {
  const router = useRouter();
  // A change that was still running when the page was opened is followed like one pressed here
  const [held, setHeld] = useState<{ card: ActionCard; at: number; phase: Phase }[]>(() => actions.flatMap((card, at) => (card.status === "applying" ? [{ card, at, phase: "applying" as const }] : [])));
  const [open, setOpen] = useState(false);

  const hold = (card: ActionCard, phase: Phase, at: number) => setHeld((h) => [...h.filter((x) => x.card.insightId !== card.insightId), { card, at, phase }]);
  const drop = (card: ActionCard) => setHeld((h) => h.filter((x) => x.card.insightId !== card.insightId));
  const all = [...actions, ...more], isHeld = (c: ActionCard) => held.some((h) => h.card.insightId === c.insightId);
  const failed = (c: ActionCard) => all.find((a) => a.insightId === c.insightId)?.status === "failed";

  // A card being changed keeps its place. Once the change is made it folds into one line above the rest, with the way back, and the next suggestion moves up
  const doneOf = (c: ActionCard) => changes.find((x) => x.actionId === c.actionId) ?? null;
  const acted = held.filter((h) => h.phase !== "gone").sort((a, b) => a.at - b.at), made = acted.flatMap((h) => doneOf(h.card) ?? []), busy = acted.filter((h) => !doneOf(h.card));
  const waiting = all.filter((a) => !isHeld(a)), room = Math.max(0, SHOWN - busy.length), left = waiting.length - room;
  const cards = waiting.slice(0, open ? undefined : room).map((card) => ({ card, busy: card.status === "applying" }));
  for (const h of busy) cards.splice(Math.min(h.at, cards.length), 0, { card: all.find((a) => a.insightId === h.card.insightId) ?? h.card, busy: !failed(h.card) });

  // On a phone that line may be off screen, so it is said where the thumb is too
  const phone = useIsMobile(), told = useRef(new Set<string>());
  useEffect(() => {
    for (const c of made) {
      if (told.current.has(c.actionId)) continue;
      told.current.add(c.actionId);
      if (phone) toast.good(didWords(c), c.canUndo ? { action: { label: "Undo", onClick: () => void putBack(c).then((ok) => ok && router.refresh()) } } : undefined);
    }
  });

  const apply = async (card: ActionCard, at: number) => {
    if (card.does === "open") { if (card.href) router.push(card.href); return; }
    if (!card.actionId) return;
    hold(card, "applying", at);
    const r = await applySuggestion({ actionId: card.actionId });
    if (!r.ok) { drop(card); toast.bad(r.error.message); }
    router.refresh();
  };
  const dismiss = async (card: ActionCard, at: number) => {
    hold(card, "gone", at);
    const r = await dismissSuggestion({ insightId: card.insightId });
    if (!r.ok) { drop(card); toast.bad(r.error.message); return; }
    toast.show("Put aside", { description: "It only comes back if much more money is at stake." });
    router.refresh();
  };

  const done = made.length > 0 && <div aria-live="polite" className="flex flex-col gap-3">{made.map((c) => <Done key={c.actionId} change={c} canEdit={canEdit} className="rounded-panel px-5 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]" />)}</div>;
  if (cards.length === 0) {
    if (ended && !done) return (
      <div>
        <p className="max-w-[62ch] text-lg">Nothing is running, so there is nothing to change. What these ads showed goes into your next campaign.</p>
        <div className="mt-4 flex flex-wrap gap-1.5"><Button asChild variant="primary"><Link href={routes.newCampaign}>Plan the next campaign</Link></Button><Button asChild variant="ghost"><Link href={routes.learning}>See what Lucy learned</Link></Button></div>
      </div>
    );
    if (paused && !done) return <p className="max-w-[62ch] text-lg">Nothing is being spent, so nothing needs changing. Suggestions come back once the ads run again.</p>;
    return done || (
      <p className="flex items-start gap-2.5 text-lg">
        <ToneShape tone={state === "early" || state === "off" ? "learning" : "good"} className="mt-[7px]" />
        <span className="max-w-[62ch]">{state === "early" ? "Leave everything as it is for now. Changing an ad this early starts its learning again." : state === "off" ? "No single change is safe to make yet. Lucy needs a few more results to see which part is the problem." : "Nothing needs changing right now. Lucy looks again every time new numbers come in."}</span>
      </p>
    );
  }
  const [lead, ...rest] = cards;
  const props = (c: (typeof cards)[number], at: number) => ({ ...c, currency, canEdit, picture: pictures[adOf(c.card) ?? ""] ?? null, onApply: () => void apply(c.card, at), onDismiss: () => void dismiss(c.card, at) });
  return (
    <div className="flex flex-col gap-3">
      {done}
      <div className={cn("grid gap-3", rest.length > 0 ? "lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" : "max-w-[820px]")}>
        <Move key={lead!.card.insightId} {...props(lead!, 0)} lead />
        {rest.length > 0 && <div className="flex min-w-0 flex-col gap-3">{rest.slice(0, 2).map((c, i) => <Move key={c.card.insightId} {...props(c, i + 1)} />)}</div>}
      </div>
      {rest.length > 2 && <div className="grid gap-3 lg:grid-cols-2">{rest.slice(2).map((c, i) => <Move key={c.card.insightId} {...props(c, i + 3)} />)}</div>}
      {left > 0 && <Button variant="ghost" size="sm" className="-ml-2.5 self-start" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show the top three only" : `${left} smaller ${left === 1 ? "suggestion" : "suggestions"}`}</Button>}
    </div>
  );
}

interface MoveProps { card: ActionCard; busy: boolean; lead?: boolean; currency: string; canEdit: boolean; picture: string | null; onApply: () => void; onDismiss: () => void }

function Move({ card, busy, lead = false, currency, canEdit, picture, onApply, onDismiss }: MoveProps) {
  const [open, setOpen] = useState(false);
  const stake = card.moneyAtStake !== null && card.moneyAtStake >= 1 ? roundMoney(Math.round(card.moneyAtStake), currency) : null;
  const marks = <Marks card={card} size={lead ? 26 : 20} />;
  const acts = canEdit && (
    <>
      {card.does !== "nothing" && card.actionLabel && (
        <Button variant={lead ? "primary" : "quiet"} size={lead ? "md" : "sm"} loading={busy} loadingLabel="Making the change" onClick={onApply}>{card.actionLabel}</Button>
      )}
      <Button variant="ghost" size={lead ? "md" : "sm"} className="text-ink-2" disabled={busy} onClick={onDismiss}>{card.does === "nothing" ? "Got it" : "Not now"}</Button>
    </>
  );
  const problem = card.status === "failed" && !busy && <p className="mt-2 text-bad-ink">{card.error ?? "That did not go through. Nothing was changed."}</p>;
  const proof = card.evidence.length > 0 && open && (
    <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-[repeat(auto-fit,minmax(120px,1fr))]">
      {card.evidence.map((e) => <div key={e.label}><dt className="type-note text-ink-2">{e.label}</dt><dd className="type-dense mt-0.5 text-[15px] font-[620]">{e.value}</dd></div>)}
    </dl>
  );
  const why = card.evidence.length > 0 && <Button variant="ghost" size={lead ? "md" : "sm"} className="text-ink-2" aria-expanded={open} onClick={() => setOpen(!open)}><span className="sm:hidden">{open ? "Hide" : "Why?"}</span><span className="max-sm:hidden">{open ? "Hide the numbers" : "Show me why"}</span></Button>;

  const money = stake && (
    <p className={cn("shrink-0", lead ? "flex items-baseline gap-2" : "text-right")}>
      <span className={cn("type-figure block", lead ? "text-[34px] sm:text-[40px]" : "text-[20px]")}>{stake}</span>
      <span className={cn("text-ink-2", lead ? "type-note" : "type-dense mt-1 block")}>at stake</span>
    </p>
  );

  if (lead) {
    return (
      <article className="flex min-w-0 flex-col rounded-panel bg-surface p-5 shadow-[0_0_0_1px_var(--line)] sm:p-6">
        <div className="flow-root flex-1 items-start gap-7 sm:flex">
          {picture && <div className="float-right mb-2 ml-4 w-[84px] sm:order-last sm:m-0 sm:flex sm:w-[168px] sm:shrink-0 sm:justify-end"><Picture src={picture} className="ml-auto max-h-[112px] sm:ml-0 sm:max-h-[264px]" /></div>}
          <div className="min-w-0 flex-1 self-stretch sm:flex sm:flex-col">
            <div className="mb-4 flex items-center justify-between gap-4 empty:hidden">{money}{!picture && marks}</div>
            <h3 className="type-heading max-w-[32ch] sm:text-balance">{card.what}</h3>
            <p className="mt-2 max-w-[52ch] text-ink-2">{card.why}</p>
            {problem}
            <div className="mt-auto hidden flex-wrap items-center gap-1.5 gap-x-1 pt-6 sm:flex">{acts}{why}</div>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-1.5 sm:hidden">{acts}{why}</div>
        {proof}
      </article>
    );
  }
  return (
    <article className="flex min-w-0 flex-col flex-1 justify-center rounded-panel bg-surface px-5 py-4 shadow-[0_0_0_1px_var(--line)]">
      <div className="flex items-start gap-4">
        {picture ? <div className="w-[60px] shrink-0"><Picture src={picture} className="max-h-[76px]" /></div> : <span className="mt-0.5 flex shrink-0">{marks}</span>}
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-[600] leading-snug">{card.what}</h3>
          <p className="type-note mt-1 text-ink-2">{card.why}</p>
        </div>
        {money}
      </div>
      {problem}
      <div className={cn("mt-3 flex flex-wrap items-center gap-1.5", picture && "sm:pl-[76px]")}>{acts}{why}</div>
      {proof}
    </article>
  );
}

const adOf = (c: ActionCard) => (c.payload && "adId" in c.payload ? c.payload.adId : c.payload?.type === "swap_ad" ? c.payload.rejectedAdId : c.adId);

/** The ad the card is about, whole, so nobody has to remember it by name. */
function Picture({ src, className }: { src: string; className?: string }) {
  return <img src={src} alt="" className={cn("h-auto w-auto max-w-full self-start rounded-media shadow-[0_0_0_1px_var(--line)]", className)} />;
}

function Marks({ card, size }: { card: ActionCard; size: number }) {
  const p = card.payload;
  if (p?.type === "move_budget" && p.from.platform !== p.to.platform) {
    return (
      <span role="img" aria-label={`From ${PLATFORM_NAMES[p.from.platform]} to ${PLATFORM_NAMES[p.to.platform]}`} className="flex items-center gap-1.5">
        <PlatformMark platform={p.from.platform} size={size} decorative />
        <svg aria-hidden viewBox="0 0 34 8" style={{ width: size * 1.2 }} className="text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M1 4h31M29 1l3 3-3 3" /></svg>
        <PlatformMark platform={p.to.platform} size={size} decorative />
      </span>
    );
  }
  const platform: Platform | null = card.platform ?? (p && "platform" in p ? p.platform : null);
  return platform ? <PlatformMark platform={platform} size={size} /> : size > 22 ? null : <ToneShape tone={TONE[card.severity]} className="mt-[3px] size-3.5" />;
}

/* ---------- What was done ---------- */

async function putBack(c: Change): Promise<boolean> {
  const r = await undoChange({ actionId: c.actionId });
  if (r.ok) toast.working("Putting it back", { id: `undo-${c.actionId}`, duration: 6000 }); else toast.bad(r.error.message);
  return r.ok;
}

/** A change that was made, by whom, and the way back. */
export function Done({ change: c, canEdit, className, when }: { change: Change; canEdit: boolean; className?: string; when?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const undone = c.status === "undone";
  const undo = async () => {
    setBusy(true);
    if (!(await putBack(c))) { setBusy(false); return; }
    router.refresh();
    setTimeout(() => setBusy(false), 15_000);
  };
  useEffect(() => { if (undone) toast.dismiss(`undo-${c.actionId}`); }, [undone, c.actionId]);
  const who = c.by === "autopilot" ? "Autopilot did this" : MADE.has(c.type ?? "") ? "Started by hand" : "Done by hand", made = !c.canUndo && !undone && c.href;
  return (
    <article className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2", className)}>
      <div className="flex min-w-0 flex-1 basis-60 gap-2.5">
        <ToneShape tone={undone ? "neutral" : "good"} className="mt-[5px]" />
        <div className="min-w-0">
          <p className={cn("font-[560]", undone && "text-ink-2")}>{undone ? `Undone: ${lower(didWords(c))}` : didWords(c)}</p>
          <p className="type-note text-ink-2">{[`${who}${when ? ` ${when}` : ""}.`, c.by === "autopilot" ? c.reason : null].filter(Boolean).join(" ")}</p>
        </div>
      </div>
      {canEdit && c.canUndo && !undone && <Button size="sm" variant="quiet" loading={busy} loadingLabel="Putting it back" onClick={() => void undo()}>Undo</Button>}
      {made && <Button asChild size="sm" variant="quiet"><Link href={made}>See it</Link></Button>}
    </article>
  );
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const MADE = new Set<string>(["make_variants", "refresh_creative", "regenerate_hook"]);
const RECENT = 2;
/** Every change lately, yours and Autopilot's. Autopilot's newest are always in view, because nobody saw them happen. */
export function Changes({ changes, canEdit, now, footer }: { changes: Change[]; canEdit: boolean; now: string; footer?: ReactNode }) {
  const pinned = changes.filter((c) => c.highlighted || (c.by === "autopilot" && c.status === "applied" && Date.parse(now) - Date.parse(c.appliedAt ?? now) < 2 * 86_400_000)).slice(0, RECENT);
  const [open, setOpen] = useState(false);
  const list = open ? changes : pinned;
  if (!changes.length) return footer ?? null;
  return (
    <div className="flex flex-col gap-1">
      {list.length > 0 && (
        <ul aria-label="Changes made lately" className="divide-y divide-line border-y border-line">
          {list.map((c) => <li key={c.actionId} className={cn("py-3", c.highlighted && "-mx-3 rounded-control bg-accent-soft px-3")}><Done change={c} canEdit={canEdit} when={agoWords(c.undoneAt ?? c.appliedAt, now)} /></li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {changes.length > pinned.length && <Button variant="ghost" size="sm" className="-ml-2.5" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide past changes" : pinned.length ? "All past changes" : changesWords(changes)}</Button>}
        {footer}
      </div>
    </div>
  );
}
