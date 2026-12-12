"use client";
import { Button, Segmented } from "@marketone/ui";
import type { ResultsView } from "@/server/results/types.ts";
import { AdBoard, Thumb } from "./ad-board.tsx";
import { ActiveFilters } from "./controls.tsx";
import { Lanes, type Lane } from "./lanes.tsx";
import { useResults } from "./nav.tsx";
import { Section } from "./section.tsx";
import { LABEL_TONE, numberOf, TABLE_WORDS, unitsOf, type Units } from "./words.ts";

/** More ads than this are a table's job. */
const ON_BOARD = 12, ON_PHONE = 6;
const TITLES = { ads: "Your ads, best first", groups: "Audiences, best first", campaigns: "Campaigns, best first", platforms: "" } as const;
const EARLY = { ads: "Your ads so far", groups: "Audiences so far", campaigns: "Campaigns so far", platforms: "" } as const;

export function Leaderboard({ view }: { view: Pick<ResultsView, "table" | "currency" | "goal" | "target" | "platforms" | "state" | "level" | "verdict"> }) {
  const { set } = useResults();
  const units = unitsOf(view), { table } = view, kinds = table.kinds.filter((k) => k !== "platforms");
  const rows = [...table.rows].sort((a, b) => rank(a, units) - rank(b, units) || (numberOf(b.numbers, "spend") ?? 0) - (numberOf(a.numbers, "spend") ?? 0));
  const total = rows.length + table.hidden, ads = table.kind === "ads";
  const seen = rows.filter((r) => (numberOf(r.numbers, "spend") ?? 0) > 0 || r.label), shown = seen.length ? seen : rows;
  const openAll = () => { set({ all: true, table: table.kind }); setTimeout(() => document.getElementById("all-numbers")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); };
  return (
    <Section
      title={view.verdict.state === "early" ? EARLY[table.kind] : TITLES[table.kind]} id="leaderboard"
      aside={kinds.length > 1 && <Segmented size="sm" aria-label="What to list" value={table.kind} onChange={(table) => set({ table, status: null, sort: null })} options={kinds.map((k) => ({ value: k, label: TABLE_WORDS[k] }))} />}
    >
      <ActiveFilters />
      {shown.length === 0 ? (
        <p className="py-6 text-ink-2">Nothing here matches. Clear the filter to see everything again.</p>
      ) : ads ? (
        <>
          <div className="hidden md:block"><AdBoard rows={shown.slice(0, ON_BOARD)} units={units} label="Ads by cost, cheapest first" /></div>
          <div className="md:hidden"><Lanes lanes={shown.slice(0, ON_PHONE).map((r) => ({ ...laneOf(r), thumbnail: <Thumb row={r} /> }))} units={units} label="Ads by cost, cheapest first" showTrend={false} /></div>
        </>
      ) : (
        <Lanes lanes={shown.slice(0, ON_BOARD).map(laneOf)} units={units} label={TITLES[table.kind]} showTrend={false} />
      )}
      {total > (ads ? Math.min(ON_BOARD, shown.length) : shown.length) && <Button variant="ghost" size="sm" className="-ml-2.5 self-start max-md:hidden" onClick={openAll}>See all {total} {TABLE_WORDS[table.kind].toLowerCase()} in a table</Button>}
      {total > ON_PHONE && <Button variant="ghost" size="sm" className="-ml-2.5 self-start md:hidden" onClick={openAll}>See all {total} {TABLE_WORDS[table.kind].toLowerCase()}</Button>}
    </Section>
  );
}

const rank = (r: ResultsView["table"]["rows"][number], units: Units) => (r.label?.label === "Rejected" ? 1e12 : (numberOf(r.numbers, units.costKey) ?? 1e9));
const laneOf = (r: ResultsView["table"]["rows"][number]): Lane => ({
  id: r.id, name: r.name, href: r.href, label: r.label && r.label.label in LABEL_TONE ? r.label : null, status: r.status === "live" || !r.statusWord ? null : r.statusWord, numbers: r.numbers, previous: r.previous, canChange: !r.isFinal,
});
