"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree";
import { SlidersIcon } from "@phosphor-icons/react/dist/ssr/Sliders";
import { Badge, Button, EditableText, IconButton, money, Popover, StickyActionBar, toast, ToneShape } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { routes } from "@/lib/routes.ts";
import { approvePlan, createFromTemplate, renameCampaign } from "@/server/plan/actions.ts";
import { formatUsd } from "@/server/plan/estimate.ts";
import type { PlanScreen } from "@/server/plan/screen.ts";
import { AdvancedSheet, changedCount } from "./advanced-sheet.tsx";
import { Expect } from "./expect.tsx";
import { Headline } from "./headline.tsx";
import { Learned } from "./learned.tsx";
import { MoneySection } from "./money-section.tsx";
import { Notes, TopNotes } from "./notes.tsx";
import { People } from "./people.tsx";
import { CampaignMenu } from "./plan-menu.tsx";
import { ProductPhotos } from "./product-photos.tsx";
import { RewordDialog } from "./reword.tsx";
import { usePlan, type LoadedPlan } from "./use-plan.ts";
import { pageProblem, plural, shortUrl, withProtocol } from "./words.ts";

const NEXT_STEP: Partial<Record<string, string>> = { generating: "See the ads being made", review: "Review the ads", publishing: "Watch it go live", live: "See results", paused: "See results", ended: "See results", failed: "Open the campaign" };
const NOW: Partial<Record<string, string>> = { generating: "Ads are being made from this plan.", review: "The ads are made. You can still change money, dates and platforms.", publishing: "This plan is being published.", live: "This plan is running. Change budgets from Results.", paused: "This plan is paused.", ended: "This campaign has ended." };

/** One sentence came in; one sentence goes back, with everything behind it on the same page. */
export function PlanBoard({ screen, next }: { screen: Omit<PlanScreen, "plan"> & { plan: LoadedPlan }; next: string | null }) {
  const router = useRouter();
  const { campaign, editable, plan } = screen, editor = usePlan(campaign.id, plan), { view, cost } = editor;
  const [advanced, setAdvanced] = useState(false), [going, go] = useTransition();
  const all = editable === "all", ads = view.plan.groups.length * view.plan.adsPerGroup, set = changedCount(plan.advanced);
  // Pictures, video and writing are billed in US dollars. Next to a budget in another currency that needs saying
  const near = plan.usdRate === null ? null : money(cost.totalUsd * plan.usdRate, view.plan.currency);

  // Someone else moved this campaign on, or changed the plan in another window
  const first = useMemo(() => [], []);
  const { rows } = useRealtimeRows({ table: "campaigns", filter: { column: "id", value: campaign.id }, initial: first, pollMs: 15_000 });
  const status = rows[0]?.status, changed = rows[0]?.updated_at, seen = useRef(campaign.updatedAt), moving = useRef(false), mine = useRef(0);
  useEffect(() => { if (!editor.saving) mine.current = Date.now(); }, [editor.saving]);
  useEffect(() => {
    if (!changed || moving.current) return;
    // What this page just saved is already on screen
    const own = editor.saving || Date.now() - mine.current < 4_000, newer = changed > seen.current;
    seen.current = changed > seen.current ? changed : seen.current;
    if (status !== campaign.status || (newer && !own)) router.refresh();
  }, [status, changed]);

  // Another product has other photos, and the server knows them
  const promoted = view.plan.promoted.productId ?? null, loaded = plan.state.plan.promoted.productId ?? null;
  useEffect(() => { if (!editor.saving && promoted !== loaded) router.refresh(); }, [editor.saving, promoted, loaded, router]);

  const make = () => go(async () => {
    moving.current = true;
    const r = await approvePlan({ campaignId: campaign.id }).catch(() => null);
    if (!r?.ok) { moving.current = false; toast.bad(r ? r.error.message : "That did not go through. Check your connection and try again."); return; }
    router.push(routes.campaignAds(campaign.id));
  });
  const useTemplate = () => go(async () => {
    const r = await createFromTemplate({ templateId: campaign.id }).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : "That did not go through. Check your connection and try again."); return; }
    router.push(routes.plan(r.data.campaignId));
  });
  const rename = async (name: string) => { const r = await renameCampaign({ campaignId: campaign.id, name }); if (!r.ok) throw new Error(r.error.message); router.refresh(); };

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center gap-2.5">
        <Link href={campaign.isTemplate ? `${routes.campaigns}?view=templates` : routes.campaigns} className="shrink-0 rounded-[4px] text-ink-2 hover:text-ink hover:underline">{campaign.isTemplate ? "Templates" : "Campaigns"}</Link>
        <span aria-hidden className="h-3.5 w-[1.5px] shrink-0 rotate-[18deg] bg-line-strong" />
        <h1 className="min-w-0 flex-1"><span className="inline-block max-w-full align-bottom"><EditableText label="Campaign name" required maxLength={120} disabled={editable === "none"} value={view.plan.name} onSave={rename} className="font-[600]" /></span></h1>
        {campaign.isExample && <Badge>Example</Badge>}
        <CampaignMenu
          onGone={routes.campaigns} trigger={<IconButton label="More for this campaign" className="-mr-2"><DotsThreeIcon weight="bold" /></IconButton>}
          campaign={{ id: campaign.id, name: view.plan.name, status: campaign.status as never, isTemplate: campaign.isTemplate, hasPlan: true, request: campaign.request, replan: all, launched: ["live", "paused", "ended"].includes(campaign.status) }}
        />
      </header>

      <div className="mt-4 md:mt-5">
        {campaign.status === "failed" && campaign.error && <p role="alert" className="mb-5 flex gap-2.5 rounded-panel bg-bad-soft px-4 py-3 text-bad-ink"><ToneShape tone="bad" className="mt-[5px]" /><span className="max-w-reading">{campaign.error}</span></p>}
        <TopNotes editor={editor} home={screen.homeCountry} editable={editable !== "none" || campaign.status === "generating"} />
      </div>
      <div className="grid gap-x-14 gap-y-9 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_328px]">
        <div className="min-w-0">
          <Headline editor={editor} products={screen.products} editable={editable} budgetNow={screen.budgetNow} />
          <div className="mt-5 flex flex-col gap-2.5 text-ink-2">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5">
              <div className="flex min-w-0 items-baseline gap-x-2"><span className="shrink-0">People land on</span><div className="min-w-0"><EditableText label="Page people land on" placeholder="Add a page" disabled={editable === "none"} value={view.plan.landingUrl ? shortUrl(view.plan.landingUrl) : ""} onSave={async (text) => { const wrong = pageProblem(text); if (wrong) throw new Error(wrong); const r = await editor.commit({ landingUrl: withProtocol(text) || null }, { quiet: true }); if (!r.ok) throw new Error(r.message); }} className="font-[560] text-ink" /></div></div>
              {all && campaign.request && <p>Not what you meant? <RewordDialog campaignId={campaign.id} request={campaign.request} replaces trigger={<button type="button" className="rounded-[4px] font-[560] text-accent-ink hover:underline">Say it another way</button>} /></p>}
            </div>
            {all && screen.photos?.productId === promoted && screen.photos && <ProductPhotos photos={screen.photos} className="mt-1.5" />}
            {all && <Notes editor={editor} place="sentence" limit={1} className="mt-1" />}
          </div>
        </div>
        <Expect editor={editor} editable={editable !== "none"} />
      </div>

      <Learned items={view.plan.learned} notes={view.plan.warnings} />
      <div className="mt-10 flex flex-1 flex-col gap-11 pb-10">
        <MoneySection editor={editor} editable={editable} budgetNow={screen.budgetNow} leftOutLater={screen.leftOutLater} />
        <People editor={editor} personas={screen.personas} editable={all} />
      </div>

      <StickyActionBar
        secondary={editable !== "none" && plan.advanced.options.length > 0 && <Button variant="ghost" icon={<SlidersIcon className="size-[18px]" />} onClick={() => setAdvanced(true)} className="max-sm:px-3">Advanced{set > 0 && <Badge tone="accent">{set}</Badge>}</Button>}
        action={campaign.isTemplate ? <Button variant="primary" loading={going} onClick={useTemplate}>Use this template</Button> : all ? <Button variant="primary" loading={going} loadingLabel="Starting your ads" onClick={make}>Make the ads</Button> : next ? <Button asChild variant="primary"><Link href={next}>{NEXT_STEP[campaign.status] ?? "Open the campaign"}</Link></Button> : null}
      >
        {all ? (
          <>
            <p className="font-[600]">{plural(ads, "ad")} {view.plan.groups.length > 1 ? `for ${view.plan.groups.length} kinds of people` : ""}</p>
            <p className={cost.overCap ? "type-note text-warn-ink" : "type-note text-ink-2"}>
              {cost.overCap ? cost.note : <>About {near ?? formatUsd(cost.totalUsd)} to make. </>}{" "}
              <Popover side="top" aria-label="What making the ads costs" className="w-[320px]" trigger={<button type="button" className="rounded-[4px] font-[560] text-accent-ink hover:underline">{cost.overCap ? "See why" : "What is in that"}</button>}>
                <div className="type-note">
                  <ul className="flex flex-col gap-2">{cost.lines.map((l) => <li key={l.key} className="flex justify-between gap-4"><span>{l.label}</span><span className="tabular font-[580]">{formatUsd(l.costUsd)}</span></li>)}</ul>
                  <p className="mt-3 border-t border-line pt-3 text-ink-2">{cost.note}{view.plan.currency !== "USD" && ` These are US dollars, the currency this work is billed in.${near ? ` ${formatUsd(cost.totalUsd)} is about ${near} today.` : ""}`} This is separate from what you spend on showing them.</p>
                </div>
              </Popover>
            </p>
          </>
        ) : <p className="text-ink-2">{campaign.isTemplate ? "Starts a new campaign from today with this plan." : NOW[campaign.status]}</p>}
      </StickyActionBar>
      {advanced && <AdvancedSheet campaignId={campaign.id} advanced={plan.advanced} currency={view.plan.currency} cost={cost} onClose={() => setAdvanced(false)} />}
    </div>
  );
}
