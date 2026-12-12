import { useMemo, useRef, useState } from "react";
import { Button, cn, DemoBadge, money, PLATFORM_NAMES, platformColor, PlatformMark, ToneShape, Tooltip, type Tone } from "@marketone/ui";
import type { Platform } from "@marketone/core";
import { pictureOf } from "../parts/ad-art.tsx";
import { AppFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useElapsed, useRamp, useStage } from "../stage.tsx";
import { adById, adShares, DAYS, dayAt, days, move, plan, PLATFORMS, totals } from "../data/show.ts";

/** One simulated day takes about a second by hand. Hands-free the two weeks pass in under six. */
const PER_DAY = 1060, PER_DAY_AUTO = 430;
const pounds = (v: number) => `£${v.toFixed(2)}`;
const whole = (v: number) => money(Math.round(v), "GBP");
const longDay = (i: number) => new Date(`${dayAt(i)}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const ease = (f: number) => 1 - (1 - f) ** 3;
const MOST = Math.max(...Array.from({ length: DAYS }, (_, d) => days.filter((x) => x.date === dayAt(d)).reduce((s, x) => s + x.sales, 0)));

/** Is it working? Answered from the numbers of the days that are over. */
function verdict(n: number): { tone: Tone; text: string } {
  const { cost } = totals(n);
  if (n <= 4 || cost === null) return { tone: "learning", text: n <= 2 ? "Too early to say. The first sales are coming in." : "Too early to say. Every platform is still learning who buys." };
  const price = pounds(cost), target = `£${plan.target}`;
  if (Number(cost.toFixed(2)) < plan.target) return { tone: "good", text: `It's working. Sales cost ${price} each, under your ${target} target.` };
  if (cost < plan.target * 1.1) return { tone: "warn", text: `Nearly there. Sales cost a little more than your ${target} target.` };
  return { tone: "warn", text: `Getting cheaper. Sales still cost more than your ${target} target.` };
}

export default function Results() {
  const { next, keep, auto } = useStage();
  const [pressed, setPlaying] = useState(false), [skipped, setSkipped] = useState(false), [moved, setMoved] = useState(false);
  const opened = useBeats([900], auto) > 0, playing = pressed || opened, perDay = auto ? PER_DAY_AUTO : PER_DAY;
  const ms = useElapsed(playing && !skipped, (DAYS - 1) * perDay);
  const at = skipped ? DAYS : Math.min(DAYS, 1 + ms / perDay), n = Math.floor(at + 1e-6), part = at - n, today = Math.min(DAYS, Math.ceil(at - 1e-6)), done = n >= DAYS;
  const ending = useBeats([500, 1100], done), offered = ending >= 2 && !auto, small = done && ending >= 1 && !auto;
  const playRef = useRef<HTMLButtonElement>(null), moveRef = useRef<HTMLButtonElement>(null), nextRef = useRef<HTMLButtonElement>(null);
  // Hands-free there is one thing to read here: the verdict, and how it changes. The move to TikTok is for clicking by hand.
  useAutoClick(nextRef, done, 4100);

  const a = totals(n), b = totals(Math.min(DAYS, n + 1));
  const cost = mix(a.cost ?? 0, b.cost ?? 0, part), back = mix(a.returned ?? 0, b.returned ?? 0, part);
  // The sentence never disagrees with the price under it while a day is still running
  const v: { tone: Tone; text: string } = auto && !done ? { tone: "learning", text: "Too early to say." } : !done && n > 4 && cost < plan.target ? { tone: "good", text: `There it is. Sales just dropped under your £${plan.target} target.` } : verdict(n);
  const start = () => setPlaying(true), apply = () => { setMoved(true); keep("moved", true); };

  return (
    <AppFrame>
      <div className="flex flex-col">
        <header className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2">
          <p className="flex min-w-[268px] items-center gap-2.5"><span className={cn("tabular font-[620]", auto && "text-[20px]")}>{auto ? "The first two weeks, played fast" : longDay(today - 1)}</span><DemoBadge title="These 14 days are simulated">Simulated</DemoBadge></p>
          <div aria-hidden className="flex h-6 flex-1 items-end gap-[5px] max-md:hidden">
            {Array.from({ length: plan.days }, (_, d) => <span key={d} className={cn("w-full max-w-4 rounded-[2px] transition-[height,background-color] duration-220", d === today - 1 ? "h-6 bg-accent" : d < today ? "h-2.5 bg-accent opacity-55" : "h-1 bg-line-strong")} />)}
          </div>
          <p className={cn("tabular", auto ? "min-w-[92px] text-right font-[620]" : "text-ink-2")}>Day {today} of {plan.days}</p>
          <div className="flex min-w-[168px] justify-end">
            {done ? <Button ref={nextRef} variant={moved || auto ? "primary" : "quiet"} onClick={next}>What Lucy learned</Button>
              : auto ? null : playing ? <Button key="skip" variant="ghost" className="text-ink-2" onClick={() => setSkipped(true)}>Skip to day {DAYS}</Button>
                : <Button key="play" ref={playRef} variant="primary" onClick={start}>Play {DAYS} days</Button>}
          </div>
        </header>

        <h1 className={cn("type-verdict mt-5 min-h-[2.14em] max-w-[27ch] text-balance", "!text-[clamp(26px,3.1vw,44px)]")} aria-live="polite">
          <ToneShape tone={v.tone} className="mr-[0.3em] size-[0.6em] align-[0.02em]" />{v.text}
        </h1>

        <dl className="mt-6 grid grid-cols-2 items-start gap-x-8 gap-y-5 md:items-end md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <Figure label="Cost per sale" note={`Target £${plan.target}`} big good={done}>{pounds(cost)}</Figure>
          <Figure label="Sales" note={`${plan.expectLow} to ${plan.expectHigh} expected in ${plan.days} days`}>{Math.floor(mix(a.sales, b.sales, part))}</Figure>
          <Figure label="Spent" note={`of ${whole(plan.total)}`}>{whole(mix(a.spend, b.spend, part))}</Figure>
          <Figure label="Money back" note="for every £1 spent">{pounds(back)}</Figure>
        </dl>

        <div className="mt-7 grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Blocks n={n} part={part} today={today} small={small} />
          <Ranking n={n} small={small} />
        </div>

        {offered && (
          <div className="mt-7 grid animate-panel-in items-stretch gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <Move moved={moved} apply={apply} buttonRef={moveRef} />
            <BestAds />
          </div>
        )}
      </div>
    </AppFrame>
  );
}

function Figure({ label, note, big, good, children }: { label: string; note: string; big?: boolean; good?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("min-w-0", big && "max-md:col-span-2")}>
      <dt className="text-ink-2">{label}</dt>
      <dd className={cn("type-figure tabular mt-1.5 transition-colors duration-220", big ? "text-[52px] md:text-[64px]" : "text-[30px]", good && "text-good-ink")}>{children}</dd>
      <dd className="type-note mt-1.5 text-ink-2">{note}</dd>
    </div>
  );
}

/** Every sale is one block, in the colour of the platform that brought it. A day is a pile of them. */
function Blocks({ n, part, today, small }: { n: number; part: number; today: number; small: boolean }) {
  const piles = useMemo(() => Array.from({ length: DAYS }, (_, d) => {
    const rows = days.filter((x) => x.date === dayAt(d));
    return { blocks: rows.flatMap((r) => Array.from({ length: r.sales }, () => r.platform)), spend: rows.reduce((s, r) => s + r.spend, 0) };
  }), []);
  return (
    <section aria-label="Sales by day" className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="type-subheading">Every block is a sale</h2>
        <ul className="type-note flex flex-wrap gap-x-3.5 text-ink-2">{PLATFORMS.map((p) => <li key={p} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: platformColor(p) }} />{PLATFORM_NAMES[p]}</li>)}</ul>
      </div>
      <div className={cn("mt-3 flex items-end gap-1.5 border-b border-line-strong transition-[height] duration-[620ms] ease-settle", small ? "h-[clamp(120px,calc(100dvh-704px),196px)]" : "h-[clamp(240px,calc(100dvh-464px),470px)]")}>
        {piles.map(({ blocks, spend }, d) => {
          const seen = d < n ? blocks.length : d === n ? Math.floor(part * (blocks.length + 0.4)) : 0;
          return (
            <Tooltip key={d} content={seen ? `${longDay(d)}: ${blocks.length} sales, ${whole(spend)} spent` : longDay(d)}>
              <div className="flex h-full min-w-0 flex-1 flex-col-reverse rounded-t-[4px] bg-[color-mix(in_oklab,var(--ink)_4.5%,transparent)]" role="img" aria-label={`${longDay(d)}: ${seen} sales`}>
                {blocks.slice(0, seen).map((p, i) => <span key={i} className="w-full animate-settle pb-[2px]" style={{ height: `${94 / MOST}%` }}><span className="block h-full rounded-[3px]" style={{ background: platformColor(p) }} /></span>)}
              </div>
            </Tooltip>
          );
        })}
      </div>
      <div aria-hidden className="type-dense mt-1.5 flex gap-1.5 text-ink-2">{piles.map((_, d) => <span key={d} className={cn("flex-1 text-center", d === today - 1 && "font-[680] text-ink")}>{Number(dayAt(d).slice(8))}</span>)}</div>
    </section>
  );
}

/** Platforms race on one scale: the shorter the bar, the cheaper the sale. The line is the target. */
function Ranking({ n, small }: { n: number; small: boolean }) {
  const rows = PLATFORMS.map((platform) => ({ platform, ...totals(n, platform) }));
  const order = [...rows].sort((x, y) => (x.cost ?? Infinity) - (y.cost ?? Infinity) || y.spend - x.spend).map((r) => r.platform);
  const max = Math.max(60, ...rows.map((r) => r.cost ?? 0)), line = (plan.target / max) * 100;
  const grid = "grid grid-cols-[104px_minmax(0,1fr)_64px_38px] items-center gap-x-3";
  return (
    <section aria-label="Platforms by cost per sale" className="min-w-0">
      <h2 className="type-subheading">Where a sale costs least</h2>
      <div className={cn(grid, "type-dense mt-3 h-5 text-ink-2")}>
        <span /><span className="relative h-5"><span className="absolute -translate-x-1/2 whitespace-nowrap font-[600] text-ink transition-[left] duration-[620ms] ease-settle" style={{ left: `${line}%` }}>£{plan.target} target</span></span>
        <span className="text-right">Per sale</span><span className="text-right">Sales</span>
      </div>
      <div className={cn("relative transition-[height] duration-[620ms] ease-settle", small ? "h-[clamp(124px,calc(100dvh-700px),200px)]" : "h-[clamp(220px,calc(100dvh-484px),450px)]")}>
        {rows.map(({ platform, cost, sales }) => (
          <div key={platform} className={cn(grid, "absolute inset-x-0 h-1/5 border-t border-line transition-[top] duration-[620ms] ease-settle")} style={{ top: `${order.indexOf(platform) * 20}%` }}>
            <span className="flex min-w-0 items-center gap-2.5 font-[600]"><PlatformMark platform={platform} size={20} decorative /><span className="truncate">{PLATFORM_NAMES[platform]}</span></span>
            <span className="relative h-full">
              <span className={cn("absolute left-0 top-1/2 h-[46%] max-h-7 -translate-y-1/2 rounded-r-[4px] transition-[width] duration-[620ms] ease-settle", cost === null && "hatch")} style={{ width: cost === null ? "6%" : `${(cost / max) * 100}%`, background: cost === null ? undefined : platformColor(platform) }} />
              <span className="absolute inset-y-0 w-0.5 bg-ink transition-[left] duration-[620ms] ease-settle" style={{ left: `${line}%` }} />
            </span>
            <span className={cn("tabular text-right", cost === null ? "type-note text-ink-2" : "font-[650]")}>{cost === null ? "None yet" : pounds(cost)}</span>
            <span className="tabular text-right text-ink-2">{sales}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** What the same money brings a week on the cheaper platform, less what it brought before. */
const gain = Math.round((move.amount * 7) / totals(DAYS, move.to).cost! - (move.amount * 7) / totals(DAYS, move.from).cost!);

function Move({ moved, apply, buttonRef }: { moved: boolean; apply: () => void; buttonRef: React.RefObject<HTMLButtonElement | null> }) {
  const f = ease(useRamp(1100, moved));
  const split = plan.platforms.map(({ platform, daily }) => ({ platform, before: daily, now: daily + (platform === move.to ? move.amount * f : platform === move.from ? -move.amount * f : 0) }));
  const from = PLATFORM_NAMES[move.from], to = PLATFORM_NAMES[move.to];
  return (
    <section aria-label="Do this now" className="flex min-w-0 flex-col rounded-panel bg-surface p-5 shadow-[0_0_0_1px_var(--line)]">
      <div className="flex items-start justify-between gap-5 max-md:flex-col">
        <div className="min-w-0">
          <h2 className="type-heading text-balance">{moved ? `Moved. ${to} now gets £${plan.platforms.find((p) => p.platform === move.to)!.daily + move.amount} a day` : `Move £${move.amount} a day from ${from} to ${to}`}</h2>
          <p className="mt-1.5 max-w-[46ch] text-ink-2">{moved ? `${from} stays on as a small test. You still spend £${plan.daily} a day.` : `${move.why} That is about ${gain} more sales a week for the same money.`}</p>
        </div>
        {moved ? <ToneShape tone="good" className="mt-1.5 size-5" /> : <Button ref={buttonRef} variant="primary" size="lg" className="shrink-0" onClick={apply}>Move it</Button>}
      </div>
      <div className="mt-auto pt-5">
        <div className="flex h-9 gap-[3px]" role="img" aria-label={split.map((s) => `${PLATFORM_NAMES[s.platform]} £${Math.round(s.now)} a day`).join(", ")}>
          {split.map((s) => <span key={s.platform} className="rounded-[4px]" style={{ flex: `${s.now} 1 0`, background: platformColor(s.platform) }} />)}
        </div>
        <ul className="mt-2.5 flex h-5 gap-[3px]">
          {split.map((s, i) => { const changed = s.platform === move.to || s.platform === move.from; return <li key={s.platform} className={cn("flex min-w-0 whitespace-nowrap", i === split.length - 1 && "justify-end")} style={{ flex: `${s.now} 1 0` }}><span className="flex shrink-0 items-center gap-1.5"><PlatformMark platform={s.platform} size={17} decorative /><span className={cn("tabular", changed ? "font-[680]" : "text-ink-2")}>£{Math.round(s.now)}</span><span className="sr-only">{PLATFORM_NAMES[s.platform]}</span></span></li>; })}
        </ul>
      </div>
    </section>
  );
}

/** Each ad's part of its platform's simulated numbers, cheapest sale first. */
const best = Object.entries(adShares).map(([id, share]) => {
  const ad = adById(id), t = totals(DAYS, ad.platform), sales = Math.round(t.sales * share.sales);
  return { ad, sales, cost: (t.spend * share.spend) / sales };
}).sort((x, y) => x.cost - y.cost).slice(0, 3);

function BestAds() {
  const { kept } = useStage();
  return (
    <section aria-label="Best ads" className="flex min-w-0 flex-col">
      <h2 className="type-subheading">Best ads</h2>
      <ol className="mt-3 flex flex-1 items-end justify-between gap-3">
        {best.map(({ ad, sales, cost }) => (
          <li key={ad.id} className="flex min-w-0 items-end gap-2.5 max-md:flex-col max-md:items-start">
            <Picture src={pictureOf(ad, kept) ?? ad.poster ?? ad.src} alt={ad.alt} platform={ad.platform} aspect={ad.aspect} />
            <div className="pb-0.5"><PlatformMark platform={ad.platform} size={20} decorative /><p className="tabular mt-2 font-[680]">{pounds(cost)}</p><p className="type-note text-ink-2">{sales} sales</p></div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Picture({ src, alt, platform, aspect }: { src: string; alt: string; platform: Platform; aspect: string }) {
  const [missing, setMissing] = useState(false);
  return <span className="relative block w-[92px] shrink-0 overflow-hidden rounded-media rounded-b-[3px] bg-sunken" style={{ aspectRatio: aspect.replace(":", " / ") }}>{missing ? <span className="absolute inset-0 grid place-items-center opacity-40"><PlatformMark platform={platform} variant="mono" size={26} decorative /></span> : <img src={src} alt={alt} onError={() => setMissing(true)} className="size-full object-cover" />}</span>;
}
