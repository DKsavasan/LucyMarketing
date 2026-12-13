import { CampaignList, type ListView } from "@/components/plan/campaign-list.tsx";
import { Composer } from "@/components/plan/composer.tsx";
import { requireWorkspace } from "@/server/access.ts";
import { workspaceToday } from "@/server/plan/inputs.ts";
import { campaignList, newCampaignScreen } from "@/server/plan/loaders.ts";

export const metadata = { title: "Campaigns" };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { workspace, role } = await requireWorkspace(), { view } = await searchParams;
  const [campaigns, templates, archived] = await Promise.all([campaignList(), campaignList({ templates: true }), campaignList({ archived: true })]);
  // Nothing to list yet, so the page is the first step instead of a picture of an empty list
  if (!campaigns.length && !templates.length && !archived.length) {
    const [screen, today] = await Promise.all([newCampaignScreen(), workspaceToday(workspace)]);
    if (screen) return <Composer screen={screen} today={today} title="What do you want to advertise first?" />;
  }
  const open: ListView = view === "templates" || view === "archived" ? view : "campaigns";
  return <CampaignList workspaceId={workspace.id} campaigns={campaigns} templates={templates} archived={archived} view={open} canRemoveExamples={role === "owner" || role === "admin"} />;
}
