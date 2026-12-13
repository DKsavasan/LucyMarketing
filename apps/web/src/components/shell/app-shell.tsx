"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { BrainIcon } from "@phosphor-icons/react/dist/ssr/Brain";
import { ChartLineUpIcon } from "@phosphor-icons/react/dist/ssr/ChartLineUp";
import { GearSixIcon } from "@phosphor-icons/react/dist/ssr/GearSix";
import { ImagesIcon } from "@phosphor-icons/react/dist/ssr/Images";
import { ListIcon } from "@phosphor-icons/react/dist/ssr/List";
import { MegaphoneIcon } from "@phosphor-icons/react/dist/ssr/Megaphone";
import { PlugsIcon } from "@phosphor-icons/react/dist/ssr/Plugs";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr/Storefront";
import { Avatar, Button, DemoBadge, IconButton, Logo, Menu, MobileTabBar, SidebarShell, Tooltip, Wordmark, type MenuEntry, type NavItem } from "@marketone/ui";
import type { Row } from "@marketone/core/db";
import { isOnboarding } from "@/lib/paths.ts";
import { routes } from "@/lib/routes.ts";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { Notifications, NOTIFICATIONS_SHOWN } from "./notifications.tsx";
import { SIDEBAR_COOKIE } from "./sidebar-cookie.ts";

const MAIN: NavItem[] = [
  { href: routes.results, label: "Results", icon: <ChartLineUpIcon />, activeIcon: <ChartLineUpIcon weight="fill" /> },
  { href: routes.campaigns, label: "Campaigns", icon: <MegaphoneIcon />, activeIcon: <MegaphoneIcon weight="fill" /> },
  { href: routes.ads, label: "Ads", icon: <ImagesIcon />, activeIcon: <ImagesIcon weight="fill" /> },
  { href: routes.brand, label: "Brand", icon: <StorefrontIcon />, activeIcon: <StorefrontIcon weight="fill" /> },
];
const MORE: NavItem[] = [
  { href: routes.connections, label: "Connections", icon: <PlugsIcon />, activeIcon: <PlugsIcon weight="fill" /> },
  { href: routes.learning, label: "Learning", icon: <BrainIcon />, activeIcon: <BrainIcon weight="fill" /> },
  { href: routes.settings, label: "Settings", icon: <GearSixIcon />, activeIcon: <GearSixIcon weight="fill" /> },
];

export interface AppShellProps {
  workspaceId: string; brandName: string | null; email: string; demo: boolean; admin: boolean; collapsed: boolean;
  /** Says so when earlier answers are being played back. */
  replay: string | null;
  notifications: Row<"notifications">[]; children: ReactNode;
}

export function AppShell({ workspaceId, brandName, email, demo, admin, collapsed, replay, notifications, children }: AppShellProps) {
  const path = usePathname();
  const signOut = useRef<HTMLFormElement>(null);
  const name = brandName || "Your brand";
  const { rows, refresh } = useRealtimeRows({ table: "notifications", filter: { column: "workspace_id", value: workspaceId }, initial: notifications, order: { column: "created_at", ascending: false }, limit: NOTIFICATIONS_SHOWN });
  const stamp = replay ? <DemoBadge title={replay}>Replay</DemoBadge> : <DemoBadge />;
  const badge = demo && (admin ? <Link href={routes.demo} aria-label={replay ? "Demo settings. Replay is on" : "Demo settings"}>{stamp}</Link> : stamp);

  const account: MenuEntry[] = [
    { type: "heading", label: email },
    ...(admin ? ([{ label: "Demo controls", href: routes.demo }, { label: "Admin", href: routes.admin }, { type: "separator" }] satisfies MenuEntry[]) : []),
    { label: "Sign out", onSelect: () => signOut.current?.requestSubmit() },
  ];
  const signOutForm = <form ref={signOut} action="/auth/signout" method="post" hidden />;

  if (isOnboarding(path)) {
    return (
      <div className="flex min-h-dvh flex-col">
        <header className="flex h-16 items-center justify-between gap-3 px-4 md:px-8">
          <Wordmark size={20} />
          <div className="flex items-center gap-3">{badge}<Menu items={account} Link={Link} trigger={<IconButton label="Your account"><Avatar name={email} size={28} /></IconButton>} /></div>
        </header>
        <main id="main" tabIndex={-1} className="flex w-full flex-1 flex-col px-4 pb-10 pt-2 outline-none md:px-8">{children}</main>
        {signOutForm}
      </div>
    );
  }

  return (
    <>
      <SidebarShell
        sections={[{ items: MAIN }, { items: MORE }]} currentPath={path} Link={Link} defaultCollapsed={collapsed}
        onCollapsedChange={(rail) => { document.cookie = `${SIDEBAR_COOKIE}=${rail ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`; }}
        brand={(rail) => rail
          ? <Link href={routes.results} aria-label={name}><Logo variant="tile" size={32} /></Link>
          : <Link href={routes.results} className="flex min-w-0 items-center gap-2.5 px-1.5"><Logo variant="tile" size={28} /><span className="min-w-0 flex-1 truncate font-[620]">{name}</span></Link>}
        action={(rail) => rail
          ? <Tooltip content="New campaign" side="right"><Button asChild variant="primary" className="w-full px-0"><Link href={routes.newCampaign} aria-label="New campaign"><PlusIcon /></Link></Button></Tooltip>
          : <Button asChild variant="primary" block><Link href={routes.newCampaign}><PlusIcon />New campaign</Link></Button>}
        footer={(rail) => (
          <div className={rail ? "flex flex-col items-center gap-1" : "flex items-center gap-1"}>
            <Menu items={account} Link={Link} side="top" align="start" trigger={<IconButton label="Your account"><Avatar name={email} size={28} /></IconButton>} />
            <Notifications rows={rows} refresh={refresh} side="top" />
            {badge && <span className={rail ? "" : "ml-auto"}>{badge}</span>}
          </div>
        )}
        mobileHeader={
          <>
            <Link href={routes.results} className="flex min-w-0 flex-1 items-center gap-2.5"><Logo variant="tile" size={28} /><span className="truncate font-[620]">{name}</span></Link>
            {badge}
            <Notifications rows={rows} refresh={refresh} side="bottom" />
            <Menu items={[...MORE.map((i) => ({ label: i.label, href: i.href, icon: i.icon })), { type: "separator" }, ...account]} Link={Link} trigger={<IconButton label="More pages"><ListIcon /></IconButton>} />
          </>
        }
        mobileTabs={<MobileTabBar items={MAIN} currentPath={path} Link={Link} action={{ label: "New campaign", icon: <PlusIcon />, href: routes.newCampaign }} />}
      >
        {children}
      </SidebarShell>
      {signOutForm}
    </>
  );
}
