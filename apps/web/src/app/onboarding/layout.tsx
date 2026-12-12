import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeOnce } from "@/components/onboarding/theme-once.tsx";
import { brandColor } from "@/lib/brand-theme.ts";
import { requireWorkspace } from "@/server/access.ts";

export const metadata: Metadata = { title: "Set up your brand" };

/** Outside the app shell on purpose: one question on the screen and nothing to wander off to. */
export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const { brand } = await requireWorkspace();
  return (
    <>
      <ThemeOnce color={brandColor(brand?.card)} />
      <div className="flex min-h-dvh flex-col">{children}</div>
    </>
  );
}
