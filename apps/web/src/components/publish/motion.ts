"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePrefersReducedMotion } from "@marketone/ui";

/** The browser carries every named picture from where it was to where it is now. Without support for that, the page just changes. */
export function morph(update: () => void) {
  const doc = document as Document & { startViewTransition?: (run: () => void) => { finished: Promise<unknown>; ready: Promise<unknown> } };
  if (!doc.startViewTransition || document.visibilityState !== "visible" || matchMedia("(prefers-reduced-motion: reduce)").matches) return update();
  const t = doc.startViewTransition(() => flushSync(update));
  // A transition the browser skips is no error
  t.ready.catch(() => undefined); t.finished.catch(() => undefined);
}

export type Stages = Record<string, Record<string, number>>;
const APART = 260, AT_MOST = 2_400;
const behind = (shown: Stages, target: Stages) => Object.keys(target).filter((l) => Object.entries(target[l]!).some(([k, n]) => (shown[l]?.[k] ?? 0) < n));

/**
 * What to draw while `target` is what is saved. News comes in bursts, so lanes move one after another and each ad takes one step at a time.
 * It never shows more than has really happened, and opening the page starts from what is saved.
 */
export function usePaced(target: Stages): Stages {
  const still = usePrefersReducedMotion();
  const [shown, setShown] = useState(target);
  const key = JSON.stringify(target), latest = useRef(target);
  latest.current = target;
  useEffect(() => {
    const late = behind(shown, latest.current);
    if (!late.length) return;
    const t = setTimeout(() => setShown((had) => {
      const now = latest.current, lane = behind(had, now)[0];
      if (!lane) return had;
      return { ...had, [lane]: Object.fromEntries(Object.entries(now[lane]!).map(([k, n]) => [k, Math.min(n, (had[lane]?.[k] ?? 0) + 1)])) };
    }), still ? 0 : Math.min(APART, AT_MOST / late.length));
    return () => clearTimeout(t);
  }, [key, shown, still]);
  if (still) return target;
  // Steps back, such as a paused campaign or a swapped ad, show at once
  return Object.fromEntries(Object.entries(target).map(([lane, ads]) => [lane, Object.fromEntries(Object.entries(ads).map(([k, n]) => [k, Math.min(n, shown[lane]?.[k] ?? 0)]))]));
}

/** Seconds the launch has taken. `begin` is where it stands when the page opens, and time spent waiting for the person does not count. */
export function useSeconds(begin: number, running: boolean): number {
  const [ms, setMs] = useState(begin * 1000);
  useEffect(() => {
    if (!running) return;
    let last = performance.now();
    const t = setInterval(() => { const now = performance.now(), more = now - last; last = now; setMs((had) => had + more); }, 200);
    return () => clearInterval(t);
  }, [running]);
  return Math.floor(ms / 1000);
}

export const MOTION_CSS = `
::view-transition-group(*) { animation-duration: 620ms; animation-timing-function: cubic-bezier(.45,0,.12,1); }
::view-transition-old(root) { animation: none; }
::view-transition-new(root) { animation: launch-fade 240ms linear both; }
::view-transition-new(live-side):only-child { animation: launch-side 620ms cubic-bezier(.3,.7,.1,1) both; }
@keyframes launch-side { from { clip-path: inset(0 0 0 100%) } to { clip-path: inset(0) } }
@keyframes launch-fade { from { opacity: 0 } }
@keyframes launch-land { 0% { transform: translateY(0) } 34% { transform: translateY(-13px) } 100% { transform: none } }
@keyframes launch-rise { from { transform: translateY(46%); opacity: 0 } to { transform: none; opacity: 1 } }
.launch-fade { animation: launch-fade 260ms linear both }
.launch-land { animation: launch-land 560ms var(--ease-settle) both }
.launch-rise { animation: launch-rise 480ms cubic-bezier(.2,.7,.2,1) both }
@media (prefers-reduced-motion: reduce) { .launch-fade, .launch-land, .launch-rise { animation: none } }`;
