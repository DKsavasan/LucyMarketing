"use client";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { useControllable } from "../lib/hooks.ts";
import { SidebarSimpleIcon } from "../lib/icons.ts";
import { PlainLink, type LinkComponent } from "../lib/link.tsx";
import { IconButton } from "./button.tsx";
import { Tooltip } from "./overlay.tsx";

export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  /** A filled version for the current page. */
  activeIcon?: ReactNode;
  /** How many things wait there. Zero hides it. */
  count?: number;
  /** Also current on these paths and below them. */
  match?: string[];
}
export interface NavSection { label?: string; items: NavItem[] }

export function isCurrent(item: NavItem, path: string): boolean {
  return [item.href, ...(item.match ?? [])].some((p) => path === p || (p !== "/" && path.startsWith(`${p}/`)));
}

export interface SidebarShellProps {
  sections: NavSection[];
  currentPath: string;
  Link?: LinkComponent;
  /** Top of the sidebar: the logo, or the workspace switcher. Gets `collapsed`. */
  brand: ReactNode | ((collapsed: boolean) => ReactNode);
  /** The one action that is always there, such as "New campaign". */
  action?: (collapsed: boolean) => ReactNode;
  /** Bottom of the sidebar: the account, the demo switch. */
  footer?: ReactNode | ((collapsed: boolean) => ReactNode);
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** The bar at the top on a phone. */
  mobileHeader?: ReactNode;
  /** The bottom bar on a phone: usually <MobileTabBar/>. */
  mobileTabs?: ReactNode;
  /** A full-width notice above the page. */
  banner?: ReactNode;
  children: ReactNode;
}

const slot = (part: ReactNode | ((collapsed: boolean) => ReactNode), collapsed: boolean) => (typeof part === "function" ? part(collapsed) : part);

export function SidebarShell({ sections, currentPath, Link = PlainLink, brand, action, footer, collapsed, defaultCollapsed = false, onCollapsedChange, mobileHeader, mobileTabs, banner, children }: SidebarShellProps) {
  const [rail, setRail] = useControllable(collapsed, defaultCollapsed, onCollapsedChange);
  return (
    <div className={cn("flex min-h-dvh", mobileTabs && "max-md:[--tab-bar:calc(60px+env(safe-area-inset-bottom))]")}>
      <a href="#main" className="sr-only z-[80] rounded-control bg-ink px-4 py-2 text-ground focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to the page</a>
      <aside className={cn("sticky top-0 flex h-dvh shrink-0 flex-col bg-chrome transition-[width] duration-220 max-md:hidden", rail ? "w-[68px]" : "w-[228px]")}>
        <div className={cn("flex h-16 shrink-0 items-center gap-2 px-3", rail && "justify-center")}>
          <div className="min-w-0 flex-1">{slot(brand, rail)}</div>
          {!rail && <IconButton size="sm" label="Make the sidebar narrow" className="text-ink-3" onClick={() => setRail(true)}><SidebarSimpleIcon /></IconButton>}
        </div>
        {action && <div className="px-3 pb-3">{action(rail)}</div>}
        <nav aria-label="Main" className="scrollbar-none flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-1">
          {sections.map((section, s) => (
            <div key={section.label ?? s}>
              {section.label && !rail && <p className="type-note px-2.5 pb-1 text-ink-3">{section.label}</p>}
              <ul className="flex flex-col gap-0.5">
                {section.items.map((item) => {
                  const on = isCurrent(item, currentPath);
                  const link = (
                    <Link
                      href={item.href}
                      aria-current={on ? "page" : undefined}
                      aria-label={rail ? item.label : undefined}
                      className={cn("flex h-9 items-center gap-2.5 rounded-control px-2.5 transition-colors", rail && "justify-center px-0", on ? "bg-raised font-[620] text-ink shadow-[0_0_0_1px_color-mix(in_oklab,var(--ink)_8%,transparent)]" : "font-[500] text-ink-2 hover:bg-[color-mix(in_oklab,var(--ink)_6%,transparent)] hover:text-ink")}
                    >
                      <span className={cn("relative flex shrink-0 text-[19px]", on && "text-accent-ink")}>
                        {on ? (item.activeIcon ?? item.icon) : item.icon}
                        {rail && Boolean(item.count) && <span aria-hidden className="absolute -right-1 -top-0.5 h-2.5 w-1.5 rounded-[2px] bg-accent-ink" />}
                      </span>
                      {!rail && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                      {!rail && Boolean(item.count) && <span className="type-dense rounded-[5px] bg-accent px-1.5 font-[640] text-on-accent">{item.count}</span>}
                    </Link>
                  );
                  return <li key={item.href}>{rail ? <Tooltip content={item.label} side="right">{link}</Tooltip> : link}</li>;
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex shrink-0 flex-col gap-1 p-3">
          {rail && <IconButton label="Make the sidebar wide" className="self-center text-ink-3" onClick={() => setRail(false)}><SidebarSimpleIcon /></IconButton>}
          {footer && slot(footer, rail)}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {mobileHeader && <div className="sticky top-0 z-30 flex h-14 items-center gap-3 bg-chrome px-4 md:hidden">{mobileHeader}</div>}
        {banner}
        <main id="main" tabIndex={-1} className="flex w-full min-w-0 flex-1 flex-col px-4 pb-[calc(var(--tab-bar,0px)+24px)] pt-5 outline-none md:px-8 md:pb-10 md:pt-7 xl:px-10">{children}</main>
      </div>
      {mobileTabs}
    </div>
  );
}

export interface MobileTabBarProps { items: NavItem[]; currentPath: string; Link?: LinkComponent; /** A main action in the middle, such as "New campaign". */ action?: { label: string; icon: ReactNode; href?: string; onClick?: () => void } }

export function MobileTabBar({ items, currentPath, Link = PlainLink, action }: MobileTabBarProps) {
  const middle = Math.ceil(items.length / 2);
  const tab = (item: NavItem) => {
    const on = isCurrent(item, currentPath);
    return (
      <li key={item.href} className="flex-1">
        <Link href={item.href} aria-current={on ? "page" : undefined} className={cn("relative flex h-[60px] flex-col items-center justify-center gap-0.5 text-xs outline-offset-[-4px]", on ? "font-[640] text-ink" : "font-[500] text-ink-2")}>
          {on && <span aria-hidden className="absolute inset-x-[28%] top-0 h-[3px] rounded-b-[2px] bg-accent-ink" />}
          <span className={cn("relative flex text-[22px]", on && "text-accent-ink")}>
            {on ? (item.activeIcon ?? item.icon) : item.icon}
            {Boolean(item.count) && <span className="type-dense absolute -right-2.5 -top-1 rounded-[4px] bg-accent px-1 text-[11px] font-[640] leading-[15px] text-on-accent">{item.count}</span>}
          </span>
          {item.label}
        </Link>
      </li>
    );
  };
  const main = "flex size-11 items-center justify-center rounded-panel bg-accent text-[22px] text-on-accent active:bg-accent-hover";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 bg-chrome pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_0_var(--line)] md:hidden">
      <ul className="flex items-center">
        {items.slice(0, middle).map(tab)}
        {action && (
          <li className="flex flex-1 justify-center">
            {action.href ? <Link href={action.href} aria-label={action.label} className={main}>{action.icon}</Link> : <button type="button" aria-label={action.label} onClick={action.onClick} className={main}>{action.icon}</button>}
          </li>
        )}
        {items.slice(middle).map(tab)}
      </ul>
    </nav>
  );
}
