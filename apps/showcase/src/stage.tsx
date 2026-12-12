import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { brandThemeVars, retint } from "@marketone/ui";
import { brand } from "./data/show.ts";
import { SCENES, type SceneId } from "./types.ts";

/**
 * The demo's engine. Scenes look live, but only time and clicks move them: nothing here talks to a server.
 * Presenter keys: → next scene, ← back, R replay this scene, P hands-free on/off, Space pause, . controls. Address: index.html?auto=1&speed=1.2#plan
 */
interface Stage {
  scene: SceneId; go(id: SceneId): void; next(): void;
  /** Hands-free: a drawn pointer presses the real buttons, so the same code runs as when a person clicks */
  auto: boolean; paused: boolean; speed: number;
  /** Small choices that later scenes pick up, such as the changed picture */
  kept: Record<string, unknown>; keep(key: string, value: unknown): void;
  pointer: { x: number; y: number; down: boolean; idle?: boolean } | null; press(el: HTMLElement): Promise<void>;
}
const Context = createContext<Stage | null>(null);
export function useStage(): Stage { const s = useContext(Context); if (!s) throw new Error("useStage needs <StageProvider>"); return s; }

const fromHash = (): SceneId => { const id = location.hash.slice(1).split("/")[0] as SceneId; return SCENES.includes(id) ? id : "signup"; };
const query = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function StageProvider({ children }: { children: (sceneKey: string) => ReactNode }) {
  const [scene, setScene] = useState<SceneId>(fromHash);
  const [run, setRun] = useState(0);
  const [auto, setAuto] = useState(query.get("auto") === "1" || query.get("voice") === "1");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(Number(query.get("speed")) || 1);
  const [bar, setBar] = useState(false);
  const [kept, setKept] = useState<Record<string, unknown>>({});
  const [pointer, setPointer] = useState<Stage["pointer"]>(null);

  const go = useCallback((id: SceneId) => { location.hash = id; }, []);
  const step = useCallback((by: number) => { const i = SCENES.indexOf(fromHash()) + by; if (i >= 0 && i < SCENES.length) go(SCENES[i]!); }, [go]);
  const next = useCallback(() => step(1), [step]);
  const keep = useCallback((key: string, value: unknown) => setKept((k) => ({ ...k, [key]: value })), []);
  const press = useCallback(async (el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    setPointer((p) => p ?? { x: innerWidth * 0.62, y: innerHeight * 0.7, down: false });
    await wait(40);
    const at = { x: box.left + Math.min(box.width * 0.6, box.width - 12), y: box.top + box.height * 0.6 };
    setPointer({ ...at, down: false }); await wait(720 / speed);
    setPointer({ ...at, down: true }); await wait(130);
    setPointer({ ...at, down: false }); el.click();
    // It leaves after a moment, so it never sits on top of words
    await wait(700); setPointer((p) => (p && !p.down && p.x === at.x && p.y === at.y ? { ...p, idle: true } : p));
  }, [speed]);

  useEffect(() => {
    const change = () => {
      setScene(fromHash()); setRun((n) => n + 1); window.scrollTo(0, 0);
      // A new showing starts clean: no changed picture or moved budget from the last one
      if (fromHash() === "signup") { setKept({}); setPointer(null); }
    };
    addEventListener("hashchange", change); return () => removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, [contenteditable=true]")) return;
      if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "r" || e.key === "R") setRun((n) => n + 1);
      else if (e.key === "p" || e.key === "P") setAuto((a) => !a);
      else if (e.key === " " && !(e.target as HTMLElement).closest("button, a")) { e.preventDefault(); setPaused((p) => !p); }
      else if (e.key === ".") setBar((b) => !b);
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [step]);
  // Lucy wears its own petrol until it has read the website, then the customer's colour
  useEffect(() => {
    const branded = SCENES.indexOf(scene) > SCENES.indexOf("website");
    const vars = brandThemeVars(branded ? brand.accent : null) as Record<string, string | number>;
    for (const [name, value] of Object.entries(vars)) document.documentElement.style.setProperty(name, String(value));
  }, [scene, run]);

  const value = useMemo<Stage>(() => ({ scene, go, next, auto, paused, speed, kept, keep, pointer, press }), [scene, go, next, auto, paused, speed, kept, keep, pointer, press]);
  return (
    <Context.Provider value={value}>
      {children(`${scene}-${run}`)}
      {auto && pointer && (
        <svg aria-hidden width="26" height="30" viewBox="0 0 26 30" className="pointer-events-none fixed left-0 top-0 z-[100]" style={{ transform: `translate(${pointer.x}px, ${pointer.y}px) scale(${pointer.down ? 0.86 : 1})`, opacity: pointer.idle ? 0 : 1, transition: `transform ${pointer.down ? 110 : 680 / speed}ms cubic-bezier(.3,.7,.2,1), opacity 260ms`, filter: "drop-shadow(0 2px 4px rgb(0 0 0 / .25))" }}>
          <path d="M2 2l7.2 22 4.1-8.9L22.5 11z" fill="#111" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      )}
      {bar && (
        <div className="fixed inset-x-0 bottom-0 z-[90] flex flex-wrap items-center justify-center gap-1 border-t border-line bg-raised px-3 py-2 type-note shadow-float">
          {SCENES.map((id) => <button key={id} onClick={() => go(id)} className={`rounded-chip px-2 py-1 ${id === scene ? "bg-accent text-on-accent" : "hover:bg-sunken"}`}>{id}</button>)}
          <button onClick={() => setAuto(!auto)} className="ml-3 rounded-chip bg-sunken px-2 py-1">{auto ? "Hands-free on" : "Hands-free off"}</button>
          <button onClick={() => setPaused(!paused)} className="rounded-chip bg-sunken px-2 py-1">{paused ? "Paused" : "Playing"}</button>
          <button onClick={() => setSpeed(speed >= 2 ? 0.75 : speed + 0.25)} className="rounded-chip bg-sunken px-2 py-1">Speed {speed}</button>
        </div>
      )}
    </Context.Provider>
  );
}

/** Milliseconds since `start` became true. Stops while paused and follows the speed. Ticks about 30 times a second until `until`. */
export function useElapsed(start = true, until = Infinity): number {
  const { paused, speed } = useStage();
  const [ms, setMs] = useState(0);
  const done = ms >= until;
  useEffect(() => {
    if (!start || paused || done) return;
    let last = performance.now(), frame = 0, held = 0;
    const tick = (now: number) => { held += (now - last) * speed; last = now; if (held >= 32) { const add = held; held = 0; setMs((m) => Math.min(until, m + add)); } frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [start, paused, speed, until, done]);
  return ms;
}
/** How many of these moments (ms from start, rising) have passed: const beat = useBeats([400, 1200, 3000]); {beat >= 2 && <Logo />} */
export function useBeats(at: number[], start = true): number {
  const ms = useElapsed(start, at.at(-1) ?? 0);
  return start ? at.filter((t) => ms >= t).length : 0;
}
/** Text typed letter by letter, as if by a person. */
export function useTyping(text: string, start = true, perSecond = 24): { typed: string; done: boolean } {
  const ms = useElapsed(start, (text.length / perSecond) * 1000 + 60);
  const typed = start ? text.slice(0, Math.floor((ms / 1000) * perSecond)) : "";
  return { typed, done: start && typed.length >= text.length };
}
/** 0 to 1 over `ms`. */
export const useRamp = (ms: number, start = true): number => Math.min(1, useElapsed(start, ms) / ms);

/** Hands-free only: once `when` is true, wait `after` ms, then the drawn pointer goes to the element and really clicks it. Every scene's main button needs this. */
export function useAutoClick(ref: RefObject<HTMLElement | null>, when: boolean, after = 1400): void {
  const { auto, paused, speed, press } = useStage();
  const pressRef = useRef(press); pressRef.current = press;
  useEffect(() => {
    if (!auto || paused || !when) return;
    const t = setTimeout(() => { const el = ref.current; if (!el) return; el.scrollIntoView({ block: "nearest", behavior: "smooth" }); setTimeout(() => void pressRef.current(el), 350); }, after / speed);
    return () => clearTimeout(t);
  }, [auto, paused, when, after, speed, ref]);
}
/** The moment the website's colour is known: the whole app changes colour once. Only the website scene calls this. */
export const wearBrand = (): void => retint(brand.accent);
