import type { ReactNode } from "react";
import { BrandNav } from "@/components/brand/brand-nav.tsx";

export default function BrandLayout({ children }: { children: ReactNode }) {
  return <><BrandNav />{children}</>;
}
