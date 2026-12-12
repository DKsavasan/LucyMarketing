import type { AdCopy, AdFormat, AdsMode, AspectRatio, AudienceTargeting, BreakdownRow, EntityLevel, Goal, MetricMapRow, NormalisedRow, PlainStatus, Platform, ReportRequest } from "@marketone/core";

export interface Connection {
  id: string; workspaceId: string; platform: Platform; mode: AdsMode; accountId: string; accountName: string; currency: string; timezone: string;
  pixelId: string | null; pixelStatus: string | null; profileId: string | null; profileName: string | null; extra: Record<string, unknown>; scopes: string[]; connectionExpiresAt: string | null;
}
export type ConnectionDraft = Omit<Connection, "id" | "workspaceId"> & { token: string; tokenExpiresAt: string | null };

/** goal_platforms row, passed in so connectors never hardcode objective names. */
export interface GoalMapping { objective: string; optimization: string; billingEvent: string | null; resultEvent: string | null; needsPixel: boolean; needsApp: boolean; params: Record<string, unknown> }

export interface MediaFile { assetId: string; kind: "image" | "video" | "poster"; aspect: AspectRatio; url: string; width: number; height: number; durationSeconds: number | null; mime: string; bytes: number | null }
export interface LaunchAd { adId: string; name: string; format: AdFormat; copy: AdCopy; media: MediaFile[]; link: string; aiGenerated: boolean }
export interface LaunchGroup { groupId: string; name: string; targeting: AudienceTargeting; dailyBudget: number; ads: LaunchAd[] }
/** One campaign on one platform, already in the ad account's currency. */
export interface LaunchSpec {
  campaignId: string; runId: string; platform: Platform; name: string; goal: Goal; mapping: GoalMapping; connection: Connection; brandName: string;
  startsAt: string; endsAt: string; groups: LaunchGroup[]; specialCategories: string[]; specialCategoryLimits: Record<string, unknown>; advanced: Record<string, unknown>;
  advertiserLegalName: string | null; appIds: { ios: string | null; android: string | null };
}

export type StepKind = "campaign" | "group" | "media" | "creative" | "ad" | "activate";
/** One API call. `{{ref:key}}` inside url or body is replaced with an earlier step's external ID just before sending. */
export interface PlannedRequest {
  key: string; kind: StepKind; label: string; level: EntityLevel | null; groupId: string | null; adId: string | null;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; url: string; contentType: "application/json" | "application/x-www-form-urlencoded" | "multipart/form-data"; body: unknown; dependsOn: string[];
}
export interface SentRequest { method: string; url: string; body: unknown }
export interface StepResult { ok: boolean; externalId: string | null; parentExternalId: string | null; relatedIds: Record<string, string>; request: SentRequest; response: unknown; platformStatus: string | null; plainStatus: PlainStatus | null; error: PlatformError | null }
export interface PlatformError { code: string; raw: unknown; plain: string; retryable: boolean; userAction: "retry" | "reconnect" | "fix_ad" | "fix_account" | null }

export interface RuleRow { ruleKey: string; level: "connection" | "campaign" | "group" | "ad" | "asset"; goal: Goal | null; kind: string; field: string; params: Record<string, unknown>; fix: string; severity: "block" | "warn"; message: string; question: string | null; effectiveFrom: string | null; verified: boolean }
export interface RuleIssue { ruleKey: string; platform: Platform; level: string; field: string; severity: "block" | "warn"; message: string; question: string | null; fix: string; groupId: string | null; adId: string | null; actual: string | number | null; limit: string | number | null; params: Record<string, unknown> }

export interface EntityStatus { externalId: string; level: EntityLevel; platformStatus: Record<string, unknown>; statusWord: string; plainStatus: PlainStatus; reviewReason: string | null }
export interface RawReport { platform: Platform; apiVersion: string; request: SentRequest; response: unknown; level: EntityLevel; granularity: "day" | "hour" | "total"; breakdown: string | null; attribution: string; currency: string; fetchedAt: string }

export interface DemoConnectInput { workspaceName: string; brandName: string; currency: string; timezone: string; seed: number }

/** Same interface in demo and live mode. Validate, buildRequests and normalise are real code in both; only the transport differs. */
export interface AdConnector {
  readonly platform: Platform; readonly mode: AdsMode; readonly apiVersion: string;
  connect(i: DemoConnectInput | { code: string; redirectUri: string }): Promise<ConnectionDraft>;
  refreshToken(c: Connection): Promise<{ token: string; expiresAt: string | null }>;
  listAccounts(c: Connection): Promise<{ id: string; name: string; currency: string; timezone: string }[]>;
  validate(spec: LaunchSpec, rules: RuleRow[]): RuleIssue[];
  buildRequests(spec: LaunchSpec): PlannedRequest[];
  /** Sends one planned request with refs filled from earlier results. Everything is created paused. */
  create(step: PlannedRequest, refs: Record<string, string>, spec: LaunchSpec): Promise<StepResult>;
  activate(spec: LaunchSpec, entities: { level: EntityLevel; externalId: string }[]): Promise<StepResult[]>;
  pause(c: Connection, entity: { level: EntityLevel; externalId: string; parentExternalId: string | null }): Promise<StepResult>;
  resume(c: Connection, entity: { level: EntityLevel; externalId: string; parentExternalId: string | null }): Promise<StepResult>;
  update(c: Connection, entity: { level: EntityLevel; externalId: string; parentExternalId: string | null }, change: { dailyBudget?: number; name?: string; endsAt?: string }): Promise<StepResult>;
  syncStatus(c: Connection, entities: { level: EntityLevel; externalId: string }[]): Promise<EntityStatus[]>;
  report(c: Connection, req: ReportRequest): Promise<RawReport[]>;
  normalise(raw: RawReport, map: MetricMapRow[], goal: Goal): { rows: NormalisedRow[]; breakdowns: BreakdownRow[]; reach: { externalId: string; level: EntityLevel; reach: number; impressions: number }[] };
}

/** What the demo transport needs from the app: simulated status and simulated performance. Injected, so this package has no database access. */
export interface DemoBackend {
  now(workspaceId: string): Promise<Date>;
  /** Where each object is in the simulated review. */
  status(workspaceId: string, platform: Platform, externalIds: string[]): Promise<{ externalId: string; level: EntityLevel; phase: "paused" | "submitted" | "in_review" | "learning" | "live" | "rejected" | "ended"; reason: string | null }[]>;
  /** Platform-neutral simulated counts; the connector writes them out in its platform's own report shape. */
  performance(workspaceId: string, platform: Platform, req: ReportRequest): Promise<SimRow[]>;
}
export interface SimRow {
  externalId: string; level: EntityLevel; date: string; hour: number | null; breakdownValue: string | null;
  spend: number; impressions: number; reach: number; clicks: number; linkClicks: number; results: number; resultsFromViews: number; conversionValue: number;
  videoStarts: number; views2s: number; views3s: number; views5s: number; views6s: number; p25: number; p50: number; p75: number; p100: number; watchSeconds: number;
  likes: number; comments: number; shares: number; saves: number; follows: number; landingPageViews: number; addToCarts: number; isVideo: boolean;
}
