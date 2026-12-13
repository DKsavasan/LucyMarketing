"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree";
import type { AspectRatio, CampaignStatus } from "@marketone/core";
import { Badge, Button, cn, DayRange, EmptyState, FRAME_SHAPES, IconButton, money, number, PageHeader, PlatformMarks, StatusShape, Tabs, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { routes } from "@/lib/routes.ts";
import { createFromTemplate } from "@/server/plan/actions.ts";
import type { CampaignSummary } from "@/server/plan/campaigns.ts";
import { CampaignMenu } from "./plan-menu.tsx";
import { RemoveExamples } from "./remove-examples.tsx";
import { lowerFirst } from "./words.ts";

export type ListView = "campaigns" | "templates" | "archived";
const GROUPS: { title: string; of: CampaignStatus[] }[] = [
  { title: "Waiting for you", of: ["review", "plan_ready", "failed", "draft"] },
  { title: "Being made", of: ["planning", "generating", "publishing"] },
  { title: "Running", of: ["live", "paused"] },
  { title: "Finished", of: ["ended"] },
];

export function CampaignList({ workspaceId, campaigns, templates, archived, view: first, canRemoveExamples }: { workspaceId: string; campaigns: CampaignSummary[]; templates: CampaignSummary[]; archived: CampaignSummary[]; view: ListView; canRemoveExamples: boolean }) {
  const [view, setView] = useState(first);
  useEffect(() => setView(first), [first]);
  useLiveList(workspaceId, campaigns);
  const open = (next: ListView) => { setView(next); window.history.replaceState(null, "", next === "campaigns" ? routes.campaigns : `${routes.campaigns}?view=${next}`); };
  const tabs = [{ value: "campaigns" as const, label: "Campaigns", count: campaigns.length }, { value: "templates" as const, label: "Templates", count: templates.length }, ...(archived.length || view === "archived" ? [{ value: "archived" as const, label: "Archived", count: archived.length }] : [])];
  const examples = [...campaigns, ...archived].filter((c) => c.isExample).length, clear = (rows: CampaignSummary[]) => canRemoveExamples && rows.some((c) => c.isExample) && <RemoveExamples count={examples} />;
  const extra = templates.length > 0 || archived.length > 0 || view !== "campaigns";

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader title="Campaigns" />
      {extra && <Tabs aria-label="What to show" className="mt-4" items={tabs} value={view} onChange={open} />}
      {view === "campaigns" && (
        <div className="mt-8 flex flex-col gap-11">
          {GROUPS.map(({ title, of }) => {
            const rows = campaigns.filter((c) => of.includes(c.status));
            return rows.length > 0 && <Group key={title} title={title} action={clear(rows)}>{rows.map((c, i) => <CampaignRow key={c.id} campaign={c} lead={i === 0 && title === "Waiting for you"} />)}</Group>;
          })}
          {!campaigns.length && <EmptyState size="section" title="Nothing here right now" action={<Button asChild variant="primary"><Link href={routes.newCampaign}>New campaign</Link></Button>}>Start one from a sentence, or from a template you saved.</EmptyState>}
        </div>
      )}
      {view === "templates" && (templates.length
        ? <Group className="mt-8" title="Start again from a plan you liked">{templates.map((c) => <CampaignRow key={c.id} campaign={c} />)}</Group>
        : <EmptyState size="section" className="mt-6" title="No templates yet">When a plan works, open its menu and choose “Save as template”. It keeps the people, platforms and budget, ready to run again.</EmptyState>)}
      {view === "archived" && (archived.length
        ? <Group className="mt-8" title="Put away, with their results still counted" action={clear(archived)}>{archived.map((c) => <CampaignRow key={c.id} campaign={c} />)}</Group>
        : <EmptyState size="section" className="mt-6" title="Nothing archived">Finished campaigns you archive are kept here.</EmptyState>)}
    </div>
  );
}

/** Reads the page again when a campaign is added, moves on or goes away. */
function useLiveList(workspaceId: string, shown: CampaignSummary[]) {
  const router = useRouter(), none = useMemo(() => [], []);
  const { rows, status } = useRealtimeRows({ table: "campaigns", filter: { column: "workspace_id", value: workspaceId }, initial: none, pollMs: 10_000 });
  const now = rows.filter((r) => !r.is_template && !(r.advanced as { archivedAt?: unknown } | null)?.archivedAt).map((r) => `${r.id}:${r.status}:${r.name}`).sort().join();
  const was = shown.map((c) => `${c.id}:${c.status}:${c.name}`).sort().join();
  const read = rows.length > 0 || status === "live";
  useEffect(() => { if (!read || now === was) return; const t = setTimeout(() => router.refresh(), 600); return () => clearTimeout(t); }, [read, now, was, router]);
}

function Group({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={className}><div className="flex items-center justify-between gap-4"><h2 className="type-subheading">{title}</h2>{action}</div><ul className="mt-1">{children}</ul></section>;
}

const STEP: Record<CampaignStatus, (c: CampaignSummary) => string> = {
  draft: () => "Open", planning: () => "Open", plan_ready: () => "Look over the plan", generating: () => "Watch", review: (c) => (c.ads.waiting ? `Review ${c.ads.waiting} ${c.ads.waiting === 1 ? "ad" : "ads"}` : "Publish the ads"),
  publishing: () => "Watch", live: () => "See results", paused: () => "See results", ended: (c) => (c.href === routes.publish(c.id) ? "Open" : "See results"), failed: () => "Take a look",
};

/** One campaign, its ads standing on the line under it. */
function CampaignRow({ campaign: c, lead }: { campaign: CampaignSummary; /** The one thing to do next on this page */ lead?: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const href = c.isTemplate ? routes.plan(c.id) : c.href;
  const use = () => start(async () => {
    const r = await createFromTemplate({ templateId: c.id }).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : "That did not go through. Try again."); return; }
    router.push(routes.plan(r.data.campaignId));
  });
  return (
    <li className="group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 border-b-[1.5px] border-line-strong transition-colors hover:border-ink focus-within:border-ink md:min-h-[92px] xl:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)_minmax(0,1.15fr)_188px] xl:gap-x-8">
      <div className="flex min-w-0 items-end gap-4 self-stretch md:gap-5">
        <Thumbs campaign={c} />
        <div className="min-w-0 flex-1 self-center py-3.5">
          <h3 className="line-clamp-2 [overflow-wrap:anywhere]"><Link href={href} className="type-subheading outline-none after:absolute after:inset-0 after:rounded-control focus-visible:after:outline-2 focus-visible:after:outline-accent-ink">{c.name}</Link></h3>
          <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-ink-2">
            {!c.isTemplate && <Status campaign={c} />}
            {c.isExample && <Badge>Example</Badge>}
            <PlatformMarks platforms={c.platforms.map((p) => p.platform)} size={15} />
          </p>
          {c.error && <p className="type-note mt-1 line-clamp-2 text-ink-2">{c.error}</p>}
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 xl:hidden"><Money campaign={c} /><Result campaign={c} /></div>
        </div>
      </div>
      <div className="max-xl:hidden"><Money campaign={c} /></div>
      <div className="max-xl:hidden"><Result campaign={c} /></div>
      <div className="relative z-10 flex items-center justify-end gap-1 max-md:self-start max-md:pt-3">
        {c.isTemplate
          ? <Button size="sm" variant="primary" loading={busy} onClick={use}>Use it</Button>
          : <Button asChild size="sm" variant={lead ? "primary" : "quiet"} className="max-md:hidden"><Link href={c.href} tabIndex={-1} aria-hidden>{STEP[c.status](c)}</Link></Button>}
        <CampaignMenu
          trigger={<IconButton size="sm" label={`More for ${c.name}`}><DotsThreeIcon weight="bold" /></IconButton>}
          campaign={{ id: c.id, name: c.name, status: c.status, isTemplate: c.isTemplate, archived: c.archived, hasPlan: c.totalBudget !== null && c.status !== "planning", launched: Boolean(c.result) || ["live", "paused", "ended"].includes(c.status) }}
        />
      </div>
    </li>
  );
}

const EMPTY: AspectRatio[] = ["9:16", "4:5", "1:1"];
function Thumbs({ campaign: c }: { campaign: CampaignSummary }) {
  const shapes = EMPTY.map((aspect, i) => ({ aspect, url: c.thumbnails[i]?.url ?? null }));
  const filled = c.thumbnails.length > 0;
  return (
    <span aria-hidden className="flex w-[74px] shrink-0 items-end gap-[3px] overflow-hidden pt-3 md:w-[132px] md:gap-1" style={{ "--H": "68px" } as React.CSSProperties}>
      {(filled ? shapes.filter((s) => s.url) : shapes).map((s, i) => (
        <span
          key={s.aspect} className={cn("relative block shrink-0 overflow-hidden rounded-[5px] rounded-b-none", i === 2 && "max-md:hidden", s.url ? "bg-sunken" : "bg-[color-mix(in_oklab,var(--accent-soft)_55%,var(--ground))] shadow-[inset_0_0_0_1.5px_var(--accent-line)]")}
          style={{ width: `calc(var(--H) * ${FRAME_SHAPES[s.aspect].w})`, height: `calc(var(--H) * ${FRAME_SHAPES[s.aspect].t})` }}
        >{s.url && <img src={s.url} alt="" loading="lazy" className="size-full object-cover" />}</span>
      ))}
    </span>
  );
}

function Status({ campaign: c }: { campaign: CampaignSummary }) {
  const shape = c.status === "live" || c.status === "paused" || c.status === "ended" ? <StatusShape status={c.status} /> : c.status === "failed" ? <ToneShape tone="bad" /> : c.status === "planning" || c.status === "generating" || c.status === "publishing" ? <WorkingMark className="text-[11px] text-accent-ink" /> : <ToneShape tone="accent" />;
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-[560] text-ink">{shape}{c.statusLabel}</span>;
}

function Money({ campaign: c }: { campaign: CampaignSummary }) {
  if (c.totalBudget === null) return null;
  const dates = c.startsOn && c.endsOn && !c.isTemplate ? <DayRange from={c.startsOn} to={c.endsOn} /> : null;
  return (
    <div className="min-w-0 max-w-[220px] text-sm">
      <p className="tabular truncate">{c.spend > 0 ? <><span className="font-[600]">{money(c.spend, c.currency)}</span> <span className="text-ink-2">of {money(c.totalBudget, c.currency)}</span></> : <><span className="font-[600]">{money(c.totalBudget, c.currency)}</span> <span className="text-ink-2">to {lowerFirst(c.goal.label)}</span></>}</p>
      {c.spend > 0 && c.spent !== null && <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--ink)_11%,transparent)] max-xl:hidden"><span className="block h-full rounded-full bg-ink-3" style={{ width: `${Math.min(100, c.spent * 100)}%` }} /></span>}
      {dates && <p className="mt-0.5 text-ink-2 max-xl:hidden xl:mt-1">{dates}</p>}
    </div>
  );
}

function Result({ campaign: c }: { campaign: CampaignSummary }) {
  const r = c.result;
  if (!r) return null;
  const per = c.goal.key === "awareness" ? "per 1,000 people" : "each";
  return (
    <div className="min-w-0 text-sm">
      <p className="truncate"><span className="type-subheading tabular">{number(r.results, { compact: true })}</span> {r.word}</p>
      {r.cost !== null && (
        <p className="flex items-center gap-1.5 text-ink-2 max-xl:hidden xl:mt-0.5">
          {r.onTarget !== null && <ToneShape tone={r.onTarget ? "good" : "warn"} className="size-2.5" />}
          <span className="tabular truncate">{money(r.cost, c.currency)} {per}{r.target !== null && `, ${r.onTarget ? "under" : "over"} your ${money(r.target, c.currency)}`}</span>
        </p>
      )}
    </div>
  );
}
