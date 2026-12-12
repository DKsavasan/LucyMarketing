"use client";
import Link from "next/link";
import { useState } from "react";
import { BellIcon } from "@phosphor-icons/react/dist/ssr/Bell";
import { IconButton, Popover } from "@marketone/ui";
import type { Row } from "@marketone/core/db";
import { markNotificationsRead } from "./actions.ts";

export const NOTIFICATIONS_SHOWN = 20;
const ago = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function when(iso: string): string {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  if (minutes > -1) return "Just now";
  if (minutes > -60) return ago.format(minutes, "minute");
  if (minutes > -1440) return ago.format(Math.round(minutes / 60), "hour");
  return ago.format(Math.round(minutes / 1440), "day");
}

/** The rows come from the shell, so the bell in the sidebar and the one on a phone share one live connection. */
export function Notifications({ rows, refresh, side }: { rows: Row<"notifications">[]; refresh: () => Promise<void>; side: "top" | "bottom" }) {
  const [open, setOpen] = useState(false);
  const unread = rows.filter((n) => !n.read_at).length;

  const change = (next: boolean) => {
    setOpen(next);
    const newest = rows[0]?.created_at;
    // Marked as read on closing, so the marks stay visible while the list is being read
    if (!next && unread > 0 && newest) void markNotificationsRead({ upTo: newest }).then(refresh);
  };

  return (
    <Popover
      open={open} onOpenChange={change} side={side} align={side === "top" ? "start" : "end"} aria-label="Notifications" className="w-88 p-0"
      trigger={
        <IconButton label={unread ? `Notifications, ${unread} new` : "Notifications"}>
          <span className="relative inline-flex">
            <BellIcon />
            {unread > 0 && <span aria-hidden className="type-dense absolute -right-2 -top-1.5 rounded-[5px] bg-accent px-1 text-[11px] font-[640] leading-[15px] text-on-accent">{Math.min(unread, 99)}</span>}
          </span>
        </IconButton>
      }
    >
      <h2 className="type-subheading px-4 pb-2 pt-3.5">Notifications</h2>
      {rows.length === 0 ? (
        <p className="px-4 pb-5 text-ink-2">Nothing yet. You will hear when ads are ready, approved or need a fix.</p>
      ) : (
        <ul className="max-h-96 overflow-y-auto pb-2">
          {rows.slice(0, NOTIFICATIONS_SHOWN).map((n) => {
            const body = (
              <>
                <span className="flex items-baseline gap-2">
                  {!n.read_at && <span className="h-3 w-1.5 shrink-0 self-center rounded-[2px] bg-accent-ink"><span className="sr-only">New</span></span>}
                  <span className="min-w-0 flex-1 font-[570]">{n.title}</span>
                  <time dateTime={n.created_at} className="type-dense shrink-0 text-ink-3" suppressHydrationWarning>{when(n.created_at)}</time>
                </span>
                {n.body && <span className="type-note mt-0.5 line-clamp-3 block text-ink-2">{n.body}</span>}
              </>
            );
            const look = "block px-4 py-2.5";
            return <li key={n.id}>{n.href ? <Link href={n.href} onClick={() => change(false)} className={`${look} hover:bg-sunken`}>{body}</Link> : <div className={look}>{body}</div>}</li>;
          })}
        </ul>
      )}
    </Popover>
  );
}
