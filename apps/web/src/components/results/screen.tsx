import type { AutopilotSettings } from "@marketone/core";
import { cn, Tooltip } from "@marketone/ui";
import type { Role } from "@/server/contract.ts";
import type { AheadOffer } from "@/server/demo/ahead.ts";
import type { ResultsView } from "@/server/results/types.ts";
import { AdPreview, PanelAndReal, Trouble } from "./ad-view.tsx";
import { AllNumbers } from "./all-numbers.tsx";
import { Autopilot } from "./autopilot.tsx";
import { DropOff } from "./drop-off.tsx";
import { Lanes, type Lane } from "./lanes.tsx";
import { Leaderboard } from "./leaderboard.tsx";
import { Changes, Moves } from "./moves.tsx";
import { Responding } from "./responding.tsx";
import { Section } from "./section.tsx";
import { Trend } from "./trend.tsx";
import { measuresOf, VerdictBlock } from "./verdict.tsx";
import { metricText, numberOf, unitsOf, type Units } from "./words.ts";

export interface ScreenProps { view: ResultsView; /** Whether the simulated days can be moved on from here. */ ahead: AheadOffer | null; /** The ads, when the open table below is about something else. */ board: ResultsView["table"] | null; autopilot: AutopilotSettings; role: Role; brandName: string; logo: string | null }

/** Is it working, what should I do now, and why: in that order, at every zoom. */
export function ResultsBody({ view, ahead, board, autopilot, role, brandName, logo }: ScreenProps) {
  const units = unitsOf(view), canEdit = role !== "viewer", early = view.verdict.state === "early", { ad } = view;
  const lanes = platformLanes(view, units);
  return (
    <div className="flex flex-col gap-y-14 md:gap-y-16">
      <VerdictBlock
        view={view} units={units} ahead={ahead}
        aside={ad ? <AdPreview ad={ad} brandName={brandName} logo={logo} scope={view.state.platform} /> : undefined}
        below={ad ? <><div className="grid max-w-[560px] gap-8 sm:grid-cols-2">{measuresOf(view, units)}</div><PanelAndReal ad={ad} view={view} /></> : undefined}
      />

      {ad && view.state.campaign && <Trouble ad={ad} campaignId={view.state.campaign} />}

      <Section id="now" title="Do this now" aside={<Autopilot settings={autopilot} currency={view.currency} canChange={role === "owner" || role === "admin"} />}>
        <Moves actions={view.actions} more={view.moreActions} changes={view.changes} currency={view.currency} pictures={ad ? {} : view.pictures} canEdit={canEdit} state={view.verdict.state} ended={view.ended} paused={view.paused} />
        <Changes changes={view.changes} canEdit={canEdit} now={view.now} />
      </Section>

      {view.state.platform ? <OwnNumbers view={view} /> : (
        <Section id="platforms" title={view.platforms.length > 1 ? "Platforms side by side" : "By platform"}>
          <Lanes lanes={lanes} units={units} label="Platforms by cost, cheapest first" showTrend={lanes.some((l) => l.trend?.some((t) => t.value))} />
          {view.siteCheck && <SiteCheck check={view.siteCheck} />}
        </Section>
      )}

      {!ad && <Leaderboard view={board ? { ...view, table: board } : view} />}
      <Trend view={view} />
      {view.funnel && !early && <DropOff funnel={view.funnel} results={view.goal.plural} />}
      {!early && <Responding view={view} />}
      <AllNumbers view={view} />
    </div>
  );
}

function platformLanes(view: ResultsView, units: Units): Lane[] {
  // "Weak" is said next to the best platform. On this page the target is the line, and whoever is under it is doing fine
  const beatsTarget = (p: ResultsView["platforms"][number]) => p.label.label === "Weak" && units.target !== null && (numberOf(p.numbers, units.costKey) ?? Infinity) <= units.target;
  return view.platforms.map((p) => {
    const here = view.ad?.statuses.find((s) => s.platform === p.platform);
    return {
      id: p.platform, platform: p.platform, name: p.name, href: p.href, label: numberOf(p.numbers, "spend") && !beatsTarget(p) ? p.label : null, status: here?.statusWord ?? null,
      numbers: p.numbers, previous: p.previous, trend: p.trend.map((t) => ({ date: t.date, value: t.results })), open: 1, canChange: view.freshness.find((f) => f.platform === p.platform)?.canStillChange ?? false,
      billed: p.billed ? `${metricText(p.billed.spend, { format: "money" }, p.billed.currency)} billed in ${p.billed.currency}` : null,
    };
  });
}

/** Two counts of the same thing, kept apart on purpose: every platform counts its own way, and two can claim one sale. */
function SiteCheck({ check }: { check: NonNullable<ResultsView["siteCheck"]> }) {
  return (
    <p className="max-w-reading text-ink-2">
      <Tooltip content={<span className="flex flex-col gap-1">{check.rows.map((r) => <span key={r.platform}>{r.name}: {Math.round(r.results).toLocaleString("en-US")} counted by your links, {Math.round(r.platformResults).toLocaleString("en-US")} reported</span>)}</span>}>
        <button type="button" className="rounded-[4px] text-left underline decoration-line-strong decoration-1 underline-offset-4 hover:text-ink">{check.sentence}</button>
      </Tooltip>
    </p>
  );
}

/** One platform on its own: the things only it can tell you. */
function OwnNumbers({ view }: { view: ResultsView }) {
  const p = view.platforms[0], extras = view.extras ?? [];
  if (!p) return null;
  const reach = numberOf(p.numbers, "reach"), often = numberOf(p.numbers, "frequency");
  const items = [
    ...(reach !== null ? [{ key: "reach", label: "People reached", value: Math.round(reach).toLocaleString("en-US"), help: "How many different people saw your ads at least once." }] : []),
    ...(often !== null ? [{ key: "frequency", label: "Times seen per person", value: often.toFixed(1), help: "How often the same person saw them." }] : []),
    ...extras.filter((e) => e.value !== 0).map((e) => ({ key: e.column.key, label: e.column.label, value: typeof e.value === "number" ? metricText(e.value, e.column, view.currency) : String(e.value), help: e.column.meaning })),
  ];
  const noReach = p.platform === "x" && reach === null;
  if (!items.length) return null;
  return (
    <Section id="own" title={`What ${p.name} tells you`} note={p.label.label === "Learning" ? p.label.why : undefined}>
      <dl className={cn("grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3 lg:grid-cols-5")}>
        {items.map((i) => (
          <div key={i.key} title={i.help}>
            <dt className="type-note text-ink-2">{i.label}</dt>
            <dd className="type-figure mt-1.5 text-xl">{i.value}</dd>
          </div>
        ))}
      </dl>
      {noReach && <p className="type-note text-ink-2">X counts people for a whole campaign and for 7 days at most, so pick a shorter time to see how many it reached.</p>}
    </Section>
  );
}
