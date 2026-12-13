import { Fragment } from "react";
import { cn, percent } from "@marketone/ui";
import type { Funnel } from "@marketone/core";
import { Section } from "./section.tsx";

const CARRIED: Record<Funnel["steps"][number]["key"], string> = { reached: "", clicks: "clicked", visits: "opened the page", results: "went on" };

/** Where people drop off. Counts fall by hundreds of times, so between every two counts stands a gate: how many came through, against how many usually do. */
export function DropOff({ funnel, results }: { funnel: Funnel; results: string }) {
  const { steps, weakest } = funnel;
  if (steps.length < 2 || !steps[0]!.count) return null;
  return (
    <Section id="drop-off" title="Where people drop off" note={weakest?.sentence ?? "Every step is as good as or better than usual."}>
      <div className="@container"><ol className="flex flex-col @4xl:flex-row @4xl:items-end">
        {steps.map((s, i) => {
          const weak = weakest?.key === s.key;
          return (
            <Fragment key={s.key}>
              {i > 0 && <Gate rate={s.rate} usual={s.normalRate} weak={weak} verb={s.key === "results" ? `led to ${results}` : CARRIED[s.key]} />}
              <li className="flex items-baseline justify-between gap-3 @4xl:block @4xl:shrink-0">
                <span className="text-ink-2">{s.label}</span>
                <span className="type-figure block text-2xl @4xl:mt-2 @4xl:text-3xl">{compact(s.count)}</span>
              </li>
            </Fragment>
          );
        })}
      </ol></div>
    </Section>
  );
}

/** The mark for what is usual always sits two thirds along, so every gate reads the same way. */
function Gate({ rate, usual, weak, verb }: { rate: number | null; usual: number | null; weak: boolean; verb: string }) {
  const share = rate !== null && usual ? Math.min(1, Math.max(0.02, (rate / usual) * (2 / 3))) : null;
  return (
    <li className="my-4 min-w-0 flex-1 border-l-2 border-line pl-4 @4xl:my-0 @4xl:border-l-0 @4xl:px-7 @4xl:pb-1 @5xl:px-9">
      <p className={cn("type-dense mb-2 text-[14px] @4xl:text-center", weak ? "text-ink" : "text-ink-2")}>
        {rate === null ? "Not known" : <><b className={cn("font-[660]", weak ? "text-warn-ink" : "text-ink")}>{percent(rate)}</b> {verb}</>}
      </p>
      {share !== null && (
        <div aria-hidden className="relative h-2.5">
          <span className="absolute inset-0 rounded-[3px] bg-[color-mix(in_oklab,var(--ink)_9%,transparent)]" />
          <span className={cn("absolute inset-y-0 left-0 rounded-[3px]", weak ? "bg-warn" : "brand-fill")} style={{ width: `${share * 100}%` }} />
          <span className="absolute -inset-y-1 left-[66.667%] w-[2px] -translate-x-1/2 bg-ink" />
        </div>
      )}
      {usual !== null && <p className="type-dense relative mt-1.5 h-4 text-ink-2"><span className="absolute left-[66.667%] -translate-x-1/2 whitespace-nowrap">{percent(usual)} is usual</span></p>}
    </li>
  );
}

const compact = (n: number) => (n >= 100_000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n) : Math.round(n).toLocaleString("en-US"));
