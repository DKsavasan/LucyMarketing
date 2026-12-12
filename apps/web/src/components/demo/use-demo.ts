"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { Row } from "@marketone/core/db";
import { toast } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import type { ActionResult } from "@/server/contract.ts";
import type { DemoView } from "@/server/demo/load.ts";

export type Note = Row<"progress_events">;
/** A start that has not been picked up after this long is called out. After three minutes it is forgotten. */
const SLOW_MS = 25_000, FORGET_MS = 3 * 60_000;
const OFFLINE = "That did not go through. Check your connection and try again.";
const detailOf = (n: Note | undefined) => (n?.detail && typeof n.detail === "object" && !Array.isArray(n.detail) ? (n.detail as { day?: number; days?: number }) : {});

export type ClockState = "idle" | "starting" | "playing" | "paused" | "done" | "failed";
export interface Demo {
  state: ClockState;
  /** The start was asked for a while ago and nothing has happened. */
  slow: boolean; day: number; days: number; busy: string | null;
  /** Runs an action, tells the person when it fails, and reads the page again when it works. */
  act: <T>(name: string, run: () => Promise<ActionResult<T>>, done?: string) => Promise<boolean>;
}

/** The page as it stands: what the server rendered, moved on by the notes the background job writes while the days play. */
export function useDemo(workspaceId: string, view: DemoView, notes: Note[]): Demo {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const { rows } = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: workspaceId }, initial: notes, order: { column: "id", ascending: false }, limit: 20, pollMs: 1500 });
  const refresh = useCallback(() => startRefresh(() => router.refresh()), [router]);

  // A page that was read before the last note arrived brings older notes with it, so the furthest one seen counts
  const [kept, setKept] = useState<{ newest: number; clock?: Note }>({ newest: 0 });
  const found = rows.find((n) => n.step === "clock"), latest = (found?.id ?? 0) >= (kept.clock?.id ?? 0) ? found : kept.clock, newest = Math.max(rows[0]?.id ?? 0, kept.newest);
  useEffect(() => setKept((k) => (k.newest === newest && k.clock?.id === latest?.id ? k : { newest, clock: latest })), [newest, latest]);

  const loaded = notes[0]?.id ?? 0, asked = useRef(0);
  useEffect(() => {
    if (refreshing || newest <= loaded || newest <= asked.current) return;
    const t = setTimeout(() => { asked.current = newest; refresh(); }, 120);
    return () => clearTimeout(t);
  }, [newest, loaded, refreshing, refresh]);

  const said = detailOf(latest), playing = view.clock.state === "playing";
  const asking = !playing && latest?.status === "running" && said.day === 0;
  useEffect(() => {
    if (!asking) return setNow(null);
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [asking]);
  const age = latest && now ? now - Date.parse(latest.created_at) : 0;
  const starting = busy === "start" || busy === "resume" || (asking && age < FORGET_MS);

  // A job that went quiet says nothing, so the page is read now and then while something should be happening
  const watch = playing || starting || view.history.state === "adding";
  useEffect(() => {
    if (!watch) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 6000);
    return () => clearInterval(t);
  }, [watch, refresh]);

  // A control stays busy until the page shows what it did
  useEffect(() => setBusy(null), [view]);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setBusy(null), 15_000);
    return () => clearTimeout(t);
  }, [busy]);

  const act = useCallback(async <T,>(name: string, run: () => Promise<ActionResult<T>>, done?: string): Promise<boolean> => {
    setBusy(name);
    let failed: string | null = null;
    try { const r = await run(); if (!r.ok) failed = r.error.message; } catch { failed = OFFLINE; }
    if (failed) { setBusy(null); toast.bad(failed, { id: "demo" }); } else if (done) toast.good(done, { id: "demo" });
    refresh();
    return failed === null;
  }, [refresh]);

  return {
    state: starting ? "starting" : view.clock.state, slow: asking && age > SLOW_MS, busy, act,
    day: playing && latest?.status === "running" && said.days === view.clock.days ? Math.max(view.clock.day, said.day ?? 0) : view.clock.day,
    days: starting ? (said.day === 0 && said.days ? said.days : 0) : view.clock.days,
  };
}
