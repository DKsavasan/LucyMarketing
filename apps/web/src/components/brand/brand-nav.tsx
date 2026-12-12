"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";

const PAGES = [{ href: routes.brand, label: "Your brand" }, { href: routes.market, label: "Your market" }, { href: routes.buyers, label: "Your buyers" }];

export function BrandNav() {
  const path = usePathname();
  return (
    <nav aria-label="Brand pages" className="border-b border-line">
      <ul className="flex gap-6 md:gap-8">
        {PAGES.map((p) => (
          <li key={p.href}>
            <Link href={p.href} aria-current={path === p.href ? "page" : undefined} className={cn("relative flex h-11 items-center text-lg font-[580] tracking-[-0.01em]", path === p.href ? "text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:rounded-t-[3px] after:bg-mark" : "text-ink-2 hover:text-ink")}>
              {p.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
