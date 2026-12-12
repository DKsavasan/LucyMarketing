"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";
import type { Row } from "@marketone/core/db";
import { toast } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import type { ActionResult } from "@/server/contract.ts";

/** Runs a server action and reads the page again. `save` throws the plain message, for controls that show it themselves; `tell` shows it as a notice. */
export function useSave() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const refresh = useCallback(() => start(() => router.refresh()), [router]);
  const save = useCallback(async <T,>(run: Promise<ActionResult<T>>): Promise<T> => {
    const r = await run;
    if (!r.ok) throw new Error(r.error.message);
    refresh();
    return r.data;
  }, [refresh]);
  const tell = useCallback(async <T,>(run: Promise<ActionResult<T>>, done?: string): Promise<T | null> => {
    try {
      const data = await save(run);
      if (done) toast.good(done);
      return data;
    } catch (e) {
      toast.bad(e instanceof Error ? e.message : "That did not save. Try again.");
      return null;
    }
  }, [save]);
  return { save, tell, refresh, busy };
}

const NONE: Row<"progress_events">[] = [];
/** Reads the page again whenever the website or market job reports something new, at most once a second. */
export function useBrandLive(brandId: string | null, watch: boolean): void {
  const router = useRouter();
  const { rows } = useRealtimeRows({
    table: "progress_events", filter: { column: "subject_id", value: brandId ?? "" }, initial: NONE, order: { column: "id", ascending: false }, limit: 30, pollMs: 2500, enabled: watch && brandId !== null,
  });
  const newest = rows[0]?.id ?? 0;
  const seen = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!watch || newest <= seen.current || timer.current) return;
    timer.current = setTimeout(() => { timer.current = null; seen.current = newest; router.refresh(); }, 900);
  }, [newest, watch, router]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // A job that has gone quiet still moves on, so the page is read now and then whatever the live connection says
  useEffect(() => {
    if (!watch) return;
    const slow = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 12_000);
    return () => clearInterval(slow);
  }, [watch, router]);
}
