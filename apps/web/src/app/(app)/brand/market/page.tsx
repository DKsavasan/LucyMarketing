import { redirect } from "next/navigation";
import { MarketPage } from "@/components/brand/market-page.tsx";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { loadMarket } from "@/server/brand/loaders.ts";

export const metadata = { title: "Your market" };

export default async function Page() {
  const [{ brand }, { canEdit, view }] = await Promise.all([requireWorkspace(), loadMarket()]);
  if (!view || !brand) redirect(routes.onboarding);
  return <MarketPage brandId={brand.id} name={brand.name} view={view} canEdit={canEdit} />;
}
