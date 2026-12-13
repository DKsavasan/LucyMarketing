"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import type { Platform } from "@marketone/core";
import { BudgetBar, Button, cn, IconButton, money, percent, PLATFORM_NAMES, PlatformMark, PlatformMarks, Segmented, useDates, type BudgetSegment } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { setPlatformIncluded } from "@/server/plan/actions.ts";
import type { PlanChange } from "@/server/plan/change.ts";
import type { PlanScreen } from "@/server/plan/screen.ts";
import { enoughFor } from "./enough.ts";
import { Notes } from "./notes.tsx";
import type { PlanEditor } from "./use-plan.ts";
import { listOf, moneyStep, perDay, plural } from "./words.ts";

/** Where the money goes and why. One bar, cut by platform or by people; drag a divider and everything follows. */
export function MoneySection({ editor, editable, budgetNow, leftOutLater: gone }: { editor: PlanEditor; editable: PlanScreen["editable"] } & Pick<PlanScreen, "budgetNow" | "leftOutLater">) {
  const { view, inputs, commit, preview } = editor, { plan, byPlatform, groupIds, split, chosen, days } = view;
  const [by, setBy] = useState<"platform" | "people">("platform"), dates = useDates();
  const open = editable !== "none", funded = plan.groups.map((g, i) => ({ g, id: groupIds[i]! })).filter(({ g }) => g.budgetShare > 0), people = by === "people" && funded.length > 1;

  const since = budgetNow?.changedOn ? ` on ${dates.day(budgetNow.changedOn)}` : "", strong = (text: string) => <b className="font-[620] text-ink">{text}</b>;
  const now = budgetNow && (Math.abs(budgetNow.total - plan.totalBudget) < 0.005
    ? <>The daily budget was changed to {strong(`about ${perDay(budgetNow.perDay, plan.currency)}`)}{since}. The amount in all stayed the same.</>
    : <>The budget was changed to {strong(`${money(budgetNow.total, plan.currency)} in all`)}{since}, about {perDay(budgetNow.perDay, plan.currency)} until {dates.day(plan.endsOn)}.</>);

  const platformMin = (p: Platform) => { const goal = inputs.platforms.find((x) => x.platform === p)?.goals[plan.goal]; return Math.max((goal?.minPerGroup ?? 0) * new Set(split.filter((s) => s.platform === p).map((s) => s.groupId)).size, goal?.minPerCampaign ?? 0) * days; };
  const groupMin = (id: string) => split.filter((s) => s.groupId === id).reduce((n, s) => n + (inputs.platforms.find((x) => x.platform === s.platform)?.goals[plan.goal]?.minPerGroup ?? 0), 0) * days;
  // Never above what it already has, or the divider could not move at all
  const floor = (min: number, amount: number) => Math.min(amount, min);
  const segments: BudgetSegment[] = people
    ? funded.map(({ g, id }) => { const amount = plan.totalBudget * g.budgetShare; return { id, label: g.name, amount, min: floor(groupMin(id), amount) }; })
    : byPlatform.map((b) => ({ id: b.platform, platform: b.platform, label: PLATFORM_NAMES[b.platform], amount: b.total, min: floor(platformMin(b.platform), b.total) }));
  const change = (next: BudgetSegment[]): PlanChange => { const total = next.reduce((n, s) => n + s.amount, 0) || 1, shares = Object.fromEntries(next.map((s) => [s.id, s.amount / total])); return people ? { groupShares: shares } : { platformShares: shares }; };
  const moved = people ? Object.keys(chosen.groupShares).length > 0 : Object.keys(chosen.platformShares).length > 0;

  return (
    <section aria-labelledby="money">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-0.5">
          <h2 id="money" className="type-title tabular">{Number.isInteger(plan.totalBudget / Math.max(1, days)) ? "" : "About "}{perDay(plan.totalBudget / Math.max(1, days), plan.currency)} for {plural(days, "day")}</h2>
          <p className="tabular text-ink-2">{money(plan.totalBudget, plan.currency)} in all{budgetNow && ", as first planned"}</p>
          {budgetNow ? <p className="basis-full text-ink-2">{now}</p> : gone && gone.planned > plan.totalBudget && (
            <p className="basis-full text-ink-2">You left {listOf(gone.platforms.map((p) => PLATFORM_NAMES[p]))} out, so {strong(money(gone.planned - plan.totalBudget, plan.currency))} of the {money(gone.planned, plan.currency)} you planned is not spent.</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {moved && open && <Button size="sm" variant="ghost" onClick={() => void commit(people ? { groupShares: null } : { platformShares: null })}>Use Lucy’s split</Button>}
          {funded.length > 1 && <Segmented size="sm" aria-label="Split by" value={by} onChange={setBy} options={[{ value: "platform", label: "By platform" }, { value: "people", label: "By people" }]} />}
        </div>
      </header>
      <BudgetBar
        key={by} size="lg" label={people ? "Budget by people" : "Budget by platform"} segments={segments} currency={plan.currency} step={moneyStep(plan.totalBudget)} className={cn("mt-4", !people ? "[&>ul]:hidden" : funded.every(({ g }) => g.budgetShare >= 0.2) && "md:[&>ul]:hidden")}
        onChange={open && segments.length > 1 ? (next) => preview(change(next)) : undefined} onCommit={(next) => void commit(change(next))}
      />
      <Notes editor={editor} place="money" editable={open} className="mt-4" />
      <PlatformRows editor={editor} editable={editable} />
    </section>
  );
}

function PlatformRows({ editor, editable }: { editor: PlanEditor; editable: PlanScreen["editable"] }) {
  const router = useRouter();
  const { view, inputs, commit, run, campaignId } = editor, { plan, byPlatform, leftOut } = view, list = useRef<HTMLUListElement>(null), [more, setMore] = useState(false), open = editable !== "none";
  // What it takes to run one the budget is too small for, checked by working the plan out with it
  const prices = useMemo(() => {
    const out: Partial<Record<Platform, number | null>> = {};
    if (more && open) for (const l of leftOut) if (l.code === "budget") out[l.platform] = enoughFor(view, inputs, [...byPlatform.map((b) => b.platform), l.platform]);
    return out;
  }, [more, open, view, inputs]);
  const raise = (platform: Platform, totalBudget: number) => void commit({ platforms: [...byPlatform.map((b) => b.platform), platform], totalBudget }).then((r) => { if (r.ok) router.refresh(); });
  const include = (platform: Platform, included: boolean) => void run(() => setPlatformIncluded({ campaignId, platform, included })).then((r) => { if (r.ok) router.refresh(); });
  return (
    <div className="mt-4">
      <ul className="divide-y divide-line">
        {byPlatform.map((b) => {
          const p = plan.platforms.find((x) => x.platform === b.platform);
          return (
            <Line key={b.platform} platform={b.platform} amount={<><span className="font-[620]">{perDay(b.dailyBudget, plan.currency)}</span> <span className="text-ink-3">{percent(b.share, { digits: 0 })}</span></>} text={p?.reason}
              action={open && byPlatform.length > 1 && <IconButton size="sm" label={`Leave out ${PLATFORM_NAMES[b.platform]}`} className="text-ink-3" onClick={() => include(b.platform, false)}><XIcon weight="bold" className="size-3.5" /></IconButton>} />
          );
        })}
      </ul>
      {leftOut.length > 0 && (
        <div className="border-t border-line">
          <button type="button" aria-expanded={more} onClick={() => { setMore(!more); if (!more) requestAnimationFrame(() => list.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })); }} className="flex w-full items-center gap-2.5 rounded-control py-3 text-left text-ink-2 hover:text-ink">
            <PlatformMarks platforms={leftOut.map((l) => l.platform)} size={16} className={cn("transition-opacity", !more && "opacity-60 grayscale")} />
            <span className="min-w-0">Not using {listOf(leftOut.map((l) => l.name))}</span>
            <CaretDownIcon aria-hidden weight="bold" className={cn("size-3.5 shrink-0 text-ink-3 transition-transform", more && "rotate-180")} />
          </button>
          {more && (
            <ul ref={list} className="scroll-mb-28 divide-y divide-line border-t border-line pb-1">
              {leftOut.map((l) => (
                <Line key={l.platform} platform={l.platform} quiet text={l.reason}
                  action={open && (
                    l.code === "not_connected" ? <Button asChild size="sm"><Link href={routes.connections}>Connect</Link></Button>
                      : l.code === "budget" ? prices[l.platform] && <Button size="sm" onClick={() => raise(l.platform, prices[l.platform]!)}>Add, with {money(prices[l.platform]!, plan.currency)} in total</Button>
                      : l.code !== "not_allowed" && l.code !== "needs_app" && <Button size="sm" onClick={() => include(l.platform, true)}>Add</Button>
                  )} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Line({ platform, amount, text, action, quiet }: { platform: Platform; amount?: ReactNode; text?: ReactNode; action?: ReactNode; quiet?: boolean }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-3 md:min-h-[53px] md:grid-cols-[168px_168px_minmax(0,1fr)_auto] md:py-2">
      <PlatformMark platform={platform} withName size={20} className={cn("font-[600]", quiet && "text-ink-2")} />
      <span className={cn("tabular text-sm", !amount && "max-md:hidden", "max-md:order-4 max-md:col-span-2 max-md:pl-7")}>{amount}</span>
      <span className="text-ink-2 max-md:order-5 max-md:col-span-2 max-md:pl-7">{text}</span>
      <span className="flex min-w-8 justify-end">{action}</span>
    </li>
  );
}
