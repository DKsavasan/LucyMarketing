"use client";
import { useState } from "react";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { Button, cn, Combobox, Dialog, EditableText, EmptyState, Field, Input, ProgressLine, RangeSlider, Select, Textarea, toast } from "@marketone/ui";
import { refreshMarket, removePersona, removePhrase, savePersona, savePhrase } from "@/server/brand/actions.ts";
import type { BuyersView, PersonaView, PhraseView } from "@/server/brand/view.ts";
import { Found, hasRun, nowDoing, shareDone } from "./activity.tsx";
import { EditBrand, Words } from "./edit.tsx";
import { Source } from "./facts.tsx";
import { useBrandLive, useSave } from "./hooks.ts";
import { COUNTRIES } from "./places.ts";
import { count, list, placeName } from "./words.ts";

const KINDS = [{ value: "pain", label: "What bothers them" }, { value: "desire", label: "What they want" }, { value: "objection", label: "What holds them back" }, { value: "situation", label: "When it happens" }, { value: "phrase", label: "Other things they say" }] as const;
type Kind = (typeof KINDS)[number]["value"];
const FROM: Record<string, string> = { own_reviews: "Your reviews", review_site: "A review site", competitor_reviews: "A review of a competitor", community: "A public discussion", twin: "A simulated buyer", user: "Added by you" };

/** Who buys, one group at a time, and the words they use. Ads borrow the words. */
export function BuyersPage({ brandId, view, canEdit, countries }: { brandId: string; view: BuyersView; canEdit: boolean; countries: string[] }) {
  const working = view.status === "working";
  useBrandLive(brandId, working);
  const { tell, busy } = useSave();
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const person = view.personas.find((p) => p.id === chosen) ?? view.personas[0] ?? null;
  const heard = view.phrases.filter((p) => p.sourceType !== "twin").length;
  const add = canEdit ? <Button icon={<PlusIcon />} onClick={() => setAdding(true)}>Add a group</Button> : undefined;

  return (
    <Editable canEdit={canEdit}>
      {view.personas.length === 0 ? (
        working ? (
          <div className="pt-10"><h1 className="type-verdict">Listening to your buyers</h1><div className="mt-6 max-w-[420px]"><ProgressLine value={shareDone(view.progress, "market")} label="Listening to your buyers" note={nowDoing(view.progress)} /></div><Found lines={view.progress} working={false} className="mt-7" /></div>
        ) : (
          <EmptyState className="pt-14" title={hasRun(view.progress, "market") ? "We could not find enough about your buyers" : "No buyer groups yet"} action={canEdit && <Button variant="primary" loading={busy} onClick={() => void tell(refreshMarket({}), "Looking for your buyers")}>{hasRun(view.progress, "market") ? "Search again" : "Find my buyers"}</Button>} secondary={add}>We read public reviews and discussions about what you sell, then describe the people behind them in their own words.</EmptyState>
        )
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-x-12 gap-y-4 pt-8">
            <h1 className="type-verdict max-w-[30ch] flex-1 basis-[420px]">{heard ? `${count(view.personas.length, "group")} of people, and ${count(heard, "thing")} they really said` : `${count(view.personas.length, "group")} of people to talk to`}</h1>{add}
          </header>
          <div className="mt-8 grid gap-x-14 gap-y-8 lg:grid-cols-[288px_minmax(0,1fr)]">
            <div role="tablist" aria-label="Groups" aria-orientation="vertical" onKeyDown={(e) => {
              const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
              if (!step || !person) return;
              e.preventDefault();
              const next = view.personas[(view.personas.indexOf(person) + step + view.personas.length) % view.personas.length]!;
              setChosen(next.id); document.getElementById(`tab-${next.id}`)?.focus();
            }} className="scrollbar-none flex gap-2 max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 lg:flex-col lg:gap-0">
              {view.personas.map((p) => {
                const on = p.id === person?.id;
                return (
                  <button key={p.id} id={`tab-${p.id}`} type="button" role="tab" aria-selected={on} aria-controls="person" tabIndex={on ? 0 : -1} onClick={() => setChosen(p.id)} className={cn("relative rounded-control px-3.5 py-3 text-left max-lg:w-60 max-lg:shrink-0 lg:-ml-3.5", on ? "bg-accent-soft" : "hover:bg-ink/5")}>
                    <span className="block font-[620] leading-snug">{p.name}</span><span className={cn("type-note mt-0.5 line-clamp-2", on ? "text-ink" : "text-ink-2")}>{p.description}</span>
                  </button>
                );
              })}
            </div>
            {person && <Person key={person.id} person={person} canEdit={canEdit} />}
          </div>
        </>
      )}
      {(view.phrases.length > 0 || canEdit) && view.personas.length > 0 && <Phrases phrases={view.phrases} personas={view.personas} canEdit={canEdit} />}
      {adding && <AddGroup countries={countries} onClose={(id) => { setAdding(false); if (id) setChosen(id); }} />}
    </Editable>
  );
}
const NO_BRAND = { cardReady: true, status: "ready", edited: {}, toCheck: [] } as unknown as Parameters<typeof EditBrand>[0]["view"];
const Editable = ({ canEdit, children }: { canEdit: boolean; children: React.ReactNode }) => <EditBrand view={NO_BRAND} canEdit={canEdit}>{children}</EditBrand>;

const inputOf = (p: PersonaView) => ({ id: p.id, name: p.name, description: p.description, why: p.why, brief: p.brief, targeting: p.targeting });

function Person({ person: p, canEdit }: { person: PersonaView; canEdit: boolean }) {
  const { save, tell } = useSave();
  const put = async (change: { name?: string; description?: string; brief?: Partial<PersonaView["brief"]>; targeting?: Partial<PersonaView["targeting"]> }) => {
    const now = inputOf(p);
    await save(savePersona({ ...now, ...change, brief: { ...now.brief, ...change.brief }, targeting: { ...now.targeting, ...change.targeting } }));
  };
  const said = p.phrases.length ? p.phrases.map((x) => ({ id: x.id, text: x.text, url: x.sourceUrl, host: x.sourceHost })) : [];
  const t = p.targeting;
  return (
    <div id="person" role="tabpanel" aria-labelledby={`tab-${p.id}`} className="min-w-0 animate-fade-in">
      <h2 className="type-title"><EditableText className="[&>*]:pb-[0.14em]" value={p.name} label="Name of this group" required disabled={!canEdit} maxLength={160} onSave={(name) => put({ name })} /></h2>
      <div className="mt-1.5 max-w-reading text-lg text-ink-2"><EditableText value={p.description} label="Who they are" multiline required disabled={!canEdit} maxLength={400} onSave={(description) => put({ description })} /></div>
      {said.length > 0 && <blockquote className="mt-7 max-w-[34ch] text-balance border-l-[3px] border-mark pl-5 text-2xl font-[560] leading-[1.22] tracking-[-0.015em]">“{said[0]!.text}”<footer className="mt-1.5 text-base font-[400] tracking-normal"><Source url={said[0]!.url} host={said[0]!.host} /></footer></blockquote>}

      <dl className="mt-8">
        <Item label="When they need you"><EditableText value={p.brief.situation} label="When they need you" multiline required disabled={!canEdit} maxLength={600} onSave={(situation) => put({ brief: { situation } })} /></Item>
        <Item label="What they are trying to do"><EditableText value={p.brief.jobToBeDone} label="What they are trying to do" multiline required disabled={!canEdit} maxLength={400} onSave={(jobToBeDone) => put({ brief: { jobToBeDone } })} /></Item>
        <Item label="What a good result is"><EditableText value={p.brief.desiredResult} label="What a good result is" multiline required disabled={!canEdit} maxLength={400} onSave={(desiredResult) => put({ brief: { desiredResult } })} /></Item>
        <Item label="What bothers them"><Words items={p.brief.pains} onSave={(pains) => put({ brief: { pains } })} label="What bothers them" add="Add one" maxLength={300} /></Item>
        <Item label="What holds them back"><Words items={p.brief.objections} onSave={(objections) => put({ brief: { objections } })} label="What holds them back" add="Add one" maxLength={300} /></Item>
        <Item label="How ads reach them">
          <p>{[t.countries.length ? `In ${list(t.cities.length ? t.cities : t.countries.map(placeName))}` : null, `aged ${t.ageMin} to ${t.ageMax >= 65 ? "65 and over" : t.ageMax}`, t.genders.includes("all") || t.genders.length !== 1 ? null : t.genders[0] === "female" ? "women" : "men"].filter(Boolean).join(", ")}.</p>
          <div className="mt-3 flex max-w-reading flex-col gap-3.5">
            {canEdit && <AgeRange from={t.ageMin} to={t.ageMax} onSave={(ageMin, ageMax) => void tell(savePersona({ ...inputOf(p), targeting: { ...t, ageMin, ageMax } }))} />}
            <div><p className="type-note mb-1.5 text-ink-2">Interests</p><Words items={t.interests} onSave={(interests) => put({ targeting: { interests } })} label="Interests" add="Add an interest" max={30} maxLength={80} /></div>
            <div><p className="type-note mb-1.5 text-ink-2">Reddit communities</p><Words items={t.communities.map((c) => `r/${c.replace(/^r\//, "")}`)} onSave={(next) => put({ targeting: { communities: next.map((c) => c.replace(/^\/?r\//, "")) } })} label="Reddit communities" add="Add a community" max={30} maxLength={24} /></div>
          </div>
        </Item>
        {p.why && <Item label="Why we think so"><p className="text-ink-2">{p.why}</p></Item>}
      </dl>
      {canEdit && <Button size="sm" variant="ghost" className="-ml-2 mt-3 text-bad-ink" onClick={() => void tell(removePersona({ personaId: p.id }), `${p.name} removed`)}>Remove this group</Button>}
    </div>
  );
}
const Item = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="grid gap-x-8 gap-y-1 border-t border-line py-4 md:grid-cols-[176px_minmax(0,1fr)]"><dt className="text-ink-2">{label}</dt><dd className="min-w-0 max-w-reading">{children}</dd></div>;

function AgeRange({ from, to, onSave }: { from: number; to: number; onSave: (from: number, to: number) => void }) {
  const [v, setV] = useState<[number, number]>([from, to]);
  return <div className="max-w-[420px]"><p className="type-note text-ink-2">Age</p><RangeSlider aria-label="Age" min={18} max={65} minGap={3} value={v} onChange={setV} onCommit={([a, b]) => onSave(a, b)} showValue format={(n) => (n >= 65 ? "65+" : String(n))} /></div>;
}

function Phrases({ phrases, personas, canEdit }: { phrases: PhraseView[]; personas: PersonaView[]; canEdit: boolean }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [open, setOpen] = useState<PhraseView | "new" | null>(null);
  const [all, setAll] = useState(false);
  const kinds = KINDS.map((k) => ({ ...k, n: phrases.filter((p) => p.kind === k.value).length })).filter((k) => k.n > 0);
  const mine = kind ? phrases.filter((p) => p.kind === kind) : phrases, shown = all ? mine : mine.slice(0, 12);
  return (
    <section aria-labelledby="words" className="pb-6 pt-14">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3"><div><h2 id="words" className="type-title">In their words</h2><p className="mt-1.5 max-w-reading text-ink-2">Copied exactly, with names left out. Good ads sound like this list.</p></div>{canEdit && <Button icon={<PlusIcon />} onClick={() => setOpen("new")}>Add something you heard</Button>}</div>
      {kinds.length > 1 && (
        <div role="group" aria-label="Show" className="scrollbar-none mt-5 flex gap-1 overflow-x-auto max-md:-mx-4 max-md:px-4">
          {[{ value: null, label: "Everything", n: phrases.length }, ...kinds].map((k) => <button key={k.label} type="button" aria-pressed={kind === k.value} onClick={() => { setKind(k.value); setAll(false); }} className={cn("h-9 shrink-0 rounded-control px-3 font-[560]", kind === k.value ? "bg-ink text-ground" : "text-ink-2 hover:bg-ink/7 hover:text-ink")}>{k.label} <span className="tabular opacity-65">{k.n}</span></button>)}
        </div>
      )}
      <ul className="mt-5 gap-x-12 md:columns-2">
        {shown.map((p) => (
          <li key={p.id} className="break-inside-avoid border-t border-line py-4">
            {canEdit ? <button type="button" onClick={() => setOpen(p)} aria-label={`Change: ${p.text}`} className="block rounded-chip text-left text-lg font-[520] leading-[1.35] decoration-line-strong underline-offset-4 hover:underline">“{p.text}”</button> : <p className="text-lg font-[520] leading-[1.35]">“{p.text}”</p>}
            <p className="type-note mt-1 flex flex-wrap gap-x-3 text-ink-2"><span>{FROM[p.sourceType ?? ""] ?? "Found online"}</span>{p.sourceUrl && <Source url={p.sourceUrl} host={p.sourceHost} />}</p>
          </li>
        ))}
      </ul>
      {phrases.length === 0 && <p className="mt-5 text-ink-2">Nothing yet. Add a line from a review, an email or a chat, the way they said it.</p>}
      {mine.length > 12 && <Button variant="ghost" className="-ml-2 mt-2" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${mine.length}`}</Button>}
      {open && <PhraseDialog item={open === "new" ? null : open} personas={personas} onClose={() => setOpen(null)} />}
    </section>
  );
}

const ANYONE = "any";
function PhraseDialog({ item, personas, onClose }: { item: PhraseView | null; personas: PersonaView[]; onClose: () => void }) {
  const [text, setText] = useState(item?.text ?? ""), [kind, setKind] = useState<Kind>((item?.kind as Kind) ?? "pain"), [who, setWho] = useState(item?.personaId ?? ANYONE);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { save } = useSave();
  const run = async (what: () => Promise<unknown>, said: string) => { setBusy(true); try { await what(); toast.good(said); onClose(); } catch (e) { setError((e as Error).message); setBusy(false); } };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={item ? "Something they said" : "Add something you heard"} description="Keep their words. Leave out names, emails and phone numbers."
      footer={<>{item && <Button variant="danger" className="sm:mr-auto" disabled={busy} onClick={() => void run(() => save(removePhrase({ id: item.id })), "Removed")}>Remove</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void run(() => save(savePhrase({ id: item?.id, text, kind, personaId: who === ANYONE ? null : who })), item ? "Saved" : "Added")}>Save</Button></>}>
      <div className="flex flex-col gap-4 py-1">
        <Field label="What they said" error={error ?? undefined}><Textarea data-autofocus rows={2} value={text} maxLength={300} onChange={(e) => { setText(e.target.value); setError(null); }} /></Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="It is about"><Select options={KINDS.map((k) => ({ value: k.value, label: k.label }))} value={kind} onChange={setKind} /></Field><Field label="Said by"><Select options={[{ value: ANYONE, label: "Anyone" }, ...personas.map((p) => ({ value: p.id, label: p.name }))]} value={who} onChange={setWho} /></Field></div>
      </div>
    </Dialog>
  );
}

function AddGroup({ countries, onClose }: { countries: string[]; onClose: (id: string | null) => void }) {
  const [v, setV] = useState({ name: "", description: "", situation: "", jobToBeDone: "", desiredResult: "", places: countries, ages: [25, 54] as [number, number] });
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { refresh } = useSave();
  const submit = async () => {
    setBusy(true);
    const r = await savePersona({ name: v.name, description: v.description, why: null, brief: { situation: v.situation, jobToBeDone: v.jobToBeDone, desiredResult: v.desiredResult, pains: [], objections: [], phrases: [] }, targeting: { countries: v.places, cities: [], ageMin: v.ages[0], ageMax: v.ages[1], genders: ["all"], languages: [], interests: [], keywords: [], communities: [], broad: true } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    refresh(); toast.good("Group added"); onClose(r.data.id);
  };
  const set = (k: "name" | "description" | "situation" | "jobToBeDone" | "desiredResult") => ({ value: v[k], onChange: (e: { target: { value: string } }) => { setV({ ...v, [k]: e.target.value }); setError(null); } });
  const full = [v.name, v.description, v.situation, v.jobToBeDone, v.desiredResult].every((x) => x.trim());
  return (
    <Dialog open size="lg" onOpenChange={(o) => { if (!o) onClose(null); }} title="Add a group of buyers" footer={<><Button onClick={() => onClose(null)}>Cancel</Button><Button variant="primary" loading={busy} disabled={!full} onClick={() => void submit()}>Add this group</Button></>}>
      <div className="flex flex-col gap-4 py-1">
        <Field label="Name"><Input data-autofocus placeholder="Parents planning a birthday" {...set("name")} /></Field>
        <Field label="Who they are, in one line"><Input {...set("description")} /></Field>
        <Field label="When do they need you?"><Textarea rows={1} {...set("situation")} /></Field>
        <Field label="What are they trying to do?"><Textarea rows={1} {...set("jobToBeDone")} /></Field>
        <Field label="What does a good result look like to them?"><Textarea rows={1} {...set("desiredResult")} /></Field>
        <Field label="Where they are"><Combobox multiple options={COUNTRIES} value={v.places} onChange={(places) => setV({ ...v, places })} placeholder="Add a country" /></Field>
        <Field label="Age"><RangeSlider min={18} max={65} minGap={3} showValue format={(n) => (n >= 65 ? "65+" : String(n))} value={v.ages} onChange={(ages) => setV({ ...v, ages })} /></Field>
        {error && <p role="alert" className="type-note rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{error.message}</p>}
      </div>
    </Dialog>
  );
}
