"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Database, Row } from "@marketone/core/db";
import { applyChange, keepNewer, sortRows, type Change, type RowOrder } from "./realtime-rows.ts";
import { browserDb } from "./supabase-browser.ts";

type Table = keyof Database["public"]["Tables"];
/** Written once, in order, and never changed. */
const APPEND_ONLY: readonly Table[] = ["progress_events"];
/** A page the server rendered can be this much older than what the live connection has already said. */
const RENDER_MS = 10_000;
export type LiveStatus = "connecting" | "live" | "polling";

export interface RealtimeRowsOptions<T extends Table> {
  table: T;
  /** One equality filter, for example { column: "campaign_id", value: id }. Row-level security applies on top. */
  filter?: { column: keyof Row<T> & string; value: string };
  /** The rows the server rendered with. */
  initial: Row<T>[];
  /** What makes a row itself. Leave out for tables with an `id`. */
  keyOf?: (row: Row<T>) => string;
  order?: RowOrder<Row<T>>;
  /** Reads the rows again. Leave out to read the table directly with the same filter. */
  refetch?: () => Promise<Row<T>[]>;
  limit?: number;
  /** How often to read while the live connection is down. */
  pollMs?: number;
  enabled?: boolean;
}

/**
 * Rows that stay up to date. Changes arrive over the live connection; every time it opens, the rows are read once more, so nothing that
 * happened in between is missed. Until it is open, and whenever it is down, the rows are read on a timer instead.
 */
export function useRealtimeRows<T extends Table>(o: RealtimeRowsOptions<T>): { rows: Row<T>[]; status: LiveStatus; refresh: () => Promise<void> } {
  const { table, filter, initial, pollMs = 4000, enabled = true, limit = 500 } = o;
  const column = filter?.column;
  const value = filter?.value;
  const [rows, setRows] = useState(initial);
  const [status, setStatus] = useState<LiveStatus>("connecting");

  // Callers pass fresh functions and arrays on every render; reading them through a ref keeps the subscription steady
  const latest = useRef(o);
  useEffect(() => { latest.current = o; });
  const keyOf = useCallback((row: Row<T>) => latest.current.keyOf?.(row) ?? String((row as { id?: string | number }).id), []);

  const heard = useRef(0);
  const refresh = useCallback(async () => {
    const { refetch, order } = latest.current;
    try {
      let next: Row<T>[] = [];
      // A change that arrives while the rows are being read may not be in them, so they are read once more
      for (let n = 0, asked = -1; n < 3 && asked !== heard.current; n++) {
        asked = heard.current;
        if (refetch) { next = await refetch(); continue; }
        let query = browserDb().from(table as "ads").select("*");
        if (column && value !== undefined) query = query.eq(column as "id", value);
        if (order) query = query.order(order.column as "id", { ascending: order.ascending ?? true });
        const { data, error } = await query.limit(limit);
        if (error) return;
        next = data as unknown as Row<T>[];
      }
      setRows(sortRows(next, order));
    } catch { /* offline: the next poll or reconnect tries again */ }
  }, [table, column, value, limit]);

  // The server read these rows a moment ago. What came in over the live connection since then is not in them and must not get lost
  const shown = useRef({ initial, value });
  useEffect(() => {
    const had = shown.current;
    if (had.initial === initial) return;
    shown.current = { initial, value };
    setRows((current) => (had.value === value && APPEND_ONLY.includes(table) ? sortRows(keepNewer(current, initial, keyOf), latest.current.order) : initial));
    if (Date.now() - heard.current < RENDER_MS) void refresh();
  }, [initial, table, value, keyOf, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const db = browserDb();
    let closed = false;
    let poll: ReturnType<typeof setInterval> | undefined;
    const startPolling = () => { poll ??= setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, pollMs); };
    const stopPolling = () => { clearInterval(poll); poll = undefined; };
    startPolling();

    const channel = db.channel(`rows:${table}:${column ?? "all"}:${value ?? ""}:${crypto.randomUUID()}`);
    channel.on("postgres_changes", { event: "*", schema: "public", table, ...(column ? { filter: `${column}=eq.${value}` } : {}) }, (payload) => {
      heard.current = Date.now();
      setRows((current) => sortRows(applyChange(current, payload as unknown as Change<Row<T>>, keyOf), latest.current.order));
    });
    // Joining the channel is answered a moment before changes start to flow. This message is the one that says they do
    channel.on("system", {}, (message: { extension?: string; status?: string }) => {
      if (closed || message.extension !== "postgres_changes") return;
      if (message.status === "ok") { stopPolling(); setStatus("live"); void refresh(); } else { setStatus("polling"); startPolling(); }
    });
    // The socket has to carry the person's own token before it joins, or row-level security sends nothing
    void db.realtime.setAuth().catch(() => {}).then(() => {
      if (closed) return;
      channel.subscribe((state) => {
        if (!closed && state !== "SUBSCRIBED") { setStatus("polling"); startPolling(); }
      });
    });
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      closed = true;
      stopPolling();
      document.removeEventListener("visibilitychange", onVisible);
      void db.removeChannel(channel);
    };
  }, [table, column, value, enabled, pollMs, refresh, keyOf]);

  return useMemo(() => ({ rows, status, refresh }), [rows, status, refresh]);
}
