import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { Platform } from "@marketone/core";
import { Badge, Button, cn, formatDay, FRAME_SHAPES, PLATFORM_NAMES, platformColor, PlatformMark, Sheet, ToneShape, useIsMobile, WorkingMark } from "@marketone/ui";
import { accounts, adById, ads, brand, change, plan, platformFixes, PLATFORMS, rejection } from "../data/show.ts";
import { AppFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useElapsed, useStage } from "../stage.tsx";
import type { Ad } from "../types.ts";

/*
 * The ads are one set of objects from start to finish. They stand on one line in the check, run their lanes during the launch,
 * cross into the blue side when they go live, and then the blue side takes over the whole page.
 */
const lanes = PLATFORMS.map((platform) => ({ platform, ads: ads.filter((a) => a.platform === platform && a.picked), daily: plan.platforms.find((p) => p.platform === platform)!.daily }));
type Lane = (typeof lanes)[number];
const GAP = 8;

/** What each platform gets a day, with the split the person chose on the plan */
function useDaily(): (p: Platform) => number {
  const split = useStage().kept.split as Partial<Record<Platform, number>> | undefined;
  return (p) => split?.[p] ?? lanes.find((l) => l.platform === p)!.daily;
}

/** Milliseconds after the click. `live` is when the ad lands. Four platforms land one after another, then everything is still while the reason is read. */
const TIMES: Record<Platform, { made: number; live: number }> = { meta: { made: 620, live: 1820 }, tiktok: { made: 900, live: 2320 }, snapchat: { made: 1040, live: 2570 }, reddit: { made: 1180, live: 2820 }, x: { made: 1460, live: 3320 } };
const TURNED_DOWN = 3400, LAST_FIX = 5500, FIXING = 860, END = 7000, TRAVEL = 560, STAGGER = 70;
/** After the last ad lands: everything stands still, the lanes fade away, then the blue side covers the page */
const STILL = 800, FADE = 240, FLOOD = 500;
/** Hands-free shows the first part of the reason, so there is time to read it */
const SHORT_REASON = "The price needs to match the page.", SHORT_FIX = "Lucy changed the link.";

const longDay = (d: string) => formatDay(d, { weekday: "long", day: "numeric", month: "long" }, "en-GB").replace(",", "");
const shareWidth = (list: Ad[]) => list.reduce((n, a) => n + FRAME_SHAPES[a.aspect].w, 0);
/** A width in frames, as CSS: so many frame heights plus the gaps between them */
const across = (list: Ad[], gapsMore = 0) => `(var(--H) * ${shareWidth(list).toFixed(4)} + ${(Math.max(0, list.length - 1) + gapsMore) * GAP}px)`;

/** The browser carries every named picture from where it was to where it is now. */
function morph(update: () => void) {
  const doc = document as Document & { startViewTransition?: (run: () => void) => unknown };
  if (!doc.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return update();
  doc.startViewTransition(() => flushSync(update));
}
const CSS = `
::view-transition-group(*) { animation-duration: 620ms; animation-timing-function: cubic-bezier(.45,0,.12,1); }
::view-transition { background: var(--ground); }
::view-transition-old(root) { animation: none; }
::view-transition-new(root) { animation: publish-in 240ms linear both; }
::view-transition-new(live-clock), ::view-transition-new(live-word) { animation: publish-in 220ms 380ms linear both; }
@keyframes publish-in { from { opacity: 0 } }
::view-transition-group(live-side), ::view-transition-old(live-side) { animation: none; }
::view-transition-old(live-side) { opacity: 0; }
::view-transition-new(live-side):only-child { animation: publish-side 620ms cubic-bezier(.3,.7,.1,1) both; }
@keyframes publish-side { from { clip-path: inset(0 0 0 100%) } to { clip-path: inset(0) } }
@keyframes publish-fade { from { opacity: 0 } }
.publish-fade { animation: publish-fade 260ms linear both }
@keyframes publish-land { 0% { transform: translateY(0) } 34% { transform: translateY(-13px) } 100% { transform: none } }
@keyframes publish-rise { from { transform: translateY(46%); opacity: 0 } to { transform: none; opacity: 1 } }
.publish-land { animation: publish-land 560ms var(--ease-settle) both }
.publish-rise { animation: publish-rise 480ms cubic-bezier(.2,.7,.2,1) both }
@media (prefers-reduced-motion: reduce) { .publish-land, .publish-rise { animation: none } }`;

/** One ad in its true shape. Grey until it is live. The place stays calm when a picture is missing. */
function Picture({ ad, dim, play, bad, className }: { ad: Ad; dim?: boolean; play?: boolean; bad?: boolean; className?: string }) {
  const { kept } = useStage();
  const [gone, setGone] = useState(false);
  const shape = FRAME_SHAPES[ad.aspect];
  const changed = ad.id === change.adId && Boolean(kept.changed);
  const still = changed ? change.src : ad.kind === "video" ? ad.poster : ad.src;
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-media rounded-b-[3px] bg-accent-soft", className)} style={{ width: `calc(var(--H) * ${shape.w})`, height: `calc(var(--H) * ${shape.t})`, viewTransitionName: `ad-${ad.id}` } as CSSProperties}>
      <span className="absolute inset-0 transition-[filter,opacity] duration-[520ms]" style={dim ? { filter: "grayscale(1) contrast(.92)", opacity: 0.5 } : undefined}>
        {!gone && <img src={still} alt={ad.alt} onError={() => setGone(true)} className="size-full object-cover" />}
        {play && ad.kind === "video" && <video src={ad.src} aria-hidden muted loop playsInline autoPlay onError={(e) => { e.currentTarget.style.display = "none"; }} className="absolute inset-0 size-full object-cover" />}
      </span>
      <span aria-hidden className={cn("absolute inset-0 rounded-media rounded-b-[3px]", bad ? "shadow-[inset_0_0_0_2.5px_var(--bad)]" : "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)]")} />
    </span>
  );
}

/** index.html#publish/done and #publish/launch open the scene further on, for rehearsing */
export default function Publish() {
  const [phase, setPhase] = useState<"check" | "launch" | "done">(() => (location.hash.endsWith("/done") ? "done" : location.hash.endsWith("/launch") ? "launch" : "check"));
  return (
    <AppFrame wide>
      <style>{CSS}</style>
      {phase === "check" && <Check onPublish={() => morph(() => setPhase("launch"))} />}
      {phase === "launch" && <Launch onDone={() => setPhase("done")} />}
      {phase === "done" && <Done />}
    </AppFrame>
  );
}

const Crumbs = () => <nav aria-label="Breadcrumb" className="type-note flex flex-wrap items-center gap-2 text-ink-2"><a href="#plan" className="hover:text-ink">Campaigns</a><span aria-hidden className="text-line-strong">/</span><a href="#ads" className="hover:text-ink">{plan.name}</a><span aria-hidden className="text-line-strong">/</span><span className="font-[580] text-ink">Publish</span></nav>;

// ── The check ────────────────────────────────────────────────
function Check({ onPublish }: { onPublish: () => void }) {
  const { auto } = useStage();
  const button = useRef<HTMLButtonElement>(null);
  useAutoClick(button, true, 860);
  const daily = useDaily(), total = lanes.reduce((n, l) => n + daily(l.platform), 0), count = lanes.reduce((n, l) => n + l.ads.length, 0);
  return (
    <div className="flex min-h-[calc(100dvh-80px)] flex-col">
      <Crumbs />
      <h1 className="type-verdict mt-2.5">{count} ads are ready</h1>
      <p className="mt-2.5 text-lg text-ink-2">{plan.name}. Starts {longDay(plan.starts)} and runs for {plan.days} days.</p>

      <div className={cn("relative grid grid-cols-1 gap-x-7 gap-y-9 [--H:150px] md:[--H:clamp(116px,min(13.2vw,40dvh-170px),216px)] md:grid-cols-[1.212fr_1.125fr_1.125fr_.86fr_.9fr]", auto ? "mt-[12dvh]" : "mt-[5.3dvh]")}>
        {lanes.map((lane, i) => (
          <section key={lane.platform} aria-label={PLATFORM_NAMES[lane.platform]} className="min-w-0">
            <div className="relative z-10 flex items-end md:h-[var(--H)]" style={{ gap: GAP }}>{lane.ads.map((ad) => <Picture key={ad.id} ad={ad} />)}</div>
            <div className="border-t-2 border-ink pt-4 md:border-0 md:pt-[18px]">
              <p className="flex items-center gap-2.5"><PlatformMark platform={lane.platform} size={24} decorative /><span className="type-subheading">{PLATFORM_NAMES[lane.platform]}</span></p>
              <p className="mt-3 whitespace-nowrap"><span className="type-figure tabular text-3xl">£{daily(lane.platform)}</span><span className="text-ink-2"> a day</span></p>
              <p className="type-note mt-1.5 truncate text-ink-2">On {accounts[lane.platform]}</p>
              {i === 0 && !auto && <h2 className="type-heading mt-[4.4dvh] whitespace-nowrap max-md:hidden">Lucy made every ad fit its platform</h2>}
              {!auto && <p className={cn("mt-4 flex items-start gap-2.5", i > 0 && "md:mt-[calc(4.4dvh+40px)]")}><ToneShape tone="good" className="mt-[6px]" /><span>{platformFixes[lane.platform]}</span></p>}
            </div>
          </section>
        ))}
        <span aria-hidden className="absolute -right-4 left-0 hidden h-[2px] bg-ink md:-right-8 md:block xl:-right-10" style={{ top: "var(--H)" }} />
      </div>

      <div className="min-h-8 flex-1" />
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="type-verdict tabular">£{total} a day</p>
          <p className="mt-1.5 text-ink-2">Everything is created paused first, then switched on. Stop any time.</p>
        </div>
        <Button ref={button} variant="primary" size="lg" className="h-[72px] rounded-panel px-10 text-[22px] max-md:w-full" onClick={onPublish}>Publish to {lanes.length} platforms</Button>
      </div>
    </div>
  );
}

// ── The launch ───────────────────────────────────────────────
const REVIEW = 0.4;

function Launch({ onDone }: { onDone: () => void }) {
  const { speed } = useStage();
  const [fixAt, setFixAt] = useState<number | null>(null);
  const [request, setRequest] = useState<Platform | null>(null);
  // The clock waits with the last ad until someone presses Fix
  const ms = useElapsed(true, fixAt === null ? LAST_FIX : END);
  const after = useElapsed(ms >= END && request === null, STILL + FADE + FLOOD + 40), leaving = after >= STILL, flooding = after >= STILL + FADE, rest = after >= STILL + FADE + FLOOD + 40;
  const fixed = fixAt !== null && ms >= fixAt + FIXING;
  const left = useRef(false);
  useEffect(() => { if (rest && !request && !left.current) { left.current = true; onDone(); } }, [rest, request, onDone]);

  const landsAt = (ad: Ad) => (ad.id === rejection.adId ? (fixed ? END : Infinity) : TIMES[ad.platform].live);
  const liveCount = lanes.filter((l) => l.ads.every((a) => ms >= landsAt(a))).length;
  const move = `${TRAVEL / speed}ms cubic-bezier(.5,0,.15,1)`;

  const leave: CSSProperties = { opacity: leaving ? 0 : 1, transition: `opacity ${(FADE - 30) / speed}ms linear` };

  return (
    <div className="relative -mx-4 -mb-6 -mt-5 flex min-h-dvh flex-col overflow-hidden [--H:68px] [--col:118px] md:-mx-8 md:-mb-10 md:-mt-7 md:h-dvh md:[--H:clamp(74px,12.4dvh,134px)] md:[--col:calc(var(--H)*1.26+64px)] xl:-mx-10">
      <div aria-hidden className="absolute inset-y-0 right-0 w-[var(--col)] bg-accent" style={{ viewTransitionName: "live-side" } as CSSProperties} />
      {leaving && <div aria-hidden className="absolute inset-0 bg-accent" style={{ transform: flooding ? "none" : "translateX(calc(100% - var(--col)))", transition: `transform ${FLOOD / speed}ms cubic-bezier(.5,0,.15,1)` }} />}
      <header style={leave} className="relative flex items-start justify-between pl-4 pr-[calc(var(--col)+16px)] pt-5 md:pl-8 md:pt-7 xl:pl-10">
        <div>
          <Crumbs />
          <h1 aria-live="polite" className="type-display mt-3 tabular">{liveCount} of {lanes.length} live</h1>
        </div>
        <p style={{ viewTransitionName: "live-clock" } as CSSProperties} className="absolute right-0 top-5 flex w-[var(--col)] flex-col items-start pl-5 text-on-accent md:top-7 md:pl-7"><span className="type-figure tabular text-[40px] md:text-[64px]">{Math.floor(ms / 1000)}</span><span className="type-label mt-1 md:mt-1.5">seconds</span></p>
      </header>

      <div style={leave} className="relative mt-auto grid pl-4 pt-6 md:grid-cols-[190px_1fr] md:pl-8 xl:pl-10">
        <div className="type-label relative h-5 text-ink-2 md:col-start-2">
          <span className="absolute left-0">Created</span><span className="absolute" style={{ left: `calc((100% - var(--col)) * ${REVIEW})` }}>In review</span><span className="absolute pl-5 text-on-accent md:pl-7" style={{ left: "calc(100% - var(--col))", viewTransitionName: "live-word" } as CSSProperties}>Live</span>
        </div>
      </div>
      <ol style={leave} className="relative flex flex-col gap-5 pb-8 md:min-h-0 md:flex-1 md:justify-evenly md:gap-0 md:pb-5">
        {lanes.map((lane) => <LaneRow key={lane.platform} lane={lane} ms={ms} landsAt={landsAt} fixAt={fixAt} fixed={fixed} move={move} onFix={() => setFixAt((f) => f ?? ms)} onRequest={() => setRequest(lane.platform)} />)}
      </ol>
      <Sheet open={request !== null} onOpenChange={(open) => !open && setRequest(null)} size="lg" title={request ? `What Lucy sent to ${PLATFORM_NAMES[request]}` : ""} description="One of the requests behind this launch.">{request && <Request platform={request} />}</Sheet>
    </div>
  );
}

function LaneRow({ lane, ms, landsAt, fixAt, fixed, move, onFix, onRequest }: { lane: Lane; ms: number; landsAt: (a: Ad) => number; fixAt: number | null; fixed: boolean; move: string; onFix: () => void; onRequest: () => void }) {
  const { auto } = useStage(), { platform } = lane, { made } = TIMES[platform], name = PLATFORM_NAMES[platform];
  const down = platform === "snapchat" && ms >= TURNED_DOWN && !fixed, live = lane.ads.map((a) => ms >= landsAt(a)), allLive = live.every(Boolean), someLive = live.some(Boolean);
  const started = lane.ads.map((a, i) => ms >= landsAt(a) - TRAVEL - i * STAGGER), created = ms >= made;
  const reviewLeft = `(100cqw - var(--col)) * ${REVIEW}`;
  const color = platformColor(platform), compact = useIsMobile(), daily = useDaily();
  const fix = useRef<HTMLButtonElement>(null);
  useAutoClick(fix, down && fixAt === null, 880);

  const status: ReactNode = allLive ? <><ToneShape tone="good" />Live, £{daily(platform)} a day</>
    : down && fixAt === null ? <><ToneShape tone="bad" /><span className="text-bad-ink">1 ad turned down</span></>
      : down ? <><WorkingMark className="text-[11px] text-accent-ink" />Fixing 1 ad</>
        : fixed && platform === "snapchat" ? <><WorkingMark className="text-[11px] text-accent-ink" />In review again</>
          : created ? <><WorkingMark className="text-[11px] text-ink-3" />In review</> : <><WorkingMark className="text-[11px] text-accent-ink" />Creating {lane.ads.length === 1 ? "1 ad" : `${lane.ads.length} ads`}</>;

  return (
    <li className="group grid pl-4 md:grid-cols-[190px_1fr] md:items-end md:pl-8 xl:pl-10">
      <div className="flex items-center gap-x-3 pb-2 pr-3 max-md:w-[calc(100%-var(--col))] max-md:flex-wrap md:block md:pb-0">
        <p className="flex items-center gap-2.5"><PlatformMark platform={platform} size={26} decorative /><span className="type-heading">{name}</span></p>
        <p className="type-label mt-2 flex items-center gap-2 max-md:mt-0">{status}</p>
        <button type="button" onClick={onRequest} className={cn("type-note mt-1.5 rounded-[4px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink focus-visible:opacity-100 max-md:hidden", platform !== "meta" && "opacity-0 group-hover:opacity-100")}>View API request</button>
      </div>
      <div className="relative h-[calc(var(--H)+2px)] [container-type:inline-size]">
        {/* The lane, and how far it has come */}
        <span aria-hidden className="absolute bottom-0 left-0 right-[var(--col)] h-[2px] bg-line-strong" />
        <span aria-hidden className="absolute bottom-0 left-0 right-[var(--col)] h-[3px] overflow-hidden"><span className="absolute inset-0" style={{ background: color, transform: `translateX(calc(-100% + ${started.some(Boolean) ? "100%" : created ? `(${reviewLeft} + ${across(lane.ads)})` : `(${across(lane.ads)} * ${Math.min(1, ms / made).toFixed(3)})`}))`, transition: created ? `transform ${move}` : undefined }} /></span>
        <span aria-hidden className="absolute bottom-0 right-0 h-[3px] w-[var(--col)] bg-on-accent transition-opacity duration-220" style={{ opacity: someLive ? 1 : 0.3 }} />
        {lane.ads.map((ad, i) => {
          const before = lane.ads.slice(0, i), shift = i ? across(before, 1) : "0px";
          const at = started[i] ? `calc(100cqw - var(--col) + ${compact ? 14 : 28}px + ${shift})` : created ? `calc(${reviewLeft} + ${shift})` : `calc(${shift})`;
          return (
            <span key={ad.id} className="absolute bottom-[2px] left-0" style={{ transform: `translateX(${at})`, transition: `transform ${move}` }}>
              <Picture ad={ad} dim={!live[i]} bad={down && ad.id === rejection.adId} className={live[i] ? "publish-land" : undefined} />
            </span>
          );
        })}
        {platform === "snapchat" && ms >= TURNED_DOWN && (!allLive || !compact) && (
          <div key={fixed ? "fixed" : "reason"} className="publish-fade absolute inset-y-0 flex flex-col items-start justify-center" style={compact ? { left: `calc(${reviewLeft} + var(--H) * .5625 + 10px)`, right: "calc(var(--col) + 12px)" } : { left: 0, width: `calc(${reviewLeft} - 28px)` }}>
            <p className="text-balance max-md:type-note md:text-[22px] md:font-[620] md:leading-[1.2]">{fixed ? SHORT_FIX : auto ? SHORT_REASON : rejection.reason}</p>
            {!fixed && <Button ref={fix} size={compact ? "sm" : "md"} variant="primary" className="mt-3 max-md:mt-1" loading={fixAt !== null} loadingLabel="Fixing the link" onClick={onFix}>Fix and send again</Button>}
          </div>
        )}
      </div>
    </li>
  );
}

// ── The finish ───────────────────────────────────────────────
function Done() {
  const { next } = useStage();
  const beat = useBeats([60, 140, 220]), shown = beat >= 2 ? "publish-fade" : "opacity-0";
  const button = useRef<HTMLButtonElement>(null);
  useAutoClick(button, beat >= 3, 1000);
  const yellow = brand.colors[0]!.hex;
  return (
    <section className="relative -mx-4 -mb-6 -mt-5 flex min-h-dvh flex-col overflow-hidden bg-accent text-on-accent [--H:96px] md:-mx-8 md:-mb-10 md:-mt-7 md:[--H:clamp(96px,min(15.2vw,30dvh-54px),216px)] xl:-mx-10">
      <h1 aria-label={`Live on ${lanes.length} platforms in ${END / 1000} seconds`} className="type-display px-4 pt-9 !leading-[.94] md:px-8 xl:px-10" style={{ fontSize: "clamp(44px, min(9.7vw, 15.4dvh), 168px)" }}>
        {["Live on", `${lanes.length} platforms in`, `${END / 1000} seconds`].map((line, i) => <span key={line} aria-hidden className={cn("block whitespace-nowrap", beat > i ? "publish-rise" : "opacity-0")}>{line}</span>)}
      </h1>
      <div className="min-h-8 flex-1" />
      <div className={cn(shown, "relative flex flex-wrap items-end justify-between gap-x-2 gap-y-6 px-4 md:flex-nowrap md:px-8 xl:px-10")}>
        {lanes.map((lane) => (
          <div key={lane.platform}>
            <div className="flex items-end" style={{ gap: GAP }}>{lane.ads.map((ad) => <Picture key={ad.id} ad={ad} play />)}</div>
            <p className="type-label mt-3.5 flex items-center gap-2"><PlatformMark platform={lane.platform} size={20} decorative />{PLATFORM_NAMES[lane.platform]}</p>
          </div>
        ))}
        <span aria-hidden className="absolute inset-x-0 bottom-[34px] hidden h-[2px] bg-on-accent md:block" />
      </div>
      <div className={cn(shown, "flex flex-wrap items-center justify-between gap-5 px-4 pb-8 pt-8 md:px-8 xl:px-10")}>
        <p className="text-lg">People start seeing them on {longDay(plan.starts)}.</p>
        <button ref={button} type="button" onClick={next} className="h-[64px] rounded-panel px-10 text-[21px] font-[640] text-black transition-transform duration-140 hover:scale-[1.02] active:scale-[0.985] max-md:w-full" style={{ background: yellow }}>See results</button>
      </div>
    </section>
  );
}

// ── View API request ─────────────────────────────────────────
function requestFor(platform: Platform): { url: string; body: unknown } {
  const ad = lanes.find((l) => l.platform === platform)!.ads[0]!, link = `${brand.url}/`, id = "1029384756";
  switch (platform) {
    case "meta": return { url: `https://graph.facebook.com/v27.0/act_${id}/adcreatives`, body: { name: ad.headline, object_story_spec: { page_id: "2938475610", link_data: { message: ad.body, name: ad.headline, link, image_hash: "9f2c41d07be3", call_to_action: { type: "SHOP_NOW", value: { link } } } } } };
    case "tiktok": return { url: "https://business-api.tiktok.com/open_api/v1.3/ad/create/", body: { advertiser_id: id, adgroup_id: "1784", creatives: [{ ad_name: ad.headline, ad_format: "SINGLE_VIDEO", video_id: "v10033g50000", ad_text: `${ad.headline}. ${ad.body}`, call_to_action: "SHOP_NOW", landing_page_url: link }] } };
    case "snapchat": return { url: `https://adsapi.snapchat.com/v1/adaccounts/${id}/creatives`, body: { creatives: [{ ad_account_id: id, name: ad.headline, type: "WEB_VIEW", headline: ad.headline, brand_name: brand.name, call_to_action: "SHOP_NOW", web_view_properties: { url: link } }] } };
    case "reddit": return { url: `https://ads-api.reddit.com/api/v3/ad_accounts/a2_${id}/ads`, body: { data: { name: adById("reddit-not-flimsy").headline, ad_group_id: "1784", configured_status: "PAUSED", click_url: link } } };
    default: return { url: `https://ads-api.x.com/12/accounts/${id}/tweet`, body: { text: `${ad.headline} ${ad.body}`, card_uri: "card://1784", nullcast: true } };
  }
}
function Request({ platform }: { platform: Platform }) {
  const { url, body } = requestFor(platform);
  return (
    <div className="pt-2">
      <p className="flex items-center gap-2.5"><PlatformMark platform={platform} size={22} decorative /><span className="type-subheading">{accounts[platform]}</span><Badge>Demo mode</Badge></p>
      <pre className="mt-5 overflow-x-auto whitespace-pre-wrap rounded-panel bg-sunken p-5 font-mono text-[13px] leading-[1.6] [overflow-wrap:anywhere]" style={{ fontFamily: "ui-monospace, Menlo, monospace" }}><span className="font-[700]">POST</span> {url}{"\n\n"}{JSON.stringify(body, null, 2)}</pre>
      <p className="mt-4 flex items-center gap-2"><ToneShape tone="good" />Accepted. The ad was created paused, then sent to review.</p>
    </div>
  );
}
