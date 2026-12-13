"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { Button, cn, DemoBadge, PlatformMark, platformColor, toast, WorkingMark } from "@marketone/ui";
import type { Platform } from "@marketone/core";
import { passOnboardingStep } from "@/server/brand/actions.ts";
import { connectDemo } from "@/server/brand/connection-actions.ts";
import type { ConnectionCard, SetupGuide } from "@/server/brand/connections.ts";
import { list } from "../brand/words.ts";
import { SetupSheet } from "../connections/setup-guide.tsx";
import { SignIn } from "../connections/sign-in.tsx";
import { Body, Foot } from "./foot.tsx";
import { stepHref } from "./steps.ts";

/** Each platform stands in the shape its ads take there. */
const SHAPE: Record<Platform, { w: number; t: number }> = { meta: { w: 0.62, t: 0.775 }, tiktok: { w: 0.5625, t: 1 }, snapchat: { w: 0.5625, t: 1 }, reddit: { w: 0.66, t: 0.66 }, x: { w: 0.72, t: 0.405 } };
const NUMBER = ["none", "one", "two", "three", "four", "five"];

/** All the places ads can run, standing on one line. Sign in to each, or to every sample account at once. */
export function Accounts({ cards, guides, canManage, brandName }: { cards: ConnectionCard[]; guides: SetupGuide[]; canManage: boolean; brandName: string }) {
  const router = useRouter();
  const [signingIn, setSigningIn] = useState<Platform | null>(null);
  const [settingUp, setSettingUp] = useState<Platform | null>(null);
  const [joining, setJoining] = useState<Platform[]>([]);
  const [busy, setBusy] = useState(false);
  const [moving, move] = useTransition();
  const [refreshing, refresh] = useTransition();
  const connected = cards.filter((c) => c.account), open = cards.filter((c) => !c.account), samples = open.filter((c) => c.mode === "demo"), all = open.length === 0;
  const guideOf = (p: Platform | null) => guides.find((g) => g.platform === p) ?? null;
  const cardOf = (p: Platform | null) => cards.find((c) => c.platform === p) ?? null;

  // One after another, so each is seen to arrive and one that fails does not hide the others
  const connectAll = async () => {
    let problem: string | null = null;
    setJoining(samples.map((c) => c.platform));
    for (const c of samples) {
      const r = await connectDemo({ platform: c.platform });
      if (!r.ok) problem = `${c.name}: ${r.error.message}`;
    }
    if (problem) toast.bad(problem);
    // Cleared together with the new page, otherwise the Connect buttons come back for a moment
    refresh(() => { router.refresh(); setJoining([]); });
  };
  const carryOn = async () => {
    setBusy(true);
    const r = await passOnboardingStep({ step: "setup" });
    setBusy(false);
    if (!r.ok) return toast.bad(r.error.message);
    move(() => router.push(stepHref("campaign")));
  };
  const working = joining.length > 0 || refreshing, going = busy || moving;
  const signIn = cardOf(signingIn), guide = guideOf(settingUp), guided = cardOf(settingUp);
  const sampleButton = samples.length > 1 && canManage && (
    <Button size="lg" variant={connected.length ? "quiet" : "primary"} loading={working} loadingLabel="Connecting" disabled={going} onClick={() => void connectAll()}>{samples.length === cards.length ? `Connect all ${NUMBER[cards.length] ?? cards.length}` : `Connect the other ${NUMBER[samples.length] ?? samples.length}`}</Button>
  );
  return (
    <>
      <Body className="pb-12 pt-7 md:pt-[5vh]">
        <h1 key={connected.length} className="type-display max-w-[17ch] animate-fade-in text-[clamp(38px,min(5.6vw,8.6dvh),76px)]">{all ? `All ${NUMBER[cards.length] ?? cards.length} are ready` : connected.length ? `${list(connected.map((c) => c.name), 5)} ${connected.length === 1 ? "is" : "are"} ready` : "Connect your ad accounts once"}</h1>
        <p className="mt-4 max-w-[58ch] text-lg text-ink-2">{all ? "We can now publish to them and read the results back." : connected.length ? "That is enough to begin. You can add the others at any time." : "Nothing is published and nothing is spent until you press Publish."}</p>
        <ul className="mt-9 grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 md:mt-[5dvh] md:grid-cols-5 md:gap-x-0 [--H:128px] md:[--H:clamp(150px,calc(50dvh-170px),290px)]">
          {cards.map((c) => <Account key={c.platform} card={c} working={joining.includes(c.platform) && !c.account} canManage={canManage} busy={working} onConnect={() => setSigningIn(c.platform)} onGuide={() => setSettingUp(c.platform)} />)}
        </ul>
        {!canManage && <p className="mt-6 text-ink-2">Only the owner or an admin can connect ad accounts.</p>}
      </Body>
      <Foot
        action={connected.length ? <Button size="lg" variant="primary" loading={going} loadingLabel="Opening" disabled={working} onClick={() => void carryOn()}>Make your first campaign</Button> : sampleButton || <Button size="lg" loading={going} loadingLabel="Opening" onClick={() => void carryOn()}>Connect later</Button>}
        secondary={connected.length ? sampleButton : sampleButton && <Button size="lg" variant="ghost" loading={going} loadingLabel="Opening" disabled={working} onClick={() => void carryOn()}>Connect later</Button>}
      >
        {cards.some((c) => c.mode === "demo") && <p className="text-ink-2 md:flex md:items-center md:gap-2.5"><DemoBadge /> These are sample accounts. Nothing is shared and no password is needed.</p>}
      </Foot>
      {signIn && <SignIn card={signIn} permissions={guideOf(signingIn)?.permissions ?? []} brandName={brandName} open onClose={() => setSigningIn(null)} />}
      {guide && guided && <SetupSheet guide={guide} card={guided} open onClose={() => setSettingUp(null)} onConnect={() => { setSettingUp(null); setSigningIn(guide.platform); }} />}
    </>
  );
}

function Account({ card: c, working, busy, canManage, onConnect, onGuide }: { card: ConnectionCard; working: boolean; busy: boolean; canManage: boolean; onConnect: () => void; onGuide: () => void }) {
  const { w, t } = SHAPE[c.platform], colour = platformColor(c.platform), on = c.account !== null;
  return (
    <li className="flex min-w-0 flex-col">
      <div className="flex items-end border-b-2 border-ink" style={{ height: "calc(var(--H) + 2px)" }}>
        <div className="relative flex max-w-[calc(100%-12px)] items-center justify-center overflow-hidden rounded-media rounded-b-[3px] transition-[background-color,box-shadow] duration-420 ease-settle"
          style={{ width: `calc(var(--H) * ${w})`, height: `calc(var(--H) * ${t})`, background: on ? `color-mix(in oklab, ${colour} 22%, var(--surface))` : "var(--surface)", boxShadow: `inset 0 0 0 1.5px ${on ? "transparent" : "var(--line-strong)"}` }}>
          <span className={cn("transition-[scale,opacity,filter] duration-420 ease-settle motion-reduce:transition-none", on ? "scale-100" : working ? "scale-90 opacity-80" : "scale-[.78] opacity-50 grayscale")}><PlatformMark platform={c.platform} size={64} decorative className={cn(c.platform === "x" && "max-md:scale-[.6]")} /></span>
          {on && <span aria-hidden className="absolute inset-x-0 bottom-0 h-1.5" style={{ background: colour }} />}
        </div>
      </div>
      <div className="flex flex-1 flex-col items-start pr-4 pt-3.5">
        <h2 className="type-heading">{c.name}</h2>
        {c.account ? (
          <><p className="mt-1 w-full truncate text-ink-2">{c.account.accountName}</p><p className="mt-1 flex items-center gap-1.5 font-[560] text-good-ink"><CheckIcon weight="bold" />Connected</p></>
        ) : working ? (
          <p className="mt-1.5 flex h-9 items-center gap-2 text-ink-2"><WorkingMark className="text-[12px] text-accent-ink" />Signing in</p>
        ) : (
          <>
            <Button className="mt-2.5" disabled={!canManage || busy} aria-label={`Connect ${c.name}`} onClick={onConnect}>Connect</Button>
            <button type="button" aria-label={`I don't have one for ${c.name}`} onClick={onGuide} className="type-note mt-2 rounded-[4px] text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">I don't have one</button>
            {c.recommendation.startHere && <p className="type-note mt-3 text-ink-2">{c.recommendation.reason}</p>}
          </>
        )}
      </div>
    </li>
  );
}
