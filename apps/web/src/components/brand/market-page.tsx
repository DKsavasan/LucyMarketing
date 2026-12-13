"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowsClockwise";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { Badge, Button, cn, Dialog, EditableText, EmptyState, Field, IconButton, Input, Menu, ProgressLine, Skeleton, Textarea, toast, WorkingMark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { addCompetitor, refreshMarket, removeCompetitor, removeGap, saveGap } from "@/server/brand/actions.ts";
import type { CompetitorView, MarketView } from "@/server/brand/view.ts";
import { Found, hasRun, nowDoing, shareDone } from "./activity.tsx";
import { useBrandLive, useSave } from "./hooks.ts";
import { count, since } from "./words.ts";

type Gap = MarketView["gaps"][number];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The openings first: what nobody else is saying is what an ad can be made of. The comparison under it is the evidence. */
export function MarketPage({ brandId, name, view, canEdit }: { brandId: string; name: string; view: MarketView; canEdit: boolean }) {
  const reading = view.competitors.some((c) => c.status === "queued" || c.status === "reading");
  const working = view.status === "working";
  useBrandLive(brandId, working || reading);
  const { tell, busy } = useSave();
  const [adding, setAdding] = useState(false);
  const changes = view.competitors.filter((c) => c.change).sort((a, b) => b.change!.at.localeCompare(a.change!.at));
  const start = () => void tell(refreshMarket({}), "Checking your market");
  const empty = view.gaps.length === 0 && view.competitors.length === 0;
  const add = canEdit && <Button icon={<PlusIcon />} disabled={!view.canAddMore} title={view.canAddMore ? undefined : "You can follow up to 6. Remove one first."} onClick={() => setAdding(true)}>Add a competitor</Button>;

  if (empty && !working) {
    return (
      <>
        {hasRun(view.progress, "market")
          ? <EmptyState className="pt-14" title="We could not tell who your buyers compare you with" action={canEdit && <Button variant="primary" onClick={() => setAdding(true)}>Add a competitor</Button>} secondary={canEdit && <Button loading={busy} onClick={start}>Search again</Button>}>Name one other person or business they might pick. We read their website, put it next to what you offer and look for what they leave out.</EmptyState>
          : <EmptyState className="pt-14" title="We have not looked at your market yet" action={canEdit && <Button variant="primary" loading={busy} onClick={start}>Look at my market</Button>} secondary={add || undefined}>It takes two or three minutes. We find who your buyers compare you with, what those others promise, and what none of them is saying.</EmptyState>}
        <AddCompetitor open={adding} onClose={() => setAdding(false)} />
      </>
    );
  }
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-12 gap-y-5 pt-8">
        <h1 className={cn("flex-1 basis-[420px]", view.gaps.length ? "max-w-[52ch] text-2xl font-[560] leading-[1.25] tracking-[-0.015em]" : "type-verdict max-w-[30ch]")}>{view.summary || (working ? "Reading your market" : `${name} and ${count(view.competitors.length, "competitor")}`)}</h1>
        {working ? <div className="w-72"><ProgressLine value={shareDone(view.progress, "market")} label="Reading your market" note={nowDoing(view.progress) ?? "Reading your market"} /></div>
          : canEdit && <Button icon={<ArrowsClockwiseIcon />} loading={busy} onClick={start}>Check again</Button>}
      </header>

      {working && view.gaps.length === 0 && <Found lines={view.progress} working={false} className="mt-8" />}
      {view.gaps.length > 0 && <Openings gaps={view.gaps} canEdit={canEdit} />}

      {changes.length > 0 && (
        <section aria-labelledby="changed" className="pt-12">
          <h2 id="changed" className="type-title">What changed</h2>
          <ul className="mt-4">
            {changes.map((c) => (
              <li key={c.id} className="grid gap-x-10 gap-y-1 border-t border-line py-5 md:grid-cols-[176px_minmax(0,1fr)]">
                <p><span className="font-[580]">{c.name}</span><span className="type-note block text-ink-2" suppressHydrationWarning>{since(c.change!.at)}</span></p>
                <div className="max-w-reading"><p className="text-lg font-[560]">{c.change!.what}</p><p className="mt-1 text-ink-2">{c.change!.why}</p>{c.change!.idea && <p className="mt-2.5 border-l-[3px] border-accent-line pl-3.5">{c.change!.idea}</p>}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Comparison name={name} view={view} canEdit={canEdit} add={add} />
      {view.sameness.length > 0 && (
        <section aria-labelledby="sameness" className="pb-6 pt-12">
          <h2 id="sameness" className="type-title">What everyone says</h2>
          <p className="mt-1.5 max-w-reading text-ink-2">These are on nearly every site here, so saying them will not set you apart.</p>
          <ul className="mt-5 flex flex-wrap gap-x-7 gap-y-2">{view.sameness.map((s) => <li key={s} className="type-heading text-ink-3 line-through decoration-line-strong decoration-2">{s}</li>)}</ul>
        </section>
      )}
      <AddCompetitor open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

function Openings({ gaps, canEdit }: { gaps: Gap[]; canEdit: boolean }) {
  const { save, tell } = useSave();
  const [adding, setAdding] = useState(false);
  const put = (gap: Gap, change: Partial<Gap>) => save(saveGap({ was: gap.title, title: gap.title, evidence: gap.evidence, angle: gap.angle, ...change }));
  return (
    <section aria-labelledby="openings" className="pt-10">
      <div className="flex items-baseline justify-between gap-6"><h2 id="openings" className="type-subheading text-ink-2">Openings nobody is using</h2>{canEdit && <Button size="sm" variant="ghost" icon={<PlusIcon />} onClick={() => setAdding(true)}>Add one</Button>}</div>
      <ol className="mt-3">
        {gaps.map((g, i) => (
          <li key={g.title} className={cn("group/gap relative border-t border-line", i === 0 ? "pb-9 pt-7" : "grid gap-x-12 gap-y-1.5 py-6 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]")}>
            <div className={i === 0 ? "type-display max-w-[20ch] pr-10" : "type-heading pr-8 md:pr-0"}><EditableText className="[&>*]:pb-[0.14em]" value={g.title} label="The opening" multiline required disabled={!canEdit} maxLength={120} onSave={async (title) => { await put(g, { title }); }} /></div>
            <div className={i === 0 ? "mt-5 grid gap-x-12 gap-y-5 md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]" : "max-w-reading pr-8"}>
              <div className={i === 0 ? "text-xl leading-[1.4]" : ""}><EditableText value={g.angle} label="How to use it" multiline required disabled={!canEdit} maxLength={600} onSave={async (angle) => { await put(g, { angle }); }} /></div>
              <div className={cn("text-ink-2", i > 0 && "type-note mt-1")}><EditableText value={g.evidence} label="Why we think so" multiline required disabled={!canEdit} maxLength={600} onSave={async (evidence) => { await put(g, { evidence }); }} /></div>
            </div>
            {i === 0 && <Button asChild variant="primary" size="lg" className="mt-7"><Link href={routes.newCampaign}>Make a campaign from this</Link></Button>}
            {canEdit && <div className="absolute right-0 top-5"><Menu align="end" trigger={<IconButton size="sm" label={`More for ${g.title}`}><DotsThreeIcon weight="bold" /></IconButton>} items={[{ label: "Remove this opening", danger: true, onSelect: () => void tell(removeGap({ title: g.title }), "Removed") }]} /></div>}
          </li>
        ))}
      </ol>
      {adding && <AddGap onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddGap({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState({ title: "", angle: "", evidence: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { save } = useSave();
  const submit = async () => {
    setBusy(true);
    try { await save(saveGap(v)); toast.good("Opening added"); onClose(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Add an opening" description="Something you can say that the others cannot or do not." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!v.title.trim() || !v.angle.trim() || !v.evidence.trim()} onClick={() => void submit()}>Add it</Button></>}>
      <div className="flex flex-col gap-4 py-1">
        <Field label="The opening"><Input data-autofocus value={v.title} maxLength={120} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="How an ad could use it"><Textarea rows={2} value={v.angle} maxLength={600} onChange={(e) => setV({ ...v, angle: e.target.value })} /></Field>
        <Field label="Why you think so"><Textarea rows={2} value={v.evidence} maxLength={600} onChange={(e) => setV({ ...v, evidence: e.target.value })} /></Field>
        {error && <p role="alert" className="type-note text-bad-ink">{error}</p>}
      </div>
    </Dialog>
  );
}

const COLUMNS = "md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,1.5fr)_minmax(0,1.3fr)_32px]";
function Comparison({ name, view, canEdit, add }: { name: string; view: MarketView; canEdit: boolean; add: React.ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const mine = view.grid.find((g) => g.isBrand);
  return (
    <section aria-labelledby="compared" className="pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4"><h2 id="compared" className="type-title">You and them</h2>{add}</div>
      <div className={cn("type-note mt-4 hidden gap-x-6 pb-2 text-ink-2 md:grid", COLUMNS)} aria-hidden><span>Who</span><span>Price</span><span>Promise</span><span>Proof</span></div>
      <ul>
        {mine && (
          <li className={cn("grid gap-x-6 gap-y-1.5 border-t-2 border-ink py-4 md:-mx-4 md:rounded-b-media md:px-4", COLUMNS, "bg-accent-soft max-md:-mx-4 max-md:px-4")}>
            <p className="text-lg font-[640]">{name}</p><Cell label="Price" value={mine.price} /><Cell label="Promise" value={mine.promise} /><Cell label="Proof" value={mine.proof} />
          </li>
        )}
        {view.competitors.map((c) => <Company key={c.id} c={c} row={view.grid.find((g) => !g.isBrand && same(g.company, c.name)) ?? null} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} canEdit={canEdit} />)}
        {view.competitors.length === 0 && <li className="border-t border-line py-5 text-ink-2">No competitors yet. Add the ones your buyers mention.</li>}
      </ul>
    </section>
  );
}
const Cell = ({ label, value }: { label: string; value: string | null | undefined }) => <p className="min-w-0"><span className="type-note mr-2 text-ink-2 md:hidden">{label}</span>{value || <span className="text-ink-3">Not shown on their site</span>}</p>;

function Company({ c, row, open, onToggle, canEdit }: { c: CompetitorView; row: MarketView["grid"][number] | null; open: boolean; onToggle: () => void; canEdit: boolean }) {
  const { tell } = useSave();
  const [busy, setBusy] = useState(false);
  const busyReading = c.status === "queued" || c.status === "reading";
  const details = c.card && [{ label: "What they offer", value: c.card.offer }, { label: "What sets them apart", value: c.card.differentiators.join(". ") }, { label: "How they look", value: c.card.visualStyle }, { label: "How they sound", value: c.card.tone }, { label: "Prices", value: c.card.pricePoints.join(", ") }].filter((d) => d.value);
  return (
    <li className="border-t border-line">
      <div className={cn("relative grid items-start gap-x-6 gap-y-1.5 py-4", COLUMNS)}>
        <div className="min-w-0 pr-10 md:pr-0">
          <p className="flex flex-wrap items-center gap-x-2 text-lg font-[580]">{c.name}{c.change && <Badge tone="accent">Changed</Badge>}</p>
          <a href={c.url} target="_blank" rel="noreferrer noopener" className="type-note text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">{c.host}</a>
        </div>
        {busyReading ? <p className="flex items-center gap-2.5 text-ink-2 md:col-span-3"><WorkingMark className="text-[12px] text-accent-ink" />Reading their website</p>
          : c.status === "failed" ? <p className="text-warn-ink md:col-span-3">{c.reason}</p>
            : <><Cell label="Price" value={row?.price ?? c.card?.pricePoints[0]} /><Cell label="Promise" value={row?.promise ?? c.card?.promise} /><Cell label="Proof" value={row?.proof ?? c.card?.proof[0]} /></>}
        {!busyReading && <IconButton size="sm" label={open ? `Hide details for ${c.name}` : `Details for ${c.name}`} aria-expanded={open} onClick={onToggle} className="absolute right-0 top-4 md:static"><CaretDownIcon className={cn("transition-transform", open && "rotate-180")} /></IconButton>}
      </div>
      {open && (
        <div className="animate-fade-in pb-6">
          {c.why && <p className="mb-4 max-w-reading">{c.why}</p>}
          {details ? <dl className="grid gap-x-10 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">{details.map((d) => <div key={d.label}><dt className="type-note text-ink-2">{d.label}</dt><dd>{d.value}</dd></div>)}</dl> : c.status !== "failed" && <Skeleton lines={2} className="max-w-[320px]" />}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            {c.lastCheckedAt && <span className="type-note text-ink-2" suppressHydrationWarning>Last read {since(c.lastCheckedAt)}. We look again every week.</span>}
            {canEdit && <Button size="sm" loading={busy} onClick={() => { setBusy(true); void tell(removeCompetitor({ competitorId: c.id }), `${c.name} removed`).then(() => setBusy(false)); }}>Remove</Button>}
          </div>
        </div>
      )}
    </li>
  );
}

export function AddCompetitor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { save } = useSave();
  const close = () => { setUrl(""); setError(null); onClose(); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await save(addCompetitor({ url: url.trim() })); toast.good("Added. We are reading their website"); close(); } catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }} title="Add a competitor" description="Someone your buyers might pick instead of you." footer={<><Button onClick={close}>Cancel</Button><Button type="submit" form="add-competitor" variant="primary" loading={busy} disabled={!url.trim()}>Add and read their site</Button></>}>
      <form id="add-competitor" onSubmit={(e) => void submit(e)} noValidate className="py-1"><Field label="Their website" error={error ?? undefined}><Input data-autofocus type="url" autoCapitalize="none" spellCheck={false} placeholder="theirbusiness.com" value={url} onChange={(e) => { setUrl(e.target.value); setError(null); }} /></Field></form>
    </Dialog>
  );
}
