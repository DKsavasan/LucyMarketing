import "server-only";
import { AutopilotSettings } from "@marketone/core";
import { serverEnv } from "@/env.ts";
import { isAdmin, requireWorkspace } from "@/server/access.ts";
import type { Role } from "@/server/contract.ts";
import { must, serviceDb } from "@/server/db.ts";
import { GenerationSettings } from "@/server/generation/settings.ts";
import { listInvites, type Invite } from "@/server/invites.ts";
import { asObject } from "@/server/results/util.ts";
import { rpc } from "@/server/rpc.ts";
import { listMembers, type Member } from "./members.ts";
import { preferencesOf, type Preferences } from "./preferences.ts";
import { currencyChoices, hasResults, timeZoneChoices } from "./store.ts";

export type JudgeSource = "simulated" | "brox_demo_import" | "brox_live";
export interface SettingsScreen {
  workspace: { id: string; name: string; currency: string; timezone: string; /** True once there are results: every total is already in this currency. */ currencyLocked: boolean };
  role: Role; can: { edit: boolean; manage: boolean; delete: boolean; admin: boolean };
  members: Member[]; invites: Invite[]; autopilot: AutopilotSettings;
  /** In US dollars, because that is what the services that make ads charge in. `campaignDefaultUsd` applies when `campaignUsd` is null. */
  caps: { monthlyUsd: number; campaignUsd: number | null; campaignDefaultUsd: number; spentThisMonthUsd: number };
  banned: { id: string; phrase: string; scope: "generic" | "policy" | "visual"; reason: string | null; learnedFrom: string | null }[];
  judge: { source: JudgeSource; choices: { key: JudgeSource; label: string; description: string }[]; campaigns: { id: string; name: string }[]; imports: { id: string; campaignName: string; at: string; items: number }[] };
  preferences: Preferences; emailReady: boolean; workspaces: { id: string; name: string; role: Role; current: boolean }[]; choices: { currencies: { code: string; name: string }[]; timeZones: string[] };
}

export async function settingsScreen(): Promise<SettingsScreen> {
  const { user, workspace, role } = await requireWorkspace(), db = serviceDb(), env = serverEnv(), who = { workspaceId: workspace.id, actorId: user.id, actorRole: role }, manage = role === "owner" || role === "admin";
  const [members, invites, spend, banned, campaigns, imports, mine, locked, currencies] = await Promise.all([
    listMembers(who), manage ? listInvites(workspace.id) : [], rpc("generation_spend", { p_workspace: workspace.id, p_campaign: null }),
    db.from("banned_phrases").select("id, phrase, scope, reason, learned_from").eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(500).then(must),
    db.from("campaigns").select("id, name, status").eq("workspace_id", workspace.id).eq("is_template", false).order("created_at", { ascending: false }).limit(50).then(must),
    db.from("brox_studies").select("id, campaign_id, completed_at, created_at, result").eq("workspace_id", workspace.id).eq("adapter", "brox_demo_import").order("created_at", { ascending: false }).limit(20).then(must),
    db.from("workspace_members").select("role, workspaces (id, name)").eq("user_id", user.id).order("created_at").then(must), hasResults(workspace.id), currencyChoices(),
  ]);
  const cap = Number(asObject(workspace.settings).campaignGenerationCapUsd);
  return {
    workspace: { id: workspace.id, name: workspace.name, currency: workspace.currency, timezone: workspace.timezone, currencyLocked: locked }, role, can: { edit: role !== "viewer", manage, delete: role === "owner", admin: isAdmin(user.email) },
    members, invites: invites.filter((v) => v.state === "waiting" || v.state === "expired"), autopilot: AutopilotSettings.safeParse(workspace.autopilot).data ?? AutopilotSettings.parse({}),
    caps: { monthlyUsd: Number(workspace.monthly_generation_cap_usd), campaignUsd: cap > 0 ? cap : null, campaignDefaultUsd: GenerationSettings.parse({}).campaignCapUsd, spentThisMonthUsd: Number(spend[0]?.workspace_month ?? 0) },
    banned: banned.map((b) => ({ id: b.id, phrase: b.phrase, scope: b.scope as "generic", reason: b.reason, learnedFrom: b.learned_from })),
    judge: {
      source: workspace.judge_adapter as JudgeSource, choices: judgeChoices(!!env.BROX_MCP_TOKEN), campaigns: campaigns.filter((c) => !["planning", "plan_ready"].includes(c.status)).map((c) => ({ id: c.id, name: c.name })),
      imports: imports.map((s) => { const items = asObject(s.result).items; return { id: s.id, campaignName: campaigns.find((c) => c.id === s.campaign_id)?.name ?? "A campaign", at: s.completed_at ?? s.created_at, items: Array.isArray(items) ? items.length : 0 }; }),
    },
    preferences: preferencesOf(workspace), emailReady: !!env.RESEND_API_KEY && !!env.RESEND_FROM, workspaces: mine.map((m) => ({ id: m.workspaces.id, name: m.workspaces.name, role: m.role as Role, current: m.workspaces.id === workspace.id })),
    choices: { currencies, timeZones: timeZoneChoices() },
  };
}

/** `live` is only offered when this app has been given access to a Brox server. */
export const judgeChoices = (live: boolean): SettingsScreen["judge"]["choices"] => [
  { key: "simulated", label: "Built-in test audience", description: "A simulated group of buyers. Free, quick and good enough to compare ideas. It is not a survey of real people." },
  { key: "brox_demo_import", label: "Results file from Brox", description: "Run the test with Brox yourself and upload the file. New campaigns are made without an audience test until you do." },
  ...(live ? [{ key: "brox_live" as const, label: "Brox, connected", description: "Every campaign asks Brox for an audience test by itself." }] : []),
];
