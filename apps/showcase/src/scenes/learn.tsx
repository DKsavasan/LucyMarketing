import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { brandThemeVars, Button, cn, Lineup, Wordmark, type LineupFrame } from "@marketone/ui";
import { AppFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useStage, useTyping } from "../stage.tsx";
import { ads, brand, learned, nextIdea, scan } from "../data/show.ts";

const FIRST = 900, EACH = 1250;

/** What this campaign taught Lucy, added to what it already knew, and the next idea made from it. */
export default function Learn() {
  const { go, auto } = useStage();
  const [closing, setClosing] = useState(false);
  // Hands-free shows one lesson, long enough to read, and then the closing picture
  const read = useBeats([3950], auto) > 0;
  useEffect(() => { if (read) setClosing(true); }, [read]);
  const beat = useBeats([...learned.map((_, i) => FIRST + i * EACH), FIRST + learned.length * EACH + 300, FIRST + learned.length * EACH + 1100]);
  const known = Math.min(beat, learned.length), idea = beat > learned.length;
  const { typed, done } = useTyping(nextIdea.sentence, beat > learned.length + 1, 34);
  const doneRef = useRef<HTMLButtonElement>(null);
  useAutoClick(doneRef, done && !closing, 2400);
  // The last scene has no next one, so the presenter's arrow key shows the closing picture
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "ArrowRight") setClosing(true); if (e.key === "Escape") setClosing(false); }; addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, []);

  if (auto) return <AppFrame><OneLesson />{closing && createPortal(<Closing back={() => setClosing(false)} />, document.body)}</AppFrame>;
  return (
    <AppFrame>
      <div className="grid gap-x-16 gap-y-10 lg:min-h-[calc(100dvh-76px)] lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr_auto]">
        <h1 className="type-verdict max-w-[20ch] text-balance">This campaign made the next one smarter.</h1>
        <div className="lg:row-span-2"><Knowledge added={known} /></div>

        <div>
        <div aria-hidden className="type-note hidden gap-x-8 pb-2.5 text-ink-2 md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"><span>What the sales showed</span><span>What Lucy does from now on</span></div>
        <ol className="flex flex-col">
          {learned.map((l, i) => (
            <li key={l.text} className={cn("grid gap-x-8 items-baseline gap-y-1 border-t border-line py-[clamp(11px,2.6dvh,26px)] transition-[opacity,transform] duration-[420ms] ease-settle md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]", i < known ? "opacity-100" : "translate-y-2 opacity-0")}>
              <p className="type-heading max-w-[30ch] text-balance">{l.text}</p>
              <p className="text-ink-2">{l.use}</p>
            </li>
          ))}
        </ol>
        </div>

        <section aria-label="The next idea" className={cn("grid items-end gap-x-10 gap-y-3 rounded-sheet bg-accent-soft p-6 transition-[opacity,transform] duration-[420ms] ease-settle md:grid-cols-[minmax(0,1fr)_auto] md:p-8 lg:col-span-2", idea ? "opacity-100" : "pointer-events-none translate-y-4 opacity-0")}>
          <p className="text-ink-2 md:col-span-2"><span className="font-[620] text-ink">{nextIdea.title}.</span> {nextIdea.why}</p>
          <div className="min-w-0">
            <p className="type-verdict min-h-[2.2em] max-w-[34ch]" style={{ fontSize: "clamp(24px, 2.5vw, 36px)" }}>{typed}{!done && <span aria-hidden className="ml-1 inline-block h-[0.9em] w-[3px] translate-y-[0.12em] bg-accent" />}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button ref={doneRef} variant="ghost" size="lg" onClick={() => setClosing(true)}>Done for today</Button>
            <Button variant="primary" size="lg" onClick={() => go("brief")}>Start this campaign</Button>
          </div>
        </section>
      </div>
      {closing && createPortal(<Closing back={() => setClosing(false)} />, document.body)}
    </AppFrame>
  );
}

/** The one lesson of the hands-free run, next to the two videos it is about. */
function OneLesson() {
  return (
    <div className="grid items-center gap-x-14 gap-y-8 lg:min-h-[calc(100dvh-76px)] lg:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h1 className="type-heading text-ink-2">What Lucy learned for next time</h1>
        <p data-read className="type-verdict mt-5 max-w-[15ch] text-balance" style={{ fontSize: "clamp(34px, 4vw, 62px)", lineHeight: 1.06 }}>{learned[0]!.text}</p>
      </div>
      <div aria-hidden className="flex items-end gap-3 border-b-2 border-ink">
        {["tiktok-tonight", "snapchat-tonight"].map((id) => { const ad = ads.find((a) => a.id === id)!; return <video key={id} src={ad.src} poster={ad.poster} muted loop playsInline autoPlay className="h-[min(52dvh,480px)] rounded-media rounded-b-[3px] bg-sunken object-cover" style={{ aspectRatio: "9 / 16" }} />; })}
      </div>
    </div>
  );
}

/** Everything Lucy knows about the brand, one block per thing. The new ones come from real results, so they stand out. */
function Knowledge({ added }: { added: number }) {
  return (
    <section aria-label={`What Lucy knows about ${brand.name}`}>
      <p className="type-figure tabular text-[64px]">{scan.facts + added}</p>
      <p className="mt-2 text-ink-2">things Lucy knows about {brand.name}</p>
      <div aria-hidden className="mt-6 grid grid-cols-10 gap-1">
        {Array.from({ length: scan.facts + learned.length }, (_, i) => {
          const fresh = i >= scan.facts, here = !fresh || i - scan.facts < added;
          return <span key={i} className={cn("aspect-square rounded-[4px]", !here ? "bg-sunken" : fresh ? "animate-settle bg-accent" : "bg-accent-line")} />;
        })}
      </div>
      <ul className="type-note mt-4 flex flex-col gap-1.5 text-ink-2">
        <li className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[2px] bg-accent-line" />{scan.facts} from the website</li>
        <li className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[2px] bg-accent" /><span className="text-ink">{added} from this campaign</span></li>
      </ul>
    </section>
  );
}

const LINES = ["One sentence.", "Every platform.", "Better every time."];
const CLOSING_ADS = ["tiktok-tonight", "snapchat-tonight", "meta-tonight", "reddit-not-flimsy", "x-small-room"];

/** The last picture. Lucy in its own colour, three short lines and the ads standing on the line. It stays until someone clicks. */
function Closing({ back }: { back: () => void }) {
  const { go } = useStage();
  const beat = useBeats([0, 200, 400, 600]);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  useEffect(() => {
    for (const id of CLOSING_ADS) { const ad = ads.find((a) => a.id === id); if (!ad) continue; const img = new Image(); img.onload = () => setReady((r) => ({ ...r, [id]: true })); img.src = ad.poster ?? ad.src; }
  }, []);
  const frames: LineupFrame[] = CLOSING_ADS.flatMap((id) => { const ad = ads.find((a) => a.id === id); return ad ? [{ id, aspect: ad.aspect, src: ready[id] ? (ad.poster ?? ad.src) : null, alt: ad.alt, state: ready[id] ? "ready" as const : "waiting" as const }] : []; });
  return (
    <div data-theme="dark" style={brandThemeVars(null) as CSSProperties} className="fixed inset-0 z-[110] flex animate-fade-in flex-col overflow-hidden bg-ground px-6 pt-8 text-ink md:px-16 md:pt-12" onClick={(e) => { if (e.target === e.currentTarget) back(); }}>
      <div className="flex items-center justify-between">
        <Wordmark size={34} />
        <button onClick={() => go("signup")} aria-label="Play the demo again" className="grid size-9 place-items-center rounded-full text-ink-3 hover:text-ink"><ArrowCounterClockwiseIcon size={18} /></button>
      </div>
      <p className="mt-[7vh] font-[680] tracking-[-0.035em]" style={{ fontSize: "clamp(40px, min(7.4vw, 12.4vh), 116px)", lineHeight: 0.98, fontStretch: "122%" }}>
        {LINES.map((line, i) => <span key={line} className={cn("block transition-[opacity,transform] duration-[420ms] ease-settle", beat > i ? "opacity-100" : "translate-y-5 opacity-0")}>{line}</span>)}
      </p>
      <div className={cn("mb-[6vh] mt-auto transition-[opacity,transform] duration-[620ms] ease-settle", beat > 3 ? "opacity-100" : "translate-y-8 opacity-0")}><Lineup mode="filled" frames={frames} height={Math.round(Math.min(330, innerHeight * 0.35))} gap={16} align="end" baseline={false} label="The ads from this campaign" /><div aria-hidden className="-mx-6 h-0.5 bg-ink md:-mx-16" /></div>
    </div>
  );
}
