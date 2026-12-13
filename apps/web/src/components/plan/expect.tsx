"use client";
import { useRef, useState } from "react";
import { Button, cn, Field, money, MoneyInput, Popover } from "@marketone/ui";
import { Blank } from "./blank.tsx";
import { Notes } from "./notes.tsx";
import type { PlanEditor } from "./use-plan.ts";
import { costRange, countRange } from "./words.ts";

/** What this money is likely to bring. Hatched like every number in the app that has not happened yet. */
export function Expect({ editor, editable }: { editor: PlanEditor; editable: boolean }) {
  const { view: { plan, chosen }, inputs } = editor, e = plan.expect, goal = inputs.goals[plan.goal], byReach = plan.successTarget.metric === "cpm_reach";
  // The scale stays put while the budget moves, so a bigger budget is seen to bring more
  const scale = useRef({ goal: plan.goal, max: Math.max(1, e.resultsHigh) * 1.7 });
  if (scale.current.goal !== plan.goal || e.resultsHigh > scale.current.max) scale.current = { goal: plan.goal, max: Math.max(1, e.resultsHigh) * (scale.current.goal === plan.goal ? 1.1 : 1.7) };
  const at = (n: number) => `${Math.min(100, (n / scale.current.max) * 100)}%`;
  const known = e.resultsHigh > 0;
  const [basis, ...more] = e.note.split(/(?<=\.)\s+/);

  return (
    <section aria-labelledby="expect">
      <h2 id="expect" className="type-subheading">{known || e.note ? "What to expect" : "What going well means"}</h2>
      {known ? (
        <>
          <p className="mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1" aria-live="polite">
            <span className="type-figure text-[clamp(30px,3vw,42px)]">{countRange(e.resultsLow, e.resultsHigh)}</span>
            <span className="type-subheading">{e.resultsHigh === 1 ? goal.singular : goal.plural}</span>
          </p>
          <div aria-hidden className="relative mt-3.5 h-3.5 border-b-2 border-ink">
            <span className="absolute bottom-0 top-0 min-w-1.5 rounded-t-[4px] bg-accent-soft transition-[left,right] duration-220" style={{ left: at(e.resultsLow), right: `calc(100% - ${at(e.resultsHigh)})` }}>
              <span className="hatch absolute inset-0 rounded-t-[4px] text-accent-ink opacity-70" />
            </span>
          </div>
          <p className="mt-2.5">{byReach ? `${costRange(e.costPerResultLow, e.costPerResultHigh, plan.currency)} for every 1,000 people` : `${costRange(e.costPerResultLow, e.costPerResultHigh, plan.currency)} for each ${goal.singular}`}</p>
        </>
      ) : null}
      <p className="type-note mt-1 text-ink-2">
        {known ? basis : e.note}
        {known && more.length > 0 && <> <Popover aria-label="About this estimate" trigger={<button type="button" className="rounded-[4px] font-[560] text-accent-ink hover:underline">Good to know</button>}><p className="type-note">{more.join(" ")}</p></Popover></>}
      </p>
      <p className="type-note mt-3 text-ink-2">
        {byReach ? "Going well means 1,000 people for " : `Going well means ${/^[aeiou]/i.test(goal.singular) ? "an" : "a"} ${goal.singular} for `}
        {editable ? <TargetField editor={editor} /> : money(plan.successTarget.value, plan.currency)} or less.
        {chosen.targetCost !== null && editable && <> <button type="button" onClick={() => void editor.commit({ targetCost: null })} className="rounded-[4px] font-[560] text-accent-ink hover:underline">Use Lucy’s figure</button></>}
      </p>
      <Notes editor={editor} place="expect" editable={editable} className="mt-3" />
    </section>
  );
}

function TargetField({ editor }: { editor: PlanEditor }) {
  const { plan } = editor.view, [open, setOpen] = useState(false), [value, setValue] = useState<number | null>(plan.successTarget.value);
  const save = () => { setOpen(false); if (value && value !== plan.successTarget.value) void editor.commit({ targetCost: value }); };
  return (
    <Popover open={open} onOpenChange={(next) => { setValue(plan.successTarget.value); setOpen(next); }} aria-label="What counts as going well" className="w-[264px]" trigger={<Blank label="the target" className={cn("font-[620] text-ink decoration-[1.5px]")}>{money(plan.successTarget.value, plan.currency)}</Blank>}>
      <form className="type-body flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Going well means at most" hint="Results are judged against this number."><MoneyInput value={value} onChange={setValue} currency={plan.currency} min={0.01} /></Field>
        <Button type="submit" variant="primary" size="sm" className="self-end">Save</Button>
      </form>
    </Popover>
  );
}
