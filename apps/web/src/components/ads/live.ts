"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { Row } from "@marketone/core/db";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { browserDb } from "@/lib/supabase-browser.ts";

const NONE: never[] = [];
const PAUSE = 1200;

/** Counts changes to ideas and ads without keeping the rows: they are long, and the page reads what it shows by itself. */
function useBeat(campaignId: string, busy: boolean): number {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const db = browserDb(), bump = () => setBeat((n) => n + 1);
    let closed = false, live = false;
    const timer = busy ? setInterval(() => { if (!live && document.visibilityState === "visible") bump(); }, 4000) : undefined;
    const channel = db.channel(`beat:${campaignId}:${crypto.randomUUID()}`);
    for (const table of ["ads", "concepts"]) channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `campaign_id=eq.${campaignId}` }, bump);
    channel.on("system", {}, (m: { extension?: string; status?: string }) => { if (m.extension === "postgres_changes") live = m.status === "ok"; });
    void db.realtime.setAuth().catch(() => {}).then(() => { if (!closed) channel.subscribe((state) => { if (state !== "SUBSCRIBED") live = false; }); });
    return () => { closed = true; clearInterval(timer); void db.removeChannel(channel); };
  }, [campaignId, busy]);
  return beat;
}

/** Follows a campaign while its ads are made or changed, and reads the page again when something moved. Returns the progress lines. */
export function useCampaignLive(campaignId: string, initial: Row<"progress_events">[], busy: boolean): Row<"progress_events">[] {
  const router = useRouter();
  const { rows: events } = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: campaignId }, initial, order: { column: "id", ascending: true }, pollMs: 2500 });
  const { rows: [campaign] } = useRealtimeRows({ table: "campaigns", filter: { column: "id", value: campaignId }, initial: NONE as Row<"campaigns">[], pollMs: 3000 });
  const beat = useBeat(campaignId, busy);

  const seen = useMemo(() => [events.at(-1)?.id ?? "", campaign?.status ?? "", beat].join("|"), [events, campaign, beat]);
  // One read at a time: starting another while one is on its way would throw the first away, and a busy minute would show nothing new
  const [reading, read] = useTransition();
  const [shown, setShown] = useState<string | null>(null);
  const last = useRef(0);
  useEffect(() => {
    if (shown === null) { setShown(seen); return; }
    if (reading || shown === seen) return;
    const timer = setTimeout(() => { last.current = Date.now(); setShown(seen); read(() => router.refresh()); }, Math.max(150, PAUSE - (Date.now() - last.current)));
    return () => clearTimeout(timer);
  }, [seen, shown, reading, router]);
  return events;
}
