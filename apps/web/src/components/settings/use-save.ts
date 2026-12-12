"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { toast } from "@marketone/ui";
import type { ActionResult } from "@/server/contract.ts";

export const OFFLINE = "That did not go through. Check your connection and try again.";
export type Saved<T> = { ok: true; data: T } | { ok: false; message: string; field?: string };

/** Runs one action, says how it went, and reads the page again. `busy` lasts until the page shows the new state. `quiet` leaves the message to the caller. */
export function useSave() {
  const router = useRouter(), [running, setBusy] = useState(false), [reading, start] = useTransition();
  const save = useCallback(async <T,>(run: () => Promise<ActionResult<T>>, o: { done?: string; quiet?: boolean } = {}): Promise<Saved<T>> => {
    setBusy(true);
    let out: Saved<T>;
    try { const r = await run(); out = r.ok ? r : { ok: false, ...r.error }; } catch { out = { ok: false, message: OFFLINE }; }
    setBusy(false);
    if (out.ok) { if (o.done) toast.good(o.done, { id: "settings" }); start(() => router.refresh()); } else if (!o.quiet) toast.bad(out.message, { id: "settings" });
    return out;
  }, [router]);
  return { busy: running || reading, save };
}
