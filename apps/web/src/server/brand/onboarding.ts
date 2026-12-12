import "server-only";
import type { Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { asJson } from "./store.ts";

/** workspaces.settings.onboarding: the few things onboarding has to remember that no other table says. */
export interface OnboardingSaved { brandId?: string; cardConfirmedAt?: string; setupDoneAt?: string; finishedAt?: string }
const settingsOf = (w: Pick<Row<"workspaces">, "settings">) => (w.settings && typeof w.settings === "object" && !Array.isArray(w.settings) ? (w.settings as Record<string, unknown>) : {});
export const onboardingOf = (w: Pick<Row<"workspaces">, "settings">): OnboardingSaved => (settingsOf(w).onboarding ?? {}) as OnboardingSaved;

export async function saveOnboarding(workspaceId: string, change: OnboardingSaved): Promise<void> {
  const db = serviceDb();
  const now = must(await db.from("workspaces").select("settings").eq("id", workspaceId).maybeSingle());
  ok(await db.from("workspaces").update({ settings: asJson({ ...settingsOf(now), onboarding: { ...onboardingOf(now), ...change } }) }).eq("id", workspaceId));
}
