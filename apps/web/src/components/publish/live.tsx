"use client";
import { useEffect } from "react";
import Link from "next/link";
import type { Platform } from "@marketone/core";
import { cn, DemoBadge, PLATFORM_NAMES, PlatformMark, useDates } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { PublishView } from "@/server/publish/types.ts";
import { type LaneModel, tookWords } from "./lanes.ts";
import { Standings } from "./picture.tsx";
import { type LaunchPictures, pictureOf } from "./pictures.ts";

/** Everything is live: the brand's colour takes the page, the ads stand on one line, and there is one thing to do next. */
export function Live({ view, lanes, pictures, seconds, today, play, onLook }: { view: PublishView; lanes: LaneModel[]; pictures: LaunchPictures; seconds: number; today: string; /** Only right after the launch. Opening the page again shows it finished. */ play: boolean; onLook: (platform: Platform) => void }) {
  const { campaign } = view, took = tookWords(seconds), where = lanes.length === 1 ? PLATFORM_NAMES[lanes[0]!.platform] : `${lanes.length} platforms`;
  const lines = took ? ["Live on", `${where} in`, took] : ["Live on", where];
  const dates = useDates(), later = campaign.startsOn && campaign.startsOn > today;
  const fade = play ? "launch-fade" : "", delay = (ms: number) => (play ? { animationDelay: `${ms}ms` } : undefined);
  useEffect(() => { if (play) window.scrollTo({ top: 0 }); }, [play]);
  return (
    <section className="relative -mx-4 -mb-6 -mt-5 flex flex-1 flex-col overflow-hidden bg-accent text-on-accent [--H:112px] md:-mx-8 md:-mb-10 md:-mt-7 md:min-h-dvh md:[--H:clamp(96px,min(calc(62vw/max(var(--n),3)),34dvh),240px)] xl:-mx-10" style={{ "--n": lanes.length } as React.CSSProperties}>
      <h1 aria-label={lines.join(" ")} className="type-display px-4 pt-9 !leading-[.94] md:px-8 xl:px-10" style={{ fontSize: "clamp(42px, min(8.6vw, 15dvh), 168px)" }}>
        {lines.map((line, i) => <span key={line} aria-hidden className={cn("block md:whitespace-nowrap", play && "launch-rise")} style={delay(60 + i * 80)}>{line}</span>)}
      </h1>
      <div className="min-h-9 flex-1" />
      <div className={cn(fade, "relative grid grid-cols-2 gap-x-5 gap-y-7 px-4 md:grid-cols-[repeat(var(--n),minmax(0,1fr))] md:gap-x-7 md:px-8 xl:px-10")} style={delay(220)}>
        {lanes.map((l) => (
          <div key={l.platform} className="min-w-0">
            <Standings play ads={l.ads.filter((a) => a.on).map((a) => ({ key: a.adId, picture: pictureOf(pictures, a.adId, l.platform, a.name) }))} />
            <div className="border-t-2 border-on-accent pt-3.5 md:border-0 md:pt-4">
              <button type="button" onClick={() => onLook(l.platform)} className="type-label flex items-center gap-2 rounded-[4px] outline-on-accent hover:underline hover:underline-offset-4"><PlatformMark platform={l.platform} size={20} decorative />{PLATFORM_NAMES[l.platform]}</button>
            </div>
          </div>
        ))}
        <span aria-hidden className="absolute inset-x-0 hidden h-[2px] bg-on-accent md:block" style={{ top: "var(--H)" }} />
      </div>
      <div className={cn(fade, "flex flex-wrap items-center justify-between gap-x-8 gap-y-5 px-4 pb-8 pt-9 md:px-8 xl:px-10")} style={delay(220)}>
        <p className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-3 gap-y-1.5 text-lg">
          {later ? `People start seeing them on ${dates.day(campaign.startsOn!, { weekday: "long", day: "numeric", month: "long" })}.` : "People are starting to see them now."}
          {lanes.every((l) => l.view.mode === "demo") && <DemoBadge className="border-on-accent text-on-accent" title="These are simulated ad accounts, so nothing is really spent" />}
        </p>
        <Link href={routes.campaignResults(campaign.id)} className="flex h-[64px] items-center justify-center rounded-panel bg-on-accent px-10 text-[21px] font-[640] text-accent outline-on-accent transition-transform duration-140 hover:scale-[1.02] active:scale-[0.985] max-md:w-full">See results</Link>
      </div>
    </section>
  );
}
