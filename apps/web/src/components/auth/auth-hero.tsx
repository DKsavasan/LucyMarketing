"use client";
import { useEffect, useRef, useState } from "react";
import { Lineup, useIsMobile, usePrefersReducedMotion } from "@marketone/ui";
import { EXAMPLES, framesFor } from "./example-ads.tsx";

const HOLD_MS = 6500;
const LETTER_MS = 34;

/** The product in one picture: a sentence is typed, five ads stand up on the baseline, and the room takes that person's colour. */
export function AuthHero() {
  const still = usePrefersReducedMotion();
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState<number | null>(null);
  const [auto, setAuto] = useState(true);
  const small = useIsMobile();
  const over = useRef(false);
  const example = EXAMPLES[at]!;
  const letters = typed ?? example.idea.length;
  const typing = letters < example.idea.length;

  const show = (next: number) => { setAt(next); setTyped(still ? null : 0); };

  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(() => setTyped(letters + 1), LETTER_MS);
    return () => clearTimeout(timer);
  }, [typing, letters]);

  useEffect(() => {
    if (!auto || still || typing) return;
    const timer = setInterval(() => { if (!over.current && document.visibilityState === "visible") show((at + 1) % EXAMPLES.length); }, HOLD_MS);
    return () => clearInterval(timer);
  }, [auto, still, typing, at]);

  return (
    <aside
      data-theme="dark" style={{ background: `color-mix(in oklab, ${example.color} 66%, black)`, transition: "background-color 900ms cubic-bezier(.4,0,.2,1)" }} aria-label="Examples"
      onPointerEnter={() => { over.current = true; }} onPointerLeave={() => { over.current = false; }}
      className="relative flex flex-col overflow-hidden px-5 pb-5 pt-6 text-white sm:px-10 lg:justify-between lg:pb-9 lg:pt-11"
    >
      <div>
        <p className="text-lg text-white/85 max-lg:hidden">{example.kind[0]!.toUpperCase() + example.kind.slice(1)} typed this</p>
        {/* Every idea sits in the same box, so the page never moves while one is being typed */}
        <p className="grid text-[clamp(30px,min(6.6vw,11.4dvh),112px)] font-[690] leading-[0.96] tracking-[-0.04em] lg:mt-4" style={{ fontStretch: "125%" }}>
          {EXAMPLES.map((e) => <span key={e.key} aria-hidden className="invisible col-start-1 row-start-1 max-w-[13ch] text-balance max-lg:max-w-none">{e.idea}</span>)}
          <span className="col-start-1 row-start-1 max-w-[13ch] text-balance max-lg:max-w-none">
            <span className="sr-only">{example.idea}</span>
            <span aria-hidden>{example.idea.slice(0, letters)}<span className={typing ? "ml-[0.04em] inline-block h-[0.82em] w-[0.06em] translate-y-[0.08em] bg-white" : "hidden"} /><span className="invisible">{example.idea.slice(letters)}</span></span>
          </span>
        </p>
      </div>
      <div className="mt-5 [&_.bg-ink]:bg-white [&_.text-ink]:text-white lg:mt-8">
        <Lineup key={typing ? `${example.key}-wait` : example.key} mode={typing ? "empty" : "filled"} frames={framesFor(example).map((f) => (typing ? { id: f.id, aspect: f.aspect, caption: f.caption } : f))} height={400} minHeight={64} gap={small ? 6 : 12} baseline label={typing ? undefined : `Five ads for ${example.business}`} />
        <div className="mt-6 flex items-center justify-between gap-6 max-lg:hidden">
          <p className="type-heading">One sentence becomes five ads</p>
          <div role="group" aria-label="Choose an example" className="flex items-end gap-2">
            {EXAMPLES.map((e, i) => (
              <button key={e.key} type="button" aria-pressed={i === at} aria-label={`${e.business}, ${e.kind}`} title={e.business} onClick={() => { setAuto(false); show(i); }} className="group flex h-8 items-end px-0.5">
                <span className={`block w-3.5 rounded-[4px] rounded-b-[2px] transition-[height,background-color] duration-220 ${i === at ? "h-6 bg-white" : "h-3.5 bg-white/35 group-hover:bg-white/60"}`} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
