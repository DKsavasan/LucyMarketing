import { z } from "zod";
import { AdFormat, AdTraits, Goal, INSIGHT_PARAMS, MetricKey, MetricMapRow, ModelRegistryRow, Platform, RuleField, RuleFix, RuleParams, type InsightKind } from "@marketone/core";
import { parseField } from "@marketone/connectors";
import { LEARNING_PARAMS, type LearningKey } from "@/server/learning/params.ts";

const key = z.string().trim().regex(/^[a-z][a-z0-9_]{1,60}$/, { error: "Use small letters, numbers and underscores." });
const text = (max: number) => z.string().trim().min(1, { error: "This cannot be empty." }).max(max);
const day = z.iso.date({ error: "Use a date such as 2026-01-31." });
const link = z.url({ protocol: /^https?$/, error: "Enter a full web address." }).nullable();
const object = z.record(z.string(), z.unknown());

/** A second look at a row as a whole. The message is shown next to the field named by the path. */
type Issue = { path: string; message: string };
const issues = (e: z.ZodError, at: string): Issue[] => e.issues.map((i) => ({ path: [at, ...i.path.map(String)].join("."), message: i.message }));
const broken = (pattern: string, flags = "u") => { try { new RegExp(pattern, flags); return null; } catch { return "This is not a valid pattern."; } };

const readable = (source: string) => { try { parseField(source); return true; } catch { return false; } };

const platformRules = z.object({
  platform: Platform, api_version: text(20), rule_key: key, level: z.enum(["connection", "campaign", "group", "ad", "asset"]), goal: Goal.nullable(), kind: z.enum(RuleParams.options.map((o) => o.shape.kind.value) as [string, ...string[]]), field: RuleField, params: object,
  fix: RuleFix, severity: z.enum(["block", "warn"]), message: text(400), question: z.string().trim().max(400).nullable(), effective_from: day.nullable(), verified: z.boolean(), source_url: link, checked_at: day, enabled: z.boolean(),
});
const modelRegistry = z.object({
  task: ModelRegistryRow.shape.task, provider: z.enum(["anthropic", "openai", "google", "fal", "memory"]), model_id: text(160), params: object, price: ModelRegistryRow.shape.price, fallback_provider: z.enum(["anthropic", "openai", "google", "fal"]).nullable(), fallback_model_id: z.string().trim().max(160).nullable(), fallback_params: object.nullable(),
  enabled: z.boolean(), checked_at: day,
});
const frameworks = z.object({
  key, name: text(80), description: text(600), when_to_use: text(600), slots: z.array(z.object({ key, ask: text(300), source: z.enum(["fact", "phrase", "objection", "product", "number"]), required: z.boolean() })).min(1).max(10),
  hook_types: z.array(AdTraits.shape.hookType).min(1), best_goals: z.array(Goal), best_platforms: z.array(Platform), example: z.string().trim().max(1500).nullable(), enabled: z.boolean(),
});
const playbooks = z.object({
  key, label: text(80), match: z.object({ businessModel: z.array(z.string()).optional(), goals: z.array(Goal).optional(), stage: z.array(z.string()).optional() }).strict(),
  angles: z.array(z.object({ key, label: text(120), idea: text(500), goals: z.array(Goal), needs: z.string().max(300) })).min(1), formats: z.partialRecord(Platform, z.array(AdFormat)), proof_to_find: z.array(text(300)), pitfalls: z.array(text(400)),
  seasonality: z.array(z.object({ when: text(120), why: text(400), months: z.array(z.number().int().min(1).max(12)).optional() })), enabled: z.boolean(),
});
const benchmarks = z.object({
  platform: Platform, industry: z.string().trim().min(1).max(60), goal: Goal.nullable(), country: z.string().regex(/^([A-Z]{2}|all)$/, { error: "Use a two-letter country code, or all." }),
  metric: z.enum(["cpm", "ctr", "cpc", "conversion_rate", "cost_per_result", "hook_rate", "completion_rate", "frequency", "aov"]), low: z.number().nonnegative().nullable(), mid: z.number().positive(), high: z.number().nonnegative().nullable(), unit: z.enum(["usd", "percent", "ratio"]), currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  derived: z.boolean(), derivation: z.string().trim().max(600).nullable(), source: text(400), source_url: z.url({ protocol: /^https?$/, error: "Enter a full web address." }), published_on: day, checked_at: day,
});
const insightRules = z.object({ kind: z.enum(Object.keys(INSIGHT_PARAMS) as [InsightKind, ...InsightKind[]]), label: text(80), params: object, enabled: z.boolean(), sort: z.number().int().min(0).max(100) });
const metricMap = z.object({ platform: Platform, api_version: text(20), goal: Goal.nullable(), source_field: MetricMapRow.shape.sourceField.trim().min(1).max(300), target_field: z.string().trim(), divisor: z.number().positive(), verified: z.boolean(), note: z.string().trim().max(400).nullable(), source_url: link, checked_at: day.nullable() });
const bannedPhrases = z.object({ phrase: text(1000), kind: z.enum(["phrase", "pattern"]), scope: z.enum(["generic", "policy", "visual"]), reason: z.string().trim().max(300).nullable() });
const learningRules = z.object({ key: z.enum(Object.keys(LEARNING_PARAMS) as [LearningKey, ...LearningKey[]]), label: text(120), params: object });

const usd = z.number({ error: "Enter an amount in US dollars." }).min(0, { error: "Enter an amount of 0 or more." }).max(1_000_000);
const spendingLimits = z.object({ key: z.enum(["site"]), daily_cap_usd: usd, new_workspace_month_usd: usd, max_workspace_month_usd: usd });
const servicePrices = z.object({ vendor: z.enum(["firecrawl", "pano", "memory", "brox"]), unit: text(60), usd, note: z.string().trim().max(300).nullable(), checked_at: day });

export interface AdminTable { label: string; about: string; row: z.ZodObject; /** Columns that name a row. */ id: string[]; order: string[]; add: boolean; remove: boolean; check?: (row: never) => Issue[] }
const define = <S extends z.ZodObject>(t: Omit<AdminTable, "row" | "check"> & { row: S; check?: (row: z.infer<S>) => Issue[] }): AdminTable => t as unknown as AdminTable;

/** Every table an admin can edit, with the shape a row must have before it is saved. */
export const ADMIN_TABLES = {
  platform_rules: define({
    label: "Platform limits", about: "What each platform accepts, and what the app does when an ad does not fit.", row: platformRules, id: ["id"], order: ["platform", "rule_key"], add: true, remove: true,
    check: (r) => { const p = RuleParams.safeParse({ ...r.params, kind: r.kind }); if (!p.success) return issues(p.error, "params"); const bad = p.data.kind === "forbid_pattern" ? broken(p.data.pattern, p.data.flags) : null; return bad ? [{ path: "params.pattern", message: bad }] : []; },
  }),
  model_registry: define({
    label: "Models", about: "Which model does each job, what it costs, and what to use when it fails.", row: modelRegistry, id: ["task"], order: ["task"], add: false, remove: false,
    check: (r) => (!!r.fallback_provider !== !!r.fallback_model_id ? [{ path: "fallback_model_id", message: "Give both a service and a model to fall back to, or neither." }] : []),
  }),
  frameworks: define({ label: "Copy frameworks", about: "The ways an ad can be built, and what each one needs.", row: frameworks, id: ["key"], order: ["name"], add: true, remove: false, check: (r) => (new Set(r.slots.map((s) => s.key)).size < r.slots.length ? [{ path: "slots", message: "Two parts have the same key." }] : []) }),
  playbooks: define({ label: "Playbooks", about: "What works for each kind of business and goal.", row: playbooks, id: ["key"], order: ["label"], add: true, remove: false }),
  banned_phrases: define({ label: "Banned phrases", about: "Words no ad may use, in every workspace.", row: bannedPhrases, id: ["id"], order: ["phrase"], add: true, remove: true, check: (r) => { const bad = r.kind === "pattern" ? broken(r.phrase, "iu") : null; return bad ? [{ path: "phrase", message: bad }] : []; } }),
  benchmarks: define({
    label: "Benchmarks", about: "Published figures that say what is normal. Rates are fractions: 0.012 is 1.2%.", row: benchmarks, id: ["id"], order: ["platform", "metric", "industry"], add: true, remove: true,
    check: (r) => [
      ...(r.low !== null && r.low > r.mid ? [{ path: "low", message: "The low figure is above the middle one." }] : []), ...(r.high !== null && r.high < r.mid ? [{ path: "high", message: "The high figure is below the middle one." }] : []),
      ...(r.unit === "percent" && r.mid > 1 ? [{ path: "mid", message: "Write rates as fractions: 0.012 for 1.2%." }] : []), ...((r.unit === "usd") !== (r.currency !== null) ? [{ path: "currency", message: "Amounts of money need a currency, and nothing else does." }] : []),
    ],
  }),
  insight_rules: define({ label: "Insight rules", about: "When the app points something out on the results screen.", row: insightRules, id: ["kind"], order: ["sort"], add: false, remove: false, check: (r) => { const p = INSIGHT_PARAMS[r.kind].safeParse(r.params); return p.success ? [] : issues(p.error, "params"); } }),
  metric_map: define({
    label: "Metric names", about: "Where each number is found in a platform's answer.", row: metricMap, id: ["id"], order: ["platform", "target_field"], add: true, remove: true,
    check: (r) => [
      ...(MetricKey.safeParse(r.target_field).success || /^extras\.[a-z0-9_]+$/.test(r.target_field) ? [] : [{ path: "target_field", message: "Use one of the app's metrics, or extras.something." }]),
      ...(readable(r.source_field) ? [] : [{ path: "source_field", message: "We cannot read this path. Copy the form of another row." }]),
    ],
  }),
  learning_rules: define({ label: "Learning rules", about: "When a result becomes a lesson, and what the planner is reminded of.", row: learningRules, id: ["key"], order: ["key"], add: false, remove: false, check: (r) => { const p = LEARNING_PARAMS[r.key].safeParse(r.params); return p.success ? [] : issues(p.error, "params"); } }),
  spending_limits: define({
    label: "Spending limits", about: "What the whole site may spend on paid services in a day, and what a workspace may spend in a month. Days are counted in UTC.", row: spendingLimits, id: ["key"], order: ["key"], add: false, remove: false,
    check: (r) => (r.new_workspace_month_usd > r.max_workspace_month_usd ? [{ path: "new_workspace_month_usd", message: "A new workspace cannot start with more than the most a workspace may spend." }] : []),
  }),
  service_prices: define({ label: "Service prices", about: "What one unit costs at services that do not report a price, such as reading a page. Counted towards the limits.", row: servicePrices, id: ["vendor", "unit"], order: ["vendor", "unit"], add: true, remove: true }),
} satisfies Record<string, AdminTable>;
export type AdminTableName = keyof typeof ADMIN_TABLES;
export const AdminTableName = z.enum(Object.keys(ADMIN_TABLES) as [AdminTableName, ...AdminTableName[]]);

/** Checks a whole row. Returns the cleaned row, or what is wrong with it and where. */
export function checkRow(name: AdminTableName, values: unknown): { ok: true; row: Record<string, unknown> } | { ok: false; issues: Issue[] } {
  const t: AdminTable = ADMIN_TABLES[name], parsed = t.row.strict().safeParse(values);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => ({ path: i.path.map(String).join(".") || (i.code === "unrecognized_keys" ? i.keys[0] ?? "" : ""), message: i.message })) };
  const found = t.check?.(parsed.data as never) ?? [];
  return found.length ? { ok: false, issues: found } : { ok: true, row: parsed.data };
}
