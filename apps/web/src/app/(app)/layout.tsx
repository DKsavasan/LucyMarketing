import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { brandThemeVars } from "@marketone/ui/theme";
import { PLATFORMS } from "@marketone/core";
import { AppShell } from "@/components/shell/app-shell.tsx";
import { SIDEBAR_COOKIE } from "@/components/shell/sidebar-cookie.ts";
import { brandColor } from "@/lib/brand-theme.ts";
import { PATHNAME_HEADER, worksWithoutBrand } from "@/lib/paths.ts";
import { routes } from "@/lib/routes.ts";
import { isAdmin, requireWorkspace } from "@/server/access.ts";
import { modeFor } from "@/server/connectors.ts";
import { must, serviceDb } from "@/server/db.ts";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, workspace, brand } = await requireWorkspace();
  const path = (await headers()).get(PATHNAME_HEADER) ?? "";
  if (!brand && path && !worksWithoutBrand(path)) redirect(routes.onboarding);

  const notifications = must(await serviceDb().from("notifications").select("*").eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(20));
  const theme = Object.entries(brandThemeVars(brandColor(brand?.card))).map(([k, v]) => `${k}:${v}`).join(";");
  return (
    <>
      {/* On :root, so sheets and menus drawn outside this tree wear the brand too */}
      <style>{`:root{${theme}}`}</style>
      <AppShell
        workspaceId={workspace.id} brandName={brand?.name || null} email={user.email} demo={PLATFORMS.some((p) => modeFor(workspace, p) === "demo")} admin={isAdmin(user.email)}
        collapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === "1"} notifications={notifications}
      >
        {children}
      </AppShell>
    </>
  );
}
