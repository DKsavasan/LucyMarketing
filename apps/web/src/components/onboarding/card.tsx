"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, cn, ProgressLine, retint, toast } from "@marketone/ui";
import { confirmCard, rescanBrand } from "@/server/brand/actions.ts";
import type { BrandView } from "@/server/brand/view.ts";
import { Found, nowDoing, shareDone } from "../brand/activity.tsx";
import { BrandLineup } from "../brand/brand-lineup.tsx";
import { EditBrand, Line, Lines, OtherChecks, Row, useField, Words } from "../brand/edit.tsx";
import { FactList } from "../brand/facts.tsx";
import { useBrandLive, useSave } from "../brand/hooks.ts";
import { Colors, LogoPicker } from "../brand/look.tsx";
import { ProductList } from "../brand/products.tsx";
import { count, primaryOf } from "../brand/words.ts";
import { Body, Foot } from "./foot.tsx";
import { stepHref } from "./steps.ts";

const LINK = "text-ink underline decoration-line-strong underline-offset-4";
/** The brand filling in while the website is read, then one question: does it look right? */
export function Card({ view, canEdit, currency }: { view: BrandView; canEdit: boolean; currency: string }) {
  const router = useRouter();
  const scanning = view.status === "scanning";
  const ready = view.cardReady || !scanning;
  useBrandLive(view.id, scanning);

  // Once, when the colours arrive. A page opened later already wears them, and then nothing moves
  const main = primaryOf(view.card);
  const worn = useRef<string | null>(null);
  useEffect(() => { if (main && worn.current !== main) { worn.current = main; retint(main); } }, [main]);

  const { tell, busy: reading } = useSave();
  const [busy, setBusy] = useState(false);
  const [moving, move] = useTransition();
  const agree = async () => {
    setBusy(true);
    const r = await confirmCard({});
    setBusy(false);
    if (!r.ok) return toast.bad(r.error.message);
    move(() => router.push(stepHref("questions")));
  };
  const doing = nowDoing(view.progress), told = view.described !== null, saying = told ? "Reading what you told us" : `Reading ${view.host}`;
  return (
    <EditBrand view={view} canEdit={canEdit}>
      <Body className="pb-14 pt-6 md:pt-9">
        <div className="grid items-end gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0">
            <div className={cn("type-display", !ready && "text-ink-2")}><Line className="[&>*]:pb-[0.14em]" field="card.name" value={view.name} label="Your name" required maxLength={120} /></div>
            <div className="mt-4 max-w-[44ch] text-xl leading-[1.35] font-[480]"><Line field="card.oneLiner" value={view.card.oneLiner} label="What you do, in one sentence" multiline required maxLength={400} placeholder="Say in one sentence what you sell and who it is for" /></div>
          </div>
          <div className="min-w-0 self-end pb-1">
            {scanning ? (
              <div><ProgressLine value={shareDone(view.progress, "scan")} label={saying} /><p className="mt-2.5 text-ink-2" aria-live="polite">{doing ?? saying}</p></div>
            ) : view.status === "failed" ? (
              <p className="text-ink-2">Fill in what you know below, or {told ? <Link href={stepHref("website")} className={LINK}>change what you told us</Link> : <><Link href={stepHref("website")} className={LINK}>try another address</Link>, or <Link href={`${stepHref("website")}&without`} className={LINK}>tell us what you do</Link> instead</>}.</p>
            ) : told ? (
              <p className="text-ink-2">Made from <Link href={stepHref("website")} className={LINK}>what you told us</Link>. Tap any line to change it.</p>
            ) : (
              <p className="text-ink-2">Read from <a href={view.url ?? undefined} target="_blank" rel="noreferrer noopener" className={LINK}>{view.host}</a>. Tap any line to change it.</p>
            )}
          </div>
        </div>
        {!scanning && view.reason && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-panel bg-warn-soft px-4 py-3 text-warn-ink">
            <p className="max-w-reading flex-1 basis-72">{view.reason}</p><Button size="sm" loading={reading} onClick={() => void tell(rescanBrand({}))}>{told ? "Try again" : "Read it again"}</Button>
          </div>
        )}
        <div className="mt-8"><BrandLineup view={view} height={384} scanning={scanning} /></div>
        {!ready ? <Found lines={view.progress} working className="mt-9 max-w-reading" /> : <Sheet view={view} currency={currency} />}
      </Body>
      <Foot
        action={<Button variant="primary" size="lg" disabled={!ready || !canEdit} loading={busy || moving} loadingLabel="Saving" onClick={() => void agree()}>Looks right</Button>}
      >
        <p className="text-ink-2" aria-live="polite">{!ready ? "This usually takes under a minute." : scanning ? (doing ?? "Still collecting products and proof") : view.toCheck.length ? `${count(view.toCheck.length, "line is", "lines are")} worth a second look.` : `${count(view.products.length + view.offers.length, "product")} and ${count(view.facts.length, "fact")} ready for your ads.`}</p>
      </Foot>
    </EditBrand>
  );
}

function Sheet({ view, currency }: { view: BrandView; currency: string }) {
  const save = { who: useField("card.whoItsFor"), words: useField("card.voice.adjectives"), apart: useField("positioning.differentiators") };
  const items = [...view.products, ...view.offers];
  return (
    <div className="mt-10">
      <Row label="What you sell" field="card.whatTheySell"><Line field="card.whatTheySell" value={view.card.whatTheySell} label="What you sell" multiline /></Row>
      <Row label="Who it is for" field="card.whoItsFor"><Words items={view.card.whoItsFor} onSave={save.who} label="Who it is for" add="Add a group" /></Row>
      <Row label="What sets you apart" field="positioning.differentiators"><Lines items={view.positioning?.differentiators ?? []} onSave={save.apart} label="What sets you apart" add="Add a reason to pick you" /></Row>
      <Row label="How you sound" field="card.voice.adjectives" fields={["card.voice.summary"]}>
        <Words items={view.card.voice.adjectives} onSave={save.words} label="How you sound" add="Add a word" max={5} maxLength={40} />
        <div className="mt-2 text-ink-2"><Line field="card.voice.summary" value={view.card.voice.summary} label="How you sound, in a sentence" multiline /></div>
      </Row>
      <Row label="Colours" field="card.colors" wide><Colors view={view} /></Row>
      <Row label="Logo" field="card.logoAssetId"><LogoPicker view={view} /></Row>
      <Row label="Products and prices"><ProductList items={items} currency={currency} limit={4} /></Row>
      <Row label="Proof" hint="Ads only claim what is listed here"><FactList facts={view.facts} limit={4} filters={false} /></Row>
      <OtherChecks shown={["What you sell", "Who it is for", "How you sound", "Colours", "Logo"]} />
    </div>
  );
}
