import "server-only";
import { formatMoney, graphemeLength, preflight, truncate, type AppliedFix, type EngineIssue, type MakingTask, type Platform } from "@marketone/core";
import type { LaunchSpec, RuleRow } from "@marketone/connectors";
import { UserError } from "@/server/errors.ts";
import { routes } from "@/lib/routes.ts";
import { convert } from "@/server/plan/fx.ts";
import { Countries } from "@/server/plan/places.ts";
import { fitMinimums, roundMoney, shareOut, type BudgetRow } from "./budgets.ts";
import { floorOf, isFloor } from "./floor.ts";
import { appIdsIn } from "./links.ts";
import { baseGroup, buildSpec, dailyFor, nothingLaid, runsOn, subjectOf, type Laid, type LaunchData, type PlatformSetup } from "./launch.ts";
import type { Edit, Fix, Made, Note, PreflightState, Question, QuestionOption } from "./types.ts";

export interface Makers {
  /** Shorter wording that keeps the meaning, or null when none fits. */
  shorten(i: { text: string; field: string; limit: number; platform: string; adId: string }): Promise<string | null>;
  /** Makes the ad's picture in another shape, adds the file to the launch, and gives back its ID. */
  crop(i: { data: LaunchData; adId: string; aspect: string }): Promise<string | null>;
}
export interface Decision { state: PreflightState; specs: LaunchSpec[] }

export const LEAVE_OUT = "leave_out";
export const LEAVE_ADS = "leave_ads";
export const RAISE = "raise";
export const NONE_APPLY = "none";
const answered = (answers: Record<string, string>, suffix: string) => Object.entries(answers).filter(([id]) => id.endsWith(`|${suffix}`)).map(([, v]) => v).find((v) => v !== LEAVE_OUT && !v.startsWith(LEAVE_ADS)) ?? null;
const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const platformOf = (id: string) => id.split("|")[0] as Platform;
function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of items) out.set(key(item), [...(out.get(key(item)) ?? []), item]);
  return out;
}
/** The same for every platform, so it is asked once. */
const SHARED = new Set(["campaign.specialCategories", "campaign.advertiserLegalName", "campaign.appId", "ad.link", "targeting.countries"]);
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Daily minimums are settled across platforms instead, so the total stays what was approved. Some rules only count where the ads are shown, and a smallest carousel is written next to the largest one. */
const rulesOf = (s: PlatformSetup, data: LaunchData): RuleRow[] => {
  const shown = new Set(data.groups.flatMap((g) => g.targeting.countries));
  return s.rules.filter((r) => !isFloor(r) && !isSplit(r) && (!Array.isArray(r.params.countries) || r.params.countries.some((c) => shown.has(String(c)))))
    .flatMap((r) => (r.kind === "max_count" && r.field === "media.count" && typeof r.params.min === "number" ? [r, { ...r, ruleKey: `${r.ruleKey}_min`, kind: "min_count", params: { ...r.params, kind: "min_count" } }] : [r]));
};
const isSplit = (r: RuleRow) => r.field === "group.adCount" && r.kind === "max_count" && r.fix === "split_group";
const applies = (r: RuleRow, data: LaunchData) => (!r.goal || r.goal === data.campaign.goal) && (!r.effectiveFrom || r.effectiveFrom <= data.now.toISOString().slice(0, 10));

const floorFor = (data: LaunchData, s: PlatformSetup) => floorOf(s.rules, s.connection?.currency ?? data.campaign.currency, data.campaign.currency, data.rates, data.now.toISOString().slice(0, 10));

/** Checks a launch against every platform's rules, fixes what it can, and turns the rest into at most one question per problem. */
export async function decide(data: LaunchData, prior: { answers: Record<string, string>; made: Made[]; kind?: PreflightState["kind"] }, makers: Makers): Promise<Decision> {
  const { answers } = prior, { campaign } = data, currency = campaign.currency;
  const laid: Laid = nothingLaid();
  const questions: Question[] = [], fixes: Fix[] = [], notes: Note[] = [], made = new Map(prior.made.map((m) => [m.key, m.value]));
  const adName = new Map(data.ads.map((a) => [a.id, a.name]));
  let ms = 0;
  const timed = <T>(run: () => T): T => { const t = performance.now(); try { return run(); } finally { ms += performance.now() - t; } };
  const leaveOut = (s: PlatformSetup, others = data.setups.length - laid.excluded.length > 1): QuestionOption =>
    ({ value: LEAVE_OUT, label: `Leave ${s.name} out`, detail: others ? "Its budget is shared between the other platforms." : null });
  const ask = (s: PlatformSetup, key: string, q: Partial<Question> & { text: string }) => {
    const id = `${s.platform}|${key}`;
    if (!questions.some((x) => x.id === id || (SHARED.has(key) && x.id.endsWith(`|${key}`)))) questions.push({ id, platform: s.platform, detail: null, options: [leaveOut(s)], input: null, href: null, ads: [], ...q });
  };

  for (const [id, value] of Object.entries(answers)) {
    if (value === LEAVE_OUT) laid.excluded.push(platformOf(id));
    if (value.startsWith(`${LEAVE_ADS}:`)) laid.excludedAds[platformOf(id)] = [...(laid.excludedAds[platformOf(id)] ?? []), ...value.slice(LEAVE_ADS.length + 1).split(",")];
  }
  laid.link = answered(answers, "ad.link");
  laid.legalName = answered(answers, "campaign.advertiserLegalName");
  const app = answered(answers, "campaign.appId");
  if (app) data = { ...data, appIds: appIdsIn([app]) };

  const on = data.setups.filter((s) => !laid.excluded.includes(s.platform));
  const open: PlatformSetup[] = [];
  // The page for accounts knows which campaign sent the person there, so it can send them back
  const connections = `${routes.connections}?campaign=${campaign.id}`;
  const account = (s: PlatformSetup, problem: string, verb: string): Partial<Question> & { text: string } => ({
    // Leaving out the only platform would leave nothing to publish
    text: on.length > 1 ? `${problem} ${verb} it, or leave it out?` : `${problem} ${verb} it to publish this campaign.`, ...(on.length > 1 ? {} : { options: [] }),
    detail: s.mode === "demo" ? "It is a sample account for trying things out. You need no password, and no real money is spent." : null, href: { to: connections, label: `${verb} ${s.name}` },
  });
  for (const s of on) {
    const runnable = data.ads.filter((a) => runsOn(a, s) && !laid.excludedAds[s.platform]?.includes(a.id) && dailyFor(data, laid, a.group_id, s.platform) > 0);
    if (!s.connection) ask(s, "connect", account(s, `${s.name} is not connected yet.`, "Connect"));
    else if (s.connectionStatus === "expired" || s.connectionStatus === "error") ask(s, "connect", account(s, `The connection to ${s.name} has stopped working.`, "Reconnect"));
    else if (convert(1, currency, s.connection.currency, data.rates) === null) ask(s, "currency", { text: `We have no exchange rate from ${currency} to ${s.connection.currency}, the currency of your ${s.name} account. Leave it out for now?` });
    else if (!runnable.length) ask(s, "ads", { text: `None of the approved ads can run on ${s.name}. Make one for it, or leave it out?`, href: { to: routes.campaignAds(campaign.id), label: "Go to the ads" } });
    else open.push(s);
  }
  for (const s of open) for (const r of s.rules.filter((x) => isSplit(x) && applies(x, data))) laid.maxAds[s.platform] = Math.min(laid.maxAds[s.platform] ?? Infinity, Number(r.params.max));

  if (prior.kind !== "added") settleBudgets();
  for (const s of open) {
    const max = laid.maxAds[s.platform];
    if (max) for (const { row } of data.groups) {
      const ads = data.ads.filter((a) => a.group_id === row.id && runsOn(a, s) && !laid.excludedAds[s.platform]?.includes(a.id)).length;
      if (ads > max) record(s.platform, "split", "group.adCount", "split_group", `Split "${row.name}" into ${Math.ceil(ads / max)} on ${s.name}, which takes up to ${max} ads for each audience. They share its budget.`, null, String(ads), String(max));
    }
  }
  const rules = new Map(open.map((s) => [s.platform, rulesOf(s, data)]));
  const defaults = { "copy.brandName": data.brand.name, "campaign.advertiserLegalName": data.legalName ?? undefined, "ad.link": data.landingUrl ?? undefined };
  const rate = (from: string, to: string) => convert(1, from, to, data.rates);
  const check = (s: PlatformSetup) => timed(() => {
    const spec = buildSpec(data, s, laid, { runId: "" });
    return spec && preflight(subjectOf(spec, { status: s.connectionStatus, special: data.specialKeys }), rules.get(s.platform)!, { rate, defaults });
  });
  const remember = (platform: Platform, applied: AppliedFix[]) => {
    for (const f of applied) {
      put({ platform, field: f.field, groupId: f.groupId, adId: f.adId, value: f.after });
      record(platform, f.ruleKey, f.field, f.fix, f.note.replaceAll("this platform", data.setups.find((x) => x.platform === platform)?.name ?? "this platform"), f.adId, show(f.before), show(f.after));
    }
  };

  // Made in parallel; everything else is arithmetic. A second round catches fixes that uncover another limit.
  for (let round = 0; round < 2; round++) {
    const results = open.map((s) => ({ s, r: check(s) }));
    for (const { s, r } of results) if (r) remember(s.platform, r.applied);
    const tasks = results.flatMap(({ s, r }) => (r?.needsMaking ?? []).map((task) => ({ s, task, subject: r!.subject })));
    if (!tasks.length) break;
    const done = await Promise.all(tasks.map((t) => make(t.s, t.task, t.subject)));
    if (!done.some(Boolean)) break;
  }
  const declares = open.find((s) => data.special.some((c) => Object.keys(Object((c.platform_values as Record<string, unknown> | null)?.[s.platform])).length > 0));
  if (data.specialKeys === null && declares) askCategory(declares, "Are these ads about any of these? Platforms have to be told, and reject ads that leave it out.", null);
  for (const s of open) categoryLimits(s);
  for (const s of open) {
    const r = check(s);
    if (!r) continue;
    remember(s.platform, r.applied);
    for (const [key, issues] of groupBy([...r.needsUser, ...r.needsMaking.map((m) => m.issue)], (i) => i.ruleKey)) question(s, key, issues);
    for (const w of r.warnings) if (!notes.some((n) => n.platform === s.platform && n.text === w.message)) notes.push({ platform: s.platform, text: w.message });
  }

  const specs = open.flatMap((s) => { const spec = buildSpec(data, s, laid, { runId: "" }); return spec ? [spec] : []; });
  const platforms = specs.map((spec) => {
    const s = open.find((x) => x.platform === spec.platform)!;
    const groupIds = [...new Set(spec.groups.map((g) => baseGroup(g.groupId)))];
    return { platform: s.platform, name: s.name, mode: s.mode, accountName: s.connection?.accountName ?? null, groups: groupIds.length, ads: new Set(spec.groups.flatMap((g) => g.ads.map((a) => a.adId))).size, dailyBudget: sum(groupIds.map((g) => dailyFor(data, laid, g, s.platform)), currency) };
  });
  if (!on.length) notes.push({ platform: null, text: "Every platform has been left out, so there is nothing to publish. Start the check again to bring them back." });
  return {
    specs, state: {
      kind: prior.kind ?? "launch", checkedAt: new Date().toISOString(), checkMs: Math.round(ms * 10) / 10, currency, dailyTotal: sum(platforms.map((p) => p.dailyBudget), currency), approvedDailyTotal: sum(data.budgets.map((b) => b.daily), currency),
      platforms, fixes, questions, notes, answers, excluded: laid.excluded, excludedAds: laid.excludedAds, edits: laid.edits, made: [...made].map(([key, value]) => ({ key, value })), maxAds: laid.maxAds, budgets: laid.budgets, link: laid.link, legalName: laid.legalName,
    },
  };

  function put(edit: Edit) {
    const same = (e: Edit) => e.platform === edit.platform && e.field === edit.field && e.groupId === edit.groupId && e.adId === edit.adId;
    laid.edits = [...laid.edits.filter((e) => !same(e)), edit];
  }
  function record(platform: Platform, rule: string, field: string, kind: string, label: string, adId: string | null, before: string | null, after: string | null) {
    const id = `${platform}|${rule}|${kind}|${adId ? label : `${label}|${before}`}`;
    let fix = fixes.find((f) => f.id === id);
    if (!fix) { fix = { id, platform, field, kind, label, ads: [], before: adId ? null : before, after: adId ? null : after }; fixes.push(fix); }
    const had = adId ? fix.ads.find((a) => a.id === adId) : null;
    if (had) had.after = after;
    else if (adId) fix.ads.push({ id: adId, name: adName.get(adId) ?? "Ad", before, after });
  }

  function settleBudgets() {
    const all = (setups: PlatformSetup[]): BudgetRow[] => setups.flatMap((s) => {
      const floor = floorFor(data, s);
      if (floor === null) notes.push({ platform: s.platform, text: `We could not work out the least ${s.name} takes a day in ${currency}, so check that budget yourself.` });
      return data.groups.flatMap(({ row }) => {
        const ads = data.ads.filter((a) => a.group_id === row.id && runsOn(a, s) && !laid.excludedAds[s.platform]?.includes(a.id)).length;
        const daily = dailyFor(data, nothingLaid(), row.id, s.platform);
        return daily > 0 && ads > 0 ? [{ groupId: row.id, platform: s.platform, daily, min: (floor ?? 0) * Math.ceil(ads / (laid.maxAds[s.platform] ?? ads)) }] : [];
      });
    });
    let rows = shareOut([...all(open), ...data.setups.filter((s) => laid.excluded.includes(s.platform)).flatMap((s) => data.groups.map(({ row }) => ({ groupId: row.id, platform: s.platform, daily: dailyFor(data, nothingLaid(), row.id, s.platform), min: 0 })))], laid.excluded, currency);
    const money = (v: number) => formatMoney(v, currency);
    const low = rows.filter((r) => r.daily > 0 && r.daily < r.min);
    const fit = fitMinimums(rows, currency);
    const need = sum(low.map((r) => r.min - r.daily), currency);
    if (fit.short > 0) {
      const worst = open.find((s) => s.platform === [...groupBy(low, (r) => r.platform)].sort((a, b) => sum(b[1].map((r) => r.min - r.daily), currency) - sum(a[1].map((r) => r.min - r.daily), currency))[0]![0])!;
      if (answers[`${worst.platform}|budget`] === RAISE || Object.entries(answers).some(([id, v]) => id.endsWith("|budget") && v === RAISE)) {
        rows = rows.map((r) => ({ ...r, daily: Math.max(r.daily, r.daily > 0 ? r.min : 0) }));
        notes.push({ platform: null, text: `You agreed to raise the budget by ${money(need)} a day so every audience meets its platform's minimum.` });
      } else {
        const own = low.filter((r) => r.platform === worst.platform), min = floorFor(data, worst) ?? 0;
        ask(worst, "budget", {
          text: `${worst.name} needs at least ${money(min)} a day for each audience, and your budget does not stretch that far. What should we do?`,
          detail: `${own.length === 1 ? "One audience is" : `${own.length} audiences are`} below it. Raising the total by ${money(need)} a day would cover ${low.length === own.length ? "it" : "every platform"}.`,
          options: [{ value: RAISE, label: `Raise the budget by ${money(need)} a day`, detail: `From ${money(sum(rows.map((r) => r.daily), currency))} to ${money(sum(rows.map((r) => Math.max(r.daily, r.min)), currency))} a day in total.` }, leaveOut(worst)],
        });
      }
    } else if (fit.changed.length) {
      rows = fit.rows;
      for (const c of fit.changed.filter((x) => x.to > x.from)) {
        const s = open.find((x) => x.platform === c.platform)!, group = data.groups.find((g) => g.row.id === c.groupId)?.row.name ?? "this audience";
        record(c.platform, "budget", "group.dailyBudget", "raise_budget", `Raised the daily budget for ${group} from ${money(c.from)} to ${money(c.to)}, the least ${s.name} takes. It came out of your other budgets, so the total stays the same.`, null, money(c.from), money(c.to));
      }
    }
    laid.budgets = rows.filter((r) => Math.abs(r.daily - dailyFor(data, nothingLaid(), r.groupId, r.platform)) > 1e-9).map(({ groupId, platform, daily }) => ({ groupId, platform, daily }));
  }

  async function make(s: PlatformSetup, task: MakingTask, subject: ReturnType<typeof subjectOf>): Promise<boolean> {
    const group = subject.groups.find((g) => g.groupId === task.groupId), ad = group?.ads.find((a) => a.adId === task.adId) ?? null;
    if (task.fix === "shorten" && typeof task.limit === "number") {
      const key = task.field.split(".")[1]!, limit = task.limit;
      const before = ad ? (ad.copy as Record<string, unknown> | null)?.[key] : task.field === "campaign.name" ? subject.campaign.name : task.field === "group.name" ? group?.name : null;
      if (typeof before !== "string") return false;
      const written = ad && (key === "headline" || key === "body");
      const cacheKey = `${task.field}|${limit}|${before}`;
      const after = made.get(cacheKey) ?? (written ? await makers.shorten({ text: before, field: key === "body" ? "main text" : "headline", limit, platform: s.name, adId: ad.adId }).catch(() => null) : null) ?? truncate(before, limit, "");
      if (!after || graphemeLength(after) > limit) return false;
      made.set(cacheKey, after);
      put({ platform: s.platform, field: task.field, groupId: task.groupId, adId: task.adId, value: after });
      record(s.platform, task.issue.ruleKey, task.field, "shorten", `Shortened the ${WORDS[task.field] ?? "text"} to fit ${s.name}'s limit of ${limit} characters.`, task.adId, before, after);
      return true;
    }
    if (task.fix === "crop" && task.adId && ad?.format !== "video" && typeof task.limit === "string" && /^[\d.]+:[\d.]+$/.test(task.limit)) {
      const cacheKey = `crop|${task.adId}|${task.limit}`;
      if (made.has(cacheKey)) return false;
      const assetId = await makers.crop({ data, adId: task.adId, aspect: task.limit }).catch(() => null);
      if (!assetId) return false;
      made.set(cacheKey, assetId);
      record(s.platform, task.issue.ruleKey, task.field, "crop", `Made a ${task.limit} version of the picture for ${s.name}.`, task.adId, show(task.issue.actual), task.limit);
      return true;
    }
    return false;
  }

  /** What a platform says about the kind of business, which no rule about a single ad covers. */
  function categoryLimits(s: PlatformSetup) {
    const countries = [...new Set(data.groups.flatMap((g) => g.targeting.countries))], place = new Intl.DisplayNames("en", { type: "region" });
    for (const c of data.special.filter((x) => data.specialKeys?.includes(x.key))) {
      const limit = asObject(asObject(c.limits)[s.platform]), about = c.label.toLowerCase();
      const banned = Array.isArray(limit.banned_countries) ? countries.filter((x) => (limit.banned_countries as unknown[]).includes(x)) : [];
      if (limit.allowed === false) ask(s, `category.${c.key}`, { text: `${s.name} does not run ads about ${about}. Leave it out of this campaign?`, detail: null, options: [leaveOut(s)] });
      else if (banned.length) ask(s, `category.${c.key}`, { text: `${s.name} does not run ads about ${about} in ${list(banned.map((x) => place.of(x) ?? x))}. Leave ${s.name} out?`, detail: "You can also take those countries out of your audiences.", options: [leaveOut(s)], href: { to: routes.plan(campaign.id), label: "Change the audiences" } });
      else {
        if (typeof limit.approval === "string") notes.push({ platform: s.platform, text: limit.approval });
        if (typeof limit.age_max === "number") notes.push({ platform: s.platform, text: `${s.name} shows ads about ${about} to every adult, so the ages you picked are not used there.` });
      }
    }
  }

  function askCategory(s: PlatformSetup, text: string, detail: string | null) {
    ask(s, "campaign.specialCategories", { text, detail, options: [{ value: NONE_APPLY, label: "None of these", detail: null }, ...data.special.map((c) => ({ value: c.key, label: c.label, detail: c.description }))] });
  }

  function question(s: PlatformSetup, ruleKey: string, issues: EngineIssue[]) {
    const issue = issues[0]!, ads = [...new Set(issues.flatMap((i) => (i.adId ? [i.adId] : [])))];
    const text = issue.question ?? issue.message, detail = issue.question && issue.question !== issue.message ? issue.message : null;
    const edit = { to: ads.length === 1 ? routes.ad(campaign.id, ads[0]!) : routes.campaignAds(campaign.id), label: ads.length === 1 ? "Edit the ad" : "Go to the ads" };
    if (issue.field === "campaign.specialCategories" && data.specialKeys === null) return askCategory(s, text, detail);
    if (issue.field === "campaign.advertiserLegalName") return ask(s, issue.field, { text, detail, input: { kind: "text", label: "Legal name of the business" } });
    if (issue.field === "campaign.appId") return ask(s, issue.field, { text, detail, input: { kind: "url", label: "Link to your app in the App Store or Google Play" } });
    if (issue.field === "ad.link") return ask(s, issue.field, { text, detail, input: { kind: "url", label: "Page the ads should open" } });
    if (issue.field === "targeting.countries") {
      const without = data.groups.filter((g) => !g.targeting.countries.length).map((g) => g.row.name), home = asObject(data.workspace.settings).country;
      return ask(s, issue.field, {
        text, options: [], input: { kind: "countries", label: "Countries", suggested: typeof home === "string" && /^[A-Z]{2}$/.test(home) ? [home] : [] },
        detail: without.length && without.length < data.groups.length ? `${list(without)} ${without.length === 1 ? "has" : "have"} none yet, and nobody sees an ad without one.` : "None is set yet, and nobody sees an ad without one. Your ads and your budget stay as they are.",
      });
    }
    if (issue.field.startsWith("connection.")) return ask(s, ruleKey, { text, detail, href: { to: connections, label: `Check the ${s.name} connection` } });
    if (ads.length) {
      const runs = new Set(data.ads.filter((a) => runsOn(a, s)).map((a) => a.id)).size;
      return ask(s, ruleKey, {
        text, detail: detail ?? `In ${list(ads.slice(0, 3).map((id) => `"${adName.get(id) ?? "an ad"}"`))}${ads.length > 3 ? ` and ${ads.length - 3} more` : ""}.`, ads, href: edit,
        options: [...(ads.length < runs ? [{ value: LEAVE_ADS, label: ads.length === 1 ? `Leave this ad out on ${s.name}` : `Leave these ${ads.length} ads out on ${s.name}`, detail: "It still runs on the other platforms." }] : []), leaveOut(s)],
      });
    }
    ask(s, ruleKey, { text, detail, href: { to: routes.plan(campaign.id), label: "Change the plan" } });
  }
}

const WORDS: Record<string, string> = { "copy.headline": "headline", "copy.body": "text", "copy.brandName": "brand name", "copy.displayUrl": "display link", "copy.button": "button", "campaign.name": "campaign name", "group.name": "audience name" };
const sum = (values: number[], currency: string) => roundMoney(values.reduce((a, b) => a + b, 0), currency);
function show(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (Array.isArray(v)) return v.length === 2 && v.every((x) => typeof x === "number") ? `${v[0]} to ${v[1]}` : v.join(", ") || null;
  return String(v);
}

/** Turns an answer from the screen into what is stored, or says what is wrong with it. */
export function readAnswer(q: Question, value: string): string {
  const v = value.trim();
  if (v === LEAVE_ADS && q.ads.length) return `${LEAVE_ADS}:${q.ads.join(",")}`;
  if (q.options.some((o) => o.value === v)) return v;
  if (!q.input || !v) throw new UserError("Pick one of the answers.", "value");
  if (q.input.kind === "countries") {
    const codes = Countries.safeParse([...new Set(v.split(",").map((c) => c.trim()).filter(Boolean))]);
    if (!codes.success) throw new UserError(codes.error.issues[0]!.message, "value");
    return codes.data.join(",");
  }
  if (q.input.kind === "text") { if (v.length > 200) throw new UserError("Keep it under 200 characters.", "value"); return v; }
  const url = URL.parse(/^https?:\/\//i.test(v) ? v : `https://${v}`);
  if (!url?.hostname.includes(".")) throw new UserError("Enter a full web address, like https://example.com/page.", "value");
  if (q.id.endsWith("|campaign.appId") && !Object.values(appIdsIn([url.href])).some(Boolean)) throw new UserError("That does not look like an App Store or Google Play page.", "value");
  return url.href;
}
