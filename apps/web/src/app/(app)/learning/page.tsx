import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LearningView } from "@/components/learning/learning-view.tsx";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { learningScreen } from "@/server/learning/loaders.ts";

export const metadata: Metadata = { title: "Learning" };

export default async function LearningPage() {
  const [{ brand }, view] = await Promise.all([requireWorkspace(), learningScreen()]);
  if (!view) redirect(routes.onboarding);
  return <LearningView view={view} brandName={brand?.name || "your business"} />;
}
