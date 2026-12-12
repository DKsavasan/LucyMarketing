import { ConnectionsPage } from "@/components/connections/connections-page.tsx";
import { requireWorkspace } from "@/server/access.ts";
import { loadConnections, loadSetupGuides } from "@/server/brand/loaders.ts";

export const metadata = { title: "Connections" };

export default async function Page() {
  const [{ brand, workspace }, { cards, canManage }, guides] = await Promise.all([requireWorkspace(), loadConnections(), loadSetupGuides()]);
  return <ConnectionsPage cards={cards} guides={guides} canManage={canManage} brandName={brand?.name || workspace.name} />;
}
