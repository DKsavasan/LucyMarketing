import { z } from "zod";
import { Platform } from "@marketone/core";

/** What puts things back the way they were. Budgets are in the campaign's currency. Runs in order. */
export const UndoStep = z.discriminatedUnion("do", [
  z.object({ do: z.literal("budget"), campaignId: z.string(), platform: Platform, groupId: z.string(), dailyBudget: z.number().nonnegative() }),
  z.object({ do: z.literal("pause"), adId: z.string(), platforms: z.array(Platform), paused: z.boolean() }),
  /** `allocations` are the app's own budget rows for an audience whose ads are all off, so nothing needs to be sent for them. */
  z.object({ do: z.literal("group_status"), groupId: z.string(), status: z.enum(["active", "paused", "merged"]), allocations: z.array(z.object({ platform: Platform, daily: z.number().nonnegative() })).optional() }),
]);
export type UndoStep = z.infer<typeof UndoStep>;
export const Undo = z.object({ steps: z.array(UndoStep), note: z.string().optional() });
export type Undo = z.infer<typeof Undo>;

/** Null when there is nothing left to put back, for example after asking for new ads. */
export function readUndo(value: unknown): Undo | null {
  const parsed = Undo.safeParse(value);
  return parsed.success && parsed.data.steps.length > 0 ? parsed.data : null;
}
