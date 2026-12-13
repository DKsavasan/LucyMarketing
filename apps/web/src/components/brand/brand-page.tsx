"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowsClockwise";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr/PencilSimple";
import { Button, cn, Combobox, ProgressLine, retint, Segmented, Select, Switch } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { editBrandField, rescanBrand, setPersonConsent } from "@/server/brand/actions.ts";
import type { BrandView } from "@/server/brand/view.ts";
import { nowDoing, shareDone } from "./activity.tsx";
import { AdStyle } from "./ad-style.tsx";
import { BrandLineup } from "./brand-lineup.tsx";
import { EditBrand, Line, Lines, OtherChecks, Row, useEditing, useField, Words } from "./edit.tsx";
import { FactList } from "./facts.tsx";
import { useBrandLive, useSave } from "./hooks.ts";
import { Colors, LogoPicker } from "./look.tsx";
import { Moodboard } from "./moodboard.tsx";
import { Photos } from "./photos.tsx";
import { ProductList } from "./products.tsx";
import { BUSINESS_MODELS, count, countryName, languageName, PRICE_TIERS, primaryOf, since } from "./words.ts";

const PARTS = [{ id: "business", label: "What you do" }, { id: "look", label: "Look" }, { id: "voice", label: "Voice" }, { id: "products", label: "Products and offers" }, { id: "facts", label: "Facts" }, { id: "people", label: "People" }, { id: "style", label: "How ads should feel" }, { id: "moodboard", label: "Mood board" }] as const;
type Place = { value: string; label: string };

/** Everything ads are made from, on one long sheet. Any line can be changed where it stands. */
export function BrandPage({ view, canEdit, currency, industries, places, languages }: { view: BrandView; canEdit: boolean; currency: string; industries: Place[]; places: Place[]; languages: Place[] }) {
  const scanning = view.status === "scanning";
  useBrandLive(view.id, scanning);
  const main = primaryOf(view.card);
  const worn = useRef(main);
  useEffect(() => { if (main && main !== worn.current) { worn.current = main; retint(main); } }, [main]);
  const router = useRouter();
  const { tell, busy } = useSave();
  const here = useSection();
  const people = view.card.people;
  const parts = PARTS.filter((p) => p.id !== "people" || people.length > 0);

  return (
    <EditBrand view={view} canEdit={canEdit}>
      <header className="pt-8">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <div className="min-w-0 flex-1 basis-[420px]">
            <h1 className="type-display"><Line className="[&>*]:pb-[0.14em]" field="card.name" value={view.name} label="Your name" required maxLength={120} /></h1>
            <div className="mt-3 max-w-[48ch] text-xl leading-[1.35] font-[480]"><Line field="card.oneLiner" value={view.card.oneLiner} label="What you do, in one sentence" multiline required maxLength={400} /></div>
          </div>
          <div className="flex min-w-0 flex-col gap-2.5 md:items-end">
            {scanning ? <div className="w-64"><ProgressLine value={shareDone(view.progress, "scan")} label={view.described ? "Reading what you told us" : `Reading ${view.host}`} note={nowDoing(view.progress) ?? (view.described ? "Writing your brand card" : `Reading ${view.host}`)} /></div> : (
              <>
                {canEdit && (view.described ? <Button icon={<PencilSimpleIcon />} onClick={() => router.push(`${routes.onboarding}?step=website`)}>Change what I told you</Button> : <Button icon={<ArrowsClockwiseIcon />} loading={busy} onClick={() => void tell(rescanBrand({}), "Reading your website again")}>Read my website again</Button>)}
                <p className="type-note text-ink-2" suppressHydrationWarning><a href={view.url ?? undefined} target="_blank" rel="noreferrer noopener" className="underline decoration-line-strong underline-offset-4 hover:text-ink">{view.host}</a>{view.described ? " is where your ads send people." : `${view.lastReadAt ? `, read ${since(view.lastReadAt)}` : ""}.`} What you changed here stays.</p>
              </>
            )}
          </div>
        </div>
        {!scanning && view.reason && <p className="mt-5 max-w-reading rounded-panel bg-warn-soft px-4 py-3 text-warn-ink">{view.reason}</p>}
        <div className="mt-8"><BrandLineup view={view} height={250} scanning={scanning} captions={false} /></div>
      </header>

      <div className="mt-4 grid gap-x-14 xl:grid-cols-[minmax(0,1fr)_152px]">
        <div className="min-w-0">
          <Business view={view} industries={industries} places={places} languages={languages} />
          <Part id="look" title="Look">
            <Row label="Colours" field="card.colors" hint="The main colour also sets the colour of this app" wide><Colors view={view} /></Row>
            <Row label="Logo" field="card.logoAssetId"><LogoPicker view={view} /></Row>
            <Row label="Fonts" field="card.fonts"><Fonts view={view} /></Row>
            <Row label="Photos" hint={view.photos.length ? `${count(view.photos.length, "photo")} ads can use` : undefined} wide><Photos view={view} /></Row>
            {view.design?.summary && <Row label="In a sentence" field="design.summary"><Line field="design.summary" value={view.design.summary} label="Your look in a sentence" multiline /></Row>}
          </Part>
          <Voice view={view} />
          <Part id="products" title="Products and offers">
            <Row label="Products"><ProductList items={view.products} currency={currency} /></Row>
            <Row label="Offers"><ProductList items={view.offers} currency={currency} noun="offer" adding="Add an offer" /></Row>
          </Part>
          <Part id="facts" title="Facts" note="Ads can only claim what is on this list. Each one keeps the page it came from."><div className="pt-5"><FactList facts={view.facts} /></div></Part>
          {people.length > 0 && <Part id="people" title="People" note="Nobody appears in an ad until you say they agreed."><People people={people} /></Part>}
          <Part id="style" title="How ads should feel"><AdStyle view={view} /></Part>
          <Part id="moodboard" title="Mood board"><Moodboard picks={view.settings.moodboard} /></Part>
        </div>
        <nav aria-label="On this page" className="sticky top-10 hidden self-start pt-11 xl:block">
          <ul className="flex flex-col">{parts.map((p) => <li key={p.id}><a href={`#${p.id}`} aria-current={here === p.id ? "true" : undefined} className={cn("type-label flex min-h-8 items-center gap-2.5", here === p.id ? "text-ink" : "text-ink-3 hover:text-ink")}><span aria-hidden className={cn("w-[7px] rounded-[2px] transition-[height,background-color] duration-220", here === p.id ? "h-4 bg-mark" : "h-2 bg-line-strong")} />{p.label}</a></li>)}</ul>
        </nav>
      </div>
    </EditBrand>
  );
}

function Part({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 pt-10 md:pt-12">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1"><h2 id={`${id}-title`} className="type-title">{title}</h2>{note && <p className="max-w-[52ch] text-ink-2">{note}</p>}</div>
      <div className={note ? "border-t border-line" : undefined}>{children}</div>
    </section>
  );
}

function Business({ view, industries, places, languages }: { view: BrandView; industries: Place[]; places: Place[]; languages: Place[] }) {
  const { canEdit } = useEditing();
  const { tell } = useSave();
  const { card, positioning: p } = view;
  const who = useField("card.whoItsFor"), apart = useField("positioning.differentiators"), busy = useField("positioning.seasonality");
  const put = (field: Parameters<typeof editBrandField>[0]["field"], value: unknown) => void tell(editBrandField({ field, value }));
  return (
    <Part id="business" title="What you do">
      <Row label="What you sell" field="card.whatTheySell"><Line field="card.whatTheySell" value={card.whatTheySell} label="What you sell" multiline /></Row>
      <Row label="Who it is for" field="card.whoItsFor"><Words items={card.whoItsFor} onSave={who} label="Who it is for" add="Add a group" /></Row>
      <Row label="Your promise" field="positioning.promise"><div className="text-lg font-[560]"><Line field="positioning.promise" value={p?.promise ?? ""} label="Your promise" multiline /></div></Row>
      <Row label="What sets you apart" field="positioning.differentiators"><Lines items={p?.differentiators ?? []} onSave={apart} label="What sets you apart" add="Add a reason to pick you" /></Row>
      <Row label="Where you sell" field="card.countries">
        {canEdit ? <Combobox multiple options={places} value={card.countries} onChange={(v) => put("card.countries", v)} placeholder="Add a country" aria-label="Where you sell" /> : <p>{card.countries.map(countryName).join(", ") || "Not set"}</p>}
      </Row>
      <Row label="Languages" field="card.languages">
        {canEdit ? <Combobox multiple options={languages} value={[...new Set(card.languages)]} onChange={(v) => put("card.languages", v)} placeholder="Add a language" aria-label="Languages" /> : <p>{[...new Set(card.languages)].map(languageName).join(", ") || "Not set"}</p>}
      </Row>
      <Row label="Kind of business" fields={["card.industry", "positioning.businessModel", "positioning.priceTier"]} wide>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-60 max-md:w-full"><Select aria-label="Industry" options={industries} value={card.industry} onChange={(v) => put("card.industry", v)} /></div>
            <div className="w-48 max-md:w-full"><Select aria-label="How you sell" options={BUSINESS_MODELS} value={p?.businessModel ?? "other"} onChange={(v) => put("positioning.businessModel", v)} /></div>
            <Segmented aria-label="Price level" options={PRICE_TIERS.filter((t) => t.value !== "unknown")} value={p?.priceTier ?? "unknown"} onChange={(v) => put("positioning.priceTier", v)} />
          </div>
        ) : <p>{[industries.find((i) => i.value === card.industry)?.label, BUSINESS_MODELS.find((b) => b.value === p?.businessModel)?.label, PRICE_TIERS.find((t) => t.value === p?.priceTier && t.value !== "unknown")?.label].filter(Boolean).join(", ")}</p>}
      </Row>
      <Row label="Busy times" field="positioning.seasonality"><Lines items={(p?.seasonality ?? []).map((s) => `${s.when}: ${s.why}`)} onSave={(next) => busy(next.map(busyTime))} label="Busy times" add="Add a busy time, such as December: gifts" empty="None known yet" /></Row>
      <OtherChecks shown={["What you sell", "Who it is for", "Countries", "Languages", "Colours", "Logo", "Fonts", "How you sound", "Industry"]} />
    </Part>
  );
}

const busyTime = (line: string) => { const at = line.indexOf(":"); return at < 1 ? { when: line.trim(), why: "Busy time" } : { when: line.slice(0, at).trim(), why: line.slice(at + 1).trim() || "Busy time" }; };

function Voice({ view }: { view: BrandView }) {
  const v = view.card.voice;
  const words = useField("card.voice.adjectives"), good = useField("card.voice.do"), bad = useField("card.voice.dont"), lines = useField("card.voice.examples");
  return (
    <Part id="voice" title="Voice">
      <Row label="In a few words" field="card.voice.adjectives"><Words items={v.adjectives} onSave={words} label="Your voice in a few words" add="Add a word" max={5} maxLength={40} /></Row>
      <Row label="How you sound" field="card.voice.summary"><Line field="card.voice.summary" value={v.summary} label="How you sound" multiline /></Row>
      <Row label="Lines that sound like you" field="card.voice.examples"><div className="text-lg font-[540]"><Lines items={[...new Set(v.examples)]} onSave={lines} label="Lines that sound like you" add="Add a line" /></div></Row>
      <Row label="Do" field="card.voice.do"><Lines items={[...new Set(v.do)]} onSave={good} label="Do" add="Add a rule" marker={<Mark good />} /></Row>
      <Row label="Do not" field="card.voice.dont"><Lines items={[...new Set(v.dont)]} onSave={bad} label="Do not" add="Add a rule" marker={<Mark />} /></Row>
    </Part>
  );
}
const Mark = ({ good }: { good?: boolean }) => <span aria-hidden className={cn("mt-[7px] size-[9px] shrink-0 rounded-[2.5px]", good ? "bg-good" : "rotate-45 bg-bad")} />;

function Fonts({ view }: { view: BrandView }) {
  const { canEdit } = useEditing();
  const save = useField("card.fonts");
  const { fonts } = view.card;
  return <Words items={[...new Set(fonts.map((f) => f.family))]} label="Fonts" add="Add a font" max={4} maxLength={80} empty={canEdit ? "No fonts found. Add the ones you use" : "No fonts found"} onSave={(next) => save(next.map((family, i) => fonts.find((f) => f.family === family) ?? { family, role: i === 0 ? "display" : "body", source: "unknown", fallback: null }))} />;
}

function People({ people }: { people: BrandView["card"]["people"] }) {
  const { canEdit } = useEditing();
  const { tell } = useSave();
  return (
    <ul>
      {people.filter((p, i) => people.findIndex((q) => q.name === p.name) === i).map((p) => (
        <li key={p.name} className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-b border-line py-4">
          <div><p className="font-[580]">{p.name}</p><p className="type-note text-ink-2">{p.role}</p></div>
          <Switch side="end" disabled={!canEdit} checked={Boolean(p.consent)} onChange={(consent) => void tell(setPersonConsent({ name: p.name, consent }), consent ? `${p.name} can appear in ads` : `${p.name} will not appear in ads`)} label="Agreed to be in ads" />
        </li>
      ))}
    </ul>
  );
}

/** Which part of the sheet is on screen, for the list at the side. The last part is short, so the end of the page counts as being there. */
function useSection(): string {
  const [here, setHere] = useState<string>(PARTS[0].id);
  useEffect(() => {
    const look = () => {
      const shown = PARTS.filter((p) => document.getElementById(p.id));
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const at = atEnd && window.scrollY > 0 ? shown.at(-1) : shown.findLast((p) => document.getElementById(p.id)!.getBoundingClientRect().top <= 96);
      setHere((at ?? PARTS[0]).id);
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => { window.removeEventListener("scroll", look); window.removeEventListener("resize", look); };
  }, []);
  return here;
}
