import "server-only";
import { send } from "@/inngest/client.ts";
import { workspaceNow } from "@/server/clock.ts";
import type { WorkspaceAccess } from "@/server/contract.ts";
import { must, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { rateLimit } from "@/server/limits.ts";
import { clockNote, movingCampaigns } from "./clock.ts";
import { isLive } from "./guard.ts";
import { clockView, currentRun } from "./load.ts";
import { demoSettings } from "./settings.ts";

const DAY = 86_400_000, SECONDS_A_DAY = 7;
/** A demo can run this far ahead of the real date. */
const FURTHEST_DAYS = 365;
/** A start nobody picked up for this long is forgotten, and one that went wrong is worth mentioning for this long. */
const FORGET_MS = 3 * 60_000, RECENT_MS = 3_600_000;

/** `far`: this demo is as far ahead as it may go. `day` and `days` are about the days that are playing now. */
export interface AheadOffer { workspaceId: string; state: "ready" | "starting" | "playing" | "failed" | "far"; day: number; days: number }

/**
 * Whether a results page may offer to move demo time on. Null when it may not: a real ad account anywhere in the workspace, a person who cannot
 * decide this, or no campaign of their own that runs. Days that are playing already are followed to their end, also when the campaign ends on the way.
 */
export async function aheadOffer({ workspace, role }: Pick<WorkspaceAccess, "workspace" | "role">, campaignId: string | null = null): Promise<AheadOffer | null> {
  if ((role !== "admin" && role !== "owner") || (await isLive(workspace))) return null;
  const db = serviceDb(), workspaceId = workspace.id, now = await workspaceNow(workspaceId);
  const [accounts, moving, settings, notes] = await Promise.all([
    db.from("ad_connections").select("id").eq("workspace_id", workspaceId).eq("mode", "demo").neq("status", "disconnected").limit(1).then(must), movingCampaigns(workspaceId, campaignId, now), demoSettings(workspaceId),
    db.from("progress_events").select("status, detail, created_at").eq("workspace_id", workspaceId).eq("subject_type", "demo").eq("step", "clock").order("id", { ascending: false }).limit(1).then(must),
  ]);
  // Paused ads bring nothing, however many days go by
  if (!accounts.length || !moving.some((c) => c.status !== "paused")) return null;
  const run = await currentRun(workspaceId, settings), clock = clockView(run, now), note = notes[0], said = (note?.detail ?? {}) as { day?: number; days?: number };
  const offer = (state: AheadOffer["state"], day = 0, days = 0): AheadOffer => ({ workspaceId, state, day, days });
  if (clock.state === "playing") return offer("playing", clock.day, clock.days);
  if (note?.status === "running" && said.day === 0 && Date.now() - Date.parse(note.created_at) < FORGET_MS && (!run || Date.parse(run.startedAt) < Date.parse(note.created_at))) return offer("starting", 0, said.days ?? 0);
  if (!moving.some((c) => c.status !== "paused" && c.status !== "ended")) return null;
  if (now.getTime() - Date.now() > FURTHEST_DAYS * DAY) return offer("far");
  return offer(run?.status === "failed" && Date.now() - Date.parse(run.beatAt) < RECENT_MS ? "failed" : "ready");
}

/** Asks the job to play `days` simulated days in `realSeconds`. */
export async function playDays(workspaceId: string, i: { campaignId: string | null; days: number; realSeconds: number }): Promise<void> {
  await clockNote(workspaceId, "Starting the clock", "running", { day: 0, days: i.days });
  try { await send("demo/clock.started", { workspaceId, campaignId: i.campaignId, days: i.days, realSeconds: i.realSeconds }); } catch (e) {
    await clockNote(workspaceId, "The clock did not start", "failed", { days: i.days });
    throw e;
  }
}

/** Moves every running campaign of the workspace on. Asking twice, or while days are playing, starts nothing new. */
export async function moveAhead(access: Pick<WorkspaceAccess, "workspace" | "role">, days: number): Promise<{ days: number }> {
  const offer = await aheadOffer(access);
  if (!offer) throw new UserError("There is no running campaign to move ahead. Publish one first.");
  if (offer.state === "far") throw new UserError("This demo is already a year ahead of today. It does not go further.");
  if (offer.state === "playing" || offer.state === "starting") return { days: offer.days };
  if (!(await rateLimit(`once:demo.ahead:${offer.workspaceId}`, 1, 10)).allowed) return { days };
  await playDays(offer.workspaceId, { campaignId: null, days, realSeconds: days * SECONDS_A_DAY });
  return { days };
}
