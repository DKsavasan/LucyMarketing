import "server-only";
import { z } from "zod";
import { Platform } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import { demoDb, type ClockRun, type DemoSettingsRow } from "./tables.ts";

/**
 * demo_settings.account_profile. Everything but the age is worked out from the brand unless it is set here.
 * `past` is true once somebody asked for sample results, so a reset brings them back. Nobody gets them without asking.
 */
export const AccountProfileSetting = z.object({ age: z.enum(["new", "established"]).default("established"), industry: z.string().nullish(), country: z.string().length(2).nullish(), aov: z.number().positive().nullish(), dailyBudget: z.number().positive().nullish(), past: z.boolean().default(false) });
export type AccountProfileSetting = z.infer<typeof AccountProfileSetting>;

export interface DemoSettings {
  seed: number; profile: AccountProfileSetting; clockSpeed: number; rejectPlatform: Platform | null; showApiRequests: boolean; replayMode: boolean; historySeeded: boolean;
  run: ClockRun | null; historyPlan: unknown;
}

export async function demoSettings(workspaceId: string): Promise<DemoSettings> {
  const db = demoDb(serviceDb());
  const read = () => db.from("demo_settings").select("*").eq("workspace_id", workspaceId).maybeSingle().then(ok) as Promise<DemoSettingsRow | null>;
  let row = await read();
  if (!row) {
    ok(await db.from("demo_settings").upsert({ workspace_id: workspaceId, seed: seedOf(workspaceId) }, { onConflict: "workspace_id", ignoreDuplicates: true }));
    row = must({ data: await read(), error: null });
  }
  const platform = Platform.safeParse(row.reject_platform);
  return {
    seed: Number(row.seed), profile: AccountProfileSetting.catch({ age: "established", past: false }).parse(row.account_profile), clockSpeed: Number(row.clock_speed), rejectPlatform: platform.success ? platform.data : null,
    showApiRequests: row.show_api_requests, replayMode: row.replay_mode, historySeeded: row.history_seeded, run: (row.clock_run ?? null) as unknown as ClockRun | null, historyPlan: row.history_plan,
  };
}

export async function saveDemoSettings(workspaceId: string, values: Partial<Omit<DemoSettingsRow, "workspace_id" | "updated_at">>): Promise<void> {
  await demoSettings(workspaceId);
  ok(await demoDb(serviceDb()).from("demo_settings").update(values).eq("workspace_id", workspaceId));
}

const seedOf = (id: string) => Number.parseInt(id.replace(/\D/g, "").slice(0, 9) || "1", 10);
