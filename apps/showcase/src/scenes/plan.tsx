import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BudgetBar, Button, cn, money, PLATFORM_NAMES, PlatformMark, PlatformMarks, StickyActionBar, ToneShape, WorkingMark, type BudgetSegment } from "@marketone/ui";
import { ads, facts, personas, plan, PLATFORMS, products, scan, sentence } from "../data/show.ts";
import { AppFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useElapsed, useStage } from "../stage.tsx";
import { Photo, room } from "./setup-parts.tsx";

const THINK = [0, 1700, 3300, 4700];
const day = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d));
const desk = products.find((p) => p.id === "kallax-desk")!;
const ease = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

export default function Plan() {
  const { auto } = useStage();
  return <AppFrame>{auto ? <HandsFree /> : <ByHand />}</AppFrame>;
}

function ByHand() {
  // A click anywhere skips the thinking
  const beat = useBeats(THINK), [skip, setSkip] = useState(false);
  return beat < THINK.length && !skip ? <div onClick={() => setSkip(true)}><Thinking step={beat - 1} /></div> : <Board />;
}

/** The plan when the demo plays by itself: three things to read, one after the other. The sentence, the money, one reason. */
function HandsFree() {
  const { next } = useStage(), make = useRef<HTMLButtonElement>(null);
  const beat = useBeats([3900, 6900]), ms = useElapsed(beat >= 1, 1300), open = ease((ms - 100) / 1200), segments = splitAt(9000, 0, 1, 1);
  useAutoClick(make, beat >= 2, 2250);
  return (
    <div className="flex min-h-[calc(100dvh-72px)] flex-col">
      <div className="grid flex-1 gap-x-12 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
      <h1 className="type-verdict animate-settle text-[clamp(30px,3.7vw,56px)] leading-[1.12] [text-wrap:pretty]">
        Lucy’s plan: sell the <Said>{desk.price} KALLAX desk</Said> to <Said>students in {plan.place}</Said>
      </h1>
      {beat >= 1 && (
        <section aria-labelledby="money" className="mt-10 animate-fade-in">
          <h2 id="money" className="type-title">{money(plan.daily, "GBP")} a day across five platforms</h2>
          {/* The bar is drawn from left to right, so every amount on it is right from the start */}
          <div style={{ clipPath: `inset(0 ${((1 - open) * 100).toFixed(1)}% 0 0)` }}><BudgetBar label="Budget by platform" currency="GBP" per="a day" segments={segments} className="mt-4 [&>div]:!h-[clamp(120px,22dvh,200px)] [&>ul]:hidden [&_.type-figure]:!mt-2 [&_.type-figure]:!text-[clamp(17px,1.85vw,27px)]" /></div>
        </section>
      )}
      {beat >= 2 && <p className="type-title mt-8 flex animate-settle items-center gap-4"><PlatformMark platform="meta" size={34} decorative /><span>Meta gets the most: the strongest place for sales.</span></p>}
      </div>
      <Photo src={room("kallax-desk")} at="86% 60%" alt={`The ${desk.name} in a real room`} className="animate-fade-in rounded-sheet max-lg:hidden" />
      </div>
      <StickyActionBar className="mt-5" action={<Button ref={make} variant="primary" size="lg" onClick={next}>Make the ads</Button>}><p className="font-[600]">{ads.length} ads for five platforms</p></StickyActionBar>
    </div>
  );
}

/** The whole budget starts in one piece, and each platform takes its part in turn. */
const splitAt = (ms: number, from: number, each: number, long: number): BudgetSegment[] => {
  const parts = plan.platforms.map((p, i) => (i === 0 ? 0 : Math.round(p.daily * ease((ms - from - (i - 1) * each) / long))));
  return plan.platforms.map((p, i): BudgetSegment => ({ id: p.platform, platform: p.platform, label: PLATFORM_NAMES[p.platform], min: 5, amount: i === 0 ? plan.daily - parts.reduce((a, b) => a + b, 0) : parts[i]! })).filter((s) => s.amount > 0);
};

/** The sentence stays, and three questions get their answers under it. */
function Thinking({ step }: { step: number }) {
  const ms = useElapsed(true, 4700);
  const checked = Math.round(scan.facts * ease(ms / 1500)), fact = facts[Math.min(facts.length - 1, Math.floor(ms / 240))]!, person = personas[Math.max(0, Math.min(3, 3 - Math.floor((ms - 1700) / 300)))]!;
  const daily = Math.round((plan.daily * ease((ms - 3300) / 1000)) / 5) * 5;
  const rows: { ask: string; was: string; big: string; small: string }[] = [
    { ask: "Checking what is true", was: "Checked what is true", big: `${checked} facts`, small: step > 0 ? "All from your own website" : fact.text },
    { ask: "Choosing who to talk to", was: "Chose who to talk to", big: person.name, small: step > 1 ? "One of four kinds of buyers" : "Comparing four kinds of buyers" },
    { ask: "Splitting the money", was: "Split the money", big: `${money(daily, "GBP")} a day`, small: "Over five platforms" },
  ];
  return (
    <div className="flex min-h-[calc(100dvh-72px)] flex-col">
      <h1 className="type-subheading text-ink-2">Planning your campaign</h1>
      <p className="type-title mt-3 max-w-[38ch] border-ink pb-6">{sentence}</p>
      <ul aria-live="polite" className="mt-6 flex flex-1 flex-col border-t-2 border-ink">
        {rows.map((r, i) => (
          <li key={r.ask} className={cn("grid min-h-[132px] flex-1 items-center gap-x-10 gap-y-2 border-b border-line py-6 transition-opacity duration-220 md:grid-cols-[270px_minmax(0,1fr)]", i > step && "opacity-35")}>
            <span className="flex items-center gap-3"><span className="flex size-5 items-center justify-center">{i < step ? <ToneShape tone="good" /> : i === step ? <WorkingMark className="text-[14px] text-accent-ink" /> : null}</span><span className={cn(i === step ? "type-subheading" : "text-ink-2")}>{i < step ? r.was : r.ask}</span></span>
            {i <= step && <span className="animate-fade-in min-w-0"><span className="type-verdict tabular block">{r.big}</span><span className="mt-2 flex items-center gap-3 text-ink-2">{i === 2 && <PlatformMarks platforms={PLATFORMS.slice(0, Math.max(1, Math.ceil((ms - 3300) / 190)))} size={22} />}<span className="truncate">{r.small}</span></span></span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

const Said = ({ children }: { children: ReactNode }) => <span className="underline decoration-accent-ink/45 decoration-[3px] underline-offset-[0.14em]">{children}</span>;

function Board() {
  const { next, keep } = useStage(), make = useRef<HTMLButtonElement>(null);
  const beat = useBeats([100, 1100, 2200, 5400, 6000]), ms = useElapsed(beat >= 3, 3000);
  const [own, setOwn] = useState<BudgetSegment[] | null>(null);
  const cut = useMemo(() => splitAt(ms, 250, 560, 620), [ms]);
  const settled = ms >= 2800, segments = own ?? cut;
  useEffect(() => { if (own) keep("split", Object.fromEntries(own.map((s) => [s.id, s.amount]))); }, [own, keep]);
  useAutoClick(make, beat >= 5, 4800);
  const top = plan.expectHigh * 1.55, per = (n: number) => money(Math.round(plan.total / n), "GBP");

  return (
    <div className="flex min-h-[calc(100dvh-72px)] flex-col">
      <div className="grid gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1fr)_288px]">
        <h1 className="type-verdict animate-settle text-[clamp(27px,min(2.85vw,4.6dvh),42px)] leading-[1.16] [text-wrap:pretty]">
          Sell the <Photo src={room("kallax-desk")} at="90% 72%" className="!inline-block h-[0.98em] w-[1.7em] rounded-chip align-[-0.16em]" /> <Said>KALLAX desk for {desk.price}</Said> to <Said>students and renters in {plan.place}</Said> moving into a small room, from <Said><span className="whitespace-nowrap">{day(plan.starts)}</span></Said> to <Said><span className="whitespace-nowrap">{day(plan.ends)}</span></Said>.
        </h1>
        <section aria-labelledby="expect" className={cn("min-h-[168px]", beat < 2 && "invisible")}>
          {beat >= 2 && (
            <div className="animate-settle">
              <h2 id="expect" className="type-subheading">What to expect</h2>
              <p className="mt-2.5 flex items-baseline gap-2"><span className="type-figure text-[38px]">{plan.expectLow} to {plan.expectHigh}</span><span className="type-subheading">sales</span></p>
              <div aria-hidden className="relative mt-3 h-4 border-b-2 border-ink"><span className="absolute inset-y-0 rounded-t-[4px] bg-accent-soft" style={{ left: `${(plan.expectLow / top) * 100}%`, right: `${100 - (plan.expectHigh / top) * 100}%` }}><span className="hatch absolute inset-0 rounded-t-[4px] text-accent-ink opacity-70" /></span></div>
              <p className="type-note mt-2.5 text-ink-2">{per(plan.expectHigh)} to {per(plan.expectLow)} for each sale. Going well means {money(plan.target, "GBP")} or less.</p>
            </div>
          )}
        </section>
      </div>

      {beat >= 3 && (
        <section aria-labelledby="money" className="animate-fade-in mt-7 md:mt-9">
          <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id="money" className="type-heading">{money(plan.daily, "GBP")} a day for {plan.days} days</h2>
            <p className={cn("type-note text-ink-2 transition-opacity duration-220", !settled && "opacity-0")}>{own ? <button type="button" onClick={() => setOwn(null)} className="rounded-[4px] font-[560] text-accent-ink hover:underline">Use Lucy’s split</button> : "Drag the handles to change the split"}</p>
          </header>
          <BudgetBar
            label="Budget by platform" currency="GBP" per="a day" step={1} segments={segments} onChange={settled ? setOwn : undefined}
            className="mt-3 [&>div]:!h-[clamp(104px,17dvh,156px)] [&>ul]:hidden [&_.type-figure]:!mt-2 [&_.type-figure]:!text-[clamp(20px,2.3vw,34px)]"
          />
          <div className="mt-2 grid gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1fr)_288px]">
            <ul className="divide-y divide-line">
              {plan.platforms.map((p, i) => {
                const there = ms > 250 + Math.max(0, i - 1) * 560 + 200;
                return (
                  <li key={p.platform} className={cn("grid grid-cols-1 items-center gap-x-5 py-2 transition-opacity duration-[420ms] md:min-h-[clamp(42px,6dvh,56px)] md:grid-cols-[148px_minmax(0,1fr)]", !there && "opacity-0")}>
                    <PlatformMark platform={p.platform} withName size={20} className="font-[600]" /><span className="text-ink-2">{p.reason}</span>
                  </li>
                );
              })}
            </ul>
            {beat >= 4 && (
              <section aria-labelledby="assumed" className="animate-settle pt-3">
                <h2 id="assumed" className="type-subheading">What Lucy assumed</h2>
                <ul className="mt-2.5 flex flex-col gap-2.5 text-sm leading-[1.45] text-ink-2">{plan.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
              </section>
            )}
          </div>
        </section>
      )}

      <div className="flex-1" />
      <StickyActionBar className="mt-5" action={<Button ref={make} variant="primary" onClick={next}>Make the ads</Button>}>
        <p><span className="font-[600]">{ads.length} ads for five platforms</span><span className="text-ink-2 max-md:hidden">, each in the shape and tone that platform likes</span></p>
      </StickyActionBar>
    </div>
  );
}
