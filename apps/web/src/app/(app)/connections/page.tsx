import { ConnectionsPage } from "@/components/connections/connections-page.tsx";
import { requireWorkspace } from "@/server/access.ts";
import { loadConnections, loadSetupGuides } from "@/server/brand/loaders.ts";
import { waitingLaunch } from "@/server/publish/waiting.ts";

export const metadata = { title: "Connections" };

export default async function Page({ searchParams }: { searchParams: Promise<{ campaign?: string | string[] }> }) {
  const { campaign } = await searchParams;
  const [{ brand, workspace }, { cards, canManage }, guides, waiting] = await Promise.all([requireWorkspace(), loadConnections(), loadSetupGuides(), typeof campaign === "string" ? waitingLaunch(campaign) : null]);
  return <ConnectionsPage cards={cards} guides={guides} canManage={canManage} brandName={brand?.name || workspace.name} waiting={waiting} />;
}
