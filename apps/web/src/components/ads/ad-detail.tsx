"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr/LockSimple";
import { LockSimpleOpenIcon } from "@phosphor-icons/react/dist/ssr/LockSimpleOpen";
import type { Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { Badge, Breadcrumb, Button, cn, DemoBadge, EditableText, IconButton, Lineup, Menu, money, number, PLATFORM_NAMES, PlatformMark, Segmented, Select, StickyActionBar, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { approveAd, declineAd, editAdField, makeVariants, regenerateAd, restoreAd, setLocks } from "@/server/generation/actions.ts";
import { addAd } from "@/server/publish/actions.ts";
import type { AdDetail } from "@/server/generation/loaders.ts";
import { undoChange } from "./actions.ts";
import { AddPhotoButton, useAddPhoto } from "./add-photo.tsx";
import { AskForChange, useChange } from "./change.tsx";
import { canUndo, changedCards, lastChange, type Change } from "./changed.ts";
import { SideBySide } from "./compare.tsx";
import { CrowdScore } from "./crowd.tsx";
import type { AdBrand, Plain, Reaction } from "./load.ts";
import { MoreLikeThis } from "./more-like-this.tsx";
import { AdPreview } from "./preview.tsx";
import { Growth, HowItWasMade } from "./recipe.tsx";
import { Voices } from "./voices.tsx";
import { firstSentence, FORMAT_SHAPE, FORMAT_WORDS, OFFLINE, plural } from "./words.ts";

const ORDER: Platform[] = ["meta", "tiktok", "snapchat", "reddit", "x"];
const STAGE_WIDTH: Record<Platform, number> = { meta: 372, tiktok: 312, snapchat: 312, reddit: 400, x: 412 };
const WORDS: Record<NonNullable<ReturnType<typeof useChange>["part"]>, string> = { words: "Working on your change", picture: "Changing the picture", film: "Filming it again" };

/** How long a change stays pointed out on the page. Undo stays for as long as it can be done. */
const FRESH = 30 * 60_000;

/** One ad: how it looks everywhere, its words, one box for changes, and how it came to be. */
export function AdScreen({ detail, brand, events, reaction, plain }: { detail: AdDetail; brand: AdBrand; events: Row<"progress_events">[]; reaction: Reaction | null; plain: Plain }) {
  const router = useRouter();
  const { ad, campaign, group, limits, canEdit, versions, rejected } = detail, platforms = ORDER.filter((p) => ad.platforms.includes(p));
  const [platform, setPlatform] = useState<Platform>(platforms[0] ?? "meta");
  const [busy, setBusy] = useState<string | null>(null), [locks, setLocal] = useState(ad.locks), [more, setMore] = useState(false);
  const on = platforms.includes(platform) || !platforms.length ? platform : platforms[0]!;
  const text = ad.copy?.platforms[on], limit = limits[on], round = detail.judge[0], making = ad.status === "generating";
  const change = useChange(ad.id, campaign.id, events), changed = lastChange(detail.edits), fresh = changed !== null && Date.now() - Date.parse(changed.at) < FRESH, onPicture = fresh && (changed.visual || changed.words.some((w) => !w.path.startsWith("platforms."))), off = !canEdit || making || change.busy, cards = ad.frames.length, isCarousel = ad.media.some((m) => m.kind === "carousel");
  useEffect(() => setLocal(ad.locks), [ad.locks]);
  // A new version of an ad in a running campaign is sent on its own
  const joins = campaign.takesAds && !ad.isLive;
  // While this ad is being made the page reads itself again
  useEffect(() => { if (!making) return; const t = setInterval(() => router.refresh(), 4000); return () => clearInterval(t); }, [making, router]);

  const save = (field: string) => async (value: string) => {
    const result = await editAdField({ adId: ad.id, field, value }).catch(() => null);
    if (!result?.ok) throw new Error(result ? result.error.message : OFFLINE);
    if (result.data.film) toast.show("The video is being put together again with your words");
    if (result.data.adId !== ad.id) router.push(routes.ad(campaign.id, result.data.adId)); else router.refresh();
  };
  const run = async (key: string, act: () => Promise<{ ok: true } | { ok: false; error: { message: string } }>, done: string): Promise<boolean> => {
    setBusy(key);
    const result = await act().catch(() => null);
    setBusy(null);
    if (result?.ok) { toast.good(done); router.refresh(); } else toast.bad(result ? result.error.message : OFFLINE);
    return result?.ok === true;
  };
  const undo = canUndo(changed, ad.format) && !ad.isLive && canEdit ? () => void run("undo", () => undoChange({ adId: ad.id }), "Back to how it was").then((done) => { if (done) change.clear(); }) : null;
  const lock = async (path: string) => {
    const had = locks, next = had.includes(path) ? had.filter((l) => l !== path) : [...had, path];
    setLocal(next);
    const result = await setLocks({ adId: ad.id, locks: next }).catch(() => null);
    if (!result?.ok) { setLocal(had); toast.bad(result ? result.error.message : OFFLINE); }
  };
  const mark = onPicture ? <New key={ad.updatedAt} label={changed!.visual ? "New picture" : "New words"} /> : null;
  const photo = useAddPhoto(detail.photo?.productId ?? null, async () => { if (!(await run("again", () => regenerateAd({ adId: ad.id }), "Photo added. The picture is being made again"))) router.refresh(); });
  const part = (path: string, label: string, children: ReactNode, parts = [path]) => <Part key={path} parts={parts} label={label} note={detail.claims[path]} changed={fresh ? changed : null} locked={locks.includes(path)} onLock={canEdit ? () => void lock(path) : null}>{children}</Part>;

  return (
    <div className="flex flex-1 flex-col">
      <Breadcrumb Link={Link} items={[{ label: campaign.name, href: routes.campaign(campaign.id) }, { label: "Ads", href: routes.campaignAds(campaign.id) }, { label: FORMAT_WORDS[ad.format] }]} />
      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-8 gap-y-2">
        <div className="min-w-0 max-w-[44rem]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="type-title text-balance">{ad.headline}</h1>
            {rejected.length ? <Badge tone="bad" shape>Turned down</Badge> : <StatusBadge status={ad.status} />}
            {campaign.isExample && <DemoBadge title="Made up, so you have something to look at. It never ran">Example</DemoBadge>}
          </div>
          <p className="mt-1.5 max-w-reading text-ink-2">{group.name}. {ad.why[0] ? firstSentence(ad.why[0]) : ""}</p>
        </div>
        {versions.length > 1 && (
          <Menu Link={Link} trigger={<Button variant="ghost" size="sm" iconAfter={<CaretDownIcon weight="bold" className="size-3" />}>Version {versions.findIndex((v) => v.id === ad.id) + 1} of {versions.length}</Button>}
            items={versions.map((v, i) => ({ label: v.name, hint: `Version ${i + 1}${v.status === "approved" ? ", approved" : v.status === "archived" ? ", put away" : ""}`, checked: v.id === ad.id, href: routes.ad(campaign.id, v.id) }))} />
        )}
      </div>

      <div className="mt-7 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]">
        <div className="lg:sticky lg:top-5 lg:self-start">
          <div className="flex flex-col items-center gap-5 rounded-sheet bg-accent-soft px-4 pb-7 pt-5 max-lg:-mx-4 max-lg:rounded-none">
            {platforms.length > 1 && <Segmented aria-label="See it on" value={on} onChange={setPlatform} options={platforms.map((p) => ({ value: p, "aria-label": PLATFORM_NAMES[p], label: <PlatformMark platform={p} size={20} decorative /> }))} />}
            {making && !ad.media.length
              ? <div className="w-full max-w-[300px]"><Lineup height={400} align="center" label="Making this ad" frames={[{ id: ad.id, aspect: FORMAT_SHAPE[ad.format], state: "working", progress: ad.stage === "writing" ? 0.2 : 0.5 }]} /><p className="mt-3 text-center text-ink-2">This ad is being made. It shows up here by itself.</p></div>
              : <AdPreview ad={ad} platform={on} brand={brand} frame="post" width={`min(100%, ${STAGE_WIDTH[on]}px)`} overlay={change.part ? <Working label={WORDS[change.part]} /> : onPicture && !isCarousel ? mark : undefined} news={onPicture && !change.part ? { cards: (of) => changedCards(changed!, of), mark, at: changed!.at } : undefined} />}
          </div>
          {canEdit && ad.media.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-1">
              <Button variant="ghost" size="sm" aria-pressed={locks.includes("visual")} icon={locks.includes("visual") ? <LockSimpleIcon weight="fill" className="size-4 text-accent-ink" /> : <LockSimpleOpenIcon className="size-4" />} onClick={() => void lock("visual")}>{locks.includes("visual") ? "Picture stays as it is" : "Keep this picture"}</Button>
              <Button variant="ghost" size="sm" disabled={making} onClick={() => setMore(true)}>Make more like this</Button>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-10">
          {rejected.length > 0 && (
            <div role="note" className="flex items-start gap-3">
              <ToneShape tone="bad" className="mt-1.5 shrink-0" />
              <div className="min-w-0 max-w-reading">
                {rejected.map((r) => <p key={r.platform}>{PLATFORM_NAMES[r.platform]} turned this ad down. {r.reason}</p>)}
                {canEdit && <p className="type-note mt-1 text-ink-2">Change it below, then run the new version.</p>}
              </div>
            </div>
          )}
          {(ad.notice || ad.error) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <ToneShape tone={ad.error ? "bad" : "warn"} /><p className="min-w-0 max-w-reading">{ad.notice?.text ?? ad.error}</p>
              {canEdit && (detail.photo && !detail.photo.ready
                ? <AddPhotoButton busy={photo.busy} disabled={off} onClick={photo.open} />
                : (ad.error || ad.notice?.canRetry) && <Button size="sm" loading={busy === "again"} disabled={off} onClick={() => void run("again", () => regenerateAd({ adId: ad.id }), "Trying again")}>{detail.photo ? "Try the picture again" : "Try again"}</Button>)}
              {photo.input}
            </div>
          )}
          {detail.results && detail.results.spend > 0 && <RealResult results={detail.results} currency={campaign.currency} isExample={campaign.isExample} />}
          {reaction ? <CrowdScore reaction={{ ...reaction, score: round?.score ?? reaction.score }} caveat={round?.caveats[0]} /> : ad.changedSinceTest ? <p className="max-w-reading text-ink-2">No score for this version. The test audience saw the ad before it was changed.</p> : null}
          {canEdit && <AskForChange change={change} changed={changed} cards={cards} making={making} isLive={ad.isLive} onUndo={undo} undoing={busy === "undo"} />}

          {ad.copy && text && (
            <section aria-label="Text">
              <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h2 className="type-heading flex items-center gap-2.5"><PlatformMark platform={on} size={22} decorative />Text on {PLATFORM_NAMES[on]}</h2>
                {undo && !change.end && <Button variant="ghost" size="sm" loading={busy === "undo"} onClick={undo}>Undo “{changed!.instruction.length > 28 ? `${changed!.instruction.slice(0, 26).trimEnd()}…` : changed!.instruction}”</Button>}
              </header>
              {canEdit && <p className="type-note mt-0.5 text-ink-2">Choose any text to change it. Lock what should never change by itself.</p>}
              <dl key={on} className="mt-4 flex flex-col gap-1.5">
                {part(`platforms.${on}.headline`, "Headline", <EditableText label={`Headline on ${PLATFORM_NAMES[on]}`} required disabled={off} value={text.headline} softLimit={limit?.headline ?? undefined} onSave={save(`platforms.${on}.headline`)} className="type-subheading" />)}
                {part(`platforms.${on}.body`, "Text", <EditableText label={`Text on ${PLATFORM_NAMES[on]}`} required multiline disabled={off} value={text.body} softLimit={limit?.body ?? undefined} onSave={save(`platforms.${on}.body`)} />)}
                {part(`platforms.${on}.button`, "Button", canEdit && limit && limit.buttons.length > 1
                  ? <Select className="max-w-[240px]" value={text.button} options={limit.buttons} disabled={off} aria-label={`Button on ${PLATFORM_NAMES[on]}`} onChange={(v) => { void save(`platforms.${on}.button`)(v).catch((e: Error) => toast.bad(e.message)); }} />
                  : <span>{ad.buttons[on]}</span>)}
              </dl>
              {ad.format !== "text" && (
                <>
                  <h2 className="type-heading mt-9">Words on the {ad.format === "video" ? "video" : cards ? "cards" : "picture"}</h2>
                  <dl className="mt-4 flex flex-col gap-1.5">
                    {cards
                      ? [...ad.frames.map((f, i) => part(`frames.${i}.headline`, `Card ${i + 1}`, (
                        <>
                          <EditableText label={`Headline on card ${i + 1}`} required maxLength={120} disabled={off} value={f.headline} onSave={save(`frames.${i}.headline`)} className="type-subheading" />
                          {f.sub && <EditableText label={`Second line on card ${i + 1}`} maxLength={120} disabled={off} value={f.sub} onSave={save(`frames.${i}.sub`)} />}
                        </>
                      ), [`frames.${i}.headline`, `frames.${i}.sub`])), part("overlay.headline", "Last card", (
                        <>
                          <EditableText label="Headline on the last card" required maxLength={120} disabled={off} value={ad.copy.overlay.headline} onSave={save("overlay.headline")} className="type-subheading" />
                          {ad.copy.overlay.sub && <EditableText label="Second line on the last card" maxLength={120} disabled={off} value={ad.copy.overlay.sub} onSave={save("overlay.sub")} />}
                        </>
                      ), ["overlay.headline", "overlay.sub", "overlay.price", "overlay.button"])]
                      : (
                        <>
                          {part("overlay.headline", "Headline", <EditableText label="Headline on the picture" required maxLength={120} disabled={off} value={ad.copy.overlay.headline} onSave={save("overlay.headline")} className="type-subheading" />)}
                          {part("overlay.sub", "Second line", <EditableText label="Second line on the picture" maxLength={120} placeholder="Add a second line" disabled={off} value={ad.copy.overlay.sub ?? ""} onSave={save("overlay.sub")} />)}
                        </>
                      )}
                  </dl>
                </>
              )}
            </section>
          )}
        </div>
      </div>

      <section aria-labelledby="how" className="mt-20">
        <h2 id="how" className="type-title">How was this made?</h2>
        <div className="mt-7 empty:hidden"><Growth detail={detail} /></div>
        <div className="mt-10 grid gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <HowItWasMade detail={detail} />
          {round && round.quotes.length > 0 && <div className="lg:sticky lg:top-8 lg:self-start"><Voices round={round} canAsk={canEdit} earlier={ad.changedSinceTest || ad.basedOnAdId !== null} /></div>}
        </div>
      </section>
      <section aria-label="Next to a general chatbot" className="mb-14 mt-16 border-t border-line pt-10"><SideBySide detail={detail} plain={plain} platform={on} brand={brand} /></section>

      <MoreLikeThis ad={more ? ad : null} onClose={() => setMore(false)} onMake={(_, count, instruction) => run("more", () => makeVariants({ adId: ad.id, count, instruction }), `${plural(count, "new version")} on the way. Find ${count === 1 ? "it" : "them"} with the other ads.`)} />
      {canEdit && !making && ad.status !== "failed" && ad.status !== "archived" && (
        <StickyActionBar
          className="mt-auto"
          secondary={ad.status !== "declined" && !ad.isLive ? <Button variant="ghost" loading={busy === "decline"} onClick={() => void run("decline", () => declineAd({ adId: ad.id }), "Ad declined")}>Decline</Button> : undefined}
          action={joins && ad.status !== "declined"
            ? <Button variant="primary" size="lg" disabled={change.busy} loading={busy === "join"} onClick={() => void run("join", () => addAd({ adId: ad.id }), "On its way. It goes live after review.").then((sent) => { if (sent) router.push(routes.publish(campaign.id)); })}>Run this ad</Button>
            : ad.status === "approved"
            ? <Button asChild variant="primary" size="lg"><Link href={routes.campaignAds(campaign.id)}>Back to all ads</Link></Button>
            : ad.status === "declined"
              ? <Button variant="primary" size="lg" loading={busy === "back"} onClick={() => void run("back", () => restoreAd({ adId: ad.id }), "Ad is back")}>Bring it back</Button>
              : <Button variant="primary" size="lg" disabled={change.busy} loading={busy === "approve"} onClick={() => void run("approve", () => approveAd({ adId: ad.id }), "Ad approved")}>Approve this ad</Button>}
        >
          <p className="type-note text-ink-2 max-sm:sr-only">{joins && ad.status !== "declined" ? (campaign.status === "failed" ? "Nothing in this campaign runs yet. This ad is sent to be reviewed, and the budget stays the same." : "The campaign is already running. This ad joins it, and the budget stays the same.") : ad.isLive ? "This ad was published, so a change becomes a new version of it." : ad.status === "approved" ? "This ad is approved. If you ask for a change, you approve it again." : ad.status === "declined" ? "This ad is declined, so it will not run." : "Approved ads are the ones that get published."}</p>
        </StickyActionBar>
      )}
    </div>
  );
}

/** What happened once the ad ran. It stands above what the test audience guessed. */
function RealResult({ results: r, currency, isExample }: { results: NonNullable<AdDetail["results"]>; currency: string; isExample: boolean }) {
  return (
    <div>
      <p><span className="type-figure tabular text-4xl">{r.results > 0 ? money(r.costPerResult, currency) : money(r.spend, currency)}</span><span className="type-note text-ink-2"> {r.results > 0 ? "per result" : "spent"}</span></p>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-ink-2">{r.results > 0 ? `${number(r.results)} ${r.results === 1 ? "result" : "results"} for ${money(r.spend, currency)} spent` : "No results yet"}{r.source === "demo" && <DemoBadge>{isExample ? "Example" : undefined}</DemoBadge>}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: AdDetail["ad"]["status"] }) {
  if (status === "approved") return <Badge tone="good" shape>Approved</Badge>;
  if (status === "declined") return <Badge>Declined</Badge>;
  if (status === "runner_up") return <Badge>Runner-up</Badge>;
  if (status === "archived") return <Badge>Put away</Badge>;
  return status === "failed" ? <Badge tone="bad" shape>Not finished</Badge> : null;
}

/** Sits over the picture while a change is on its way. */
function Working({ label }: { label: string }) {
  return <span className="absolute inset-0 flex animate-fade-in items-end bg-black/35 p-3"><span className="flex items-center gap-2 rounded-chip bg-black/75 px-2.5 py-1.5 text-sm font-[580] text-white"><WorkingMark />{label}</span></span>;
}
/** Says on the picture what is new about it. */
function New({ label }: { label: string }) {
  return <span className="pointer-events-none absolute inset-0 animate-fade-in shadow-[inset_0_0_0_3px_rgb(255_255_255/.92)]"><span className="absolute left-2.5 top-2.5 rounded-chip bg-black/80 px-2 py-1 text-sm font-[620] leading-none text-white">{label}</span></span>;
}

/** One piece of text with its lock. What the last request changed stands on colour, with what it said before. */
function Part({ parts, label, changed, note, locked, onLock, children }: { /** The places in the ad this row holds. */ parts: string[]; label: string; changed: Change | null; /** Something to know about these words. It never stops anyone. */ note?: string; locked: boolean; onLock: (() => void) | null; children: ReactNode }) {
  const here = changed?.words.filter((w) => parts.includes(w.path)) ?? [], was = here.length > 0, before = here.flatMap((w) => (w.before ? [w.before] : [])).join(". ");
  return (
    <div className={cn("relative -mx-3 grid gap-x-5 gap-y-0.5 rounded-control px-3 py-2 sm:grid-cols-[96px_minmax(0,1fr)_32px]", was && "bg-accent-soft")}>
      <dt className="type-label pt-1 text-ink-2">{label}</dt>
      <dd className="m-0 min-w-0 max-sm:pr-9">
        {children}
        {before && <p className="type-note mt-1 text-ink-2">Before: <del className="decoration-ink-3">{before}</del></p>}
        {note && <p role="note" className="type-note mt-1 flex max-w-reading gap-2 text-ink-2"><ToneShape tone="warn" className="mt-1 size-2.5 shrink-0" />{note}</p>}
      </dd>
      {onLock && (
        <IconButton label={locked ? `Unlock the ${label.toLowerCase()}` : `Lock the ${label.toLowerCase()}, so a change never touches it`} size="sm" aria-pressed={locked} onClick={onLock} className={cn("max-sm:absolute max-sm:right-0 max-sm:justify-self-end", locked ? "text-accent-ink" : "text-ink-3 hover:text-ink")}>
          {locked ? <LockSimpleIcon weight="fill" /> : <LockSimpleOpenIcon />}
        </IconButton>
      )}
    </div>
  );
}
