import type { ReactNode } from "react";
import { cn, DayRange, DemoBadge, Measure, ToneShape } from "@marketone/ui";
import type { AheadOffer } from "@/server/demo/ahead.ts";
import type { ResultsView } from "@/server/results/types.ts";
import { Ahead } from "./ahead.tsx";
import { changeWords, numberOf, roundMoney, VERDICT_TONE, type Units } from "./words.ts";
import { Updated } from "./updated.tsx";

type VerdictView = Pick<ResultsView, "verdict" | "source" | "examples" | "range" | "target" | "judgeAfter" | "freshness" | "billed" | "currency" | "state" | "level" | "filters" | "trend" | "totals" | "previousTotals" | "previousRange" | "goal">;

/** Is it working? One sentence, as large as anything on the page, then the two lines that back it up. */
export function VerdictBlock({ view, units, ahead, aside, below }: { view: VerdictView; units: Units; ahead: AheadOffer | null; aside?: ReactNode; below?: ReactNode }) {
  const { verdict } = view, tone = VERDICT_TONE[verdict.state];
  const measures = measuresOf(view, units);
  return (
    <section aria-labelledby="verdict" className={cn("grid gap-x-12 gap-y-8", (measures || aside) && "lg:grid-cols-[minmax(0,1fr)_minmax(280px,330px)] xl:gap-x-16")}>
      <div className="min-w-0">
        <h1 id="verdict" className="type-verdict max-w-[25ch]">
          <ToneShape tone={tone} className="mr-[0.3em] size-[0.62em] align-[0.02em]" />
          {verdict.sentence}
        </h1>
        <Updated lead={<><DayRange from={view.range.since} to={view.range.until} />{view.source === "demo" && (view.examples || !ahead) && <DemoBadge className={view.examples ? undefined : "max-md:hidden"}>{view.examples ? "Example" : undefined}</DemoBadge>}</>} freshness={view.freshness} firstOpenDay={view.trend.firstOpenDay} campaignId={view.state.campaign} className="mt-4" />
        {ahead && <Ahead offer={ahead} look="line" className="mt-3" />}
        <Compared view={view} units={units} />
        {below && <div className="mt-9 flex flex-col gap-9">{below}</div>}
      </div>
      {aside ?? (measures && <div className="flex flex-col gap-6 sm:max-lg:flex-row sm:max-lg:gap-10 [&>*]:flex-1 lg:pt-3">{measures}</div>)}
    </section>
  );
}

/** The same days before, in words: fewer or more, cheaper or dearer. */
function Compared({ view, units }: { view: VerdictView; units: Units }) {
  const { previousRange: before, previousTotals: then, totals: now } = view;
  if (!before || !then) return null;
  const count = changeWords(numberOf(now, "results"), numberOf(then, "results")), cost = changeWords(numberOf(now, units.costKey), numberOf(then, units.costKey));
  const fewer = count && `${count.text.replace(/less$/, "fewer")} ${count.text === "No change" ? `in ${view.goal.plural}` : view.goal.plural}`, each = cost && `${cost.text.toLowerCase()} per ${view.goal.singular}`;
  return <p className="mt-2 text-ink-2">Against <DayRange from={before.since} to={before.until} />: {[fewer, each].filter(Boolean).join(", ") || "nothing ran then, so there is nothing to compare"}.</p>;
}

export function measuresOf(view: VerdictView, units: Units): ReactNode {
  const { verdict, target } = view, money = (v: number) => roundMoney(v, units.currency);
  const early = verdict.state === "early";
  const cost = !early && target && target.metric !== "roas" && verdict.number.value !== null
    ? <Measure key="cost" label={verdict.number.label} value={verdict.number.value} target={target.value} targetLabel="Your target" format={money} tone={VERDICT_TONE[verdict.state] === "good" || verdict.number.value <= target.value ? "good" : undefined} />
    : null;
  const judging = early && view.judgeAfter && verdict.spend.spent > 0
    ? <Judging key="early" spent={verdict.spend.spent} needed={view.judgeAfter} money={money} />
    : null;
  const spend = verdict.spend.budget
    ? <Measure key="spend" label="Spent" value={verdict.spend.spent} target={verdict.spend.budget} targetLabel="Since it started" kind="toward" format={money} />
    : null;
  const figure = !cost && !judging && !early && verdict.number.value !== null ? <Figure key="figure" label={verdict.number.label} value={verdict.number.text} /> : null;
  const spent = !spend && verdict.spend.spent > 0 && !judging ? <Figure key="spent" label="Spent" value={money(verdict.spend.spent)} /> : null;
  const list = [cost, judging, figure, spend, spent].filter(Boolean);
  return list.length ? list : null;
}

function Figure({ label, value }: { label: string; value: string }) {
  return <div className="flex items-baseline justify-between gap-3"><p className="text-ink-2">{label}</p><p className="type-dense text-base font-[650]">{value}</p></div>;
}

/** Too early to tell is a state of its own: how much more there is to wait for, not an empty chart. */
function Judging({ spent, needed, money }: { spent: number; needed: number; money: (v: number) => string }) {
  const share = Math.min(1, spent / needed);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-ink-2">Enough to judge</span>
        <span className="type-dense text-ink-2"><b className="text-base font-[650] text-ink">{money(spent)}</b> of {money(needed)}</span>
      </div>
      <div className="relative mt-3 h-2.5 rounded-[3px] shadow-[inset_0_0_0_1.5px_var(--line-strong)]" role="img" aria-label={`${money(spent)} of ${money(needed)} spent`}>
        <span className="hatch absolute inset-y-0 left-0 rounded-[3px] bg-accent-soft text-accent-ink" style={{ width: `${Math.max(3, share * 100)}%` }} />
      </div>
      <p className="type-note mt-2.5 text-ink-2">A few early results can mislead. Lucy waits until this line is full before calling anything good or bad.</p>
    </div>
  );
}

