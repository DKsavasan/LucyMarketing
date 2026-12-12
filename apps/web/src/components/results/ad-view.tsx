"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, cn, PlatformFrame, PlatformMark, Segmented, StatusMark, type FrameMedia } from "@marketone/ui";
import type { AspectRatio, Platform } from "@marketone/core";
import type { AdResultView, ResultsView } from "@/server/results/types.ts";
import { routes } from "@/lib/routes.ts";
import { roundMoney } from "./words.ts";

const UPRIGHT: Platform[] = ["tiktok", "snapchat"];

function mediaFor(card: AdResultView["card"], platform: Platform): { media: FrameMedia | FrameMedia[] | null; aspect: AspectRatio } {
  const wanted: AspectRatio[] = UPRIGHT.includes(platform) ? ["9:16", "4:5", "1:1"] : platform === "meta" ? ["4:5", "1:1", "9:16"] : ["1.91:1", "16:9", "1:1", "4:5", "9:16"];
  const at = (a: AspectRatio) => { const n = wanted.indexOf(a); return n < 0 ? 9 : n; };
  const m = [...card.media].sort((a, b) => at(a.aspect) - at(b.aspect))[0];
  if (!m) return { media: null, aspect: wanted[0]! };
  if (m.kind === "carousel" && m.frames.length) return { media: m.frames.map((f, i) => ({ src: f.url, alt: `Picture ${i + 1}` })), aspect: m.aspect };
  return { media: { src: m.url, kind: m.kind === "video" ? "video" : "image", poster: m.posterUrl, alt: card.headline }, aspect: m.aspect };
}

/** The ad the way buyers meet it, on whichever platform you tap. */
export function AdPreview({ ad, brandName, logo, scope }: { ad: AdResultView; brandName: string; logo: string | null; scope: Platform | null }) {
  const platforms = ad.statuses.map((s) => s.platform);
  const [picked, setPicked] = useState<Platform | null>(null);
  const platform = (picked && platforms.includes(picked) ? picked : null) ?? scope ?? platforms[0] ?? ad.card.platforms[0] ?? "meta";
  const text = ad.card.copy?.platforms[platform], { media, aspect } = mediaFor(ad.card, platform);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="w-[216px] lg:w-[248px]"><PlatformFrame
        platform={platform} brandName={text?.brandName ?? brandName} avatarUrl={logo} headline={text?.headline || ad.card.headline} body={text?.body} button={ad.card.buttons[platform]} displayUrl={text?.displayUrl ?? undefined}
        media={media} aspect={aspect} 
      /></div>
      {platforms.length > 1 && !scope && (
        <Segmented size="sm" aria-label="See it on" value={platform} onChange={(p) => setPicked(p)} options={platforms.map((p) => ({ value: p, label: <PlatformMark platform={p} size={16} decorative />, "aria-label": ad.statuses.find((s) => s.platform === p)!.name }))} />
      )}
    </div>
  );
}

/** Anything that stops this ad from running somewhere, with the reason the platform gave. */
export function Trouble({ ad, campaignId }: { ad: AdResultView; campaignId: string }) {
  const stuck = ad.statuses.filter((s) => s.status === "rejected" || s.status === "error");
  if (!stuck.length) return null;
  return (
    <ul className="flex flex-col gap-2.5">
      {stuck.map((s) => (
        <li key={s.platform} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-panel bg-bad-soft px-5 py-4">
          <div className="flex min-w-0 flex-1 basis-72 gap-3">
            <PlatformMark platform={s.platform} size={24} decorative className="mt-0.5" />
            <div><p className="font-[620]">{s.name} rejected this ad</p><p className="mt-0.5 max-w-reading text-ink-2">{s.reason ?? "It gave no reason."}</p></div>
          </div>
          <Button asChild size="sm"><Link href={routes.publish(campaignId)}>See how to fix it</Link></Button>
        </li>
      ))}
    </ul>
  );
}

const nth = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

/** Before it ran, a test panel gave it a place among the ads for this audience. This puts that next to the place real buyers gave it. */
export function PanelAndReal({ ad, view }: { ad: AdResultView; view: Pick<ResultsView, "currency" | "goal"> }) {
  const { judge, real } = ad, of = Math.max(real.of, judge?.rank ?? 0, real.rank ?? 0);
  if (!judge && real.rank === null) return <Recipe href={ad.recipeHref} />;
  const said = judge?.rank ?? null, came = real.rank;
  const sentence = said === null || came === null ? (came === null ? "Real results will show whether the panel was right." : `It came ${nth(came)} of ${of} for this audience.`)
    : said === came ? `The panel put it ${nth(said)} of ${of}, and that is where it came.` : `The panel put it ${nth(said)} of ${of}. Real buyers put it ${nth(came)}.`;
  return (
    <section aria-label="The test panel and the real result" className="max-w-[560px] border-t border-line pt-5">
      <p className="type-subheading">{sentence}</p>
      <dl className="mt-4 grid grid-cols-[auto_auto_1fr] items-center gap-x-5 gap-y-3">
        {judge && <Placing label="Test panel" value={`${judge.score.toFixed(1)} of 5`} rank={said} of={of} />}
        <Placing label="Real buyers" value={real.costPerResult === null ? "None yet" : `${roundMoney(real.costPerResult, view.currency)} per ${view.goal.singular}`} rank={came} of={of} strong />
      </dl>
      <Recipe href={ad.recipeHref} className="mt-4" />
    </section>
  );
}
const Recipe = ({ href, className }: { href: string; className?: string }) => <Button asChild size="sm" className={cn("self-start", className)}><Link href={href}>How was this made?</Link></Button>;

function Placing({ label, value, rank, of, strong = false }: { label: string; value: string; rank: number | null; of: number; strong?: boolean }) {
  return (
    <div className="contents">
      <dt className="text-ink-2">{label}</dt>
      <dd aria-hidden className="flex items-end gap-1">
        {Array.from({ length: Math.min(of, 10) }, (_, i) => <span key={i} className={cn("w-[11px] rounded-[3px]", rank === i + 1 ? ["h-[22px]", strong ? "brand-fill" : "bg-ink-2"] : "h-4 bg-[color-mix(in_oklab,var(--ink)_13%,transparent)]")} />)}
      </dd>
      <dd className="type-dense text-[15px] font-[600]">{value}</dd>
    </div>
  );
}

export function StatusWord({ status }: { status: AdResultView["statuses"][number] }): ReactNode {
  return <StatusMark size="sm" status={status.status} label={status.statusWord} detail={status.platformWord && status.platformWord !== status.statusWord ? status.platformWord : undefined} />;
}
