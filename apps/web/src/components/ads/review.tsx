"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree";
import type { Platform } from "@marketone/core";
import { Badge, Breadcrumb, Button, cn, DemoBadge, EmptyState, FrameWords, IconButton, Menu, PLATFORM_NAMES, PlatformMark, Segmented, StickyActionBar, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { ActionResult } from "@/server/contract.ts";
import { approveAd, approveAll, declineAd, makeMissingAds, makeVariants, regenerateAd, restoreAd, retryImages, swapInRunnerUp } from "@/server/generation/actions.ts";
import { addAd } from "@/server/publish/actions.ts";
import type { GalleryGroup, GalleryView } from "@/server/generation/loaders.ts";
import type { AdCard } from "@/server/generation/views.ts";
import { AddPhotoButton, useAddPhoto } from "./add-photo.tsx";
import { SimulatedBadge } from "./crowd.tsx";
import type { AdBrand, Audience, Reaction } from "./load.ts";
import { MoreLikeThis } from "./more-like-this.tsx";
import { AdPreview } from "./preview.tsx";
import { SwapDialog, type SwapWith } from "./swap.tsx";
import { busiest, FORMAT_SHAPE, firstSentence, FORMAT_WORDS, OFFLINE, plural, POST_WIDTH } from "./words.ts";

type Status = AdCard["status"];
const LIST = new Intl.ListFormat("en", { type: "conjunction" });
const call = async <T,>(act: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> => { try { return await act(); } catch { return { ok: false, error: { message: OFFLINE } }; } };

/** The finished ads, group by group, in their true shapes and the way people will meet them. */
export function Review({ view, brand, audience }: { view: GalleryView; brand: AdBrand; audience: Audience }) {
  const router = useRouter(), { reactions } = audience;
  const [wanted, setPlatform] = useState<Platform | null>(null);
  const [said, setSaid] = useState<Record<string, Status>>({});
  const [swapping, setSwapping] = useState<{ ad: AdCard; group: GalleryGroup } | null>(null), [more, setMore] = useState<AdCard | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [publishing, publish] = useTransition();
  useEffect(() => setSaid({}), [view]);

  // Sent to the platform a moment ago, before the platform has answered
  const [joining, setJoining] = useState<string[]>([]);

  const statusOf = (ad: AdCard): Status => said[ad.id] ?? ad.status;
  const picked = view.groups.flatMap((g) => g.picked).filter((a) => statusOf(a) === "ready" || statusOf(a) === "approved");
  const approved = picked.filter((a) => statusOf(a) === "approved").length, open = picked.length - approved, making = view.counts.generating;
  const platform = wanted ?? busiest(view.platforms, picked);
  // While one is being made the count is about to change
  const gap = making > 0 ? null : view.gap;
  const launched = view.campaign.isLaunched, running = view.campaign.takesAds, sent = picked.filter((a) => a.isLive && !view.turnedDown[a.id]?.nowhere).length;

  const decide = async (ad: AdCard, next: Status, act: () => Promise<ActionResult<unknown>>): Promise<boolean> => {
    setSaid((s) => ({ ...s, [ad.id]: next }));
    const result = await call(act);
    if (!result.ok) { setSaid((s) => { const { [ad.id]: _, ...rest } = s; return rest; }); toast.bad(result.error.message); return false; }
    router.refresh();
    return true;
  };
  const decline = async (ad: AdCard) => {
    if (await decide(ad, "declined", () => declineAd({ adId: ad.id }))) toast.show("Ad declined", { id: `declined-${ad.id}`, action: { label: "Undo", onClick: () => void decide(ad, "ready", () => restoreAd({ adId: ad.id })) } });
  };
  const simple = async (key: string, act: () => Promise<ActionResult<unknown>>, done: string): Promise<boolean> => {
    setBusy(key);
    const result = await call(act);
    setBusy(null);
    if (result.ok) { toast.good(done); router.refresh(); } else toast.bad(result.error.message);
    return result.ok;
  };
  const photo = useAddPhoto(view.addPhoto?.productId ?? null, async () => {
    if (!(await simple("pictures", () => retryImages({ campaignId: view.campaign.id }), "Photo added. The pictures are being made again"))) router.refresh();
  });
  const swap = async (w: SwapWith) => {
    setBusy("runnerUpId" in w ? w.runnerUpId : w.conceptId);
    const result = await call(() => swapInRunnerUp({ ...w, ...(swapping ? { insteadOf: swapping.ad.id } : {}) }));
    setBusy(null);
    if (!result.ok) return void toast.bad(result.error.message);
    setSwapping(null);
    toast.good(result.data.making ? "That idea is being made now" : "Ad swapped in");
    router.refresh();
  };
  const all = (then?: () => void) => publish(async () => {
    if (open > 0 && (approved === 0 || !then)) {
      const result = await call(() => approveAll({ campaignId: view.campaign.id }));
      if (!result.ok) return void toast.bad(result.error.message);
      if (!then) { router.refresh(); return; }
    }
    then?.();
  });

  return (
    <div className="flex flex-1 flex-col">
      <Breadcrumb Link={Link} items={[{ label: "Campaigns", href: routes.campaigns }, { label: view.campaign.name, href: routes.plan(view.campaign.id) }, { label: "Ads" }]} />
      <h1 className="type-display tabular mt-5">{!picked.length ? (view.groups.some((g) => g.runnerUps.length || g.setAside.some((a) => a.status !== "failed")) ? "No ads picked yet" : "No ads finished yet") : running ? `${plural(picked.length, "ad")} in this campaign` : approved === picked.length && !making ? `${plural(approved, "ad")} approved` : `Your ${plural(picked.length, "ad").replace(/^1 /, "")} ${picked.length === 1 ? "is" : "are"} ready`}</h1>
      {view.campaign.isExample && <p className="type-note mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-ink-2"><DemoBadge title="Made up, so you have something to look at. It never ran">Example</DemoBadge>These ads were made up from your own products and never ran.</p>}
      {/* With one platform there is nothing to choose, and every ad already looks the way it will there */}
      {(view.platforms.length > 1 || making > 0) && <div className="sticky top-0 z-20 -mx-4 mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-ground px-4 py-3 md:-mx-1 md:px-1">
        {view.platforms.length > 1 && <div className="flex items-center gap-3">
          <span className="text-ink-2 max-sm:sr-only">See them on</span>
          <Segmented
            aria-label="See the ads on" value={platform} onChange={setPlatform}
            options={view.platforms.map((p) => ({ value: p, "aria-label": PLATFORM_NAMES[p], icon: <PlatformMark platform={p} size={18} decorative />, label: <span className="max-sm:sr-only">{PLATFORM_NAMES[p]}</span> }))}
          />
        </div>}
        {making > 0 && <p className="type-note flex items-center gap-2 text-ink-2"><WorkingMark className="text-accent-ink" />{plural(making, "ad")} being made</p>}
      </div>}

      {(gap || view.addPhoto || view.retryImages) && (
        <div className="mt-2 flex flex-col gap-2">
          {gap && <Notice text={gap.text} action={view.canEdit && gap.canMake ? <Button size="sm" loading={busy === "missing"} onClick={() => void simple("missing", () => makeMissingAds({ campaignId: view.campaign.id }), "Making the missing ads")}>Make the missing ads</Button> : null} />}
          {view.addPhoto && <Notice text={view.addPhoto.text} action={view.canEdit ? <AddPhotoButton busy={photo.busy} disabled={busy === "pictures"} onClick={photo.open} /> : null} />}
          {view.retryImages && <Notice text={view.retryImages.text} action={view.retryImages.busy ? <span className="type-note flex items-center gap-2 text-ink-2" role="status"><WorkingMark className="text-accent-ink" />Trying the pictures again</span> : view.canEdit ? <Button size="sm" loading={busy === "pictures"} onClick={() => void simple("pictures", () => retryImages({ campaignId: view.campaign.id }), "Trying the pictures again")}>Try the pictures again</Button> : null} />}
        </div>
      )}

      <div className="mt-6 flex flex-col gap-16 pb-12">
        {view.groups.map((g) => (
          <Group key={g.id} group={g} turnedDown={view.turnedDown} running={running} joining={joining}
            onRun={(ad) => void simple(ad.id, () => addAd({ adId: ad.id }), "On its way. It goes live after review.").then((ok) => ok && setJoining((j) => [...j, ad.id]))} changing={view.changing} platform={platform} brand={brand} reactions={reactions} canEdit={view.canEdit} statusOf={statusOf} busy={busy} onPhoto={view.canEdit && view.addPhoto && !photo.busy ? photo.open : null}
            onApprove={(ad) => void decide(ad, "approved", () => approveAd({ adId: ad.id }))} onDecline={(ad) => void decline(ad)} onSwap={(ad) => setSwapping({ ad, group: g })} onMore={setMore}
            onUse={(ad) => void simple(ad.id, () => swapInRunnerUp({ runnerUpId: ad.id }), "Added to your ads")} onRestore={(ad) => void simple(ad.id, () => restoreAd({ adId: ad.id }), "Ad is back")} onAgain={(ad) => void simple(ad.id, () => regenerateAd({ adId: ad.id }), "Making this ad again")} />
        ))}
      </div>

      {photo.input}
      <SwapDialog ad={swapping?.ad ?? null} group={swapping?.group ?? null} reactions={reactions} busy={busy} onSwap={(w) => void swap(w)} onClose={() => setSwapping(null)} />
      <MoreLikeThis ad={more} onClose={() => setMore(null)} onMake={(ad, count, instruction) => simple(ad.id, () => makeVariants({ adId: ad.id, count, instruction }), "New versions are being made")} />

      {view.canEdit && (
        <StickyActionBar
          className="mt-auto"
          secondary={!running && approved > 0 && open > 0 ? <Button disabled={publishing} onClick={() => all()}>Approve all</Button> : undefined}
          action={<Button variant="primary" size="lg" loading={publishing} loadingLabel="One moment" disabled={!picked.length} onClick={() => all(() => router.push(routes.publish(view.campaign.id)))}>{launched ? "See the launch" : `Publish to ${view.platforms.length === 1 ? PLATFORM_NAMES[view.platforms[0]!] : plural(view.platforms.length, "platform")}`}</Button>}
        >
          <p className="font-[580] tabular">{running ? `${sent} of ${plural(picked.length, "ad")} published` : `${approved} of ${plural(picked.length, "ad")} approved`}</p>
          <p className="type-note text-ink-2">{!picked.length ? "No ads to publish yet." : running ? (picked.some((a) => !a.isLive) ? "Press Run this ad to add one. Your budget stays the same." : "Change an ad or make more like it, and the new one can join.") : approved === 0 ? "Publishing approves all of them. You check everything once more before it goes out." : open > 0 ? "Only approved ads are published." : making > 0 ? `${plural(making, "ad")} still being made.` : "Nothing goes out until you confirm on the next page."}</p>
        </StickyActionBar>
      )}
    </div>
  );
}

function Notice({ text, action }: { text: string; action: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2"><p className="flex min-w-0 items-baseline gap-3"><ToneShape tone="warn" className="shrink-0" />{text}</p>{action}</div>;
}

interface GroupProps {
  group: GalleryGroup; /** The campaign is live, so a finished ad can join it. */ running: boolean; turnedDown: GalleryView["turnedDown"]; joining: string[]; onRun: (ad: AdCard) => void; changing: Record<string, string>; platform: Platform; brand: AdBrand; reactions: Record<string, Reaction>; canEdit: boolean; busy: string | null; statusOf: (ad: AdCard) => Status;
  onApprove: (ad: AdCard) => void; onDecline: (ad: AdCard) => void; onSwap: (ad: AdCard) => void; onMore: (ad: AdCard) => void; onUse: (ad: AdCard) => void; onRestore: (ad: AdCard) => void; onAgain: (ad: AdCard) => void; /** Opens the upload for the photo that is missing. */ onPhoto: (() => void) | null;
}
/** One kind of person, one line, and every ad for them standing on it. */
function Group({ group, running, turnedDown, joining, onRun, changing, platform, brand, reactions, canEdit, busy, statusOf, onApprove, onDecline, onSwap, onMore, onUse, onRestore, onAgain, onPhoto }: GroupProps) {
  const [all, setAll] = useState(false), { row, wide, move } = useRow();
  // Runners-up join at the end of the line, so the row moves to where they start
  useEffect(() => { if (all) row.current?.querySelector("[data-pale]")?.scrollIntoView({ inline: "center", block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [all, row]);
  const shown = group.picked.filter((a) => statusOf(a) !== "declined"), rest = [...group.runnerUps, ...group.setAside];
  // A reason that fits every ad says nothing about one of them, so those fall back to what people said
  const reasons = group.picked.flatMap((a) => (a.why[0] ? [a.why[0]] : [])), common = new Set(reasons.filter((r, i) => reasons.indexOf(r) !== i));
  const study = group.studies.findLast((s) => s.status === "complete"), people = study?.panel?.matched ?? 0;
  const scored = [...shown, ...group.inProgress, ...(all ? rest : [])].some((a) => a.judge || reactions[a.id]);
  const failed = group.setAside.filter((a) => a.status === "failed").length, declined = group.setAside.length - failed;
  const words = LIST.format([group.runnerUps.length ? plural(group.runnerUps.length, "runner-up", "runners-up") : "", declined ? `${declined} set aside` : "", failed ? `${failed} not finished` : ""].filter(Boolean));
  return (
    <section aria-label={group.name} className="min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-2">
        <div className="max-w-reading">
          <div className="flex flex-wrap items-center gap-2.5"><h2 className="type-heading">{group.name}</h2>{group.isTest && <Badge tone="learning" shape>Test</Badge>}</div>
          <p className="mt-0.5 line-clamp-1 text-ink-2 max-sm:line-clamp-2" title={group.description}>{group.description}</p>
        </div>
        <div className="flex items-center gap-4">
          {people > 0 && scored && <p className="type-note flex items-center gap-2 text-ink-2">Scored by {people} people {study?.simulated && <SimulatedBadge long />}</p>}
          {wide && <span className="flex gap-1 max-md:hidden"><IconButton label="Earlier ads" size="sm" variant="quiet" onClick={() => move(-1)}><CaretLeftIcon weight="bold" /></IconButton><IconButton label="More ads" size="sm" variant="quiet" onClick={() => move(1)}><CaretRightIcon weight="bold" /></IconButton></span>}
        </div>
      </header>
      {study?.warning && <p className="mt-3 flex max-w-reading items-start gap-2.5"><ToneShape tone="warn" className="mt-1.5 shrink-0" />{study.warning}</p>}

      {shown.length === 0 && group.inProgress.length === 0 && !all && (
        <EmptyState size="section" className="mt-4" title="No ads for this group right now">{rest.length > failed ? "Bring one back from the ones below." : failed ? `${failed === 1 ? "The one below" : "The ones below"} did not work out. Show ${failed === 1 ? "it" : "them"} to see why, or to make ${failed === 1 ? "it" : "one"} again.` : "Nothing is finished for them yet."}</EmptyState>
      )}
      {(shown.length > 0 || group.inProgress.length > 0 || all) && (
        <div ref={row} className="scrollbar-none -mx-4 mt-6 snap-x scroll-px-4 overflow-x-auto px-4 pb-1 pt-1 md:-mx-1 md:snap-none md:px-1">
          <div className="grid w-max min-w-full grid-flow-col grid-rows-[auto_auto]" style={{ gridTemplateColumns: `repeat(${shown.length + group.inProgress.length + (all ? rest.length : 0)}, max-content) minmax(0, 1fr)` }}>
            {shown.map((ad) => {
              const status = statusOf(ad), reaction = reactions[ad.id], down = turnedDown[ad.id];
              return (
                <Standing key={ad.id} ad={ad} platform={platform} brand={brand}>
                  <Line ad={ad} reaction={reaction} common={common} score={ad.judge?.score ?? reaction?.score ?? null} working={changing[ad.id]} onPhoto={onPhoto} />
                  <div className="mt-auto flex items-center gap-1 pt-3">
                    {running && !ad.isLive && joining.includes(ad.id)
                      ? <span className="inline-flex h-8 items-center pr-2 text-sm font-[600] text-ink-2 select-none">Sent for review</span>
                      : running && !ad.isLive && canEdit
                      ? <Button size="sm" variant="primary" loading={busy === ad.id} onClick={() => onRun(ad)} aria-label={`Run “${ad.headline}”`}>Run this ad</Button>
                      : down && (down.nowhere || down.by.includes(platform))
                      ? <span className="inline-flex h-8 items-center gap-2 pr-2 text-sm font-[600] text-bad-ink select-none"><ToneShape tone="bad" />Turned down by {LIST.format(down.by.map((p) => PLATFORM_NAMES[p]))}</span>
                      : status === "approved"
                      ? <span className="inline-flex h-8 items-center gap-1.5 pr-2 text-sm font-[600] text-good-ink select-none"><CheckIcon weight="bold" className="size-3.5" />Approved</span>
                      : canEdit && <Button size="sm" onClick={() => onApprove(ad)} aria-label={`Approve “${ad.headline}”`}>Approve</Button>}
                    <Button asChild size="sm" variant="ghost"><Link href={routes.ad(ad.campaignId, ad.id)} aria-label={`${canEdit ? "Edit" : "Open"} “${ad.headline}”`}>{canEdit ? "Edit" : "Open"}</Link></Button>
                    {canEdit && (
                      <Menu align="start" trigger={<IconButton label={`More for “${ad.headline}”`} size="sm"><DotsThreeIcon weight="bold" /></IconButton>} items={[
                        { label: "Make more like this", onSelect: () => onMore(ad) },
                        ...(ad.isLive ? [] : [{ label: "Swap for another", onSelect: () => onSwap(ad) }, { type: "separator" as const }, { label: "Decline", danger: true, onSelect: () => onDecline(ad) }]),
                      ]} />
                    )}
                  </div>
                </Standing>
              );
            })}
            {group.inProgress.map((ad) => (
              <div key={ad.id} className="row-span-2 grid snap-start grid-rows-subgrid" style={{ width: 232 }}>
                <div className="relative mr-7 self-end overflow-hidden rounded-media rounded-b-[3px] max-md:mr-5" style={{ aspectRatio: FORMAT_SHAPE[ad.format].replace(":", " / ") }}><FrameWords aspect={FORMAT_SHAPE[ad.format]} className="bg-accent text-on-accent">{ad.headline}</FrameWords></div>
                <div className="border-t-2 border-ink pr-7 pt-3"><p className="flex items-center gap-2 font-[580]"><WorkingMark className="text-accent-ink" />Being made</p><p className="type-note mt-1 text-ink-2">It shows up here by itself.</p></div>
              </div>
            ))}
            {all && rest.map((ad) => (
              <Standing key={ad.id} ad={ad} platform={platform} brand={brand} pale>
                <Line ad={ad} reaction={reactions[ad.id]} common={common} score={ad.judge?.score ?? reactions[ad.id]?.score ?? null} note={ad.status === "failed" ? (ad.error ?? "This ad could not be finished.") : ad.status === "declined" ? "You declined this one." : undefined} />
                {canEdit && (
                  <div className="mt-auto pt-3">
                    <Button size="sm" loading={busy === ad.id} onClick={() => (ad.status === "failed" ? onAgain(ad) : ad.status === "declined" ? onRestore(ad) : onUse(ad))}>{ad.status === "failed" ? "Make it again" : ad.status === "declined" ? "Bring it back" : "Use this ad too"}</Button>
                  </div>
                )}
              </Standing>
            ))}
            {/* The line runs on to the edge of the page */}
            <div aria-hidden className="row-span-2 grid grid-rows-subgrid"><span /><span className="h-0 border-t-2 border-ink" /></div>
          </div>
        </div>
      )}
      {rest.length > 0 && <Button variant="ghost" size="sm" className="-ml-3 mt-4" aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Hide ${words}` : `Show ${words}`}</Button>}
    </section>
  );
}

/** Knows when a row runs past the page, so there is a way to move it without a trackpad. */
function useRow() {
  const row = useRef<HTMLDivElement>(null), [wide, setWide] = useState(false);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const look = () => setWide(el.scrollWidth > el.clientWidth + 8), watch = new ResizeObserver(look);
    watch.observe(el); if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => watch.disconnect();
  });
  return { row, wide, move: (way: 1 | -1) => row.current?.scrollBy({ left: way * row.current.clientWidth * 0.7, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }) };
}

/** An ad standing on the line with its words under it. Where it does not run, it waits pale. */
function Standing({ ad, platform, brand, pale, children }: { ad: AdCard; platform: Platform; brand: AdBrand; pale?: boolean; children: ReactNode }) {
  const runs = !ad.platforms.length || ad.platforms.includes(platform), on = runs ? platform : ad.platforms[0]!, width = POST_WIDTH[on];
  return (
    <article data-pale={pale || undefined} className="row-span-2 grid snap-start grid-rows-subgrid" style={{ width: width + 28 }}>
      <div className="relative mr-7 self-end pb-2.5">
        <Link href={routes.ad(ad.campaignId, ad.id)} aria-label={`Open “${ad.headline}”`} className="absolute inset-0 rounded-panel" />
        <div className={cn("pointer-events-none transition-[opacity,filter] duration-420", !runs ? "opacity-45 saturate-[.2]" : pale && "opacity-70 saturate-50")}><AdPreview ad={ad} platform={on} brand={brand} frame="post" /></div>
      </div>
      <div className="flex flex-col border-t-2 border-ink pr-7 pt-3">
        {!runs && <p className="type-note mb-1 text-ink-2">Not on {PLATFORM_NAMES[platform]}. Runs on {LIST.format(ad.platforms.map((p) => PLATFORM_NAMES[p]))}.</p>}
        {children}
      </div>
    </article>
  );
}

/** What the audience gave it, and the one reason it is here. */
function Line({ ad, reaction, common, score, note, working, onPhoto }: { ad: AdCard; reaction?: Reaction; common: Set<string>; score: number | null; note?: string; working?: string; onPhoto?: (() => void) | null }) {
  const bare = !note && ad.notice?.code === "needs_photo" && onPhoto ? onPhoto : null;
  const own = ad.why.find((w) => !common.has(w)), said = reaction?.liked ? `People said: “${reaction.liked.text}”` : null;
  const why = note ?? ad.notice?.text ?? (own ? firstSentence(own) : said ?? (ad.why[0] ? firstSentence(ad.why[0]) : `${FORMAT_WORDS[ad.format]} for this group.`));
  return (
    <>
      {score !== null && <p className="tabular" title="How the test audience scored it, from 0 to 5"><span className="type-figure text-xl">{score.toFixed(1)}</span><span className="type-note text-ink-2"> of 5</span></p>}
      {score === null && ad.changedSinceTest && <p className="type-note text-ink-2">No score, because it changed after the audience test</p>}
      {working ? <p className="mt-1 flex items-center gap-2 text-sm"><WorkingMark className="text-accent-ink" />{working}</p> : bare ? <p className="mt-1 text-sm text-pretty">The picture leaves your product out. <button type="button" onClick={bare} className="rounded-[4px] font-[580] text-accent-ink underline decoration-accent-line underline-offset-[3px] hover:decoration-accent-ink">Add a photo</button></p> : <p className="mt-1 line-clamp-3 text-sm text-pretty" title={ad.why[0] ?? why}>{why}</p>}
    </>
  );
}
