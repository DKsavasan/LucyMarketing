import "server-only";
import { PLATFORMS, type AdsMode, type Goal, type MetricMapRow, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { createConnector, type AdConnector, type Connection, type GoalMapping, type RuleRow } from "@marketone/connectors";
import { serverEnv } from "@/env.ts";
import { must, serviceDb } from "./db.ts";
import { createDemoBackend } from "./demo-backend.ts";
import { cached } from "./reference.ts";

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The platform's own setting wins, then the workspace's, then the environment. Anything unclear means demo. */
export function modeFor(workspace: Row<"workspaces">, platform: Platform): AdsMode {
  const choice = asObject(workspace.platform_modes)[platform] ?? workspace.ads_mode ?? serverEnv().ADS_MODE;
  return choice === "live" ? "live" : "demo";
}

export async function connectorFor(workspaceId: string, platform: Platform): Promise<AdConnector> {
  const workspace = must(await serviceDb().from("workspaces").select("*").eq("id", workspaceId).maybeSingle());
  return createConnector(platform, modeFor(workspace, platform), { backend: createDemoBackend(), facts: await factsFor(platform) });
}

/** What the platforms table knows about a platform, which wins over the connector's own defaults. */
function factsFor(platform: Platform) {
  return cached(`platform-facts:${platform}`, async () => {
    const r = must(await serviceDb().from("platforms").select("correction_window_days, connection_lasts_days, default_attribution").eq("key", platform).maybeSingle());
    return { correctionWindowDays: r.correction_window_days, connectionLastsDays: r.connection_lasts_days, defaultAttribution: r.default_attribution };
  });
}

export function toConnection(row: Row<"ad_connections">): Connection {
  return {
    id: row.id, workspaceId: row.workspace_id, platform: row.platform as Platform, mode: row.mode as AdsMode, accountId: row.external_account_id, accountName: row.account_name,
    currency: row.currency, timezone: row.timezone, pixelId: row.pixel_id, pixelStatus: row.pixel_status, profileId: row.profile_id, profileName: row.profile_name,
    extra: asObject(row.extra), scopes: row.scopes, connectionExpiresAt: row.connection_expires_at,
  };
}

/** The account in use for each platform: the one that matches the platform's current mode and has not been disconnected. */
export async function connectionsFor(workspaceId: string): Promise<(Connection & { status: string; row: Row<"ad_connections"> })[]> {
  const db = serviceDb();
  const [workspace, rows] = await Promise.all([
    db.from("workspaces").select("*").eq("id", workspaceId).maybeSingle().then(must),
    db.from("ad_connections").select("*").eq("workspace_id", workspaceId).neq("status", "disconnected").order("connected_at").then(must),
  ]);
  return rows
    .filter((row) => (PLATFORMS as readonly string[]).includes(row.platform) && row.mode === modeFor(workspace, row.platform as Platform))
    .map((row) => ({ ...toConnection(row), status: row.status, row }));
}

/** Enabled rows only. `effectiveFrom` is kept so a rule that starts later can be skipped until then. */
export function rulesFor(platform: Platform): Promise<RuleRow[]> {
  return cached(`rules:${platform}`, async () => {
    const rows = must(await serviceDb().from("platform_rules").select("*").eq("platform", platform).eq("enabled", true).order("rule_key"));
    return rows.map((r) => ({
      ruleKey: r.rule_key, level: r.level as RuleRow["level"], goal: r.goal as Goal | null, kind: r.kind, field: r.field, params: asObject(r.params), fix: r.fix,
      severity: r.severity as RuleRow["severity"], message: r.message, question: r.question, effectiveFrom: r.effective_from, verified: r.verified,
    }));
  });
}

/** Every version of the map: a stored report is read with the rows of the version it came from. */
export function metricMapFor(platform: Platform): Promise<MetricMapRow[]> {
  return cached(`metric-map:${platform}`, async () => {
    const rows = must(await serviceDb().from("metric_map").select("*").eq("platform", platform).order("target_field"));
    return rows.map((r) => ({ platform, apiVersion: r.api_version, goal: r.goal as Goal | null, sourceField: r.source_field, targetField: r.target_field, divisor: Number(r.divisor), verified: r.verified }));
  });
}

export function goalMapping(goal: string, platform: Platform): Promise<GoalMapping> {
  return cached(`goal:${goal}:${platform}`, async () => {
    const r = must(await serviceDb().from("goal_platforms").select("*").eq("goal", goal).eq("platform", platform).maybeSingle());
    return { objective: r.objective, optimization: r.optimization, billingEvent: r.billing_event, resultEvent: r.result_event, needsPixel: r.needs_pixel, needsApp: r.needs_app, params: asObject(r.params) };
  });
}
