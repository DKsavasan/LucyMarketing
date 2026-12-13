"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Row } from "@marketone/core/db";
import { Button, toast } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { addHistory } from "@/server/demo/actions.ts";
import type { SampleOffer } from "@/server/demo/sample.ts";

const NOTES: Row<"progress_events">[] = [];

/** The one place where a new account can ask for made-up results. */
export function SampleButton({ offer }: { offer: SampleOffer }) {
  const router = useRouter(), [asked, setAsked] = useState<"asking" | "running" | null>(null), running = asked === "running" || offer.state === "adding", adding = asked !== null || running;
  const { rows, refresh } = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: offer.workspaceId }, initial: NOTES, order: { column: "id", ascending: false }, limit: 5, pollMs: 2000, enabled: adding });
  const latest = rows.find((r) => r.step === "history")?.status;
  useEffect(() => {
    if (!running || (latest !== "done" && latest !== "failed")) return;
    setAsked(null);
    router.refresh();
  }, [running, latest, router]);

  const add = async () => {
    setAsked("asking");
    const r = await addHistory({}).catch(() => null);
    // The notes are read again first: the last one may still be about an earlier try
    if (r?.ok) { await refresh(); setAsked("running"); return router.refresh(); }
    setAsked(null);
    toast.bad(r?.error.message ?? "That did not go through. Check your connection and try again.", { id: "sample" });
  };
  return <Button loading={adding} loadingLabel="Making sample results" onClick={() => void add()}>{offer.state === "failed" || offer.state === "little" ? "Try adding sample results again" : "Add sample results"}</Button>;
}
