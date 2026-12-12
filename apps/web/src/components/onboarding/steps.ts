import { routes } from "@/lib/routes.ts";
import type { OnboardingState } from "@/server/brand/loaders.ts";

/** The order people go through. Accounts covers both setting them up and connecting them. */
export const STEPS = ["website", "card", "questions", "market", "accounts", "campaign"] as const;
export type Step = (typeof STEPS)[number];
export const STEP_NAMES: Record<Step, string> = { website: "Your website", card: "Your brand", questions: "Five questions", market: "Your market", accounts: "Your ad accounts", campaign: "First campaign" };
export const stepHref = (step: Step): string => `${routes.onboarding}?step=${step}`;

const OPENS: Record<OnboardingState["step"], Step> = { website: "website", card: "card", questions: "questions", setup: "accounts", connect: "accounts", first_campaign: "campaign", done: "campaign" };
/** Where to start: the step in the address when it can be opened, otherwise the first one that is not finished. */
export function stepFor(wanted: string | undefined, state: OnboardingState): Step {
  const asked = STEPS.find((s) => s === wanted);
  if (!state.brand) return "website";
  return asked && (asked === "website" || asked === "card" || state.brand.cardReady || state.brand.status !== "scanning") ? asked : OPENS[state.step];
}
export const isDone = (step: Step, state: OnboardingState): boolean =>
  step === "website" ? state.done.website : step === "card" ? state.done.card : step === "questions" ? state.done.questions : step === "market" ? state.done.questions && state.done.card : step === "accounts" ? state.done.connect : state.done.first_campaign;
