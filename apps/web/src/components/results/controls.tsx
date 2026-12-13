"use client";
import type { ReactNode } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/ssr/ChatCircleText";
import { FunnelSimpleIcon } from "@phosphor-icons/react/dist/ssr/FunnelSimple";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { Badge, Button, cn, DateRangePicker, Field, Menu, PlatformMark, Popover, RANGE_PRESETS, Segmented, Select, type DateRangeValue, type MenuEntry, type RangePreset } from "@marketone/ui";
import type { Platform } from "@marketone/core";
import type { StatusFilter } from "@/lib/results-params.ts";
import { STATUS_FILTERS, zoomTo } from "@/lib/results-params.ts";
import type { ResultsView } from "@/server/results/types.ts";
import { useResults, ZoomLink } from "./nav.tsx";
import { filterCount, FORMAT_WORDS, STATUS_FILTER_WORDS } from "./words.ts";

type ControlsView = Pick<ResultsView, "crumbs" | "level" | "filters" | "range" | "goal" | "title" | "examples">;

export function Controls({ view, today, onAsk, menu }: { view: ControlsView; today: string; onAsk: () => void; menu?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-w-0 items-center justify-between gap-4">
        <Where view={view} />
        <div className="flex shrink-0 items-center gap-1.5">
          <Button icon={<ChatCircleTextIcon aria-hidden className="size-[18px] text-ink-2" />} onClick={onAsk}><span className="sm:hidden">Ask</span><span className="max-sm:hidden">Ask a question</span></Button>
          {menu}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 max-md:justify-start">
        <Scope platforms={view.filters.platforms} />
        <div className="flex min-w-0 items-center gap-2 md:ml-auto">
          <Dates view={view} today={today} />
          {view.level !== "ad" && <FilterButton view={view} />}
        </div>
      </div>
    </div>
  );
}

/* ---------- Where you are ---------- */

const pick = "-mx-1.5 inline-flex min-w-0 items-center gap-1.5 rounded-chip px-1.5 py-1 hover:bg-[color-mix(in_oklab,var(--ink)_7%,transparent)]";

/** The way back up, with the last step open to change: another campaign, another audience, or one level further down. */
function Where({ view }: { view: ControlsView }) {
  const { state, hrefWith, go } = useResults();
  const here = view.crumbs.at(-1)!, above = view.crumbs.slice(0, -1), back = above.at(-1);
  const { campaigns, groups } = view.filters;
  const to = (zoom: Parameters<typeof zoomTo>[1]) => hrefWith(zoomTo(state, zoom));
  const item = (c: (typeof campaigns)[number]): MenuEntry => ({ label: c.name, hint: c.isExample ? "Example" : CAMPAIGN_STATUS[c.status], checked: c.id === state.campaign, onSelect: () => go(to({ campaign: c.id })) });
  const own = campaigns.filter((c) => !c.isExample), examples = campaigns.filter((c) => c.isExample);
  const campaignItems: MenuEntry[] = [...own.map(item), ...(own.length && examples.length ? [{ type: "heading" as const, label: "Examples, not counted in your results" }] : []), ...examples.map(item)];
  const groupItems: MenuEntry[] = groups.map((g) => ({ label: g.name, checked: g.id === state.group, onSelect: () => go(to({ campaign: state.campaign, group: g.id })) }));
  const items = view.level === "workspace" || view.level === "campaign" ? campaignItems : view.level === "group" ? groupItems : [];
  const name = <span className="truncate">{view.title}</span>;

  return (
    <nav aria-label="What you are looking at" className="flex min-w-0 max-w-full items-center text-base">
      {back && (
        <ZoomLink href={back.href} aria-label={`Back to ${back.name}`} className="-ml-2 mr-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-[color-mix(in_oklab,var(--ink)_7%,transparent)] hover:text-ink lg:hidden"><CaretLeftIcon aria-hidden className="size-[18px]" /></ZoomLink>
      )}
      <ol className="flex min-w-0 items-center">
        {above.map((c) => (
          <li key={c.level} className="hidden min-w-0 items-center lg:flex">
            <ZoomLink href={c.href} className="max-w-[18ch] truncate rounded-[4px] text-ink-2 hover:text-ink hover:underline xl:max-w-[24ch]">{c.name}</ZoomLink>
            <Slash />
          </li>
        ))}
        <li className="flex min-w-0 items-center px-1.5 -mx-1.5">
          {items.length > 1 || (view.level === "workspace" && items.length > 0)
            ? <Menu align="start" items={items} trigger={<button type="button" aria-current="page" className={cn(pick, "font-[640]")}>{name}<CaretDownIcon aria-hidden weight="bold" className="size-3.5 shrink-0 text-ink-3" /></button>} />
            : <span aria-current="page" className="truncate font-[640]">{here.name}</span>}
        </li>
        {view.examples && <li className="ml-2.5 shrink-0"><Badge>{state.campaign ? "Example" : "Examples"}</Badge></li>}
        {view.level === "campaign" && groups.length > 0 && (
          <li className="hidden shrink-0 items-center sm:flex">
            <Slash />
            <Menu align="start" items={groupItems} trigger={<button type="button" className={cn(pick, "text-ink-2 hover:text-ink")}>All audiences<CaretDownIcon aria-hidden weight="bold" className="size-3.5 shrink-0 text-ink-3" /></button>} />
          </li>
        )}
      </ol>
    </nav>
  );
}
const Slash = () => <span aria-hidden className="mx-2.5 h-3.5 w-[1.5px] shrink-0 rotate-[18deg] bg-line-strong" />;
const CAMPAIGN_STATUS: Record<string, string> = { live: "Live", paused: "Paused", ended: "Ended", publishing: "Going live", failed: "Needs a fix", review: "Waiting for you" };

/* ---------- Scope ---------- */

function Scope({ platforms }: { platforms: ResultsView["filters"]["platforms"] }) {
  const { state, set } = useResults();
  if (platforms.length < 2) return null;
  const change = (v: string) => set({ platform: v === "all" ? null : (v as Platform), cols: null, sort: null });
  const value = state.platform ?? "all";
  return (
    <>
      <Segmented
        aria-label="Platform" className="hidden shrink-0 lg:inline-flex" value={value} onChange={change}
        options={[{ value: "all", label: "All" }, ...platforms.map((p) => ({ value: p.key as string, label: state.platform === p.key ? <><PlatformMark platform={p.key} size={18} decorative />{p.name}</> : <PlatformMark platform={p.key} size={18} decorative />, "aria-label": p.name }))]}
      />
      <Select
        aria-label="Platform" className="w-auto shrink-0 lg:hidden" value={value} onChange={change}
        options={[{ value: "all", label: "All platforms" }, ...platforms.map((p) => ({ value: p.key as string, label: p.name, icon: <PlatformMark platform={p.key} size={18} decorative /> }))]}
      />
    </>
  );
}

/* ---------- Dates ---------- */

const PRESETS = RANGE_PRESETS.map((p) => p.key);

function Dates({ view, today }: { view: ControlsView; today: string }) {
  const { state, set } = useResults();
  const custom = state.range === "custom";
  const value: DateRangeValue = { preset: custom ? null : (state.range as RangePreset), from: custom ? (state.from ?? view.range.since) : view.range.since, to: custom ? (state.to ?? view.range.until) : view.range.until };
  return (
    <DateRangePicker
      className="shrink-0" align="end" today={today} presets={PRESETS} value={value} compare={state.compare}
      onCompareChange={(compare) => set({ compare })}
      onChange={(v) => set(v.preset ? { range: v.preset, from: null, to: null, grain: null } : { range: "custom", from: v.from, to: v.to, grain: null })}
    />
  );
}

/* ---------- Filters ---------- */

const ANY = "any";

function FilterButton({ view }: { view: ControlsView }) {
  const { state, set } = useResults();
  const { goals, formats } = view.filters, count = filterCount(state);
  const showGoal = view.level === "workspace" && goals.length > 1, showFormat = formats.length > 1 || state.format !== null;
  const any = (label: string) => ({ value: ANY, label });
  return (
    <Popover
      align="end" aria-label="Filters" className="w-72"
      trigger={<Button className="shrink-0 max-sm:px-3" icon={<FunnelSimpleIcon aria-hidden className="size-[18px] text-ink-2" />}><span className="max-sm:sr-only">Filter</span>{count > 0 && <span className="type-dense -mr-1 rounded-[5px] max-sm:absolute max-sm:-right-0.5 max-sm:-top-1.5 bg-accent px-1.5 font-[640] text-on-accent">{count}</span>}</Button>}
    >
      <div className="flex flex-col gap-4">
        {showGoal && <Field label="Goal" hint="A sale and a sign-up cannot be added up, so one goal shows at a time."><Select value={view.goal.key} onChange={(goal) => set({ goal })} options={goals.map((g) => ({ value: g.key, label: g.label }))} /></Field>}
        <Field label="How ads are doing"><Select value={state.status ?? ANY} onChange={(v) => set({ status: v === ANY ? null : (v as StatusFilter) })} options={[any("Any"), ...STATUS_FILTERS.map((s) => ({ value: s as string, label: STATUS_FILTER_WORDS[s] }))]} /></Field>
        {showFormat && <Field label="Kind of ad"><Select value={state.format ?? ANY} onChange={(v) => set({ format: v === ANY ? null : (v as never) })} options={[any("Any"), ...formats.map((f) => ({ value: f as string, label: FORMAT_WORDS[f] ?? f }))]} /></Field>}
        {count > 0 && <Button variant="ghost" size="sm" className="self-start" onClick={() => set({ goal: null, status: null, format: null })}>Clear filters</Button>}
      </div>
    </Popover>
  );
}

/** What is being left out, each with a way to bring it back. */
export function ActiveFilters() {
  const { state, set } = useResults();
  const on = [
    state.status && { key: "status", text: `Only ${STATUS_FILTER_WORDS[state.status].toLowerCase()}`, clear: () => set({ status: null }) },
    state.format && { key: "format", text: `Only ${(FORMAT_WORDS[state.format] ?? state.format).toLowerCase()}`, clear: () => set({ format: null }) },
  ].filter((f): f is { key: string; text: string; clear: () => void } => Boolean(f));
  if (!on.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {on.map((f) => (
        <li key={f.key}>
          <button type="button" onClick={f.clear} aria-label={`${f.text}. Remove this filter`} className="inline-flex h-7 items-center gap-1.5 rounded-chip bg-accent-soft pl-2.5 pr-2 text-sm font-[560] text-accent-ink hover:shadow-[inset_0_0_0_1px_var(--accent-line)]">
            {f.text}<XIcon aria-hidden weight="bold" className="size-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}
