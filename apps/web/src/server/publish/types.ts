import type { AdFormat, AdsMode, PlainStatus, Platform } from "@marketone/core";

/** One thing the app changed on its own before sending anything, in plain words. `ads` counts how many ads it touched. */
export interface Fix { id: string; platform: Platform; field: string; kind: string; label: string; ads: { id: string; name: string; before: string | null; after: string | null }[]; before: string | null; after: string | null }
export interface QuestionOption { value: string; label: string; detail: string | null }
/** At most one per problem. `input` is set when the answer is typed rather than picked, `href` when it is settled elsewhere in the app. */
export interface Question { id: string; platform: Platform; text: string; detail: string | null; options: QuestionOption[]; input: { kind: "text" | "url"; label: string } | { kind: "countries"; label: string; /** Where this person is, so the likely answer is one press away. */ suggested: string[] } | null; href: { to: string; label: string } | null; ads: string[] }
export interface Note { platform: Platform | null; text: string }

/** One changed value, laid over the saved campaign whenever a launch is built. `groupId` may name one part of a split group. */
export interface Edit { platform: Platform; field: string; groupId: string | null; adId: string | null; value: unknown }
/** Text or files made for a fix, kept so checking again never makes them twice. */
export interface Made { key: string; value: string }

export interface PlatformPlan { platform: Platform; name: string; mode: AdsMode; accountName: string | null; groups: number; ads: number; dailyBudget: number }
/** publish_runs.preflight */
export interface PreflightState {
  /** "added": one more ad for a campaign that is running already. It never touches budgets or other platforms. */
  kind: "launch" | "added";
  checkedAt: string;
  /** How long the rule check itself took, without anything that had to be written or drawn. */
  checkMs: number;
  currency: string; dailyTotal: number; approvedDailyTotal: number;
  platforms: PlatformPlan[]; fixes: Fix[]; questions: Question[]; notes: Note[];
  answers: Record<string, string>;
  excluded: Platform[]; excludedAds: Partial<Record<Platform, string[]>>;
  edits: Edit[]; made: Made[];
  /** Ads a platform takes per group, where a group had to be split. */
  maxAds: Partial<Record<Platform, number>>;
  /** Daily budgets that differ from the saved ones, by group and platform, in the campaign currency. */
  budgets: { groupId: string; platform: Platform; daily: number }[];
  link: string | null; legalName: string | null;
}
/** What the screen gets: the decisions, without the working data behind them. */
export type PreflightResult = Pick<PreflightState, "checkedAt" | "checkMs" | "currency" | "dailyTotal" | "approvedDailyTotal" | "platforms" | "fixes" | "questions" | "notes" | "answers"> & { runId: string; ready: boolean };

export interface Offer { kind: "runner_up" | "fixed_text" | "none"; replacementAdId: string | null; replacementName: string | null; text: string; before: string | null; after: string | null }
/** publish_runs.rejection holds a list of these. */
export interface Rejection { adId: string; platform: Platform; adName: string; reason: string; platformWord: string; offer: Offer; status: "open" | "replacing" | "replaced"; replacedBy: string | null; /** Why the last swap did not work. */ error: string | null; /** When the swap was asked for. */ since?: string }

export interface StepView {
  id: string; seq: number; kind: string; label: string; status: "pending" | "running" | "done" | "failed" | "skipped"; attempt: number;
  platformStatus: string | null; plainStatus: PlainStatus | null; error: string | null; adId: string | null; groupId: string | null; startedAt: string | null; finishedAt: string | null;
  /** Only filled when this person may see API requests. Secrets are hidden. */
  request: { method: string; url: string; body: unknown } | null; response: unknown;
}
export interface AdStatusView { adId: string; name: string; format: AdFormat; platformWord: string | null; plainStatus: PlainStatus; reason: string | null }
/** What the campaign costs without one of its platforms, in its own currency. A total is null when none is set. */
export interface CostWithout { perDay: number; total: number | null; perDayNow: number; totalNow: number | null }
export interface PlatformView {
  platform: Platform; name: string; mode: AdsMode; accountName: string | null; status: "planned" | "publishing" | "in_review" | "live" | "paused" | "failed" | "ended" | "excluded"; plain: string; error: string | null; canRetry: boolean;
  steps: StepView[]; ads: AdStatusView[]; done: number; total: number;
  /** Filled when the campaign can go on without this platform, because nothing runs there. */
  without: CostWithout | null;
}
export interface PublishView {
  campaign: { id: string; name: string; status: string; currency: string; startsOn: string | null; endsOn: string | null; /** At least one of its ads has been live. */ hasRun: boolean };
  run: { id: string; status: string; startedAt: string; finishedAt: string | null } | null;
  preflight: PreflightResult | null; platforms: PlatformView[]; rejections: Rejection[]; showRequests: boolean; canEdit: boolean;
  /** Something is being sent to a platform right now, so the campaign cannot be called off yet. */
  sending: boolean;
}
