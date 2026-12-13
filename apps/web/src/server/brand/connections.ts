import "server-only";
import { PLATFORMS, type AdsMode, type Platform } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import type { RuleRow } from "@marketone/connectors";
import { connectorFor, modeFor, rulesFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { cached } from "@/server/reference.ts";
import { platformRows } from "./budgets.ts";
import { goalOf, recommendPlatforms, type Recommendation } from "./recommend.ts";
import { asJson } from "./store.ts";

/** Plain data for the connection screens. Tokens and internal ids of where they are kept never leave the server. */
export interface SetupQuestion { key: string; question: string; help: string | null; options: { value: string; label: string }[]; answer: string | null }
export interface SetupStep { key: string; title: string; detail: string; where: string | null; url: string | null; needs: string; done: boolean }
export interface Issue { key: string; severity: "block" | "warn"; message: string; question: string | null; fix: "reconnect" | "profile" | "pixel" | "page" | "instagram" | "payment" | "other" }
export interface AccountView {
  id: string; accountId: string; accountName: string; currency: string; timezone: string; profile: { id: string; name: string | null } | null; pixel: { id: string; status: string | null } | null;
  /** What was found after signing in, as label and value, such as the page, the Instagram account and the payment method. */
  found: { key: ConnectionField; label: string; value: string | null; choices: { id: string; name: string }[] }[];
  connectedAt: string; expiresAt: string | null; daysLeft: number | null; lastCheckedAt: string | null;
}
export interface ConnectionCard {
  platform: Platform; name: string; color: string; character: string; mode: AdsMode; state: "not_connected" | "connected" | "expiring" | "expired" | "error";
  account: AccountView | null; issues: Issue[]; recommendation: Recommendation; skipped: boolean; reconnectEveryDays: number | null;
  setup: { minutes: number; done: number; total: number } | null;
}
export interface SetupGuide { platform: Platform; name: string; intro: string; minutes: number; questions: SetupQuestion[]; steps: SetupStep[]; gotchas: { title: string; detail: string }[]; permissions: string[]; checkedAt: string; done: number; total: number; skipped: boolean }

export type ConnectionField = "profileId" | "pixelId" | "pageId" | "instagramId" | "fundingSourceId";
const FIELDS: Record<ConnectionField, { label: string; fix: Issue["fix"] }> = {
  pageId: { label: "Page", fix: "page" }, profileId: { label: "Profile", fix: "profile" }, instagramId: { label: "Instagram account", fix: "instagram" }, pixelId: { label: "Pixel", fix: "pixel" }, fundingSourceId: { label: "Payment method", fix: "payment" },
};
const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : typeof v === "number" ? String(v) : null);
const objects = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asObject) : []);
const DAY = 86_400_000;

export const isPlatform = (v: string): v is Platform => (PLATFORMS as readonly string[]).includes(v);

type Guide = Row<"setup_guides">;
interface RawStep { key: string; title: string; detail: string; where?: string | null; url?: string | null; needs?: string | null; applies_if?: unknown }
const guides = () => cached("brand:guides", async () => new Map(must(await serviceDb().from("setup_guides").select("*")).map((g) => [g.platform, g])));
const rawSteps = (g: Guide): RawStep[] => (Array.isArray(g.steps) ? (g.steps as unknown as RawStep[]) : []);

/** A step without a condition always applies. Until a question is answered, the steps that hang on it stay visible. */
export function applies(condition: unknown, answers: Record<string, unknown>): boolean {
  if (condition === null || condition === undefined || condition === true) return true;
  if (Array.isArray(condition)) return condition.length === 0 || condition.some((c) => applies(c, answers));
  return Object.entries(asObject(condition)).every(([key, wanted]) => {
    const answer = answers[key];
    if (answer === undefined || answer === null || answer === "") return true;
    const given = (Array.isArray(answer) ? answer : [answer]).map(String);
    return (Array.isArray(wanted) ? wanted : [wanted]).some((w) => given.includes(String(w)));
  });
}

const progressRows = async (workspaceId: string) => new Map(must(await serviceDb().from("setup_progress").select("*").eq("workspace_id", workspaceId)).map((p) => [p.platform, p]));

function guideView(g: Guide, name: string, saved: Row<"setup_progress"> | undefined, goal: string): SetupGuide {
  const answers: Record<string, unknown> = { ...asObject(saved?.answers), goals: [goal] }, done = new Set(saved?.done_steps ?? []);
  const steps = rawSteps(g).filter((s) => applies(s.applies_if, answers)).map((s): SetupStep => ({ key: s.key, title: s.title, detail: s.detail, where: s.where ?? null, url: s.url && /^https:\/\//.test(s.url) ? s.url : null, needs: s.needs ?? "none", done: done.has(s.key) }));
  const questions = objects(g.questions).map((q): SetupQuestion => {
    const key = str(q.key) ?? "";
    const options = objects(q.options).flatMap((o) => { const value = str(o.value); return value ? [{ value, label: str(o.label) ?? value }] : []; });
    return { key, question: str(q.question) ?? "", help: str(q.help), options, answer: str(answers[key]) };
  });
  return {
    platform: g.platform as Platform, name, intro: g.intro, minutes: g.minutes, questions, steps, gotchas: objects(g.gotchas).map((x) => ({ title: str(x.title) ?? "", detail: str(x.detail) ?? "" })), permissions: objects(g.permissions).flatMap((x) => str(x.plain) ?? []), checkedAt: g.checked_at,
    done: steps.filter((s) => s.done).length, total: steps.length, skipped: saved?.skipped ?? false,
  };
}

const valueOf = (row: Row<"ad_connections">, field: string): unknown => {
  const extra = asObject(row.extra);
  switch (field) {
    case "connection.pixelId": return row.pixel_id;
    case "connection.profileId": return row.profile_id;
    case "connection.pageId": return extra.pageId ?? row.profile_id;
    case "connection.instagramId": return extra.instagramId;
    case "connection.fundingSourceId": return extra.fundingSourceId;
    case "connection.status": return row.status;
    case "connection.scopes": return row.scopes.length ? row.scopes : null;
    default: return undefined;
  }
};

/** What stops or weakens publishing on this account, from the connection rows in platform_rules. */
export function healthOf(row: Row<"ad_connections">, rules: RuleRow[], goal: string, today: string): Issue[] {
  const issues = rules.filter((r) => r.level === "connection" && (r.goal === null || r.goal === goal) && (!r.effectiveFrom || r.effectiveFrom <= today)).flatMap((r): Issue[] => {
    const value = valueOf(row, r.field);
    if (value === undefined && !(r.field.endsWith("instagramId") || r.field.endsWith("fundingSourceId"))) return [];
    const allowed = Array.isArray(r.params.values) ? (r.params.values as string[]) : null;
    const fine = r.kind === "one_of" && allowed ? allowed.includes(String(value)) : r.kind === "required" ? value !== null && value !== undefined && value !== "" : true;
    const field = r.field.replace("connection.", "") as ConnectionField;
    return fine ? [] : [{ key: r.ruleKey, severity: r.severity, message: r.message, question: r.question, fix: r.fix === "reconnect" ? "reconnect" : (FIELDS[field]?.fix ?? "other") }];
  });
  if (row.pixel_id && (row.pixel_status === "silent" || row.pixel_status === "missing")) issues.push({ key: "pixel_silent", severity: "warn", message: "The pixel is linked but has not reported any visits yet. Check that it is on the page people go to.", question: null, fix: "pixel" });
  return [...new Map(issues.map((i) => [i.key, i])).values()].sort((a, b) => Number(a.severity === "warn") - Number(b.severity === "warn"));
}

function accountView(row: Row<"ad_connections">, rules: RuleRow[]): AccountView {
  const extra = asObject(row.extra), choices = asObject(extra.choices);
  // Only platforms that ask for a Page have one; elsewhere the profile would show twice
  const matters = (f: ConnectionField) => rules.some((r) => r.field === `connection.${f}`) || (f === "pageId" ? extra.pageId : valueOf(row, `connection.${f}`));
  const named: Record<string, string | null> = { profileId: row.profile_name, pageId: row.profile_name, instagramId: extra.instagramHandle ? `@${String(extra.instagramHandle)}` : null, pixelId: null, fundingSourceId: null };
  return {
    id: row.id, accountId: row.external_account_id, accountName: row.account_name, currency: row.currency, timezone: row.timezone,
    profile: row.profile_id ? { id: row.profile_id, name: row.profile_name } : null, pixel: row.pixel_id ? { id: row.pixel_id, status: row.pixel_status } : null,
    found: (Object.keys(FIELDS) as ConnectionField[]).filter((f) => matters(f) && !(f === "profileId" && extra.pageId && extra.pageId === row.profile_id)).map((f) => {
      const id = str(valueOf(row, `connection.${f}`));
      const given = (Array.isArray(choices[f]) ? (choices[f] as unknown[]) : []).map(asObject).flatMap((c) => (str(c.id) ? [{ id: str(c.id)!, name: str(c.name) ?? str(c.id)! }] : []));
      return { key: f, label: FIELDS[f].label, value: named[f] ?? id, choices: given.length ? given : id ? [{ id, name: named[f] ?? id }] : [] };
    }),
    connectedAt: row.connected_at, expiresAt: row.connection_expires_at, daysLeft: row.connection_expires_at ? Math.max(0, Math.ceil((Date.parse(row.connection_expires_at) - Date.now()) / DAY)) : null, lastCheckedAt: row.last_checked_at,
  };
}

const stateOf = (row: Row<"ad_connections"> | undefined): ConnectionCard["state"] => {
  if (!row) return "not_connected";
  if (row.status === "error" || row.status === "expired") return row.status;
  const left = row.connection_expires_at ? Date.parse(row.connection_expires_at) - Date.now() : Infinity;
  return left <= 0 ? "expired" : row.status === "expiring" ? "expiring" : "connected";
};

export async function connectionCards(workspace: Row<"workspaces">, brand: Row<"brands"> | null): Promise<ConnectionCard[]> {
  const [platforms, rows, saved, allGuides, ranked] = await Promise.all([
    platformRows(), serviceDb().from("ad_connections").select("*").eq("workspace_id", workspace.id).neq("status", "disconnected").then(must), progressRows(workspace.id), guides(), recommendPlatforms(brand),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return Promise.all(platforms.filter((p) => isPlatform(p.key)).map(async (p): Promise<ConnectionCard> => {
    const platform = p.key as Platform, mode = modeFor(workspace, platform);
    const row = rows.find((r) => r.platform === platform && r.mode === mode);
    const rules = await rulesFor(platform);
    const g = allGuides.get(platform), guide = g ? guideView(g, p.name, saved.get(platform), goalOf(brand)) : null;
    return {
      platform, name: p.name, color: p.color, character: p.character, mode, state: stateOf(row), account: row ? accountView(row, rules) : null, issues: row ? healthOf(row, rules, goalOf(brand), today) : [],
      recommendation: ranked.find((r) => r.platform === platform)!, skipped: saved.get(platform)?.skipped ?? false, reconnectEveryDays: p.connection_lasts_days, setup: guide ? { minutes: guide.minutes, done: guide.done, total: guide.total } : null,
    };
  }));
}

export async function setupGuide(workspaceId: string, brand: Row<"brands"> | null, platform: Platform): Promise<SetupGuide | null> {
  const [platforms, saved, all] = await Promise.all([platformRows(), progressRows(workspaceId), guides()]);
  const g = all.get(platform);
  return g ? guideView(g, platforms.find((p) => p.key === platform)?.name ?? platform, saved.get(platform), goalOf(brand)) : null;
}

type Progress = { answers?: Record<string, unknown>; done?: { add?: string[]; remove?: string[] }; skipped?: boolean };
export async function saveProgress(workspaceId: string, platform: Platform, change: Progress): Promise<void> {
  const db = serviceDb();
  const g = (await guides()).get(platform);
  const known = new Set(g ? rawSteps(g).map((s) => s.key) : []);
  const had = ok(await db.from("setup_progress").select("*").eq("workspace_id", workspaceId).eq("platform", platform).maybeSingle());
  const done = new Set([...(had?.done_steps ?? []), ...(change.done?.add ?? [])].filter((k) => known.has(k) && !change.done?.remove?.includes(k)));
  ok(await db.from("setup_progress").upsert({
    workspace_id: workspaceId, platform, answers: asJson({ ...asObject(had?.answers), ...change.answers }), done_steps: [...done], skipped: change.skipped ?? had?.skipped ?? false, updated_at: new Date().toISOString(),
  }, { onConflict: "workspace_id,platform" }));
}

/**
 * Signs in to a sample account on one platform. Connecting again gives the same account with a fresh token, so a reconnect
 * keeps every campaign that already belongs to it.
 */
export async function connectDemoAccount(workspace: Row<"workspaces">, brand: Row<"brands"> | null, platform: Platform, userId: string): Promise<Row<"ad_connections">> {
  const db = serviceDb();
  if (modeFor(workspace, platform) !== "demo") throw new UserError("Signing in to a real ad account is not switched on yet. Set this platform to demo to carry on.");
  const connector = await connectorFor(workspace.id, platform);
  const { seed } = must(await db.from("demo_settings").select("seed").eq("workspace_id", workspace.id).maybeSingle());
  const { token, tokenExpiresAt, ...draft } = await connector.connect({ workspaceName: workspace.name, brandName: brand?.name || workspace.name, currency: workspace.currency, timezone: workspace.timezone, seed: Number(seed) });
  const had = ok(await db.from("ad_connections").select("*").eq("workspace_id", workspace.id).eq("platform", platform).eq("mode", "demo").neq("status", "disconnected").maybeSingle());
  const same = ok(await db.from("ad_connections").select("*").eq("workspace_id", workspace.id).eq("platform", platform).eq("mode", "demo").eq("external_account_id", draft.accountId).maybeSingle());
  // One account per platform is in use at a time. The name of the brand may have changed since the last sign-in, so the old account is kept when there is one
  const target = had ?? same;
  const now = new Date().toISOString();
  const fresh = {
    status: "connected", scopes: draft.scopes, token_expires_at: tokenExpiresAt, connection_expires_at: draft.connectionExpiresAt, health: asJson({ checkedAt: now }), connected_by: userId, connected_at: now, last_checked_at: now,
  };
  const row = target
    ? must(await db.from("ad_connections").update({
        ...fresh, pixel_id: target.pixel_id ?? draft.pixelId, pixel_status: target.pixel_status ?? draft.pixelStatus, profile_id: target.profile_id ?? draft.profileId, profile_name: target.profile_name ?? draft.profileName, extra: asJson({ ...draft.extra, ...asObject(target.extra) }),
      }).eq("id", target.id).select("*").single())
    : must(await db.from("ad_connections").insert({
        ...fresh, workspace_id: workspace.id, platform, mode: "demo", external_account_id: draft.accountId, account_name: draft.accountName, currency: draft.currency, timezone: draft.timezone, pixel_id: draft.pixelId, pixel_status: draft.pixelStatus,
        profile_id: draft.profileId, profile_name: draft.profileName, extra: asJson(draft.extra),
      }).select("*").single());
  ok(await db.rpc("store_connection_secret", { p_connection: row.id, p_secret: token }));
  const guide = (await guides()).get(platform);
  // A sample account has everything in place, so each step the person would have done is ticked
  if (guide) await saveProgress(workspace.id, platform, { done: { add: rawSteps(guide).map((s) => s.key) }, skipped: false });
  return row;
}

export async function ownConnection(workspaceId: string, id: string): Promise<Row<"ad_connections">> {
  const row = ok(await serviceDb().from("ad_connections").select("*").eq("id", id).eq("workspace_id", workspaceId).maybeSingle());
  if (!row) throw new UserError("That connection is no longer there. Refresh the page.");
  return row;
}

/** Stops using the account and wipes its token. Past results stay. */
export async function disconnectAccount(row: Row<"ad_connections">): Promise<void> {
  const db = serviceDb();
  ok(await db.from("ad_connections").update({ status: "disconnected", token_expires_at: null, connection_expires_at: null }).eq("id", row.id));
  if (row.vault_secret_id) ok(await db.rpc("store_connection_secret", { p_connection: row.id, p_secret: "removed" }));
}

/** Saves which page, profile, pixel or payment method to use. */
export async function chooseOnAccount(row: Row<"ad_connections">, change: Partial<Record<ConnectionField, string>> & { profileName?: string }): Promise<void> {
  const extra = asObject(row.extra);
  const picks = asObject(extra.choices);
  const nameOf = (field: ConnectionField, id: string) => (Array.isArray(picks[field]) ? (picks[field] as unknown[]) : []).map(asObject).find((c) => str(c.id) === id)?.name;
  const { profileId, pixelId, pageId, instagramId, fundingSourceId, profileName } = change;
  const sameProfile = profileId === undefined || profileId === row.profile_id;
  ok(await serviceDb().from("ad_connections").update({
    ...(profileId ? { profile_id: profileId, profile_name: profileName ?? str(nameOf("profileId", profileId)) ?? (sameProfile ? row.profile_name : null) } : {}),
    ...(pageId ? { profile_id: pageId, profile_name: profileName ?? str(nameOf("pageId", pageId)) ?? (pageId === row.profile_id ? row.profile_name : null) } : {}),
    // A pixel typed in by hand has not been seen working yet
    ...(pixelId ? { pixel_id: pixelId, pixel_status: pixelId === row.pixel_id ? row.pixel_status : "unknown" } : {}),
    extra: { ...extra, ...(pageId ? { pageId } : {}), ...(instagramId ? { instagramId, ...(instagramId === extra.instagramId ? {} : { instagramHandle: null }) } : {}), ...(fundingSourceId ? { fundingSourceId } : {}) } as NonNullable<Json>,
  }).eq("id", row.id));
}
