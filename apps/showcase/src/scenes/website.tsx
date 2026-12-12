import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button, cn, FRAME_SHAPES, useMediaQuery } from "@marketone/ui";
import type { AspectRatio } from "@marketone/core";
import { brand, facts, pages, products, scan } from "../data/show.ts";
import { OnboardingFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useElapsed, useStage, useTyping, wearBrand } from "../stage.tsx";
import { Pic } from "./opening/pic.tsx";
import "./opening/opening.css";

/** When each page opens, in ms from the press on "Read my website". Uneven, because pages are. */
const PAGE_AT = [500, 1450, 2200, 2900, 3500, 4450, 5150, 7900, 8600, 9250, 9800, 10500, 11150, 11700];
/** When each piece of the brand is found: logo, product, colours, voice, proof. The line has just reached that frame. */
const FOUND_AT = [1500, 4000, 5600, 8900, 10600];
const FLOOD = 5750, WEAR = FLOOD + 700, FLOOD_END = FLOOD + 2500, END = 12_700;

const SHAPES: AspectRatio[] = ["9:16", "4:5", "1:1", "16:9", "1.91:1"];
const NAMES = ["Logo", "Product", "Colours", "Voice", "Proof"];
const GAP = 12, SUM = SHAPES.reduce((n, a) => n + FRAME_SHAPES[a].w, 0);
/** Columns of the finished card, as shares of the line. The frames step apart to stand at the head of their own column. */
const COLS = [0.155, 0.215, 0.155, 0.2, 0.275], COL_AT = COLS.map((_, i) => COLS.slice(0, i).reduce((a, b) => a + b, 0));

const ADDRESS: CSSProperties = { fontSize: "clamp(38px, 8.1cqi, 108px)", fontStretch: "125%", height: "1.15em" };

export default function Website() {
  const { next, paused, speed } = useStage();
  const typingStarted = useBeats([800]) >= 1;
  const { typed, done: typedAll } = useTyping(brand.short, typingStarted, 11);
  const [own, setOwn] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const ms = useElapsed(reading && !skipped, END);
  const done = skipped || ms >= END;
  const wide = useMediaQuery("(min-width: 1100px)");

  // The customer's colour, once
  const worn = useRef(false);
  const wear = done || ms >= WEAR;
  useEffect(() => { if (wear && !worn.current) { worn.current = true; wearBrand(); } }, [wear]);

  const read = useRef<HTMLButtonElement>(null), right = useRef<HTMLButtonElement>(null);
  useAutoClick(read, typedAll && !reading, 700);
  useAutoClick(right, done, 5200);

  const stage = !reading ? "ask" : done ? "done" : "read";
  const opened = done ? pages.length : PAGE_AT.filter((t) => ms >= t).length;
  const share = done ? 1 : Math.min(1, ms / (END - 600));
  const colours = useRef<HTMLSpanElement>(null);
  const flooding = !done && ms >= FLOOD && ms < FLOOD_END;

  return (
    <OnboardingFrame step={0}>
      <div className="flex flex-1 flex-col" style={{ "--speed": speed, "--play": paused ? "paused" : "running" } as CSSProperties}>
        <div className="w-full flex-1 [container-type:inline-size] md:relative md:left-1/2 md:w-[min(calc(100vw-96px),1344px)] md:-translate-x-1/2">
          <div
            style={{
              "--H": stage === "done" && wide ? "clamp(150px, 31dvh, 284px)" : `min(390px, 43dvh, calc((100cqi - ${GAP * 4 + 1}px) / ${SUM}))`,
              "--base": stage === "ask" ? "clamp(280px, 51dvh, 480px)" : stage === "done" ? (wide ? "calc(104px + var(--H))" : "calc(68px + var(--H))") : "calc(clamp(150px, 25dvh, 226px) + var(--H))",
              paddingTop: "calc(var(--base) + 2px)",
            } as CSSProperties}
            className="op-move relative transition-[padding]"
          >
            <form onSubmit={(e) => { e.preventDefault(); setReading(true); }}>
              <h1 className={cn("type-verdict absolute left-0 top-[clamp(40px,15dvh,140px)] transition-opacity duration-220", reading && "pointer-events-none opacity-0")} aria-hidden={reading}>Paste your website</h1>
              {/* The address stands on the line, then steps up to make room for what it turns into */}
              <input
                aria-label="Your website address" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={reading} tabIndex={reading ? -1 : 0}
                placeholder="yourshop.com" value={own ?? typed} onChange={(e) => setOwn(e.target.value)}
                className="op-move absolute left-0 w-full origin-bottom-left bg-transparent p-0 font-[660] leading-[1.15] tracking-[-0.045em] text-ink caret-accent-ink outline-none transition-[transform,top,opacity] placeholder:text-ink/20 md:w-[78%]"
                style={{ ...ADDRESS, top: reading ? "calc(-1.15em + 24px)" : "calc(var(--base) - 1.12em)", transform: reading ? `scale(${wide ? 0.19 : 0.46})` : "none", opacity: done ? 0 : 1 }}
              />
              {!reading && own === null && (
                <span aria-hidden className="pointer-events-none absolute left-0 whitespace-pre font-[660] leading-[1.15] tracking-[-0.045em]" style={{ ...ADDRESS, top: "calc(var(--base) - 1.12em)" }}>
                  <span className="invisible">{typed}</span><span className="op-caret ml-[0.07em] h-[0.8em] w-[0.045em] translate-y-[0.07em] bg-accent-ink" />
                </span>
              )}
              <div className={cn("absolute right-0 transition-opacity duration-220 max-md:left-0 max-md:mt-5", reading && "pointer-events-none opacity-0")} style={{ top: wide ? "calc(var(--base) - 80px)" : "var(--base)" }}>
                <Button ref={read} type="submit" variant="primary" size="lg" disabled={reading} className="h-16 px-8 text-lg max-md:w-full">Read my website</Button>
              </div>
              <p className={cn("absolute left-0 max-w-[60ch] text-lg text-ink-2 transition-opacity duration-220 max-md:mt-24", reading && "opacity-0")} style={{ top: "calc(var(--base) + 22px)" }} aria-hidden={reading}>Lucy reads what anyone can see there and fills in your brand for you.</p>
            </form>

            {reading && (
              <>
                <div className="absolute left-0 top-0 right-0 flex items-start justify-between gap-8">
                  {done
                    ? <h1 className="op-rise -ml-[0.06em] font-[690] leading-[0.8] tracking-[-0.05em]" style={{ fontSize: "clamp(52px, 7.4cqi, 100px)", fontStretch: "125%" }}>{brand.name}</h1>
                    : <Reel opened={opened} />}
                  <dl className="flex shrink-0 gap-x-7 pt-0.5 max-md:hidden">
                    <Count n={opened} label="pages" /><Count n={done ? scan.products : climb(ms, 1900, 9300, scan.products)} label="products" /><Count n={done ? scan.facts : climb(ms, 2600, 12_000, scan.facts)} label="facts" />
                  </dl>
                </div>
                {SHAPES.map((aspect, i) => {
                  const found = done || ms >= FOUND_AT[i]!, shape = FRAME_SHAPES[aspect];
                  const before = SHAPES.slice(0, i).reduce((n, a) => n + FRAME_SHAPES[a].w, 0);
                  return (
                    <span
                      key={aspect} ref={i === 2 ? colours : undefined} className="op-move absolute block overflow-hidden rounded-media rounded-b-none transition-[left,width,height,top]"
                      style={{ left: done && wide ? `${COL_AT[i]! * 100}%` : `calc(var(--H) * ${before} + ${i * GAP}px)`, width: `calc(var(--H) * ${shape.w})`, height: `calc(var(--H) * ${shape.t})`, top: `calc(var(--base) - var(--H) * ${shape.t})` }}
                    >
                      <span className={cn("op-rise absolute inset-0 block bg-[color-mix(in_oklab,var(--accent-soft)_70%,var(--ground))] shadow-[inset_0_0_0_1.5px_var(--accent-line)]")} style={{ "--d": `${350 + i * 70}ms` } as CSSProperties} />
                      {found && <span className="op-unfold absolute inset-0 block [container-type:size]">{FACES[i]}<span aria-hidden className="pointer-events-none absolute inset-0 rounded-media rounded-b-none shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_12%,transparent)]" /></span>}
                    </span>
                  );
                })}
                {!(done && wide) && SHAPES.map((aspect, i) => {
                  const before = SHAPES.slice(0, i).reduce((n, a) => n + FRAME_SHAPES[a].w, 0), found = done || ms >= FOUND_AT[i]!;
                  return <span key={aspect} className={cn("type-label absolute truncate transition-colors duration-220", found ? "text-ink" : "text-ink-3")} style={{ top: "calc(var(--base) + 12px)", left: `calc(var(--H) * ${before} + ${i * GAP}px)`, width: `calc(var(--H) * ${FRAME_SHAPES[aspect].w})` }}>{NAMES[i]}</span>;
                })}
              </>
            )}

            {/* One line through the whole scene: the field stands on it, the reading runs along it, the brand hangs from it */}
            <span aria-hidden className="op-move absolute inset-x-0 h-[2px] bg-ink transition-[top]" style={{ top: "var(--base)" }} />
            {reading && <span aria-hidden className="absolute left-0 h-[6px] origin-left rounded-full bg-accent transition-opacity duration-420" style={{ top: "calc(var(--base) - 2px)", width: `${share * 100}%`, opacity: done ? 0 : 1 }} />}
            {done && <Card wide={wide} />}
          </div>
        </div>
      </div>
      {reading && (
        <div className="sticky bottom-0 z-20 -mb-10 flex h-[76px] items-center justify-between gap-6 bg-ground max-md:-mx-4 max-md:px-4 md:mx-[calc(50%-min(100vw-96px,1344px)/2)] [@media(max-height:840px)]:border-t [@media(max-height:840px)]:border-line">
          <p className="min-w-0 text-ink-2" aria-live="polite">{done ? "Ads only claim what is listed here." : wear ? "Collecting products and proof" : "Reading what anyone can see"}</p>
          <Button ref={right} variant="primary" size="lg" className={cn("px-8 transition-opacity duration-420", !done && "opacity-35")} onClick={() => (done ? next() : setSkipped(true))}>Looks right</Button>
        </div>
      )}
      {flooding && <Flood from={colours.current} />}
    </OnboardingFrame>
  );
}

const climb = (ms: number, from: number, to: number, n: number) => { const t = Math.max(0, Math.min(1, (ms - from) / (to - from))); return Math.round(n * (t + Math.sin(t * Math.PI * 5) * 0.035 * (1 - t))); };
const Count = ({ n, label }: { n: number; label: string }) => <div className="flex min-w-[68px] flex-col-reverse"><dt className="mt-1.5 text-ink-2">{label}</dt><dd className="type-figure tabular text-[46px]">{n}</dd></div>;

/** The real titles go by: the page being read is large, the ones before it step back. */
function Reel({ opened }: { opened: number }) {
  return (
    <div className="relative h-[calc(clamp(150px,25dvh,226px)-62px)] min-w-0 flex-1 translate-y-10 overflow-hidden [mask-image:linear-gradient(transparent,#000_38px,#000_calc(100%-8px),transparent)]" aria-live="off">
      <div className="op-move absolute inset-x-0 bottom-0 transition-transform" style={{ transform: `translateY(${Math.max(0, pages.length - opened) * 50}px)` }}>
        {pages.map((title, i) => {
          const age = opened - 1 - i;
          return <p key={title} className="op-move h-[50px] truncate leading-[50px] transition-opacity" style={{ fontSize: "clamp(20px, 3cqi, 40px)", fontStretch: "118%", fontWeight: 640, letterSpacing: "-0.026em", opacity: age < 0 ? 0 : age === 0 ? 1 : age === 1 ? 0.3 : 0.1 }}>{title}</p>;
        })}
      </div>
    </div>
  );
}

/** The one big moment: the colour just found fills the room, and when it folds away Lucy is wearing it. */
function Flood({ from }: { from: HTMLElement | null }) {
  const [at] = useState(() => { const b = from?.getBoundingClientRect(); return b ? { x: b.left + b.width / 2, y: b.bottom } : { x: innerWidth / 2, y: innerHeight / 2 }; });
  return (
    <div aria-hidden className="op-flood pointer-events-none fixed inset-0 z-50 flex items-center" style={{ "--x": `${at.x}px`, "--y": `${at.y}px`, background: brand.accent, color: brand.colors[0]!.hex } as CSSProperties}>
      <p className="op-flood-words px-5 font-[690] md:px-12 leading-[0.95] tracking-[-0.045em]" style={{ fontSize: "clamp(44px, 9.6vw, 150px)", fontStretch: "125%" }}>Lucy now wears<br />your colours</p>
    </div>
  );
}

// ── What stands on the line ──────────────────────────────────
const [yellow, blue] = [brand.colors[0]!.hex, brand.colors[1]!.hex];
const lead = products[0]!;
const Words = ({ back, ink, children }: { back: string; ink: string; children: ReactNode }) => <span className="absolute inset-0 block" style={{ background: back, color: ink }}>{children}</span>;
const FACES: ReactNode[] = [
  <span key="logo" className="absolute inset-0 flex items-center justify-center bg-white p-[13%]"><Pic src={brand.logo} alt="IKEA logo" className="w-full object-contain" instead={<span className="font-[800] tracking-[-0.04em]" style={{ fontSize: "30cqw", color: blue }}>{brand.name}</span>} /></span>,
  <Words key="product" back="#ffffff" ink="#111111">
    <span className="absolute inset-x-0 bottom-[21%] top-[17%] flex items-center justify-center p-[2%]"><Pic src={lead.photo} alt={lead.name} className="size-full object-contain" /></span>
    <span className="absolute left-[7cqw] top-[7cqw] font-[660] leading-[1] tracking-[-0.03em]" style={{ fontSize: "10cqw", fontStretch: "112%" }}>{lead.name}</span>
    <span className="type-figure absolute bottom-[7cqw] left-[7cqw] flex items-baseline gap-[3cqw]" style={{ fontSize: "21cqw" }}>{lead.price}<s className="font-[450] text-[#767676]" style={{ fontSize: "9cqw" }}>{lead.was}</s></span>
  </Words>,
  <span key="colours" className="absolute inset-0 flex flex-col">{[1, 0, 2, 3, 4].map((c, i) => <span key={c} style={{ background: brand.colors[c]!.hex, flex: [5, 3.2, 1.5, 1, 0.7][i] }} />)}</span>,
  <Words key="voice" back={blue} ink="#ffffff"><span className="absolute inset-0 flex items-end p-[6cqw] font-[660] leading-[1.04] tracking-[-0.03em] [text-wrap:balance]" style={{ fontSize: "10cqw", fontStretch: "112%" }}>{brand.voiceExample}</span></Words>,
  <Words key="proof" back={yellow} ink="#111111"><span className="type-figure absolute left-[5cqw] top-[7cqw]" style={{ fontSize: "34cqw" }}>4.7</span><span className="absolute bottom-[5.5cqw] left-[6cqw] font-[600] tracking-[-0.02em]" style={{ fontSize: "7.4cqw" }}>from 8,326 reviews</span></Words>,
];

// ── What hangs from it ───────────────────────────────────────
function Card({ wide }: { wide: boolean }) {
  const cols: ReactNode[] = [
    <>
      <Block title="What you sell"><p>{brand.oneLiner}</p></Block>
      <Block title="Who it is for"><ul className="flex flex-col gap-0.5">{brand.audience.map((a) => <li key={a}>{a}</li>)}</ul></Block>
    </>,
    <Block key="p" title="Products"><ul className="flex flex-col">{products.map((p) => (
      <li key={p.id} className="flex items-center gap-2.5 border-b border-line py-[5px] last:border-0">
        <span className="relative size-9 shrink-0 overflow-hidden rounded-[5px] bg-white shadow-[inset_0_0_0_1px_var(--line)]"><Pic src={p.photo} alt="" className="absolute inset-0 size-full object-contain p-0.5" /></span>
        <span className="min-w-0 flex-1 truncate">{p.name}</span><span className="tabular font-[620]">{p.price}</span>
      </li>))}</ul></Block>,
    <Block key="c" title="Colours"><ul className="flex flex-col gap-2">{brand.colors.map((c) => <li key={c.hex} className="flex items-center gap-2.5"><span className="h-5 w-3.5 rounded-[3px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_16%,transparent)]" style={{ background: c.hex }} />{c.name}</li>)}</ul></Block>,
    <Block key="v" title="How you sound"><p className="font-[600]">{brand.voice.map((v, i) => (i ? v : v[0]!.toUpperCase() + v.slice(1))).join(", ")}</p><p className="mt-2 text-ink-2">{brand.voiceLine}</p></Block>,
    <Block key="f" title="Facts, and where each came from"><ul className="flex flex-col gap-2.5">{facts.slice(1, 6).map((f) => <li key={f.text} className="leading-[1.32]">{f.text}<span className="type-note block text-ink-2">{f.source}</span></li>)}</ul></Block>,
  ];
  return (
    <div className={cn("pb-4", wide ? "flex pt-4" : "grid gap-x-8 gap-y-8 pt-14 sm:grid-cols-2")}>
      {cols.map((c, i) => <div key={i} className="op-rise flex flex-col gap-5" style={{ width: wide ? `${COLS[i]! * 100}%` : undefined, paddingRight: wide && i < 4 ? 34 : 0, "--d": `${300 + i * 130}ms` } as CSSProperties}>{c}</div>)}
    </div>
  );
}
const Block = ({ title, children }: { title: string; children: ReactNode }) => <section className="text-sm leading-[1.42]"><h2 className="mb-2 text-base font-[640] tracking-[-0.01em]">{title}</h2>{children}</section>;
