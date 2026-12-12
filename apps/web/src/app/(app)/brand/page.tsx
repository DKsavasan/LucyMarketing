import { redirect } from "next/navigation";
import { BrandPage } from "@/components/brand/brand-page.tsx";
import { COUNTRIES, LANGUAGES } from "@/components/brand/places.ts";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { loadBrandCard, loadIndustries } from "@/server/brand/loaders.ts";

export const metadata = { title: "Your brand" };

export default async function Page() {
  const { workspace } = await requireWorkspace();
  const [{ canEdit, view }, industries] = await Promise.all([loadBrandCard(), loadIndustries()]);
  if (!view) redirect(routes.onboarding);
  return <BrandPage view={view} canEdit={canEdit} currency={workspace.currency} industries={industries.map((i) => ({ value: i.key, label: i.label }))} places={COUNTRIES} languages={LANGUAGES} />;
}
