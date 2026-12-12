import { redirect } from "next/navigation";
import { Composer } from "@/components/plan/composer.tsx";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { workspaceToday } from "@/server/plan/inputs.ts";
import { newCampaignScreen } from "@/server/plan/loaders.ts";

export const metadata = { title: "New campaign" };

export default async function NewCampaignPage() {
  const { workspace } = await requireWorkspace();
  const [screen, today] = await Promise.all([newCampaignScreen(), workspaceToday(workspace)]);
  if (!screen) redirect(routes.onboarding);
  return <Composer screen={screen} today={today} />;
}
