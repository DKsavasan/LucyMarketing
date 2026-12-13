"use client";
import Link from "next/link";
import { useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree";
import { Button, cn, DemoBadge, Dialog, IconButton, Menu, PlatformMark, ToneShape, toast } from "@marketone/ui";
import type { Platform } from "@marketone/core";
import { disconnect, reconnect, skipPlatform } from "@/server/brand/connection-actions.ts";
import type { ConnectionCard, Issue, SetupGuide } from "@/server/brand/connections.ts";
import { useSave } from "../brand/hooks.ts";
import { count, list } from "../brand/words.ts";
import { ConnectedUntil, Details } from "./details.tsx";
import { SetupSheet } from "./setup-guide.tsx";
import { SignIn } from "./sign-in.tsx";

const needsYou = (c: ConnectionCard) => c.state === "expired" || c.state === "error" || c.state === "expiring" || c.issues.length > 0;
const blocked = (c: ConnectionCard) => c.state === "expired" || c.state === "error" || c.issues.some((i) => i.severity === "block");

/** One sentence says whether anything needs doing. Under it, the accounts, with the ones that need you first. */
export function ConnectionsPage({ cards, guides, canManage, brandName, waiting }: { cards: ConnectionCard[]; guides: SetupGuide[]; canManage: boolean; brandName: string; /** The campaign that could not be published without an account. */ waiting: { name: string; href: string } | null }) {
  const [signingIn, setSigningIn] = useState<Platform | null>(null);
  const [settingUp, setSettingUp] = useState<Platform | null>(null);
  const [leaving, setLeaving] = useState<ConnectionCard | null>(null);
  const connected = cards.filter((c) => c.account).sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)) || Number(blocked(b)) - Number(blocked(a)) || a.recommendation.rank - b.recommendation.rank);
  const open = cards.filter((c) => !c.account).sort((a, b) => Number(a.skipped) - Number(b.skipped) || a.recommendation.rank - b.recommendation.rank);
  const stopped = connected.filter(blocked), soon = connected.filter((c) => c.state === "expiring" && !blocked(c));
  const signIn = cards.find((c) => c.platform === signingIn), guide = guides.find((g) => g.platform === settingUp), guided = cards.find((c) => c.platform === settingUp);

  const headline = stopped.length ? `${list(stopped.map((c) => c.name))} cannot publish until you fix ${stopped.length === 1 && stopped[0]!.issues.length < 2 ? "one thing" : "a few things"}`
    : soon.length ? `Connect ${list(soon.map((c) => c.name))} again before the connection runs out`
      : connected.length === cards.length ? "All five platforms are ready to publish"
        : connected.length ? `${list(connected.map((c) => c.name), 5)} ${connected.length === 1 ? "is" : "are"} ready to publish`
          : "Connect an ad account to publish your first ad";
  return (
    <>
      <h1 className="type-verdict max-w-[26ch]">{headline}</h1>
      {!connected.length && <p className="mt-3 max-w-reading text-lg text-ink-2">Sign in on the platform's own page and pick an account. Nothing is spent until you press Publish.</p>}
      {waiting && (
        <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button asChild size="lg" variant={connected.length && !stopped.length ? "primary" : "quiet"}><Link href={waiting.href}>Back to publishing</Link></Button>
          <span className="min-w-0 text-ink-2">{waiting.name.replace(/[.,]+$/, "")} is waiting for you.</span>
        </p>
      )}

      {connected.length > 0 && (
        <section aria-label="Connected accounts" className="mt-9">
          <ul className="border-b border-line">{connected.map((c, i) => <Connected key={c.platform} card={c} permissions={guides.find((g) => g.platform === c.platform)?.permissions ?? []} canManage={canManage} first={i === 0 && needsYou(c)} onReconnect={() => setSigningIn(c.platform)} onGuide={() => setSettingUp(c.platform)} onDisconnect={() => setLeaving(c)} />)}</ul>
        </section>
      )}
      {open.length > 0 && (
        <section aria-labelledby="more" className={connected.length ? "pt-12" : "pt-9"}>
          {connected.length > 0 && <h2 id="more" className="type-title mb-3">{open.length === 1 ? "One more you could add" : "Others you could add"}</h2>}
          <ul className="border-b border-line">{open.map((c, i) => <NotConnected key={c.platform} card={c} lead={!connected.length && i === 0} canManage={canManage} onConnect={() => setSigningIn(c.platform)} onGuide={() => setSettingUp(c.platform)} />)}</ul>
        </section>
      )}
      {!canManage && <p className="mt-6 text-ink-2">Only admins can connect or change ad accounts. Ask the owner of this workspace.</p>}

      {signIn && <SignIn card={signIn} permissions={guides.find((g) => g.platform === signingIn)?.permissions ?? []} brandName={brandName} open onClose={() => setSigningIn(null)} />}
      {guide && guided && <SetupSheet guide={guide} card={guided} open onClose={() => setSettingUp(null)} onConnect={() => { setSettingUp(null); setSigningIn(guide.platform); }} />}
      <Disconnect card={leaving} onClose={() => setLeaving(null)} />
    </>
  );
}

const FIX: Record<Issue["fix"], string> = { reconnect: "Connect again", profile: "Choose a profile", pixel: "See how to fix it", page: "Choose a page", instagram: "Link Instagram", payment: "See how to add a card", other: "See what to do" };

function Connected({ card: c, permissions, canManage, first, onReconnect, onGuide, onDisconnect }: { card: ConnectionCard; permissions: string[]; canManage: boolean; first: boolean; onReconnect: () => void; onGuide: () => void; onDisconnect: () => void }) {
  const a = c.account!;
  const [open, setOpen] = useState(first);
  const { tell } = useSave();
  const [busy, setBusy] = useState(false);
  const again = async () => { setBusy(true); await tell(reconnect({ connectionId: a.id }), `${c.name} is connected again`); setBusy(false); };
  const late = c.state === "expired" || c.state === "expiring" || c.state === "error";
  const tone = blocked(c) ? "bad" : needsYou(c) ? "warn" : "good";
  const word = c.state === "expired" ? "Connection ran out" : c.state === "error" ? "Connection stopped working" : c.state === "expiring" ? `Runs out in ${count(a.daysLeft ?? 0, "day")}` : blocked(c) ? "Cannot publish yet" : c.issues.length ? "Working, with a warning" : "Ready to publish";
  return (
    <li className="border-t border-line py-5">
      <div className="flex items-start gap-4 md:gap-5">
        <PlatformMark platform={c.platform} size={44} decorative />
        <div className="grid min-w-0 flex-1 gap-x-10 gap-y-2 md:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] md:items-center">
          <div className="min-w-0"><h3 className="type-heading flex flex-wrap items-center gap-x-2.5 gap-y-1">{c.name}{c.mode === "demo" && <DemoBadge />}</h3><p className="truncate text-ink-2">{a.accountName}</p></div>
          <div className="min-w-0">
            <p className={cn("flex items-center gap-2 font-[580]", tone === "good" ? "text-good-ink" : tone === "warn" ? "text-warn-ink" : "text-bad-ink")}><ToneShape tone={tone} className="size-2.5" />{word}</p>
            {a.daysLeft !== null && !late && c.reconnectEveryDays ? <p className="type-note text-ink-2">Connect again by <ConnectedUntil account={a} />. We remind you before.</p> : !late && <p className="type-note text-ink-2">Stays connected until you disconnect it.</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {late && canManage && <Button variant={first ? "primary" : "quiet"} loading={busy} loadingLabel="Connecting" className="max-sm:hidden" onClick={() => void again()}>Connect again</Button>}
          <IconButton label={open ? `Hide ${c.name} details` : `Show ${c.name} details`} aria-expanded={open} onClick={() => setOpen(!open)}><CaretDownIcon className={cn("transition-transform", open && "rotate-180")} /></IconButton>
          <Menu align="end" trigger={<IconButton label={`More for ${c.name}`}><DotsThreeIcon weight="bold" /></IconButton>} items={[{ label: "Setup guide", onSelect: onGuide }, ...(canManage ? [{ label: "Sign in again", onSelect: onReconnect }, { type: "separator" as const }, { label: "Disconnect", danger: true, onSelect: onDisconnect }] : [])]} />
        </div>
      </div>
      {late && canManage && <Button block variant={first ? "primary" : "quiet"} loading={busy} loadingLabel="Connecting" className="mt-4 sm:hidden" onClick={() => void again()}>Connect again</Button>}
      {c.issues.filter((i) => !(late && i.fix === "reconnect")).length > 0 && (
        <ul className="mt-4 flex flex-col gap-2 md:ml-[64px]">
          {c.issues.filter((i) => !(late && i.fix === "reconnect")).map((i) => (
            <li key={i.key} className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-control px-3.5 py-2.5", i.severity === "block" ? "bg-bad-soft text-bad-ink" : "bg-warn-soft text-warn-ink")}>
              <p className="min-w-0 max-w-reading flex-1 basis-60">{i.message}</p>
              {canManage && <Button size="sm" onClick={() => (i.fix === "reconnect" ? void again() : i.fix === "profile" || i.fix === "page" || i.fix === "instagram" ? setOpen(true) : onGuide())}>{FIX[i.fix]}</Button>}
            </li>
          ))}
        </ul>
      )}
      {open && <div className="animate-fade-in pt-5 md:ml-[64px]"><Details card={c} canManage={canManage} permissions={permissions} className="lg:grid-cols-4" /></div>}
    </li>
  );
}

function NotConnected({ card: c, lead, canManage, onConnect, onGuide }: { card: ConnectionCard; lead: boolean; canManage: boolean; onConnect: () => void; onGuide: () => void }) {
  const { tell } = useSave();
  const started = c.setup && c.setup.done > 0 && c.setup.done < c.setup.total;
  return (
    <li className={cn("flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line", lead ? "py-6" : "py-4")}>
      <PlatformMark platform={c.platform} size={lead ? 44 : 32} decorative className={c.skipped ? "opacity-50" : undefined} />
      <div className="min-w-0 flex-1 basis-52">
        <h3 className={lead ? "type-heading" : "font-[600]"}>{c.name}</h3>
        <p className={cn("max-w-[64ch] text-ink-2", !lead && "type-note")}>{c.skipped ? "You said this one is not for you." : started ? `Setup started, ${c.setup!.done} of ${c.setup!.total} steps done.` : c.recommendation.reason}</p>
      </div>
      {c.skipped ? <Button size="sm" variant="ghost" onClick={() => void tell(skipPlatform({ platform: c.platform, skipped: false }))}>Show it again</Button> : (
        <div className="flex items-center gap-1.5 max-sm:w-full">
          <Button variant={lead ? "primary" : "quiet"} size={lead ? "lg" : "md"} disabled={!canManage} onClick={onConnect} className="max-sm:flex-1">Connect {c.name}</Button>
          <Menu align="end" trigger={<IconButton label={`More for ${c.name}`}><DotsThreeIcon weight="bold" /></IconButton>} items={[{ label: started ? "Carry on with setup" : "I don't have an account", hint: c.setup ? `About ${c.setup.minutes} minutes` : undefined, onSelect: onGuide }, { label: "Not for me", onSelect: () => void tell(skipPlatform({ platform: c.platform, skipped: true })) }]} />
        </div>
      )}
    </li>
  );
}

function Disconnect({ card, onClose }: { card: ConnectionCard | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const { tell } = useSave();
  if (!card?.account) return null;
  const go = async () => { setBusy(true); const r = await tell(disconnect({ connectionId: card.account!.id })); setBusy(false); if (r) { toast.good(`${card.name} disconnected`); onClose(); } };
  return (
    <Dialog open size="sm" onOpenChange={(o) => { if (!o) onClose(); }} title={`Disconnect ${card.name}?`} footer={<><Button onClick={onClose}>Keep it</Button><Button variant="danger" loading={busy} onClick={() => void go()}>Disconnect</Button></>}>
      <p className="py-1">You can no longer publish to {card.account.accountName} or read new numbers from it. Results you already have stay, and you can connect again at any time.</p>
    </Dialog>
  );
}
