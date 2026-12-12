"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { adminRoutes } from "./words.ts";

const ITEMS: [string, string, string][] = [["Overview", routes.admin, ""], ["Rules and models", adminRoutes.table("platform_rules"), `${routes.admin}/tables`], ["Prompts", adminRoutes.prompts, adminRoutes.prompts], ["Costs", adminRoutes.costs, adminRoutes.costs], ["Jobs", adminRoutes.jobs, adminRoutes.jobs], ["Memory", adminRoutes.memory, adminRoutes.memory]];
export function AdminNav() {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="-mx-4 overflow-x-auto scrollbar-none px-4 md:mx-0 md:px-0">
      <ul className="flex min-w-max gap-6 border-b border-line">
        {ITEMS.map(([name, href, base]) => { const here = base ? path.startsWith(base) : path === routes.admin; return <li key={name}><Link href={href} aria-current={here ? "page" : undefined} className={cn("block border-b-2 pb-2.5 pt-1", here ? "border-accent-ink font-[620]" : "border-transparent text-ink-2 hover:text-ink")}>{name}</Link></li>; })}
      </ul>
    </nav>
  );
}
