import { redirect } from "next/navigation";
import { Accounts } from "@/components/onboarding/accounts.tsx";
import { Card } from "@/components/onboarding/card.tsx";
import { SetupHeader } from "@/components/onboarding/header.tsx";
import { Body } from "@/components/onboarding/foot.tsx";
import { MarketGlance } from "@/components/onboarding/market-glance.tsx";
import { Questions } from "@/components/onboarding/questions.tsx";
import { isDone, stepFor, STEPS, type Step } from "@/components/onboarding/steps.ts";
import { Website } from "@/components/onboarding/website.tsx";
import { Composer } from "@/components/plan/composer.tsx";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { loadBuyers, loadConnections, loadMarket, loadOnboarding, loadSetupGuides } from "@/server/brand/loaders.ts";
import { workspaceToday } from "@/server/plan/inputs.ts";
import { newCampaignScreen } from "@/server/plan/loaders.ts";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string | string[]; without?: string | string[] }> }) {
  const asked = await searchParams, wanted = [asked.step].flat()[0];
  const [{ user, workspace }, state] = await Promise.all([requireWorkspace(), loadOnboarding()]);
  if (!wanted && (state.step === "done" || state.firstCampaignId)) redirect(routes.results);
  const step = stepFor(wanted, state);
  const done = Object.fromEntries(STEPS.map((s) => [s, isDone(s, state)])) as Record<Step, boolean>;
  return (
    <>
      <SetupHeader step={step} done={done} open={Boolean(state.brand?.cardReady)} email={user.email} canLeave={state.brand !== null} />
      {await screen(step, state, workspace, asked.without !== undefined)}
    </>
  );
}

async function screen(step: Step, state: Awaited<ReturnType<typeof loadOnboarding>>, workspace: Awaited<ReturnType<typeof requireWorkspace>>["workspace"], without: boolean) {
  const { brand, canEdit, currency } = state;
  if (step === "website" || !brand) return <Website brand={brand} tell={without} />;
  if (step === "card") return <Card view={brand} canEdit={canEdit} currency={currency} />;
  if (step === "questions") {
    const { view: market } = await loadMarket();
    // A website that does not say where it sells: start from the person's own country
    const home = (workspace.settings as { country?: unknown } | null)?.country;
    return <Questions brandId={brand.id} told={brand.described !== null} questions={state.questions!} countries={brand.card.countries.length ? brand.card.countries : typeof home === "string" ? [home] : []} market={market} canEdit={canEdit} />;
  }
  if (step === "market") {
    const [market, buyers] = await Promise.all([loadMarket(), loadBuyers()]);
    return <MarketGlance brandId={brand.id} name={brand.name} market={market.view!} buyers={buyers.view!} />;
  }
  if (step === "accounts") {
    const [connections, guides] = await Promise.all([loadConnections(), loadSetupGuides()]);
    return <Accounts cards={connections.cards} canManage={connections.canManage} guides={guides} brandName={brand.name} />;
  }
  const [campaign, today] = await Promise.all([newCampaignScreen(), workspaceToday(workspace)]);
  return campaign ? <Body className="pb-14 pt-8 md:pt-[6vh]"><Composer screen={campaign} today={today} title="What do you want to advertise first?" /></Body> : <Website brand={null} />;
}
