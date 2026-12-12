"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { Button, cn, DemoBadge, PlatformMark, toast } from "@marketone/ui";
import type { Platform } from "@marketone/core";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { passOnboardingStep } from "@/server/brand/actions.ts";
import type { ConnectionCard, SetupGuide } from "@/server/brand/connections.ts";
import { count, list } from "../brand/words.ts";
import { Details } from "../connections/details.tsx";
import { SetupSheet } from "../connections/setup-guide.tsx";
import { SignIn } from "../connections/sign-in.tsx";
import { Body, Foot } from "./foot.tsx";
import { stepHref } from "./steps.ts";

/** The two platforms worth starting with, each with its reason. The other three are there, smaller. */
export function Accounts({ cards, guides, canManage, brandName }: { cards: ConnectionCard[]; guides: SetupGuide[]; canManage: boolean; brandName: string }) {
  const router = useRouter();
  const [signingIn, setSigningIn] = useState<Platform | null>(null);
  const [settingUp, setSettingUp] = useState<Platform | null>(null);
  const [busy, setBusy] = useState(false);
  const [moving, move] = useTransition();
  const ranked = [...cards].sort((a, b) => a.recommendation.rank - b.recommendation.rank);
  const first = ranked.filter((c) => c.recommendation.startHere), others = ranked.filter((c) => !c.recommendation.startHere);
  const connected = cards.filter((c) => c.account);
  const guideOf = (p: Platform | null) => guides.find((g) => g.platform === p) ?? null;
  const cardOf = (p: Platform | null) => cards.find((c) => c.platform === p) ?? null;

  const carryOn = async () => {
    setBusy(true);
    const r = await passOnboardingStep({ step: "setup" });
    setBusy(false);
    if (!r.ok) return toast.bad(r.error.message);
    move(() => router.push(stepHref("campaign")));
  };
  const signIn = cardOf(signingIn), guide = guideOf(settingUp), guided = cardOf(settingUp);
  return (
    <>
      <Body className="pb-14 pt-8 md:pt-[6vh]">
        <h1 className="type-display max-w-[19ch]">{connected.length ? `${list(connected.map((c) => c.name), 5)} ${connected.length === 1 ? "is" : "are"} ready` : `Start with ${list(first.map((c) => c.name))}`}</h1>
        <p className="mt-4 max-w-[62ch] text-lg text-ink-2">{connected.length && connected.length < 2 ? "One is enough to begin. A second one shows you where your money works harder." : `Connect the ad accounts ${PRODUCT_NAME} should use. Nothing is published and nothing is spent until you press Publish.`}</p>

        <ol className="mt-10 md:mt-12">
          {first.map((c, i) => (
            <li key={c.platform} className="grid gap-x-12 gap-y-5 border-t border-line py-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div className="flex min-w-0 items-start gap-5">
                <PlatformMark platform={c.platform} size={56} decorative className="max-md:hidden" /><PlatformMark platform={c.platform} size={40} decorative className="md:hidden" />
                <div className="min-w-0">
                  <h2 className="type-title flex flex-wrap items-center gap-x-3 gap-y-1">{c.name}{c.account && <span className="inline-flex items-center gap-1.5 text-base font-[560] tracking-normal text-good-ink"><CheckIcon weight="bold" />Connected</span>}{c.account && c.mode === "demo" && <DemoBadge />}</h2>
                  <p className="mt-1.5 max-w-[58ch] text-ink-2">{c.recommendation.reason}</p>
                </div>
              </div>
              {c.account ? null : (
                <div className="flex flex-wrap items-center gap-2 md:justify-end max-md:pl-[60px]">
                  <Button size="lg" variant={i === 0 && !connected.length ? "primary" : "quiet"} disabled={!canManage} onClick={() => setSigningIn(c.platform)}>Connect {c.name}</Button>
                  <Button size="lg" variant="ghost" onClick={() => setSettingUp(c.platform)}>I don't have an account</Button>
                </div>
              )}
              {c.account && <div className="md:col-span-2 md:pl-[76px]"><Details card={c} canManage={canManage} permissions={guideOf(c.platform)?.permissions} className="lg:grid-cols-4" /></div>}
            </li>
          ))}
        </ol>

        <section aria-labelledby="later" className="border-t border-line pt-7">
          <h2 id="later" className="type-subheading">These can wait</h2>
          <ul className="mt-2">
            {others.map((c, i) => (
              <li key={c.platform} className={cn("flex items-center gap-4 py-3.5", i > 0 && "border-t border-line")}>
                <PlatformMark platform={c.platform} size={28} decorative />
                <span className="min-w-0 flex-1"><span className="font-[580]">{c.name}</span><span className="type-note block text-ink-2 max-md:line-clamp-2">{c.account ? `${c.account.accountName}, ${c.account.currency}` : c.recommendation.reason}</span></span>
                {c.account ? <span className="flex shrink-0 items-center gap-1.5 font-[560] text-good-ink"><CheckIcon weight="bold" />Connected</span> : (
                  <span className="flex shrink-0 items-center gap-1"><Button size="sm" variant="ghost" className="max-sm:hidden" onClick={() => setSettingUp(c.platform)}>How to get an account</Button><Button size="sm" disabled={!canManage} onClick={() => setSigningIn(c.platform)}>Connect</Button></span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </Body>
      <Foot action={<Button size="lg" variant={connected.length ? "primary" : "quiet"} loading={busy || moving} loadingLabel="Opening" onClick={() => void carryOn()}>{connected.length ? "Make your first campaign" : "Connect later"}</Button>}>
        <p className="text-ink-2">{connected.length ? `${count(connected.length, "account")} connected. You can add the rest at any time.` : "You can make ads without an account. You need one to publish them."}</p>
      </Foot>
      {signIn && <SignIn card={signIn} permissions={guideOf(signingIn)?.permissions ?? []} brandName={brandName} open onClose={() => setSigningIn(null)} />}
      {guide && guided && <SetupSheet guide={guide} card={guided} open onClose={() => setSettingUp(null)} onConnect={() => { setSettingUp(null); setSigningIn(guide.platform); }} />}
    </>
  );
}
