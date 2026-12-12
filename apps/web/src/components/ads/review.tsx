"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import type { Platform } from "@marketone/core";
import { Badge, Button, cn, EmptyState, Lineup, PLATFORM_NAMES, PlatformMark, Segmented, StickyActionBar, toast, ToneShape } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { ActionResult } from "@/server/contract.ts";
import { approveAd, approveAll, declineAd, makeMissingAds, regenerateAd, restoreAd, retryImages, swapInRunnerUp } from "@/server/generation/actions.ts";
import type { GalleryGroup, GalleryView } from "@/server/generation/loaders.ts";
import type { AdCard } from "@/server/generation/views.ts";
import type { AdBrand, Reaction } from "./load.ts";
import { AdPreview } from "./preview.tsx";
import { AudienceScore } from "./score.tsx";
import { AdRow, SwapDialog, type SwapWith } from "./swap.tsx";
import { FORMAT_SHAPE, FORMAT_WORDS, OFFLINE, platformOf, plural } from "./words.ts";

type Status = AdCard["status"];
const call = async <T,>(act: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> => { try { return await act(); } catch { return { ok: false, error: { message: OFFLINE } }; } };

/** The finished ads, group by group, the way people will meet them. */
export function Review({ view, brand, reactions }: { view: GalleryView; brand: AdBrand; reactions: Record<string, Reaction> }) {
  const router = useRouter();
  const [platform, setPlatform] = useState<Platform>(view.platforms[0] ?? "meta");
  const [said, setSaid] = useState<Record<string, Status>>({});
  const [swapping, setSwapping] = useState<{ ad: AdCard; group: GalleryGroup } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [publishing, publish] = useTransition();
  useEffect(() => setSaid({}), [view]);

  const statusOf = (ad: AdCard): Status => said[ad.id] ?? ad.status;
  const picked = view.groups.flatMap((g) => g.picked).filter((a) => statusOf(a) === "ready" || statusOf(a) === "approved");
  const approved = picked.filter((a) => statusOf(a) === "approved").length, open = picked.length - approved, making = view.counts.generating;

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
  const swap = async (w: SwapWith) => {
    const key = "runnerUpId" in w ? w.runnerUpId : w.conceptId;
    setBusy(key);
    const result = await call(() => swapInRunnerUp({ ...w, ...(swapping ? { insteadOf: swapping.ad.id } : {}) }));
    setBusy(null);
    if (!result.ok) return void toast.bad(result.error.message);
    setSwapping(null);
    toast.good(result.data.making ? "That idea is being made now" : "Ad swapped in");
    router.refresh();
  };
  const simple = async (key: string, act: () => Promise<ActionResult<unknown>>, done: string) => {
    setBusy(key);
    const result = await call(act);
    setBusy(null);
    if (result.ok) { toast.good(done); router.refresh(); } else toast.bad(result.error.message);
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
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 bg-ground px-4 py-3 md:mx-0 md:px-0">
        <Segmented
          aria-label="See the ads on" value={platform} onChange={setPlatform}
          options={view.platforms.map((p) => ({ value: p, "aria-label": PLATFORM_NAMES[p], icon: <PlatformMark platform={p} size={18} decorative />, label: <span className="max-sm:sr-only">{PLATFORM_NAMES[p]}</span> }))}
        />
        <span className="type-note text-ink-2 max-sm:hidden">The same ads, as people see them on {PLATFORM_NAMES[platform]}</span>
      </div>

      {(view.campaign.error || view.retryImages) && (
        <div className="mt-2 flex flex-col gap-2">
          {view.campaign.error && <Notice text={view.campaign.error} action={view.canEdit && view.campaign.status !== "live" ? <Button size="sm" loading={busy === "missing"} onClick={() => void simple("missing", () => makeMissingAds({ campaignId: view.campaign.id }), "Making the missing ads")}>Make the missing ads</Button> : null} />}
          {view.retryImages && <Notice text={view.retryImages.text} action={view.canEdit ? <Button size="sm" loading={busy === "pictures"} onClick={() => void simple("pictures", () => retryImages({ campaignId: view.campaign.id }), "Trying the pictures again")}>Try the pictures again</Button> : null} />}
        </div>
      )}

      <div className="mt-6 flex flex-col gap-16 pb-10">
        {view.groups.map((g) => (
          <Group key={g.id} group={g} platform={platform} brand={brand} reactions={reactions} canEdit={view.canEdit} statusOf={statusOf} busy={busy}
            onApprove={(ad) => void decide(ad, "approved", () => approveAd({ adId: ad.id }))} onDecline={(ad) => void decline(ad)} onSwap={(ad) => setSwapping({ ad, group: g })}
            onUse={(ad) => void simple(ad.id, () => swapInRunnerUp({ runnerUpId: ad.id }), "Added to your ads")} onRestore={(ad) => void simple(ad.id, () => restoreAd({ adId: ad.id }), "Ad is back")} onAgain={(ad) => void simple(ad.id, () => regenerateAd({ adId: ad.id }), "Making this ad again")} />
        ))}
      </div>

      <SwapDialog ad={swapping?.ad ?? null} group={swapping?.group ?? null} reactions={reactions} busy={busy} onSwap={(w) => void swap(w)} onClose={() => setSwapping(null)} />

      {view.canEdit && (
        <StickyActionBar
          className="mt-auto"
          secondary={approved > 0 && open > 0 ? <Button disabled={publishing} onClick={() => all()}>Approve all</Button> : undefined}
          action={<Button variant="primary" size="lg" loading={publishing} loadingLabel="One moment" disabled={!picked.length} onClick={() => all(() => router.push(routes.publish(view.campaign.id)))}>Publish to {plural(view.platforms.length, "platform")}</Button>}
        >
          <p className="font-[580] tabular">{approved} of {plural(picked.length, "ad")} approved</p>
          <p className="type-note text-ink-2">{!picked.length ? "No ads to publish yet." : approved === 0 ? "Publishing approves all of them. You check everything once more before it goes out." : open > 0 ? "Only approved ads are published." : making > 0 ? `${plural(making, "ad")} still being made.` : "Nothing goes out until you confirm on the next page."}</p>
        </StickyActionBar>
      )}
    </div>
  );
}

function Notice({ text, action }: { text: string; action: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control bg-warn-soft px-3.5 py-2.5"><ToneShape tone="warn" /><p className="min-w-0 flex-1 basis-60">{text}</p>{action}</div>;
}

interface GroupProps {
  group: GalleryGroup; platform: Platform; brand: AdBrand; reactions: Record<string, Reaction>; canEdit: boolean; busy: string | null; statusOf: (ad: AdCard) => Status;
  onApprove: (ad: AdCard) => void; onDecline: (ad: AdCard) => void; onSwap: (ad: AdCard) => void; onUse: (ad: AdCard) => void; onRestore: (ad: AdCard) => void; onAgain: (ad: AdCard) => void;
}
function Group({ group, platform, brand, reactions, canEdit, busy, statusOf, onApprove, onDecline, onSwap, onUse, onRestore, onAgain }: GroupProps) {
  const [more, setMore] = useState(false);
  const shown = group.picked.filter((a) => statusOf(a) !== "declined"), rest = [...group.runnerUps, ...group.setAside];
  const study = group.studies.findLast((s) => s.status === "complete"), words = [group.runnerUps.length && plural(group.runnerUps.length, "runner-up", "runners-up"), group.setAside.length && `${group.setAside.length} set aside`].filter(Boolean).join(" and ");
  return (
    <section aria-label={group.name} className="min-w-0">
      <header className="max-w-reading">
        <div className="flex items-center gap-2.5"><h2 className="type-heading">{group.name}</h2>{group.isTest && <Badge tone="learning" shape>Test</Badge>}</div>
        <p className="mt-0.5 text-ink-2">{group.description}</p>
        {study?.warning && <p className="type-note mt-2 flex items-start gap-2 text-ink-2"><ToneShape tone="warn" className="mt-1 shrink-0" />{study.warning}</p>}
      </header>

      {shown.length === 0 && group.inProgress.length === 0 && (
        <EmptyState size="section" className="mt-4" title="No ads for this group right now">{rest.length ? "Bring one back from the runners-up below." : "Use Make the missing ads to try again."}</EmptyState>
      )}
      <div className="scrollbar-none -mx-4 mt-6 flex snap-x snap-mandatory scroll-px-4 gap-x-7 gap-y-12 overflow-x-auto px-4 md:mx-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(248px,290px))] md:gap-x-12 md:overflow-visible md:px-0">
        {shown.map((ad) => {
          const on = platformOf(ad, platform), reaction = reactions[ad.id], status = statusOf(ad), score = ad.judge?.score ?? reaction?.score ?? null;
          return (
            <article key={ad.id} className="flex w-[262px] shrink-0 snap-start flex-col md:w-auto">
              <Link href={routes.ad(ad.campaignId, ad.id)} aria-label={`Open “${ad.headline}”`} className="block rounded-sheet outline-offset-4">
                <AdPreview ad={ad} platform={on} brand={brand} />
              </Link>
              {on !== platform && <p className="type-note mt-2 text-ink-2">Runs on {PLATFORM_NAMES[on]}, not on {PLATFORM_NAMES[platform]}</p>}
              <div className="mt-4 flex items-center justify-between gap-3">
                {score !== null ? <AudienceScore score={score} simulated={reaction?.simulated ?? study?.simulated ?? true} /> : <span className="type-note text-ink-2">Not tested</span>}
                {status === "approved" && <Badge tone="good" shape>Approved</Badge>}
              </div>
              <p className="mt-1.5 text-pretty">{ad.why[0] ?? (reaction?.liked ? `People said: “${reaction.liked}”` : `A ${FORMAT_WORDS[ad.format].toLowerCase()} for this group.`)}</p>
              {ad.notice && <p className="type-note mt-1.5 text-ink-2">{ad.notice.text}</p>}
              <div className="mt-auto flex items-center gap-1.5 pt-3.5">
                {canEdit && status !== "approved" && <Button size="sm" onClick={() => onApprove(ad)} aria-label={`Approve “${ad.headline}”`}>Approve</Button>}
                {canEdit && !ad.isLive && <Button size="sm" variant="ghost" onClick={() => onSwap(ad)} aria-label={`Swap “${ad.headline}”`}>Swap</Button>}
                {canEdit && !ad.isLive && <Button size="sm" variant="ghost" onClick={() => onDecline(ad)} aria-label={`Decline “${ad.headline}”`}>Decline</Button>}
                <Button asChild size="sm" variant="ghost" className="ml-auto"><Link href={routes.ad(ad.campaignId, ad.id)}>Edit</Link></Button>
              </div>
            </article>
          );
        })}
        {group.inProgress.length > 0 && (
          <div className="w-[262px] shrink-0 snap-start md:w-auto">
            <Lineup height={240} minHeight={150} label="Ads still being made" frames={group.inProgress.map((a) => ({ id: a.id, aspect: FORMAT_SHAPE[a.format], state: "working" as const, progress: a.stage === "writing" ? 0.2 : a.stage === "picture" ? 0.45 : a.stage === "video" ? 0.7 : 0.9 }))} />
            <p className="mt-3">{plural(group.inProgress.length, "ad")} still being made. It shows up here by itself.</p>
          </div>
        )}
      </div>

      {rest.length > 0 && (
        <div className="mt-7">
          <Button variant="ghost" size="sm" aria-expanded={more} onClick={() => setMore(!more)} iconAfter={<CaretDownIcon weight="bold" className={cn("size-3.5 transition-transform duration-140", more && "rotate-180")} />}>{more ? `Hide ${words}` : `Show ${words}`}</Button>
          {more && (
            <ul className="mt-2 max-w-[760px]">
              {group.runnerUps.map((ad) => <AdRow key={ad.id} ad={ad} note={ad.why[0] ?? FORMAT_WORDS[ad.format]} reaction={reactions[ad.id]} action={canEdit && <Button size="sm" loading={busy === ad.id} onClick={() => onUse(ad)}>Use this ad</Button>} />)}
              {group.setAside.map((ad) => <AdRow key={ad.id} ad={ad} note={ad.status === "failed" ? (ad.error ?? "This ad could not be finished.") : "You declined this one"} action={canEdit && <Button size="sm" loading={busy === ad.id} onClick={() => (ad.status === "failed" ? onAgain(ad) : onRestore(ad))}>{ad.status === "failed" ? "Make it again" : "Bring it back"}</Button>} />)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
