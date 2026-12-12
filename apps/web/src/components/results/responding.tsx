"use client";
import { useState } from "react";
import { Button, cn, PlatformMarks, Select, SplitBars } from "@marketone/ui";
import type { ResultsView, SliceView } from "@/server/results/types.ts";
import { Section } from "./section.tsx";
import { countWords, numberOf, roundMoney, unitsOf } from "./words.ts";

const ROWS = 7, LISTED = 7;
type View = Pick<ResultsView, "slices" | "currency" | "goal" | "target" | "platforms" | "state">;

/** Who is responding. One split is drawn at a time; the ones where somebody clearly stands out come first. */
export function Responding({ view }: { view: View }) {
  const [picked, setPicked] = useState<string | null>(null), [all, setAll] = useState(false);
  // One row is not a split
  const slices = view.slices.filter((s) => s.rows.filter((r) => (numberOf(r.numbers, "spend") ?? 0) > 0).length > 1)
    .map((s, i) => ({ s, i })).sort((a, b) => Number(Boolean(b.s.finding)) - Number(Boolean(a.s.finding)) || (a.s.finding ? a.i - b.i : b.s.platforms.length - a.s.platforms.length)).map((x) => x.s);
  const slice = slices.find((s) => s.breakdown === picked) ?? slices[0];
  if (!slice) return null;
  const several = slices.length > 1, alone = view.platforms.length < 2, short = slices.length > LISTED + 1, listed = all || !short ? slices : slices.slice(0, LISTED);
  const own = (s: SliceView) => (alone || !s.platforms.length || s.platforms.length === view.platforms.length ? null : s.platforms);
  return (
    <Section id="responding" title="Who is responding">
      <div className={cn("grid gap-x-14 gap-y-6", several && "lg:grid-cols-[minmax(240px,1fr)_minmax(0,1.9fr)]")}>
        {several && (
          <>
            <div className="lg:hidden"><Select aria-label="Split by" className="w-full" value={slice.breakdown} onChange={setPicked} options={slices.map((s) => ({ value: s.breakdown, label: s.label, description: s.finding ? standout(s) : undefined, icon: own(s) ? <PlatformMarks platforms={own(s)!} size={16} /> : undefined }))} /></div>
            <div className="hidden lg:block">
              <ul className="flex flex-col">
                {listed.map((s) => {
                  const on = s.breakdown === slice.breakdown, marks = own(s);
                  return (
                    <li key={s.breakdown}>
                      <button type="button" aria-pressed={on} onClick={() => setPicked(s.breakdown)} className={cn("relative w-full rounded-r-control py-2.5 pl-4 pr-3 text-left before:absolute before:inset-y-0 before:left-0 before:w-[3px]", on ? "before:bg-accent-ink" : "text-ink-2 before:bg-line hover:text-ink hover:before:bg-line-strong")}>
                        <span className={cn("flex items-center justify-between gap-3", on ? "font-[620]" : "font-[520]")}>{s.label}{marks && <PlatformMarks platforms={marks} size={15} />}</span>
                        {s.finding && <span className="type-note block text-ink-2">{standout(s)}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {short && <Button variant="ghost" size="sm" className="mt-2 text-ink-2" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `${slices.length - LISTED} more ways to split`}</Button>}
            </div>
          </>
        )}
        <Split slice={slice} view={view} />
      </div>
    </Section>
  );
}

const standout = (s: SliceView) => {
  const best = s.rows.find((r) => r.standsOut);
  return best ? `${best.label} ${best.standsOut === "cheaper" ? "cost less" : "cost more"}` : "";
};

function Split({ slice, view }: { slice: SliceView; view: View }) {
  const units = unitsOf(view), days = slice.breakdown === "day_of_week", total = (key: string) => slice.rows.reduce((n, r) => n + (numberOf(r.numbers, key) ?? 0), 0);
  const counted = units.costKey === "cpm" || total("results") > 0, key = counted ? units.costKey : "cpm";
  // The line is the middle of what is drawn here. Not every platform reports every split, so the total for the page would be the wrong one
  const middle = key === "cpm" ? (total("impressions") ? (total("spend") / total("impressions")) * 1000 : null) : total("spend") / total("results");
  const ranked = days ? slice.rows : [...slice.rows].sort((a, b) => Number(Boolean(b.standsOut)) - Number(Boolean(a.standsOut)) || b.share - a.share);
  const top = ranked.slice(0, ROWS), shown = top.filter((r) => numberOf(r.numbers, key) !== null), silent = top.filter((r) => numberOf(r.numbers, key) === null && (numberOf(r.numbers, "spend") ?? 0) > 0 && r.value.toLowerCase() !== "unknown");
  if (!days) shown.sort((a, b) => numberOf(a.numbers, key)! - numberOf(b.numbers, key)!);
  return (
    <div className="min-w-0 max-w-[760px]">
      {slice.finding && <p className="mb-5 max-w-[46ch] text-lg font-[560] leading-snug">{slice.finding}</p>}
      <p className="type-dense mb-1.5 text-ink-2">{key === units.costKey ? units.costLabel : "Cost per 1,000 views"}</p>
      {shown.length > 0 ? (
        <SplitBars
          label={`${units.costLabel} by ${slice.label.toLowerCase()}`} format={(v) => roundMoney(v, view.currency)} {...(middle !== null ? { average: { value: middle, label: "Average" } } : {})}
          rows={shown.map((r) => ({ key: r.value, label: r.label, value: numberOf(r.numbers, key)!, highlight: r.standsOut === "cheaper", note: countWords(numberOf(r.numbers, "results"), view.goal) }))}
        />
      ) : <p className="text-ink-2">No {view.goal.plural} to split yet.</p>}
      {silent.length > 0 && shown.length > 0 && <p className="type-note mt-3 text-ink-2">No {view.goal.plural} yet from {list(silent.map((r) => r.label))}.</p>}
      {slice.note && <p className="type-note mt-3 text-ink-2">{slice.note}</p>}
    </div>
  );
}
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
