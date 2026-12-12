import type { AudienceTargeting } from "../domain/brand.ts";
import type { PlatformCopy } from "../domain/campaign.ts";
import type { AdFormat, Goal, Platform } from "../domain/platforms.ts";
import { AdFormat as AdFormatEnum } from "../domain/platforms.ts";
import type { RuleField, RuleFix } from "../domain/rules.ts";
import { RuleField as RuleFieldEnum, RuleParams } from "../domain/rules.ts";
import { currencyDigits, formatMoney, formatNumber } from "./metrics.ts";
import { graphemeLength, trigramSimilarity } from "./text.ts";

/**
 * Same shape as RuleRow in @marketone/connectors, so those rows can be passed straight in. RuleParams says what params may hold.
 */
export interface EngineRule {
  ruleKey: string; level: string; goal: Goal | null; kind: string; field: string; params: Record<string, unknown>; fix: string;
  severity: "block" | "warn"; message: string; question: string | null; effectiveFrom: string | null;
}

export interface SubjectMedia { assetId: string; kind: "image" | "video" | "poster"; aspect: string; width: number; height: number; durationSeconds?: number | null; mime?: string | null; bytes?: number | null }
export interface SubjectAd { adId: string; name?: string; format: AdFormat; copy: Partial<PlatformCopy> | null; link: string | null; media: SubjectMedia[] }
export interface SubjectGroup { groupId: string; name: string; dailyBudget: number; targeting: Partial<AudienceTargeting>; ads: SubjectAd[] }
/** One campaign on one platform, with that platform's copy already picked and money in the ad account's currency. */
export interface RuleSubject {
  platform: Platform; goal: Goal; currency: string;
  /** The day the campaign is created, YYYY-MM-DD or an ISO time. Rules with a later effective date do not apply yet. */
  asOf: string;
  connection: { pixelId?: string | null; profileId?: string | null; pageId?: string | null; instagramId?: string | null; fundingSourceId?: string | null; status?: string | null; scopes?: string[] | null };
  /** specialCategories: an empty list means the user said none apply; null means nobody has answered yet. */
  campaign: { name: string; specialCategories: string[] | null; advertiserLegalName?: string | null; appId?: string | null; endsAt?: string | null; formats?: AdFormat[] };
  groups: SubjectGroup[];
}

/** Assignable to RuleIssue in @marketone/connectors. `limit` is in the account's currency for money rules. */
export interface EngineIssue {
  ruleKey: string; platform: Platform; level: string; field: string; severity: "block" | "warn"; message: string; question: string | null; fix: string;
  groupId: string | null; adId: string | null; actual: string | number | null; limit: string | number | null; params: Record<string, unknown>;
  /** The files at fault, for media rules. */
  assetIds?: string[];
}

/** How many `to` one `from` buys, or null when there is no rate. */
export type RateFunction = (from: string, to: string) => number | null;
export interface ValidateOptions { rate?: RateFunction; locale?: string }

const MEDIA = "media.";
const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
const isCarousel = (ad: SubjectAd) => ad.format === "carousel";
const files = (ad: SubjectAd, kind?: "image" | "video") => ad.media.filter((m) => (kind ? m.kind === kind : m.kind !== "poster"));

/** One picture cut to three shapes is one item; a carousel counts its cards. */
function mediaCount(ad: SubjectAd): number {
  const perAspect = new Map<string, number>();
  for (const m of files(ad)) perAspect.set(m.aspect, (perAspect.get(m.aspect) ?? 0) + 1);
  return Math.max(0, ...perAspect.values());
}

interface Place { group: SubjectGroup | null; ad: SubjectAd | null }
function places(field: string, s: RuleSubject): Place[] {
  if (field.startsWith("connection.") || field.startsWith("campaign.")) return [{ group: null, ad: null }];
  if (field.startsWith("group.") || field.startsWith("targeting.")) return s.groups.map((group) => ({ group, ad: null }));
  return s.groups.flatMap((group) => group.ads.map((ad) => ({ group, ad })));
}

function read(field: RuleField, s: RuleSubject, p: Place): unknown {
  const [area, key] = field.split(".") as [string, string];
  if (area === "connection") return (s.connection as Record<string, unknown>)[key];
  if (area === "campaign") return key === "formats" ? (s.campaign.formats ?? [...new Set(s.groups.flatMap((g) => g.ads.map((a) => a.format)))]) : (s.campaign as Record<string, unknown>)[key];
  if (area === "group") return key === "adCount" ? p.group?.ads.length : (p.group as unknown as Record<string, unknown>)[key];
  if (area === "targeting") {
    const t = p.group?.targeting ?? {};
    if (key === "age") return [t.ageMin ?? 13, t.ageMax ?? 65] as [number, number];
    return key === "ageMin" ? (t.ageMin ?? 13) : (t as Record<string, unknown>)[key];
  }
  if (area === "copy") return (p.ad?.copy as Record<string, unknown> | null | undefined)?.[key];
  if (field === "ad.link") return p.ad?.link;
  if (field === "ad.format") return p.ad?.format;
  return undefined;
}

/** Whether the user actually narrowed this field, for platforms that cannot do it at all. */
function isSet(field: RuleField, value: unknown): boolean {
  if (field === "targeting.age") { const [min, max] = value as [number, number]; return min > 13 || max < 65; }
  if (field === "targeting.ageMin") return typeof value === "number" && value > 13;
  if (field === "targeting.genders") return Array.isArray(value) && value.length > 0 && !value.includes("all") && new Set(value).size < 2;
  return !isEmpty(value);
}

const mimeKey = (type: string) => { const t = type.toLowerCase().replace(/^.*\//, "").replace(/^\./, ""); return t === "jpg" ? "jpeg" : t === "quicktime" ? "mov" : t; };
const MB = 1024 * 1024;
const openEnded = (age: number) => (age >= 65 ? 65 : age);

interface Finding { actual: string | number | null; limit: string | number | null; assetIds?: string[] }

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60]/gu;

function checkText(p: RuleParams, text: string): Finding | null {
  switch (p.kind) {
    case "max_length": { const n = graphemeLength(text) + (p.cjk_counts_double ? (text.match(WIDE) ?? []).length : 0); return n > p.max ? { actual: n, limit: p.max } : null; }
    case "min_length": { const n = graphemeLength(text.trim()); return n < p.min ? { actual: n, limit: p.min } : null; }
    case "forbid_pattern": { const m = new RegExp(p.pattern, p.flags.replace("g", "")).exec(text); return m ? { actual: m[0], limit: p.what } : null; }
    default: return null;
  }
}

function checkMedia(p: RuleParams, field: RuleField, ad: SubjectAd, aspects: readonly string[] | null): Finding | null {
  const list = (found: SubjectMedia[], of: (m: SubjectMedia) => string | number, limit: string | number): Finding | null =>
    found.length ? { actual: of(found[0] as SubjectMedia), limit, assetIds: found.map((m) => m.assetId) } : null;
  const wantsVideo = field === "media.video" || field === "media.duration";
  const wantsImage = field === "media.image";
  if ((wantsVideo && ad.format !== "video") || (wantsImage && ad.format !== "image" && ad.format !== "carousel") || ad.format === "text") return null;
  if (p.kind === "required") return files(ad, wantsVideo ? "video" : wantsImage ? "image" : undefined).length === 0 ? { actual: null, limit: null } : null;
  if (field === "media.count") {
    const n = mediaCount(ad);
    if (p.kind === "max_count" && n > p.max) return { actual: n, limit: p.max };
    if (p.kind === "max_count") return isCarousel(ad) && typeof p.min === "number" && n < p.min ? { actual: n, limit: p.min } : null;
    if (p.kind === "min_count") return n < p.min && (isCarousel(ad) || p.min <= 1) ? { actual: n, limit: p.min } : null;
    return null;
  }
  const all = files(ad, wantsVideo ? "video" : wantsImage ? "image" : undefined);
  if (p.kind === "aspect") return all.length > 0 && !all.some((m) => p.allowed.includes(m.aspect)) ? list(all, (m) => m.aspect, p.preferred) : null;
  // Only files in a shape this platform takes are ever sent, so the others cannot break a rule
  const usable = aspects && all.some((m) => aspects.includes(m.aspect)) ? all.filter((m) => aspects.includes(m.aspect)) : all;
  if (p.kind === "duration") {
    const bad = usable.filter((m) => typeof m.durationSeconds === "number" && (m.durationSeconds < p.min || m.durationSeconds > p.max));
    return list(bad, (m) => m.durationSeconds ?? 0, (bad[0]?.durationSeconds ?? 0) > p.max ? p.max : p.min);
  }
  if (p.kind === "media_size") {
    const small = usable.filter((m) => m.width < p.minWidth || m.height < p.minHeight);
    if (small.length) return list(small, (m) => `${m.width}x${m.height}`, `${p.minWidth}x${p.minHeight}`);
    const heavy = p.maxMb ? usable.filter((m) => typeof m.bytes === "number" && m.bytes > (p.maxMb as number) * MB) : [];
    if (heavy.length) return list(heavy, (m) => Math.round(((m.bytes ?? 0) / MB) * 10) / 10, `${p.maxMb} MB`);
    const types = p.types?.map(mimeKey);
    const wrong = types?.length ? usable.filter((m) => m.mime && !types.includes(mimeKey(m.mime))) : [];
    return list(wrong, (m) => m.mime ?? "", (p.types ?? []).join(", "));
  }
  return null;
}

type MoneyParams = Extract<RuleParams, { kind: "min_value" | "max_value" }>;
/** A money limit in another currency: the platform's own figure there when it has one, otherwise converted. Null without a rate. */
function limitIn(p: MoneyParams, currency: string, rate: RateFunction | undefined): number | null {
  const own = p.by_currency?.[currency], amount = p.kind === "min_value" ? p.min : p.max;
  if (own !== undefined) return own;
  if (!p.currency || p.currency === currency) return amount;
  const each = rate?.(p.currency, currency) ?? null;
  return each !== null && each > 0 ? amount * each : null;
}

function check(p: RuleParams, field: RuleField, value: unknown, moneyLimit: (p: MoneyParams) => number | null): Finding | "no_rate" | null {
  const show = (v: unknown) => (typeof v === "number" ? v : Array.isArray(v) ? v.join(", ") : v === null || v === undefined ? null : String(v));
  switch (p.kind) {
    case "required": return (field === "campaign.specialCategories" ? value === null || value === undefined : isEmpty(value)) ? { actual: null, limit: null } : null;
    case "max_length": case "min_length": case "forbid_pattern": {
      for (const text of Array.isArray(value) ? value : [value]) { const found = typeof text === "string" && text.trim() ? checkText(p, text) : null; if (found) return found; }
      return null;
    }
    case "one_of": {
      if (isEmpty(value)) return null;
      // Extra permissions do no harm; what matters is that one of the listed ones is there
      if (field === "connection.scopes") return (value as string[]).some((v) => p.values.includes(v)) ? null : { actual: show(value), limit: p.values.join(", ") };
      const bad = (Array.isArray(value) ? value : [value]).filter((v) => !p.values.includes(String(v)));
      return bad.length ? { actual: bad.join(", "), limit: p.values.join(", ") } : null;
    }
    case "min_value": case "max_value": {
      if (typeof value !== "number" || !Number.isFinite(value)) return null;
      const limit = moneyLimit(p);
      if (limit === null) return "no_rate";
      return (p.kind === "min_value" ? value < limit - 1e-9 : value > limit + 1e-9) ? { actual: value, limit } : null;
    }
    case "max_count": case "min_count": {
      const n = typeof value === "number" ? value : Array.isArray(value) ? value.length : isEmpty(value) ? 0 : 1;
      if (p.kind === "max_count" && n > p.max) return { actual: n, limit: p.max };
      return typeof p.min === "number" && n < p.min ? { actual: n, limit: p.min } : null;
    }
    case "age_bracket": {
      const [min, max] = value as [number, number];
      if (!isSet("targeting.age", value) || p.brackets.some(([a, b]) => a === min && openEnded(b) === openEnded(max))) return null;
      return { actual: `${min} to ${max}`, limit: p.brackets.map(([a, b]) => `${a} to ${b}`).join(", ") };
    }
    case "not_supported": {
      if (!isSet(field, value)) return null;
      // For formats, `what` may name the one format the platform does not take
      if ((field === "ad.format" || field === "campaign.formats") && AdFormatEnum.safeParse(p.what).success && !(Array.isArray(value) ? value : [value]).includes(p.what)) return null;
      return { actual: show(value), limit: p.what };
    }
    default: return null;
  }
}

const inForce = (rule: EngineRule, s: RuleSubject) => (rule.goal === null || rule.goal === s.goal) && (!rule.effectiveFrom || rule.effectiveFrom.slice(0, 10) <= s.asOf.slice(0, 10));
const parseParams = (rule: EngineRule) => RuleParams.safeParse({ ...rule.params, kind: rule.kind });
const usable = (p: RuleParams) => { if (p.kind === "forbid_pattern") { try { new RegExp(p.pattern, p.flags); } catch { return false; } } return true; };

/** Whether a rule that names ad formats or countries is about this place. A rule for a whole audience or campaign counts as soon as one ad, or one audience, in it matches. */
function concerns(p: RuleParams, place: Place, s: RuleSubject): boolean {
  const groups = place.group ? [place.group] : s.groups, ads = place.ad ? [place.ad] : groups.flatMap((g) => g.ads);
  return (!p.formats?.length || ads.some((a) => p.formats?.includes(a.format))) && (!p.countries?.length || groups.some((g) => g.targeting.countries?.some((c) => p.countries?.includes(c))));
}

/** Every rule row the subject breaks. An empty list means it is ready to send. */
export function validateAgainstRules(subject: RuleSubject, rules: readonly EngineRule[], options: ValidateOptions = {}): EngineIssue[] {
  const issues: EngineIssue[] = [];
  const active = rules.filter((r) => inForce(r, subject));
  /** The shapes the platform takes for this ad. Some take other shapes for video than for pictures, and a rule that names the format wins. */
  const aspectsFor = (field: string, ad: SubjectAd): string[] | null => {
    const fits = active.flatMap((r) => { const p = r.kind === "aspect" && (r.field === "media.aspect" || r.field === field) ? parseParams(r).data : null; return p?.kind === "aspect" && (!p.formats?.length || p.formats.includes(ad.format)) ? [p] : []; });
    return (fits.find((p) => p.formats?.length) ?? fits[0])?.allowed ?? null;
  };
  for (const rule of active) {
    const field = RuleFieldEnum.safeParse(rule.field);
    const parsed = parseParams(rule);
    const at = (place: Place, finding: Finding, extra: Partial<EngineIssue> = {}): void => {
      const show = (v: string | number | null) => (typeof v === "number" ? (rule.field === "group.dailyBudget" ? formatMoney(v, subject.currency, { locale: options.locale }) : formatNumber(v, { locale: options.locale, digits: 1 })) : (v ?? ""));
      const fill = (text: string) => text.replaceAll("{limit}", show(finding.limit)).replaceAll("{actual}", show(finding.actual)).replaceAll("{name}", place.ad?.name ?? place.group?.name ?? subject.campaign.name);
      issues.push({
        ruleKey: rule.ruleKey, platform: subject.platform, level: rule.level, field: rule.field, severity: rule.severity, message: fill(rule.message), question: rule.question ? fill(rule.question) : null, fix: rule.fix,
        groupId: place.group?.groupId ?? null, adId: place.ad?.adId ?? null, actual: finding.actual, limit: finding.limit, params: rule.params, ...(finding.assetIds ? { assetIds: finding.assetIds } : {}), ...extra,
      });
    };
    if (!field.success || !parsed.success || !usable(parsed.data)) {
      at({ group: null, ad: null }, { actual: null, limit: null }, { severity: "warn", fix: "ask", message: "One of this platform's rules could not be read, so check this yourself before publishing.", question: null, params: { ...rule.params, unreadable: true } });
      continue;
    }
    const p = parsed.data;
    let noRate = false;
    for (const place of places(field.data, subject)) {
      if (!concerns(p, place, subject)) continue;
      const found = field.data.startsWith(MEDIA) ? (place.ad ? checkMedia(p, field.data, place.ad, aspectsFor(field.data, place.ad)) : null) : check(p, field.data, read(field.data, subject, place), (m) => limitIn(m, subject.currency, options.rate));
      if (found === "no_rate") noRate = true;
      else if (found) at(place, found);
    }
    if (noRate && (p.kind === "min_value" || p.kind === "max_value")) {
      const amount = p.kind === "min_value" ? p.min : p.max, currency = p.currency ?? subject.currency;
      at({ group: null, ad: null }, { actual: null, limit: amount }, { severity: "warn", fix: "ask", question: null, params: { ...rule.params, unconverted: true }, message: `This platform's limit is ${formatMoney(amount, currency, { locale: options.locale })} and there is no exchange rate to ${subject.currency} yet, so check this budget yourself.` });
    }
  }
  return issues;
}

/**
 * Least a platform accepts per audience group a day, in `currency`, for splitBudget's minPerGroup. Null when it has no such rule or the rate is
 * missing. Only rules that block count unless `advice` is true.
 */
export function dailyMinimum(rules: readonly EngineRule[], o: { goal: Goal; currency: string; asOf: string; rate?: RateFunction; advice?: boolean }): number | null {
  let min: number | null = null;
  for (const r of rules) {
    if (r.field !== "group.dailyBudget" || r.kind !== "min_value" || (r.severity !== "block" && !o.advice) || (r.goal !== null && r.goal !== o.goal) || (r.effectiveFrom && r.effectiveFrom.slice(0, 10) > o.asOf.slice(0, 10))) continue;
    const p = parseParams(r);
    if (!p.success || p.data.kind !== "min_value") continue;
    const amount = limitIn(p.data, o.currency, o.rate);
    if (amount !== null) min = Math.max(min ?? 0, amount);
  }
  return min === null ? null : Math.round(min * 1e6) / 1e6;
}

/* ---------- Fixing ---------- */

/** Fixes a writing model or the renderer has to make. Everything else here is plain arithmetic. */
export const FIXES_THAT_NEED_MAKING = ["shorten", "crop", "trim_video"] as const satisfies readonly RuleFix[];
export type MakingFix = (typeof FIXES_THAT_NEED_MAKING)[number];

export interface AppliedFix {
  ruleKey: string; field: string; fix: RuleFix; groupId: string | null; adId: string | null; before: unknown; after: unknown;
  /** Plain sentence for the preflight list. */
  note: string;
  /** Extra spend a day, when the fix raised a budget. */
  extraPerDay: number;
}
/** limit: longest text length, the shape to crop to, or the longest video in seconds. */
export interface MakingTask { fix: MakingFix; issue: EngineIssue; field: string; groupId: string | null; adId: string | null; limit: string | number | null; assetIds: string[] }
export interface FixResult { subject: RuleSubject; applied: AppliedFix[]; needsMaking: MakingTask[]; needsUser: EngineIssue[] }
export interface FixOptions { /** What to fill in when a required field is empty, for example the brand name. */ defaults?: Partial<Record<RuleField, unknown>>; locale?: string }

const tidy = (text: string) => text.replace(/[ \t ]{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").replace(/ *\n */g, "\n").trim();

/** The bracket that keeps most of the audience and adds least to it. */
export function nearestBracket(age: readonly [number, number], brackets: readonly (readonly [number, number])[]): [number, number] | null {
  const lo = age[0], hi = openEnded(age[1]);
  let best: [number, number] | null = null, bestScore = -Infinity;
  for (const [a, rawB] of brackets) {
    const b = openEnded(rawB);
    const overlap = Math.min(hi, b) - Math.max(lo, a) + 1;
    const union = Math.max(hi, b) - Math.min(lo, a) + 1;
    const score = overlap > 0 ? overlap / union : overlap / 1000;
    if (score > bestScore) { bestScore = score; best = [a, b]; }
  }
  return best;
}

const CLEARED: Partial<Record<RuleField, unknown>> = { "targeting.genders": ["all"], "targeting.ageMin": 13, "targeting.interests": [], "targeting.communities": [], "copy.displayUrl": null, "copy.brandName": null, "copy.button": "", "copy.headline": "", "campaign.appId": null, "campaign.advertiserLegalName": null };

const FIELD_WORDS: Partial<Record<RuleField, string>> = {
  "copy.headline": "headline", "copy.body": "text", "copy.button": "button", "copy.brandName": "brand name", "copy.displayUrl": "display link", "ad.link": "link", "group.name": "audience name", "campaign.name": "campaign name",
  "targeting.age": "age range", "targeting.ageMin": "youngest age", "targeting.genders": "gender targeting", "targeting.interests": "interests", "targeting.communities": "communities", "targeting.countries": "countries",
  "campaign.advertiserLegalName": "legal name", "campaign.appId": "app", "campaign.specialCategories": "special categories", "campaign.endsAt": "end date",
};

/** Applies every fix the app can make on its own, on a copy. What is left is either a making task or a question for the user. */
export function applyFixes(subject: RuleSubject, issues: readonly EngineIssue[], options: FixOptions = {}): FixResult {
  const s = structuredClone(subject);
  const result: FixResult = { subject: s, applied: [], needsMaking: [], needsUser: [] };
  const write = (field: RuleField, p: Place, value: unknown) => {
    const [area, key] = field.split(".") as [string, string];
    if (area === "connection") (s.connection as Record<string, unknown>)[key] = value;
    else if (area === "campaign") (s.campaign as Record<string, unknown>)[key] = value;
    else if (area === "group" && p.group) (p.group as unknown as Record<string, unknown>)[key] = value;
    else if (field === "targeting.age" && p.group) { [p.group.targeting.ageMin, p.group.targeting.ageMax] = value as [number, number]; }
    else if (area === "targeting" && p.group) {
      (p.group.targeting as Record<string, unknown>)[key] = value;
      const { ageMin, ageMax } = p.group.targeting;
      if (ageMin !== undefined && ageMax !== undefined && ageMax < ageMin) p.group.targeting.ageMax = 65;
    }
    else if (area === "copy" && p.ad) p.ad.copy = { ...(p.ad.copy ?? {}), [key]: value };
    else if (field === "ad.link" && p.ad) p.ad.link = value as string;
  };
  for (const issue of issues) {
    const making = FIXES_THAT_NEED_MAKING.find((f) => f === issue.fix);
    if (making) { result.needsMaking.push({ fix: making, issue, field: issue.field, groupId: issue.groupId, adId: issue.adId, limit: issue.limit, assetIds: issue.assetIds ?? [] }); continue; }
    const parsedField = RuleFieldEnum.safeParse(issue.field);
    const group = s.groups.find((g) => g.groupId === issue.groupId) ?? null;
    const place: Place = { group, ad: group?.ads.find((a) => a.adId === issue.adId) ?? null };
    const missingPlace = (issue.groupId !== null && !group) || (issue.adId !== null && !place.ad);
    if (!parsedField.success || missingPlace || issue.params.unreadable || issue.params.unconverted || issue.field.startsWith(MEDIA)) { result.needsUser.push(issue); continue; }
    const field = parsedField.data;
    const before = structuredClone(read(field, s, place));
    const word = FIELD_WORDS[field] ?? "setting";
    const done = (after: unknown, note: string, extraPerDay = 0) => { write(field, place, after); result.applied.push({ ruleKey: issue.ruleKey, field, fix: issue.fix as RuleFix, groupId: issue.groupId, adId: issue.adId, before, after, note, extraPerDay }); };
    const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v));

    if (issue.fix === "strip" && typeof issue.params.pattern === "string" && (typeof before === "string" || Array.isArray(before))) {
      const flags = new Set(`${typeof issue.params.flags === "string" ? issue.params.flags : "u"}g`);
      const regex = new RegExp(issue.params.pattern, [...flags].join(""));
      const clean = (t: string) => tidy(t.replace(regex, ""));
      const after = Array.isArray(before) ? before.map((t) => clean(String(t))).filter(Boolean) : clean(before);
      const what = typeof issue.params.what === "string" ? issue.params.what : "characters this platform refuses";
      if (!isEmpty(after)) { done(after, `Took ${what} out of the ${word}.`); continue; }
    } else if (issue.fix === "nearest_bracket" && Array.isArray(issue.params.brackets)) {
      const age = read("targeting.age", s, place) as [number, number];
      const after = nearestBracket(age, issue.params.brackets as [number, number][]);
      if (after && group) { done(after, `Set the age range to ${after[0]} to ${after[1]}${after[1] >= 65 ? " and over" : ""}, the closest range this platform offers.`); continue; }
    } else if (issue.fix === "raise_budget" && field === "group.dailyBudget" && typeof issue.limit === "number" && typeof before === "number") {
      const scale = 10 ** currencyDigits(s.currency);
      const after = Math.max(before, Math.ceil(issue.limit * scale - 1e-6) / scale);
      if (after > before) done(after, `Raised the daily budget for ${group?.name ?? "this audience"} from ${formatMoney(before, s.currency, options)} to ${formatMoney(after, s.currency, options)}, the least this platform accepts.`, after - before);
      continue;
    } else if (issue.fix === "drop_field") {
      const values = Array.isArray(issue.params.values) ? (issue.params.values as string[]) : null;
      if (Array.isArray(before) && values && field !== "connection.scopes") {
        const after = before.filter((v) => values.includes(String(v)));
        if (after.length > 0 || field === "targeting.interests" || field === "targeting.communities") { done(after, `Left out ${list(before.filter((v) => !values.includes(String(v))))}, which this platform does not offer.`); continue; }
      } else if (Array.isArray(before) && typeof issue.params.max === "number" && field !== "targeting.age") {
        // Too few cannot be fixed by leaving some out
        if (before.length > issue.params.max) { done(before.slice(0, issue.params.max), `Kept the first ${issue.params.max} of ${before.length} ${word}.`); continue; }
      } else if (field === "targeting.age") { done([13, 65], "Left out the age range, which this platform does not offer."); continue; }
      else if (field in CLEARED) { done(CLEARED[field], `Left out the ${word}, which this platform does not use.`); continue; }
    } else if (issue.fix === "use_default") {
      const values = Array.isArray(issue.params.values) ? (issue.params.values as string[]) : [];
      const like = (v: string) => (typeof before === "string" ? trigramSimilarity(v, before) : 0);
      const closest = [...values].sort((x, y) => like(y) - like(x))[0];
      const bound = typeof before === "number" && typeof issue.limit === "number" && field !== "group.dailyBudget" ? issue.limit : undefined;
      // "Shop now" should become SHOP_NOW before the row's own default is considered
      const after = options.defaults?.[field] ?? (closest && like(closest) >= 0.5 ? closest : undefined) ?? issue.params.default ?? bound ?? values[0];
      if (!isEmpty(after)) { done(Array.isArray(before) && !Array.isArray(after) ? [after] : after, `Set the ${word} to ${list(after)}.`); continue; }
    }
    result.needsUser.push(issue);
  }
  return result;
}

export interface Preflight extends FixResult { /** Nothing left that would make the platform refuse it. */ ready: boolean; warnings: EngineIssue[] }
/**
 * Check, fix, check again. needsMaking and needsUser hold only issues that block; anything that merely warns is in warnings.
 * Run it once more after the writing model or renderer has finished its tasks.
 */
export function preflight(subject: RuleSubject, rules: readonly EngineRule[], options: ValidateOptions & FixOptions = {}): Preflight {
  let current = subject;
  const applied: AppliedFix[] = [];
  for (let pass = 0; pass < 3; pass++) {
    // A warning is only advice, so it never spends more of the user's money
    const fixable = validateAgainstRules(current, rules, options).filter((i) => i.severity === "block" || i.fix !== "raise_budget");
    const fixed = applyFixes(current, fixable, options);
    current = fixed.subject;
    applied.push(...fixed.applied);
    if (fixed.applied.length === 0) break;
  }
  const left = validateAgainstRules(current, rules, options);
  const blocking = applyFixes(current, left.filter((i) => i.severity === "block"), options);
  // A fix that still has something to apply here is going in circles, so a person should look
  const stuck = left.filter((i) => i.severity === "block" && blocking.applied.some((a) => a.ruleKey === i.ruleKey && a.groupId === i.groupId && a.adId === i.adId));
  const needsUser = [...blocking.needsUser, ...stuck];
  return { subject: current, applied, needsMaking: blocking.needsMaking, needsUser, warnings: left.filter((i) => i.severity === "warn"), ready: needsUser.length === 0 && blocking.needsMaking.length === 0 };
}
