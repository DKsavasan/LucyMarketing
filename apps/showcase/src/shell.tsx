import type { ReactNode } from "react";
import { BellIcon, BrainIcon, ChartLineUpIcon, GearSixIcon, ImagesIcon, MegaphoneIcon, PlugsIcon, PlusIcon, StorefrontIcon } from "@phosphor-icons/react";
import { Avatar, Button, DemoBadge, IconButton, Lineup, Logo, SidebarShell, Wordmark, type NavItem } from "@marketone/ui";
import { brand } from "./data/show.ts";
import { useStage } from "./stage.tsx";

const MAIN: NavItem[] = [
  { href: "#results", label: "Results", icon: <ChartLineUpIcon />, activeIcon: <ChartLineUpIcon weight="fill" /> },
  { href: "#plan", label: "Campaigns", icon: <MegaphoneIcon />, activeIcon: <MegaphoneIcon weight="fill" />, match: ["#brief", "#making", "#publish"] },
  { href: "#ads", label: "Ads", icon: <ImagesIcon />, activeIcon: <ImagesIcon weight="fill" /> },
  { href: "#market", label: "Brand", icon: <StorefrontIcon />, activeIcon: <StorefrontIcon weight="fill" /> },
];
const MORE: NavItem[] = [
  { href: "#connect", label: "Connections", icon: <PlugsIcon />, activeIcon: <PlugsIcon weight="fill" /> },
  { href: "#learn", label: "Learning", icon: <BrainIcon />, activeIcon: <BrainIcon weight="fill" /> },
  { href: "#settings", label: "Settings", icon: <GearSixIcon />, activeIcon: <GearSixIcon weight="fill" /> },
];
const Badge = () => <DemoBadge title="Sample ad accounts and simulated results" />;

/** Lucy with the sidebar: brief, plan, making, ads, publish, results, learn. `wide` drops the page's max width. */
export function AppFrame({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const { scene } = useStage();
  return (
    <SidebarShell
      sections={[{ items: MAIN }, { items: MORE.filter((i) => i.href !== "#settings") }]} currentPath={`#${scene}`}
      brand={() => <a href="#results" className="flex min-w-0 items-center gap-2.5 px-1.5"><Logo variant="tile" size={28} /><span className="min-w-0 flex-1 truncate font-[620]">{brand.name}</span></a>}
      action={() => <Button asChild variant="primary" block><a href="#brief"><PlusIcon />New campaign</a></Button>}
      footer={() => <div className="flex items-center gap-1"><Avatar name="Demo" size={28} /><IconButton label="Notifications"><BellIcon /></IconButton><span className="ml-auto"><Badge /></span></div>}
    >
      <div className={wide ? "w-full" : "mx-auto w-full max-w-[1180px]"}>{children}</div>
    </SidebarShell>
  );
}

const STEPS = ["Your website", "Your market", "Your accounts"];
/** Onboarding: website, market, connect. `step` is 0, 1 or 2. */
export function OnboardingFrame({ step, children }: { step: 0 | 1 | 2; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 md:px-12">
        <Wordmark size={20} />
        <div className="flex items-end gap-3"><div aria-hidden className="flex items-end gap-1.5">{STEPS.map((s, i) => <span key={s} className={`w-3 rounded-[3px] transition-all duration-220 ${i === step ? "h-5 bg-accent" : i < step ? "h-3 bg-accent opacity-60" : "h-3 bg-line-strong"}`} />)}</div><span className="type-label leading-none">{STEPS[step]}</span></div>
        <div className="flex items-center justify-end gap-3"><Badge /><Avatar name="Demo" size={28} /></div>
      </header>
      <main id="main" className="mx-auto flex w-full flex-1 flex-col px-4 pb-10 pt-4 md:max-w-[min(1344px,calc(100vw-96px))] md:px-0">{children}</main>
    </div>
  );
}
export { Lineup };
