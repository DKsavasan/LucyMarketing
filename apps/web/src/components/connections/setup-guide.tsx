"use client";
import { useState } from "react";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/ssr/ArrowSquareOut";
import { CopyIcon } from "@phosphor-icons/react/dist/ssr/Copy";
import { CreditCardIcon } from "@phosphor-icons/react/dist/ssr/CreditCard";
import { DeviceMobileIcon } from "@phosphor-icons/react/dist/ssr/DeviceMobile";
import { EnvelopeSimpleIcon } from "@phosphor-icons/react/dist/ssr/EnvelopeSimple";
import { IdentificationCardIcon } from "@phosphor-icons/react/dist/ssr/IdentificationCard";
import { Button, Checkbox, cn, PlatformMark, ProgressLine, Segmented, Sheet, toast } from "@marketone/ui";
import { markSetupStep, saveSetupAnswers } from "@/server/brand/connection-actions.ts";
import type { ConnectionCard, SetupGuide, SetupStep } from "@/server/brand/connections.ts";
import { useSave } from "../brand/hooks.ts";
import { count } from "../brand/words.ts";
import { WhereToFind } from "./details.tsx";
import { pixelSnippet } from "./looks.ts";

const NEEDS: Record<string, { icon: React.ReactNode; text: string }> = {
  phone: { icon: <DeviceMobileIcon />, text: "Your phone" }, code: { icon: <EnvelopeSimpleIcon />, text: "A code they send you" }, id: { icon: <IdentificationCardIcon />, text: "Business papers" }, card: { icon: <CreditCardIcon />, text: "A payment card" },
};

/** For someone who has no ad account yet: two or three questions, then only the steps that are left for them. */
export function SetupSheet({ guide: first, card, open, onClose, onConnect }: { guide: SetupGuide; card: ConnectionCard; open: boolean; onClose: () => void; onConnect: () => void }) {
  const { tell } = useSave();
  const [local, setLocal] = useState<SetupGuide | null>(null);
  const guide = local && !card.account ? local : first;
  const steps = guide.steps.filter((s) => s.key !== "connect");
  const left = steps.filter((s) => !s.done);
  const [opened, setOpened] = useState<string | null>(null);
  const current = opened ?? left[0]?.key ?? null;

  const answer = async (key: string, value: string) => {
    setLocal({ ...guide, questions: guide.questions.map((q) => (q.key === key ? { ...q, answer: value } : q)) });
    const r = await tell(saveSetupAnswers({ platform: guide.platform, answers: { [key]: value } }));
    if (r?.guide) setLocal(r.guide);
    setOpened(null);
  };
  const tick = async (step: SetupStep, done: boolean) => {
    setLocal({ ...guide, steps: guide.steps.map((s) => (s.key === step.key ? { ...s, done } : s)) });
    if (done) setOpened(null);
    const r = await tell(markSetupStep({ platform: guide.platform, step: step.key, done }));
    if (r?.guide) setLocal(r.guide); else setLocal(null);
  };
  return (
    <Sheet
      open={open} onOpenChange={(o) => { if (!o) onClose(); }} size="lg" title={<span className="flex items-center gap-2.5"><PlatformMark platform={guide.platform} size={26} decorative />Set up {guide.name}</span>} description={guide.intro}
      footer={card.account ? <Button variant="primary" size="lg" onClick={onClose}>Done</Button> : <><span className="type-note mr-auto text-ink-2 max-sm:mb-1">{left.length ? `${count(left.length, "step")} left, about ${guide.minutes} minutes in all` : "That is everything on their side."}</span><Button variant={left.length ? "quiet" : "primary"} size="lg" onClick={onConnect}>Connect {guide.name}</Button></>}
    >
      {!card.account && (
        <div className="flex flex-col gap-4 border-b border-line pb-6 pt-2">
          {guide.questions.map((q) => (
            <div key={q.key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <p className="flex-1 basis-56 font-[540]">{q.question}</p>
              <Segmented size="sm" aria-label={q.question} value={q.answer ?? ""} onChange={(v) => void answer(q.key, v)} options={q.options} />
            </div>
          ))}
        </div>
      )}
      <ProgressLine className="mt-6" value={steps.length ? (steps.length - left.length) / steps.length : 1} tone={left.length ? "accent" : "good"} label={`${steps.length - left.length} of ${steps.length} steps done`} note={card.account ? "Found on your account when you connected." : `${steps.length - left.length} of ${count(steps.length, "step")} done`} />
      <ol className="mt-4 flex flex-col">
        {steps.map((s) => {
          const isOpen = s.key === current && !s.done;
          return (
            <li key={s.key} className="border-t border-line first:border-t-0">
              <div className="flex items-start gap-3.5 py-3.5">
                <span className="flex h-6 items-center"><Checkbox checked={s.done} disabled={Boolean(card.account)} aria-label={`${s.title}, done`} onChange={(d) => void tick(s, d)} /></span>
                <div className="min-w-0 flex-1">
                  <button type="button" disabled={s.done} aria-expanded={isOpen} onClick={() => setOpened(s.key)} className={cn("w-full rounded-chip text-left leading-6", s.done ? "text-ink-3" : "font-[580]")}>{s.title}</button>
                  {isOpen && (
                    <div className="animate-fade-in pb-2">
                      <p className="mt-1 max-w-[60ch] text-ink-2">{s.detail}</p>
                      {s.key === "profile_id" && <div className="mt-4 max-w-[480px]"><WhereToFind /></div>}
                      {/^pixel_(other|install|wordpress)$/.test(s.key) && <Snippet code={pixelSnippet(guide.platform, card.account?.pixel?.id ?? "YOUR_PIXEL_ID")} />}
                      <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
                        {s.url && <Button asChild size="sm"><a href={s.url} target="_blank" rel="noreferrer noopener">Open {s.where ?? guide.name}<ArrowSquareOutIcon aria-label="in a new tab" /></a></Button>}
                        <Button size="sm" variant={s.url ? "ghost" : "quiet"} onClick={() => void tick(s, true)}>I have done this</Button>
                        {NEEDS[s.needs] && <span className="type-note flex items-center gap-1.5 text-ink-2 [&>svg]:size-4">{NEEDS[s.needs]!.icon}You need: {lower(NEEDS[s.needs]!.text)}</span>}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {guide.gotchas.length > 0 && (
        <section className="mt-6 border-t border-line pt-5">
          <h3 className="type-subheading">Good to know</h3>
          <dl className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">{guide.gotchas.map((g) => <div key={g.title}><dt className="font-[580]">{g.title}</dt><dd className="type-note mt-0.5 text-ink-2">{g.detail}</dd></div>)}</dl>
        </section>
      )}
    </Sheet>
  );
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function Snippet({ code }: { code: string }) {
  const copy = async () => { try { await navigator.clipboard.writeText(code); toast.good("Copied. Paste it before the closing head tag"); } catch { toast.bad("Copying did not work. Select the text and copy it yourself."); } };
  return (
    <div className="mt-3.5 overflow-hidden rounded-media bg-sunken shadow-[inset_0_0_0_1px_var(--line)]">
      <pre tabIndex={0} aria-label="Pixel code" className="max-h-36 overflow-auto whitespace-pre-wrap break-all p-3 font-mono text-xs leading-[1.5] text-ink-2">{code}</pre>
      <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2"><span className="type-note text-ink-2">{code.includes("YOUR_PIXEL_ID") ? "Put your own ID where it says YOUR_PIXEL_ID." : "Your ID is already in it."}</span><Button size="sm" icon={<CopyIcon />} onClick={() => void copy()}>Copy</Button></div>
    </div>
  );
}
