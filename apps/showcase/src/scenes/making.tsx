import { useEffect, useRef, useState } from "react";
import { Button, cn, DemoBadge, FRAME_SHAPES, PLATFORM_NAMES, PlatformMark, ToneShape, TwinQuote, WorkingMark } from "@marketone/ui";
import { ads, concepts, facts, personas, PLATFORMS, quotes } from "../data/show.ts";
import { AdPicture, AdWords, Sketch } from "../parts/ad-art.tsx";
import { AppFrame } from "../shell.tsx";
import { useAutoClick, useElapsed, useStage } from "../stage.tsx";
import type { Ad } from "../types.ts";

const IDEAS = Object.entries(concepts) as [Ad["concept"], { name: string; idea: string }][];
/** One idea after the other along the line, so the eye travels with the work. */
const GROUPS = IDEAS.map(([id, c]) => ({ id, ...c, ads: ads.filter((a) => a.concept === id) }));
const ORDER = GROUPS.flatMap((g) => g.ads);
const CLAIMS = [0, 1, 2, 3, 6].map((i) => facts[i]!);
const QUOTE = quotes.find((q) => q.adId === "tiktok-tonight")!;

// The story, in milliseconds
const IDEA_AT = [250, 1400, 2550], LINE = 4300, FIRST = 4750, EACH = 800, SKETCH = 850, DEVELOP = 1350, SET = 420;
const startOf = (i: number) => FIRST + i * EACH;
const ALL = startOf(ORDER.length - 1) + SKETCH + DEVELOP + SET + 150, CHECK = ALL + 1150, RULES = CHECK + 1900, ASK = RULES + 900, DONE = ASK + 1900;
const part = (ms: number, from: number, long: number) => Math.min(1, Math.max(0, (ms - from) / long));
const soft = (t: number) => t * t * (3 - 2 * t);
const KIND = { meta: "A Meta picture", tiktok: "A TikTok picture", snapchat: "A Snapchat picture", reddit: "A Reddit picture", x: "A picture for X" } as const;

export default function Making() {
  const { auto } = useStage();
  return auto ? <HandsFree /> : <ByHand />;
}

// Hands-free: one line at a time, each still long enough to read
const H_MAKE = 3800, H_EACH = 130, H_CHECK = 6950, H_ASK = 9500, H_DONE = 12100;
const ROWS = [ORDER.slice(0, 5), ORDER.slice(5)];
const BROX = "Brox AI";
const AGENTS: [string, number, number][] = [["Writer", 0, 450], [BROX, 450, H_MAKE], ["Designer", H_MAKE, H_CHECK], ["Fact checker", H_CHECK, H_ASK], [BROX, H_ASK, H_DONE]];
const LINES: [number, string, boolean][] = [[0, `${BROX} picks the strongest ideas`, true], [H_MAKE, `Lucy’s agents are making ${ads.length} ads`, false], [H_CHECK, "Checking every claim against your website", false], [H_ASK, `${BROX} scores the finished ads`, true], [H_DONE, `${ads.length} ads ready. ${ads.filter((a) => a.picked).length} picked.`, false]];
const Simulated = () => <DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge>;

/** All ten ads in view while the agents work. */
function HandsFree() {
  const { next } = useStage(), button = useRef<HTMLButtonElement>(null);
  const ms = useElapsed(true, H_DONE + 100), done = ms >= H_DONE;
  useAutoClick(button, done, 1000);
  const [H, setH] = useState(() => innerHeight);
  useEffect(() => { const read = () => setH(innerHeight); addEventListener("resize", read); return () => removeEventListener("resize", read); }, []);
  const tall = Math.max(170, Math.min(300, (H - 320) / 2));
  const now = LINES.findLastIndex(([from]) => ms >= from);
  return (
    <AppFrame wide>
      <header className="relative flex h-14 items-center">
        {/* Every line keeps its place. The old one leaves first, then the new one comes */}
        {LINES.map(([from, text, badge], i) => (
          <div key={from} aria-hidden={i !== now} className="absolute inset-y-0 left-0 flex items-center gap-4 whitespace-nowrap" style={{ opacity: i === now ? 1 : 0, transition: i === now ? "opacity 240ms ease-out 150ms" : "opacity 150ms ease-out" }}>
            <h1 className="type-verdict tabular text-[clamp(24px,3.1vw,48px)]">{text}</h1>{badge && <Simulated />}
          </div>
        ))}
        <Button ref={button} size="lg" variant="primary" onClick={next} style={{ opacity: done ? 1 : 0, visibility: done ? "visible" : "hidden", transition: "opacity 240ms ease-out 150ms" }} className="absolute right-0 top-0 h-14 px-7 text-lg">See the ads</Button>
      </header>
      <ul className="mt-4 grid grid-cols-5 gap-x-5">
        {AGENTS.map(([name, from, to], i) => {
          const busy = ms >= from && ms < to;
          return <li key={i} className={cn("flex h-11 items-center gap-2.5 whitespace-nowrap border-t-2 text-lg font-[600] transition-colors duration-220", ms >= from ? "border-ink" : "border-line text-ink-3")}><span className="flex w-5 justify-center">{busy ? <WorkingMark className="text-[14px] text-accent-ink" /> : ms >= to ? <span className="animate-fade-in"><ToneShape tone="good" /></span> : null}</span>{name}{name === BROX && <Simulated />}</li>;
        })}
      </ul>
      <div className="mt-5 flex flex-col gap-4">
        {ROWS.map((row, r) => (
          <div key={r} className="flex items-end justify-between">
            {row.map((ad) => {
              const i = ORDER.indexOf(ad);
              return <Frame key={ad.id} ad={ad} at={(ms - H_MAKE - i * H_EACH) * (2620 / 1800)} idea={part(ms, 550 + i * 110, 300)} shown H={tall} room={tall} scale={1} checked={ms >= H_CHECK + 300 + i * 130} score={part(ms, H_ASK + 350 + i * 100, 800)} small={false} faded={done && !ad.picked} />;
            })}
          </div>
        ))}
      </div>
    </AppFrame>
  );
}

function ByHand() {
  const { next } = useStage();
  const ms = useElapsed(true, DONE + 400), done = ms >= DONE;
  const button = useRef<HTMLButtonElement>(null);
  useAutoClick(button, done, 1700);

  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1212, h: 900 });
  useEffect(() => {
    const read = () => setSize({ w: stage.current?.clientWidth ?? 1212, h: innerHeight });
    read(); const o = new ResizeObserver(read); if (stage.current) o.observe(stage.current); return () => o.disconnect();
  }, []);

  const narrow = size.w < 700, side = narrow ? 16 : 40, together = ms >= ALL;
  const gap = together ? 8 : 18, between = together ? (narrow ? 18 : 28) : 64;
  const shrink = (a: Ad) => (done && !a.picked ? 0.64 : 1);
  const widths = ORDER.reduce((n, a) => n + FRAME_SHAPES[a.aspect].w * shrink(a), 0), gaps = gap * (ORDER.length - GROUPS.length) + between * (GROUPS.length - 1);
  const big = Math.min(600, Math.max(250, size.h * 0.59)), H = together ? Math.max(narrow ? 110 : 80, (size.w - side * 2 - gaps) / widths) : big;
  const full = big * widths + gaps + side * 2, pan = together ? 0 : soft(part(ms, FIRST + 2100, ALL - FIRST - 3300)) * Math.max(0, full - size.w);

  const now = ORDER.findLast((_, i) => ms >= startOf(i)) ?? ORDER[0]!, ready = ORDER.filter((_, i) => ms >= startOf(i) + SKETCH + DEVELOP).length;
  const [line, note] = done ? [`${ads.length} ads ready. ${ads.filter((a) => a.picked).length} picked.`, "The two weakest wait as runners-up. You can still bring them back."]
    : ms >= ASK ? [`Asking ${BROX}`, "Digital twins of people who are setting up a small room right now."]
    : ms >= ALL ? ["Checking every claim", "Nothing goes into an ad unless your website says it."]
    : ms >= LINE ? [ready ? `${ready} of ${ORDER.length} ads made` : "Making the first pictures", `Now: ${now.kind === "video" ? `a ${PLATFORM_NAMES[now.platform]} film` : KIND[now.platform].replace("A ", "a ")}, “${now.headline}”`]
    : ["Writing three ideas", `For someone who is ${personas[0]!.name.toLowerCase()}.`];

  return (
    <AppFrame wide>
      <header className="flex min-h-[104px] flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div aria-live="polite" className="min-w-0">
          <h1 key={done ? "done" : "busy"} className={cn("tabular", done ? "type-display animate-settle origin-left" : "type-verdict")}>{line}{!done && ms >= ASK && <span className="ml-4 inline-flex align-middle"><Simulated /></span>}</h1>
          <p className="mt-2 truncate text-lg text-ink-2">{note}</p>
        </div>
        <Button ref={button} size="lg" variant={done ? "primary" : "ghost"} onClick={next} className={done ? "h-14 px-7 text-lg" : ""}>{done ? "See the ads" : "Skip to the ads"}</Button>
      </header>

      <div ref={stage} className="relative -mx-4 mt-6 md:-mx-8 xl:-mx-10">
        {ms < LINE + 350 && (
          <ol className="absolute inset-x-0 top-0 z-10 flex flex-col px-4 md:px-8 xl:px-10" style={{ opacity: 1 - part(ms, LINE - 150, 400), transform: `translateY(${-part(ms, LINE - 150, 400) * 24}px)` }}>
            {IDEAS.map(([id, c], i) => {
              const at = ms - IDEA_AT[i]!, typed = c.name.slice(0, Math.max(0, Math.floor(at / 30)));
              return (
                <li key={id} className="grid min-h-[132px] items-baseline gap-x-10 gap-y-1 border-t-2 border-ink py-6 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]" style={{ opacity: at > 0 ? 1 : 0, transition: "opacity 220ms" }}>
                  <span className="type-display">{typed}{at > 0 && typed.length < c.name.length && <span aria-hidden className="ml-1 inline-block h-[.72em] w-[4px] bg-accent" />}</span>
                  <span className="text-pretty text-lg text-ink-2" style={{ opacity: part(at, 700, 400) }}>{c.idea}</span>
                </li>
              );
            })}
          </ol>
        )}

        <div className={narrow && together ? "overflow-x-auto" : "overflow-hidden"} style={{ visibility: ms >= LINE ? "visible" : "hidden" }}>
          <div className="relative flex w-max" style={{ gap: between, padding: `0 ${side}px`, transform: `translateX(${-pan.toFixed(1)}px)`, transition: together ? "transform 950ms cubic-bezier(.3,.8,.2,1), gap 950ms cubic-bezier(.3,.8,.2,1)" : undefined }}>
            {GROUPS.map((g) => (
              <section key={g.id} aria-label={g.name} className="shrink-0">
                <div className="flex" style={{ gap, transition: "gap 950ms cubic-bezier(.3,.8,.2,1)" }}>
                  {g.ads.map((ad) => <Frame key={ad.id} ad={ad} at={ms - startOf(ORDER.indexOf(ad))} shown={ms >= LINE + ORDER.indexOf(ad) * 60} H={H} room={H} scale={shrink(ad)} score={part(ms, ASK + ORDER.indexOf(ad) * 70, 1100)} small={together} faded={done && !ad.picked} />)}
                </div>
                <h2 className={cn("truncate transition-all duration-420", together ? "type-subheading mt-2" : "type-title mt-3")} style={{ width: 0, minWidth: "100%" }}>{g.name}</h2>
              </section>
            ))}
          </div>
          <span aria-hidden className="absolute left-0 h-[2px] bg-ink" style={{ top: H, width: `${soft(part(ms, LINE, 900)) * 100}%`, transition: together ? "top 950ms cubic-bezier(.3,.8,.2,1)" : undefined }} />
        </div>
      </div>

      {ms >= CHECK && (
        <div className="mt-14 grid animate-fade-in gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <section aria-label="Claims">
            <h2 className="type-heading">Every claim matched to a fact</h2>
            <ul className="mt-3">
              {CLAIMS.map((f, i) => {
                const on = part(ms, CHECK + 150 + i * 340, 260);
                return (
                  <li key={f.text} className="grid grid-cols-[18px_minmax(0,1fr)] items-baseline gap-x-3 border-t border-line py-3 sm:grid-cols-[18px_minmax(0,1fr)_auto]" style={{ opacity: 0.25 + on * 0.75 }}>
                    <span className="self-center" style={{ transform: `scale(${on})` }}><ToneShape tone="good" /></span>
                    <span className="font-[560]">{f.text}</span><span className="type-note text-ink-2 max-sm:col-start-2">{f.source}</span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section aria-label="Rules and audience">
            <h2 className="type-heading">Fits each platform's rules</h2>
            <ul className="mt-5 flex flex-wrap justify-between gap-x-3 gap-y-3">
              {PLATFORMS.map((p, i) => {
                const on = part(ms, RULES + i * 150, 260);
                return <li key={p} className="flex items-center gap-1.5" style={{ opacity: 0.25 + on * 0.75 }}><PlatformMark platform={p} size={20} decorative /><span className="text-sm font-[560]">{PLATFORM_NAMES[p]}</span><span style={{ transform: `scale(${on})` }}><ToneShape tone="good" /></span></li>;
              })}
            </ul>
            {ms >= ASK + 500 && <div className="mt-7 animate-settle border-t border-line pt-6"><TwinQuote person={QUOTE.person} reaction={{ tone: QUOTE.tone, label: QUOTE.reaction }} badge={<DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge>}>{QUOTE.text}</TwinQuote></div>}
          </section>
        </div>
      )}
    </AppFrame>
  );
}

/** One ad on the line: waiting, then pencil lines, then the picture comes up like in a darkroom, then its words. */
function Frame({ ad, at, shown, H, room, scale, score, small, faded, checked, idea }: { ad: Ad; at: number; shown: boolean; H: number; room: number; scale: number; score: number; small: boolean; faded: boolean; checked?: boolean; idea?: number }) {
  const shape = FRAME_SHAPES[ad.aspect], clear = part(at, SKETCH, DEVELOP), move = "950ms cubic-bezier(.3,.8,.2,1)", w = H * shape.w * scale;
  return (
    <div className="shrink-0" style={{ width: w, transition: `width ${move}` }}>
      <div className="flex items-end" style={{ height: room, transition: `height ${move}` }}>
        {shown && (
          <div className="origin-bottom animate-settle relative w-full overflow-hidden rounded-media rounded-b-[3px] bg-accent-soft" style={{ height: H * shape.t * scale, filter: faded ? "grayscale(1)" : undefined, opacity: faded ? 0.5 : 1, transition: `height ${move}, filter 600ms, opacity 600ms` }}>
            <Sketch ad={ad} drawn={idea === undefined ? part(at, 0, SKETCH) : part(at, 340, SKETCH - 340)} gone={part(clear, 0.1, 0.35)} />
            {idea !== undefined && at < 500 && (
              <span className="absolute inset-0 flex flex-col justify-between p-3.5" style={{ opacity: 1 - part(at, 0, 340) }}>
                <span className="text-balance text-[17px] font-[620] leading-[1.2]">{ad.headline}</span>
                <span className="tabular text-[22px] font-[680] leading-none text-accent-ink" style={{ opacity: idea }}>{ad.score - 3 - (ad.headline.length % 4)}</span>
              </span>
            )}
            {at > SKETCH - 200 && <span className="absolute inset-0" style={{ opacity: part(clear, 0, 0.3) }}><AdPicture ad={ad} clear={soft(clear)} /></span>}
            <AdWords ad={ad} bare show={part(at, SKETCH + DEVELOP - 100, SET)} />
            {at > 0 && clear < 1 && <span aria-hidden className="absolute bottom-0 left-0 h-1 bg-accent" style={{ width: `${part(at, 0, SKETCH + DEVELOP) * 100}%` }} />}
            <span aria-hidden className="pointer-events-none absolute inset-0 rounded-media rounded-b-[3px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)]" />
          </div>
        )}
      </div>
      <div className={cn("mt-2.5 flex h-7 items-center gap-2 transition-opacity", faded && "opacity-60")} style={{ opacity: shown ? undefined : 0 }}>
        <PlatformMark platform={ad.platform} size={small ? 18 : 22} decorative />
        {checked !== undefined ? (
          <span className="grid min-w-0 items-center [&>span]:col-start-1 [&>span]:row-start-1">
            <span className="truncate font-[560]" style={{ opacity: 1 - part(score, 0, 0.12) }}>{PLATFORM_NAMES[ad.platform]}</span>
            <span className="tabular text-lg font-[680] leading-none" style={{ opacity: part(score, 0.1, 0.15) }}>{Math.round(soft(score) * ad.score)}</span>
          </span>
        ) : score > 0 ? <span className="tabular text-lg font-[680] leading-none">{Math.round(soft(score) * ad.score)}</span> : !small && <span className="truncate font-[560]">{PLATFORM_NAMES[ad.platform]}</span>}
        {checked && <span className="ml-auto animate-fade-in"><ToneShape tone="good" /></span>}
      </div>
    </div>
  );
}
