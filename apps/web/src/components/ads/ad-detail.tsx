"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { Badge, Breadcrumb, Button, EditableText, Lineup, PageHeader, PLATFORM_NAMES, PlatformMark, Segmented, Select, StickyActionBar, toast } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { approveAd, declineAd, editAdField, restoreAd } from "@/server/generation/actions.ts";
import type { AdDetail } from "@/server/generation/loaders.ts";
import { AskForChange } from "./change.tsx";
import type { AdBrand } from "./load.ts";
import { AdPreview } from "./preview.tsx";
import { HowItWasMade } from "./recipe.tsx";
import { AudienceScore } from "./score.tsx";
import { FORMAT_SHAPE, FORMAT_WORDS, OFFLINE } from "./words.ts";

const ORDER: Platform[] = ["meta", "tiktok", "snapchat", "reddit", "x"];

/** One ad: how it looks on every platform, its words, one box for changes, and how it was made. */
export function AdScreen({ detail, brand, events }: { detail: AdDetail; brand: AdBrand; events: Row<"progress_events">[] }) {
  const router = useRouter();
  const { ad, campaign, group, limits, canEdit } = detail, platforms = ORDER.filter((p) => ad.platforms.includes(p));
  const [platform, setPlatform] = useState<Platform>(platforms[0] ?? "meta");
  const [busy, setBusy] = useState<string | null>(null);
  const on = platforms.includes(platform) || !platforms.length ? platform : platforms[0]!;
  const text = ad.copy?.platforms[on], limit = limits[on], round = detail.judge[0], making = ad.status === "generating";
  // While this ad is being made the page reads itself again
  useEffect(() => { if (!making) return; const t = setInterval(() => router.refresh(), 4000); return () => clearInterval(t); }, [making, router]);

  const save = (field: string) => async (value: string) => {
    const result = await editAdField({ adId: ad.id, field, value }).catch(() => null);
    if (!result?.ok) throw new Error(result ? result.error.message : OFFLINE);
    if (result.data.film) toast.show("The video is being put together again with your words");
    if (result.data.adId !== ad.id) router.push(routes.ad(campaign.id, result.data.adId)); else router.refresh();
  };
  const decide = async (key: string, act: () => Promise<{ ok: true } | { ok: false; error: { message: string } }>, done: string) => {
    setBusy(key);
    const result = await act().catch(() => null);
    setBusy(null);
    if (result?.ok) { toast.good(done); router.refresh(); } else toast.bad(result ? result.error.message : OFFLINE);
  };

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        breadcrumb={<Breadcrumb Link={Link} items={[{ label: campaign.name, href: routes.campaign(campaign.id) }, { label: "Ads", href: routes.campaignAds(campaign.id) }, { label: FORMAT_WORDS[ad.format] }]} />}
        title={ad.headline}
        description={<>For {group.name}. {ad.why[0]}</>}
        meta={ad.status === "approved" ? <Badge tone="good" shape>Approved</Badge> : ad.status === "declined" ? <Badge>Declined</Badge> : ad.status === "runner_up" ? <Badge>Runner-up</Badge> : ad.status === "failed" ? <Badge tone="bad" shape>Not finished</Badge> : undefined}
      />

      <div className="mt-8 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-5 lg:sticky lg:top-6 lg:self-start">
          {platforms.length > 1 && <Segmented aria-label="See it on" value={on} onChange={setPlatform} options={platforms.map((p) => ({ value: p, "aria-label": PLATFORM_NAMES[p], label: <PlatformMark platform={p} size={20} decorative /> }))} />}
          {making && !ad.media.length
            ? <div className="w-full"><Lineup height={420} align="center" label="Making this ad" frames={[{ id: ad.id, aspect: FORMAT_SHAPE[ad.format], state: "working", progress: ad.stage === "writing" ? 0.2 : 0.5 }]} /><p className="mt-3 text-center text-ink-2">This ad is being made. It shows up here by itself.</p></div>
            : <AdPreview ad={ad} platform={on} brand={brand} width="min(100%, 340px)" />}
        </div>

        <div className="flex min-w-0 flex-col gap-10">
          {(round || ad.notice || ad.error) && (
            <div className="flex flex-col gap-1.5">
              {round && <AudienceScore score={round.score} simulated={round.simulated} />}
              {round?.reasons[0] && <p className="max-w-reading">People said: “{round.reasons[0]}”</p>}
              {(ad.notice || ad.error) && <p className="type-note text-ink-2">{ad.notice?.text ?? ad.error}</p>}
            </div>
          )}
          {canEdit && <AskForChange key={ad.id} adId={ad.id} campaignId={campaign.id} events={events} making={making} isLive={ad.isLive} />}

          {ad.copy && text && (
            <section aria-label="Text">
              <h2 className="type-heading flex items-center gap-2.5"><PlatformMark platform={on} size={22} decorative />Text on {PLATFORM_NAMES[on]}</h2>
              {canEdit && <p className="type-note mt-0.5 text-ink-2">Click any text to change it. Other platforms keep their own.</p>}
              <dl key={on} className="mt-4 flex flex-col gap-5">
                <Part label="Headline"><EditableText label={`Headline on ${PLATFORM_NAMES[on]}`} required disabled={!canEdit || making} value={text.headline} softLimit={limit?.headline ?? undefined} onSave={save(`platforms.${on}.headline`)} className="type-subheading" /></Part>
                <Part label="Text"><EditableText label={`Text on ${PLATFORM_NAMES[on]}`} required multiline disabled={!canEdit || making} value={text.body} softLimit={limit?.body ?? undefined} onSave={save(`platforms.${on}.body`)} /></Part>
                <Part label="Button">
                  {canEdit && limit && limit.buttons.length > 1
                    ? <Select className="max-w-[240px]" value={text.button} options={limit.buttons} disabled={making} aria-label={`Button on ${PLATFORM_NAMES[on]}`} onChange={(v) => { void save(`platforms.${on}.button`)(v).catch((e: Error) => toast.bad(e.message)); }} />
                    : <span>{ad.buttons[on]}</span>}
                </Part>
              </dl>
              {ad.format !== "text" && (
                <>
                  <h2 className="type-heading mt-9">Words on the {ad.format === "video" ? "video" : ad.frames.length ? "cards" : "picture"}</h2>
                  <dl className="mt-4 flex flex-col gap-5">
                    {ad.frames.length
                      ? ad.frames.map((f, i) => (
                        <Part key={i} label={`Card ${i + 1}`}>
                          <EditableText label={`Headline on card ${i + 1}`} required maxLength={120} disabled={!canEdit || making} value={f.headline} onSave={save(`frames.${i}.headline`)} className="type-subheading" />
                          {f.sub && <EditableText label={`Second line on card ${i + 1}`} maxLength={120} disabled={!canEdit || making} value={f.sub} onSave={save(`frames.${i}.sub`)} />}
                        </Part>
                      ))
                      : (
                        <>
                          <Part label="Headline"><EditableText label="Headline on the picture" required maxLength={120} disabled={!canEdit || making} value={ad.copy.overlay.headline} onSave={save("overlay.headline")} className="type-subheading" /></Part>
                          <Part label="Second line"><EditableText label="Second line on the picture" maxLength={120} placeholder="Add a second line" disabled={!canEdit || making} value={ad.copy.overlay.sub ?? ""} onSave={save("overlay.sub")} /></Part>
                        </>
                      )}
                  </dl>
                </>
              )}
            </section>
          )}
        </div>
      </div>

      <section aria-labelledby="how" className="mt-16 border-t-2 border-ink pb-12 pt-7">
        <h2 id="how" className="type-title mb-7">How was this made?</h2>
        <HowItWasMade detail={detail} />
      </section>

      {canEdit && !making && ad.status !== "failed" && (
        <StickyActionBar
          className="mt-auto"
          secondary={ad.status !== "declined" && !ad.isLive ? <Button variant="ghost" loading={busy === "decline"} onClick={() => void decide("decline", () => declineAd({ adId: ad.id }), "Ad declined")}>Decline</Button> : undefined}
          action={ad.status === "approved"
            ? <Button asChild variant="primary"><Link href={routes.campaignAds(campaign.id)}>Back to all ads</Link></Button>
            : ad.status === "declined"
              ? <Button variant="primary" loading={busy === "back"} onClick={() => void decide("back", () => restoreAd({ adId: ad.id }), "Ad is back")}>Bring it back</Button>
              : <Button variant="primary" loading={busy === "approve"} onClick={() => void decide("approve", () => approveAd({ adId: ad.id }), "Ad approved")}>Approve this ad</Button>}
        >
          <p className="type-note text-ink-2">{ad.status === "approved" ? "This ad is approved. Changing it means approving it again." : "Approved ads are the ones that get published."}</p>
        </StickyActionBar>
      )}
    </div>
  );
}

function Part({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-x-6 gap-y-1 sm:grid-cols-[110px_minmax(0,1fr)]"><dt className="type-label pt-0.5 text-ink-2">{label}</dt><dd className="m-0 min-w-0">{children}</dd></div>;
}
