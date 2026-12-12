import type { z } from "zod";
import type { AdsMode, EventData, EventName, MemoryKind, MetricMapRow, Platform } from "@marketone/core";
import type { Db, Json, Row } from "@marketone/core/db";
import type { Integrations } from "@marketone/integrations";
import type { AdConnector, Connection, GoalMapping, RuleRow } from "@marketone/connectors";

/**
 * What every server module in this app exports. The modules named in each interface implement it; pipelines and screens
 * import the functions from those modules, never from here (types only).
 */
export type Role = "owner" | "admin" | "editor" | "viewer";
export interface WorkspaceAccess { user: { id: string; email: string }; workspace: Row<"workspaces">; role: Role; brand: Row<"brands"> | null }

/** "@/server/db" */
export interface DbModule {
  /** Service role: full access. Only after an access check, or inside a background job. */
  serviceDb(): Db;
  /** The signed-in user's client; row-level security applies. */
  userDb(): Promise<Db>;
}
/** "@/server/access". Each one redirects to /signin when signed out and throws NotFound when the row is in another workspace. */
export interface AccessModule {
  requireUser(): Promise<{ id: string; email: string }>;
  requireWorkspace(minRole?: Role): Promise<WorkspaceAccess>;
  requireCampaign(campaignId: string, minRole?: Role): Promise<WorkspaceAccess & { campaign: Row<"campaigns"> }>;
  requireAd(adId: string, minRole?: Role): Promise<WorkspaceAccess & { ad: Row<"ads"> }>;
  requireAdmin(): Promise<{ id: string; email: string }>;
}
/** "@/server/action" */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: { message: string; field?: string } };
export interface ActionModule {
  /** Wraps a server action: checks the input, the workspace and role, writes the audit log, and turns errors into plain messages. */
  action<S extends z.ZodType, T>(o: { name: string; input: S; minRole?: Role; limit?: { max: number; seconds: number } }, run: (input: z.infer<S>, ctx: WorkspaceAccess & { db: Db }) => Promise<T>): (input: z.input<S>) => Promise<ActionResult<T>>;
  /** Throw inside an action to show this exact message. */
  UserError: new (message: string, field?: string) => Error;
}
/** "@/server/integrations" */
export interface IntegrationsModule { integrationsFor(workspaceId: string): Promise<Integrations>; missingKeys(): string[] }
/** "@/server/connectors" */
export interface ConnectorsModule {
  modeFor(workspace: Row<"workspaces">, platform: Platform): AdsMode;
  connectorFor(workspaceId: string, platform: Platform): Promise<AdConnector>;
  connectionsFor(workspaceId: string): Promise<(Connection & { status: string; row: Row<"ad_connections"> })[]>;
  toConnection(row: Row<"ad_connections">): Connection;
  rulesFor(platform: Platform): Promise<RuleRow[]>;
  metricMapFor(platform: Platform): Promise<MetricMapRow[]>;
  goalMapping(goal: string, platform: Platform): Promise<GoalMapping>;
}
/** "@/server/media". Paths start with the workspace id; the bucket is private. */
export interface MediaModule {
  putMedia(i: { workspaceId: string; brandId: string; folder: string; bytes: Uint8Array; mime: string; name?: string }): Promise<{ path: string }>;
  getMedia(path: string): Promise<{ bytes: Uint8Array; mime: string }>;
  signedUrl(path: string | null, seconds?: number): Promise<string | null>;
  signedUrls(paths: (string | null)[], seconds?: number): Promise<Record<string, string>>;
}
/** "@/server/progress". Upserts nothing: every call appends an event the screen follows live. */
export interface ProgressModule { progress(i: { workspaceId: string; subject: { type: "brand" | "campaign" | "ad" | "demo"; id: string }; step: string; label: string; status?: "running" | "done" | "failed" | "info"; detail?: Json }): Promise<void> }
/** "@/server/outbox". Sends "memory/outbox.added" after inserting; the same key twice is a no-op. */
export interface OutboxModule { enqueueMemory(rows: { workspaceId: string; kind: MemoryKind; payload: unknown; idempotencyKey: string }[]): Promise<void> }
/** "@/server/audit" and "@/server/notify" */
export interface AuditModule { audit(i: { workspaceId: string; actorId?: string | null; actor?: "user" | "autopilot" | "system"; action: string; targetType?: string; targetId?: string; detail?: Json }): Promise<void> }
export interface NotifyModule { notify(i: { workspaceId: string; kind: string; title: string; body?: string; href?: string; dedupeKey?: string; email?: boolean }): Promise<void> }
/** "@/server/clock". The demo clock when the workspace runs on demo data, otherwise the real time. */
export interface ClockModule { workspaceNow(workspaceId: string): Promise<Date>; sourceFor(workspaceId: string): Promise<"demo" | "live"> }
/** "@/server/limits" */
export interface LimitsModule { rateLimit(key: string, max: number, seconds: number): Promise<{ allowed: boolean; retryAfter: number }> }
/** "@/inngest/client" also exports the configured `inngest` instance. */
export interface InngestModule { send<N extends EventName>(name: N, data: EventData<N>, opts?: { id?: string }): Promise<void> }
