import type { ReactNode } from "react";
import { AdminNav } from "@/components/admin/nav.tsx";
import { requireAdmin } from "@/server/access.ts";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  return <div className="flex flex-col gap-8"><AdminNav />{children}</div>;
}
