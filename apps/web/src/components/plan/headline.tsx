"use client";
import { useState } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import type { CampaignPlan, Goal } from "@marketone/core";
import { Button, cn, DayRange, Field, Input, money, Popover } from "@marketone/ui";
import type { PlanScreen } from "@/server/plan/screen.ts";
import { Blank } from "./blank.tsx";
import { BudgetField } from "./budget-field.tsx";
import { DatesField } from "./dates-field.tsx";
import type { PlanEditor } from "./use-plan.ts";
import { listOf, lowerFirst, objectiveWords, pageProblem, promotedKind, shortUrl, withProtocol } from "./words.ts";

type Products = PlanScreen["products"];
const row = "flex w-full items-start gap-3 rounded-control px-2.5 py-2 text-left hover:bg-sunken";
const Tick = ({ on }: { on: boolean }) => <CheckIcon aria-hidden weight="bold" className={cn("mt-[3px] size-4 shrink-0 text-accent-ink", !on && "invisible")} />;

/** The plan as one sentence, in the size it deserves. Every underlined value is changed right there. */
export function Headline({ editor, products, editable, budgetNow }: { editor: PlanEditor; products: Products; editable: PlanScreen["editable"]; budgetNow: PlanScreen["budgetNow"] }) {
  const { view, inputs, commit, preview } = editor, { plan } = view, all = editable === "all", some = editable !== "none";
  const length = plan.promoted.title.length;
  return (
    <p className={cn("type-verdict", length > 70 ? "text-[clamp(22px,2.4vw,34px)] leading-[1.18]" : length > 40 ? "text-[clamp(25px,2.9vw,42px)] leading-[1.14]" : "text-[clamp(28px,3.3vw,48px)] leading-[1.1]")}>
      Advertise {all ? <PromotedField promoted={plan.promoted} landingUrl={plan.landingUrl ?? null} products={products} onSave={(change) => commit(change, { quiet: true })} /> : plan.promoted.title} to{" "}
      {all ? <GoalField editor={editor} /> : lowerFirst(inputs.goals[plan.goal].label)}, with{" "}
      {some ? <BudgetField value={plan.totalBudget} currency={plan.currency} onPreview={(n) => preview(n ? { totalBudget: n } : null)} onSave={(n) => void commit({ totalBudget: n })} /> : money(budgetNow?.total ?? plan.totalBudget, plan.currency)} from{" "}
      {some ? (
        <DatesField from={plan.startsOn} to={plan.endsOn} today={inputs.today} onSave={(from, to) => commit({ ...(from !== plan.startsOn ? { startsOn: from } : {}), ...(to !== plan.endsOn ? { endsOn: to } : {}) }, { quiet: true })} />
      ) : <DayRange from={plan.startsOn} to={plan.endsOn} />}.
    </p>
  );
}

function GoalField({ editor }: { editor: PlanEditor }) {
  const { view: { plan }, inputs, commit } = editor, [open, setOpen] = useState(false);
  // Platforms give the same goal their own name. Worth a line for the curious
  const names = plan.platforms.map((p) => `${inputs.platforms.find((x) => x.platform === p.platform)?.name ?? p.platform} calls it “${objectiveWords(p.objective)}”`);
  return (
    <Popover open={open} onOpenChange={setOpen} aria-label="Goal" className="w-[348px] p-1.5" trigger={<Blank label="the goal">{lowerFirst(inputs.goals[plan.goal].label)}</Blank>}>
      <div role="radiogroup" aria-label="Goal" className="type-body tracking-normal">
        {(Object.keys(inputs.goals) as Goal[]).map((key) => {
          const g = inputs.goals[key], on = key === plan.goal;
          return (
            <button key={key} type="button" role="radio" aria-checked={on} className={row} onClick={() => { setOpen(false); if (!on) void commit({ goal: key }); }}>
              <span className="min-w-0 flex-1"><span className="block font-[580]">{g.label}</span><span className="type-note block text-ink-2">{g.description}</span></span><Tick on={on} />
            </button>
          );
        })}
        {names.length > 0 && <p className="type-note mx-2.5 mb-1.5 mt-1.5 border-t border-line pt-2.5 text-ink-3">{listOf(names)}.</p>}
      </div>
    </Popover>
  );
}

function PromotedField({ promoted, landingUrl, products, onSave }: { promoted: CampaignPlan["promoted"]; landingUrl: string | null; products: Products; onSave: PlanEditor["commit"] }) {
  const [open, setOpen] = useState(false);
  const save = async (change: Parameters<PlanEditor["commit"]>[0]) => { const r = await onSave(change); if (r.ok) setOpen(false); return r; };
  return (
    <Popover open={open} onOpenChange={setOpen} aria-label="What you advertise" className="w-[360px] p-0" trigger={<Blank label="what you advertise">{promoted.title}</Blank>}>
      {open && <PromotedEditor promoted={promoted} landingUrl={landingUrl} products={products} onSave={save} />}
    </Popover>
  );
}

function PromotedEditor({ promoted, landingUrl, products, onSave }: { promoted: CampaignPlan["promoted"]; landingUrl: string | null; products: Products; onSave: PlanEditor["commit"] }) {
  const [title, setTitle] = useState(promoted.title), [url, setUrl] = useState(landingUrl ?? ""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const save = async (change: Parameters<PlanEditor["commit"]>[0]) => { setBusy(true); const r = await onSave(change); setBusy(false); if (!r.ok) setError(r.message); };
  const pick = (p: Products[number]) => void save({ promoted: { kind: promotedKind(p.kind), title: p.name, productId: p.id, detail: p.priceText }, ...(p.url ? { landingUrl: p.url } : {}) });
  const own = title.trim() !== promoted.title, page = withProtocol(url) !== (landingUrl ?? "");
  const done = () => pageProblem(url) ? setError(pageProblem(url)) : void save({ ...(own && title.trim() ? { promoted: { kind: "page", title: title.trim(), productId: null, detail: null } } : {}), ...(page ? { landingUrl: withProtocol(url) || null } : {}) });
  return (
    <div className="type-body tracking-normal">
      {products.length > 0 && (
        <div role="radiogroup" aria-label="Products and offers" className="max-h-[248px] overflow-y-auto border-b border-line p-1.5">
          {products.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === promoted.productId} disabled={busy} onClick={() => pick(p)} className={row}>
              <span className="min-w-0 flex-1"><span className="block font-[560]">{p.name}</span>{p.url && <span className="type-note block truncate text-ink-3">{shortUrl(p.url)}</span>}</span>
              {p.priceText && <span className="type-dense mt-0.5 shrink-0 text-ink-2">{p.priceText}</span>}<Tick on={p.id === promoted.productId} />
            </button>
          ))}
        </div>
      )}
      <form className="flex flex-col gap-3.5 p-4" onSubmit={(e) => { e.preventDefault(); done(); }}>
        <Field label={products.length ? "Or put it in your own words" : "What you advertise"}><Input value={title} maxLength={160} onChange={(e) => { setTitle(e.target.value); setError(null); }} /></Field>
        <Field label="Page people land on" error={error}><Input value={url} inputMode="url" placeholder="example.com/page" autoCapitalize="none" spellCheck={false} onChange={(e) => { setUrl(e.target.value); setError(null); }} /></Field>
        <Button type="submit" variant="primary" loading={busy} disabled={!((own && title.trim()) || page)} className="self-end">Save</Button>
      </form>
    </div>
  );
}
