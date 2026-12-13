import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DatesProvider } from "@marketone/ui";
import { brandThemeVars } from "@marketone/ui/theme";
import { PLATFORMS } from "@marketone/core";
import { AppShell } from "@/components/shell/app-shell.tsx";
import { SIDEBAR_COOKIE } from "@/components/shell/sidebar-cookie.ts";
import { brandColor } from "@/lib/brand-theme.ts";
import { dateLocale } from "@/lib/locale.ts";
import { PATHNAME_HEADER, worksWithoutBrand } from "@/lib/paths.ts";
import { routes } from "@/lib/routes.ts";
import { isAdmin, requireWorkspace } from "@/server/access.ts";
import { modeFor } from "@/server/connectors.ts";
import { must, serviceDb } from "@/server/db.ts";
import { replayNotice } from "@/server/demo/replay.ts";
import { asObject } from "@/server/results/util.ts";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, workspace, brand } = await requireWorkspace();
  const path = (await headers()).get(PATHNAME_HEADER) ?? "";
  if (!brand && path && !worksWithoutBrand(path)) redirect(routes.onboarding);

  const [notifications, replay] = await Promise.all([
    serviceDb().from("notifications").select("*").eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(20).then(must), replayNotice(workspace.id),
  ]);
  const theme = Object.entries(brandThemeVars(brandColor(brand?.card))).map(([k, v]) => `${k}:${v}`).join(";");
  return (
    <>
      {/* On :root, so sheets and menus drawn outside this tree wear the brand too */}
      <style>{`:root{${theme}}`}</style>
      <DatesProvider locale={dateLocale({ ...asObject(workspace.settings), timeZone: workspace.timezone })}><AppShell
        workspaceId={workspace.id} brandName={brand?.name || null} email={user.email} demo={PLATFORMS.some((p) => modeFor(workspace, p) === "demo")} admin={isAdmin(user.email)} replay={replay}
        collapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === "1"} notifications={notifications}
      >
        {children}
      </AppShell></DatesProvider>
    </>
  );
}
