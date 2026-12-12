"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Row } from "@marketone/core/db";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { routes } from "@/lib/routes.ts";
import type { PublishView } from "@/server/publish/types.ts";

const NO_PLATFORMS: Row<"campaign_platforms">[] = [], NO_ENTITIES: Row<"platform_entities">[] = [], NO_RUNS: Row<"publish_runs">[] = [], NO_EVENTS: Row<"progress_events">[] = [];
const FAST = 1_000, SLOW = 5_000, FAST_FOR = 90_000;

/**
 * The publish screen's data, read again whenever one of its rows changes. While a launch is moving it is also read every second, so the lanes
 * keep going when the live connection is down.
 */
export function useLive(initial: PublishView, moving: (view: PublishView) => boolean) {
  const id = initial.campaign.id;
  const [view, setView] = useState(initial);
  const [misses, setMisses] = useState(0);

  const busy = useRef(false), again = useRef(false);
  const reload = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    try {
      do {
        again.current = false;
        const res = await fetch(`${routes.publish(id)}/state`, { cache: "no-store" });
        if (!res.ok || res.redirected) throw new Error("not read");
        setView((await res.json()) as PublishView);
        setMisses(0);
      } while (again.current);
    } catch { setMisses((n) => n + 1); } finally { busy.current = false; }
  }, [id]);

  // The page was drawn again on the server. What it carries may be older than what is on screen, so it is only a reason to read again
  const drawn = useRef(initial);
  useEffect(() => { if (drawn.current !== initial) { drawn.current = initial; void reload(); } }, [initial, reload]);

  const filter = { column: "campaign_id" as const, value: id };
  const platforms = useRealtimeRows({ table: "campaign_platforms", filter, initial: NO_PLATFORMS, keyOf: (r) => r.platform }).rows;
  const entities = useRealtimeRows({ table: "platform_entities", filter, initial: NO_ENTITIES }).rows;
  const runs = useRealtimeRows({ table: "publish_runs", filter, initial: NO_RUNS }).rows;
  const events = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: id }, initial: NO_EVENTS }).rows;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    // Changes come in bursts, one per ad
    const t = setTimeout(() => void reload(), 120);
    return () => clearTimeout(t);
  }, [platforms, entities, runs, events, reload]);

  const on = moving(view);
  useEffect(() => {
    if (!on) return;
    const began = Date.now();
    let t: ReturnType<typeof setTimeout>;
    const next = () => { t = setTimeout(() => { if (document.visibilityState === "visible") void reload(); next(); }, Date.now() - began < FAST_FOR ? FAST : SLOW); };
    next();
    return () => clearTimeout(t);
  }, [on, reload]);

  return { view, reload, offline: misses >= 3 };
}
