import { redirect } from "next/navigation";
import { BuyersPage } from "@/components/brand/buyers-page.tsx";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { answersOf } from "@/server/brand/context.ts";
import { wholeCard } from "@/server/brand/corrections.ts";
import { loadBuyers } from "@/server/brand/loaders.ts";

export const metadata = { title: "Your buyers" };

export default async function Page() {
  const [{ brand }, { canEdit, view }] = await Promise.all([requireWorkspace(), loadBuyers()]);
  if (!view || !brand) redirect(routes.onboarding);
  return <BuyersPage brandId={brand.id} view={view} canEdit={canEdit} countries={answersOf(brand).locations?.countries ?? wholeCard(brand).countries} />;
}
