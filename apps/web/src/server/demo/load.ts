import "server-only";
import { Platform, PLATFORMS } from "@marketone/core";
import { requireWorkspace } from "@/server/access.ts";
import { workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { industries as industryChoices } from "@/server/brand/read-brand.ts";
import { platformRows } from "@/server/results/reference.ts";
import { stopClock } from "./clock.ts";
import { isLive, LIVE_REASON } from "./guard.ts";
import { readyForHistory } from "./history.ts";
import { recordedSteps, type Recorded } from "./replay.ts";
import { demoSettings, type DemoSettings } from "./settings.ts";
import type { ClockRun } from "./tables.ts";

const DAY = 86_400_000;
/** The database lets a new run take over after the same time. */
const SILENT_MS = 3 * 60_000;

export const REPLAY_NOTICE = "Replay is on. Steps that were recorded before are played back instead of made again.";
/** For the app shell and the screens where ads are made. Null when nothing needs saying. */
export async function replayNotice(workspaceId: string): Promise<string | null> {
  const row = ok(await serviceDb().from("demo_settings").select("replay_mode, workspaces (ads_mode)").eq("workspace_id", workspaceId).maybeSingle());
  return row?.replay_mode && row.workspaces.ads_mode !== "live" ? REPLAY_NOTICE : null;
}

export interface ClockView {
  state: "idle" | "playing" | "paused" | "done" | "failed"; day: number; days: number; realSeconds: number;
  /** While it plays: seconds until the last day, at the current pace. */
  secondsLeft: number | null; canResume: boolean; daysLeft: number; campaignId: string | null;
}
export function clockView(run: ClockRun | null, now: Date): ClockView {
  if (!run) return { state: "idle", day: 0, days: 0, realSeconds: 0, secondsLeft: null, canResume: false, daysLeft: 0, campaignId: null };
  const daysLeft = Math.max(0, Math.ceil((Date.parse(run.to) - now.getTime()) / DAY - 0.01)), stopped = run.status === "paused" || run.status === "failed";
  return {
    state: run.status, day: Math.min(run.days, Math.ceil((run.tick / run.ticks) * run.days)), days: run.days, realSeconds: run.realSeconds, campaignId: run.campaignId, daysLeft,
    secondsLeft: run.status === "playing" ? Math.round((1 - run.tick / run.ticks) * run.realSeconds) : null, canResume: stopped && daysLeft > 0,
  };
}
/** A run whose job died keeps demo time standing still, so it is stopped as soon as somebody looks. */
export async function currentRun(workspaceId: string, settings: DemoSettings): Promise<ClockRun | null> {
  const { run } = settings;
  if (run?.status !== "playing" || Date.now() - Date.parse(run.beatAt) < SILENT_MS) return run;
  await stopClock(workspaceId, "failed", run.id);
  return { ...run, status: "failed" };
}

export interface DemoView {
  /** Demo time in UTC, and the workspace's time zone to show it in. */
  now: string; timezone: string; clock: ClockView;
  /** Campaigns the clock can be pointed at. Without a choice it plays for all of them. */
  campaigns: { id: string; name: string; status: string }[];
  seed: number; profile: { age: "new" | "established"; industry: string | null; country: string | null; aov: number | null; dailyBudget: number | null }; industries: { key: string; label: string }[];
  rejectPlatform: Platform | null; platforms: { key: Platform; name: string; connected: boolean }[]; showApiRequests: boolean;
  replay: { on: boolean; notice: string | null; recorded: Recorded };
  history: { state: "none" | "adding" | "added" | "failed" | "new_account"; label: string | null; campaigns: number; canAdd: boolean };
  /** What a reset would remove. */
  contents: { campaigns: number; ads: number; lessons: number; daysOfResults: number };
  brand: { name: string; url: string | null; ready: boolean } | null;
}
export type DemoPage = { state: "ready"; view: DemoView } | { state: "unavailable"; reason: string };

/** Everything the demo page shows. Hidden numbers of the simulator and the planned past stay on the server. */
export async function loadDemo(): Promise<DemoPage> {
  const { workspace, brand, role } = await requireWorkspace();
  if (role !== "admin" && role !== "owner") return { state: "unavailable", reason: "Only admins can change the demo. Ask the owner of this workspace for access." };
  if (await isLive(workspace)) return { state: "unavailable", reason: LIVE_REASON };
  return { state: "ready", view: await demoView(workspace, brand) };
}

type Access = Awaited<ReturnType<typeof requireWorkspace>>;
export async function demoView(workspace: Access["workspace"], brand: Access["brand"]): Promise<DemoView> {
  const db = serviceDb(), id = workspace.id, settings = await demoSettings(id), run = await currentRun(id, settings);
  const count = async (table: "campaigns" | "ads" | "lessons") => { const r = await db.from(table).select("id", { count: "exact", head: true }).eq("workspace_id", id); ok(r); return r.count ?? 0; };
  const [now, campaigns, allCampaigns, ads, lessons, days, connections, platforms, industries, recorded, note] = await Promise.all([
    workspaceNow(id), db.from("campaigns").select("id, name, status").eq("workspace_id", id).eq("is_history", false).not("launched_at", "is", null).in("status", ["live", "paused", "publishing", "ended"]).order("launched_at", { ascending: false }).limit(50).then(must),
    count("campaigns"), count("ads"), count("lessons"), db.from("metrics_rollup_daily").select("date").eq("workspace_id", id).order("date").limit(1).then(must),
    db.from("ad_connections").select("platform").eq("workspace_id", id).eq("mode", "demo").neq("status", "disconnected").then(must), platformRows(), industryChoices(), recordedSteps(id),
    db.from("progress_events").select("label, status, created_at").eq("workspace_id", id).eq("subject_type", "demo").eq("step", "history").order("id", { ascending: false }).limit(1).then(must),
  ]);
  const past = must(await db.from("campaigns").select("id").eq("workspace_id", id).eq("is_history", true)).length;
  const connected = new Set(connections.map((c) => c.platform)), latest = note[0], adding = latest?.status === "running" && Date.now() - Date.parse(latest.created_at) < 10 * 60_000;
  const history = settings.profile.age === "new" ? "new_account" : adding ? "adding" : settings.historySeeded && past > 0 ? "added" : latest?.status === "failed" ? "failed" : "none";
  const brandReady = brand?.status === "ready" || brand?.status === "partial";
  return {
    now: now.toISOString(), timezone: workspace.timezone, clock: clockView(run, now), campaigns,
    seed: settings.seed, profile: { age: settings.profile.age, industry: settings.profile.industry ?? null, country: settings.profile.country ?? null, aov: settings.profile.aov ?? null, dailyBudget: settings.profile.dailyBudget ?? null },
    industries: industries.map((i) => ({ key: i.key, label: i.label })), rejectPlatform: settings.rejectPlatform, showApiRequests: settings.showApiRequests,
    platforms: PLATFORMS.map((key) => ({ key, name: platforms.find((p) => p.key === key)?.name ?? key, connected: connected.has(key) })),
    replay: { on: settings.replayMode, notice: settings.replayMode ? REPLAY_NOTICE : null, recorded },
    history: { state: history, label: history === "adding" || history === "failed" ? (latest?.label ?? null) : null, campaigns: past, canAdd: history !== "adding" && brandReady && (await readyForHistory(id, brand.id)) !== null },
    contents: { campaigns: allCampaigns, ads, lessons, daysOfResults: days[0] ? Math.max(1, Math.round((now.getTime() - Date.parse(days[0].date)) / DAY)) : 0 },
    brand: brand ? { name: brand.name ?? "", url: brand.url, ready: brandReady } : null,
  };
}
