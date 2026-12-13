import "server-only";
import { addDays, aggregate, dateInZone, formatMoney, formatNumber, hourInZone, judgedResults, trigramSimilarity, WeeklyDigest, type Goal, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { serverEnv } from "@/env.ts";
import { routes } from "@/lib/routes.ts";
import { brandContext } from "@/server/brand/context.ts";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { sendEmail, simpleEmail, workspaceEmails } from "@/server/email.ts";
import { stableId } from "@/server/generation/ids.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { notify } from "@/server/notify.ts";
import { startCampaign } from "@/server/plan/pipeline.ts";
import { newCampaignFor } from "@/server/plan/screen.ts";
import { reportError } from "@/server/report.ts";
import { queryMetrics } from "@/server/results/data.ts";
import { targetOf } from "@/server/results/input.ts";
import { goalRows, platformRows, rateOn } from "@/server/results/reference.ts";
import { asJson, asObject } from "@/server/results/util.ts";
import { preferencesOf } from "@/server/settings/preferences.ts";
import { branchOf } from "./branch.ts";
import { evidenceOf, evidenceWords } from "./evidence.ts";
import { honest, tidy } from "./lesson-check.ts";
import { learningRules } from "./rules.ts";
import { learningDb, type LessonRow } from "./tables.ts";

export interface WeekCampaign { id: string; name: string; goal: Goal; resultWord: string; spend: number; results: number; cost: number | null; target: number | null; final: boolean; platforms: { platform: Platform; name: string; spend: number; results: number; cost: number | null }[] }
/** digests.content */
export interface DigestContent {
  period: { since: string; until: string }; subject: string; verdict: string; learned: { lesson: string; evidence: string; lessonId: string | null }[]; watch: string | null; nextCampaign: { sentence: string; why: string };
  numbers: { currency: string; spend: number; previousSpend: number; campaigns: WeekCampaign[] };
  /** "numbers" when the writer could not be reached and the summary was put together from the figures alone. */
  written: "model" | "numbers";
}

/** The last seven full days, filed under the Monday of the week they end in. */
export function weekOf(now: Date, timeZone: string): { since: string; until: string; weekStart: string } {
  const until = addDays(dateInZone(now, timeZone), -1), weekday = new Date(`${until}T00:00:00Z`).getUTCDay();
  return { since: addDays(until, -6), until, weekStart: addDays(until, -((weekday + 6) % 7)) };
}

/** Brands whose weekly moment is this hour in their own time zone. Checked every hour on the real clock. */
export async function digestsDue(now = new Date()): Promise<{ workspaceId: string; brandId: string; key: string }[]> {
  const db = serviceDb(), { digest } = await learningRules();
  const [workspaces, brands] = await Promise.all([db.from("workspaces").select("id, timezone, settings").limit(1000).then(must), db.from("brands").select("id, workspace_id").eq("status", "ready").limit(5000).then(must)]);
  return brands.flatMap((b) => {
    const w = workspaces.find((x) => x.id === b.workspace_id);
    if (!w || !preferencesOf(w).weeklyDigest || hourInZone(now, w.timezone) !== digest.hour) return [];
    const today = dateInZone(now, w.timezone);
    return new Date(`${today}T00:00:00Z`).getUTCDay() === digest.weekday ? [{ workspaceId: w.id, brandId: b.id, key: `digest:${b.id}:${today}` }] : [];
  });
}

interface Week { workspace: Row<"workspaces">; brand: Row<"brands">; period: ReturnType<typeof weekOf>; now: Date; campaigns: WeekCampaign[]; previousSpend: number; lessons: LessonRow[]; platformNames: Map<string, string> }
async function readWeek(i: { workspaceId: string; brandId: string }): Promise<Week | null> {
  const db = serviceDb();
  const [workspace, brand, source, now] = await Promise.all([db.from("workspaces").select("*").eq("id", i.workspaceId).maybeSingle().then(ok), db.from("brands").select("*").eq("id", i.brandId).eq("workspace_id", i.workspaceId).maybeSingle().then(ok), sourceFor(i.workspaceId), workspaceNow(i.workspaceId)]);
  if (!workspace || !brand) return null;
  const period = weekOf(now, workspace.timezone);
  const [all, goals, platforms, lessons] = await Promise.all([
    db.from("campaigns").select("id, name, goal, currency, target_cost, is_history, success:plan->successTarget").eq("workspace_id", i.workspaceId).eq("brand_id", i.brandId).not("launched_at", "is", null).limit(1000).then(must), goalRows(), platformRows(),
    learningDb(db).from("lessons").select("*").eq("workspace_id", i.workspaceId).eq("brand_id", i.brandId).eq("branch", branchOf(source)).eq("enabled", true).order("updated_at", { ascending: false }).limit(60).then(must),
  ]);
  // Made-up examples are only summed up while nothing of their own has run, and then they say what they are
  const own = all.filter((c) => !c.is_history), ran = own.length ? own : all.map((c) => ({ ...c, name: `${c.name} (example)` }));
  const scope = { workspaceId: i.workspaceId, source, platforms: null, campaigns: ran.map((c) => c.id), group: null, ad: null, goal: null, format: null };
  const [rows, before] = ran.length ? await Promise.all([queryMetrics(db, scope, period, ["campaign", "platform"]), queryMetrics(db, scope, { since: addDays(period.since, -7), until: addDays(period.since, -1) }, [])]) : [[], []];
  const campaigns = await Promise.all(ran.flatMap((c) => {
    const own = rows.filter((r) => r.campaignId === c.id && (r.values.spend ?? 0) > 0);
    return own.length ? [(async (): Promise<WeekCampaign> => {
      const goal = c.goal as Goal, total = aggregate(own.map((r) => r.values)), target = targetOf(c, (await rateOn(c.currency, workspace.currency, period.until)) ?? 1);
      const figures = (v: typeof total) => { const units = judgedResults(goal, v); return { spend: v.spend ?? 0, results: v.results ?? 0, cost: units > 0 ? (v.spend ?? 0) / units : null }; };
      return {
        id: c.id, name: c.name, goal, resultWord: goals.find((g) => g.key === goal)?.result_plural ?? "results", ...figures(total), target: target && target.metric !== "roas" ? target.value : null, final: own.every((r) => r.isFinal),
        platforms: own.map((r) => ({ platform: r.platform!, name: platforms.find((p) => p.key === r.platform)?.name ?? r.platform!, ...figures(aggregate([r.values])) })).sort((a, b) => b.spend - a.spend),
      };
    })()] : [];
  }));
  return { workspace, brand, period, now, campaigns: campaigns.sort((a, b) => b.spend - a.spend), previousSpend: aggregate(before.map((r) => r.values)).spend ?? 0, platformNames: new Map(platforms.map((p) => [p.key, p.name])), lessons: lessons.filter((l) => { const day = dateInZone(new Date(l.created_at), workspace.timezone); return day >= period.since && day <= addDays(period.until, 1); }) };
}

const evidenceLine = (l: LessonRow, platforms: ReadonlyMap<string, string>): string => {
  const e = evidenceOf(l.evidence), words = e && evidenceWords(e, l, platforms.get(l.platform ?? ""));
  return words ? words.cost || words.facts : "From this week's results.";
};

const quiet = (w: Week) => w.campaigns.length === 0 && w.lessons.length === 0;
export async function hasNews(i: { workspaceId: string; brandId: string }): Promise<boolean> { const week = await readWeek(i); return !!week && !quiet(week); }

/** The summary itself. Null when the brand ran nothing and learned nothing that week. */
export async function writeDigest(i: { workspaceId: string; brandId: string }): Promise<{ digestId: string } | null> {
  const week = await readWeek(i), db = serviceDb();
  if (!week || quiet(week)) return null;
  const { digest: rule } = await learningRules(), { currency } = week.workspace, money = (n: number) => formatMoney(n, currency);
  const top = [...week.lessons].sort((a, b) => Math.abs(Number(b.effect ?? 0)) - Math.abs(Number(a.effect ?? 0))), per = (c: WeekCampaign) => (c.goal === "awareness" ? "per 1,000 people" : "each");
  const line = (c: Pick<WeekCampaign, "spend" | "results" | "cost">, w: WeekCampaign) => `${money(c.spend)} spent, ${formatNumber(c.results)} ${w.resultWord}${c.cost === null ? "" : `, ${money(c.cost)} ${per(w)}`}`;
  const spend = week.campaigns.reduce((s, c) => s + c.spend, 0);
  const text = {
    week: `From ${week.period.since} to ${week.period.until}\nSpent ${money(spend)}; the week before ${money(week.previousSpend)}`,
    campaigns: week.campaigns.map((c) => `- ${c.name} (goal: ${c.goal}): ${line(c, c)}${c.target === null ? ", no target set" : `, target ${money(c.target)}`}${c.final ? "" : " (not final, may still change)"}\n${c.platforms.map((p) => `  - ${p.name}: ${line(p, c)}`).join("\n")}`).join("\n") || "None.",
    lessons: top.slice(0, 12).map((l) => `- ${l.text} Evidence: ${evidenceLine(l, week.platformNames)}${l.next_time ? ` Next time: ${l.next_time}` : ""}`).join("\n") || "None.",
  };
  const brand = await brandContext(i.workspaceId, i.brandId);
  const said = await askWriter(i, { brandContext: brand.text, today: dateInZone(week.now, week.workspace.timezone), ...text });
  const source = [brand.text, dateInZone(week.now, week.workspace.timezone), ...Object.values(text)].join("\n"), fits = (s: string) => honest(s, source);
  const plain = await plainDigest(week, top, line);

  const learned = (said?.learned ?? []).filter((l) => fits(`${l.lesson} ${l.evidence}`)).map((l) => {
    const match = top.map((t) => ({ id: t.id, like: trigramSimilarity(t.text, l.lesson) })).sort((a, b) => b.like - a.like)[0];
    return { lesson: tidy(l.lesson), evidence: tidy(l.evidence), lessonId: match && match.like >= 0.35 ? match.id : null };
  }).filter((l) => l.lessonId);
  const id = stableId("digest", i.brandId, week.period.weekStart), earlier = ok(await db.from("digests").select("id, content, draft_campaign_id").eq("brand_id", i.brandId).eq("week_start", week.period.weekStart).maybeSingle());
  const kept = earlier?.draft_campaign_id ? (asObject(earlier.content).nextCampaign as DigestContent["nextCampaign"] | undefined) : undefined;
  const next = kept ?? (said && fits(`${said.nextCampaign.sentence} ${said.nextCampaign.why}`) ? { sentence: tidy(said.nextCampaign.sentence), why: tidy(said.nextCampaign.why) } : plain.nextCampaign);
  const content: DigestContent = {
    period: { since: week.period.since, until: week.period.until }, verdict: said && fits(said.verdict) ? tidy(said.verdict) : plain.verdict, subject: said && fits(said.subject) ? tidy(said.subject).slice(0, 80) : plain.subject,
    learned: (learned.length || !top.length ? learned : plain.learned).slice(0, rule.lessons), watch: said?.watch && fits(said.watch) ? tidy(said.watch) : null, nextCampaign: next,
    numbers: { currency, spend, previousSpend: week.previousSpend, campaigns: week.campaigns }, written: said ? "model" : "numbers",
  };
  ok(await db.from("digests").upsert({ id: earlier?.id ?? id, workspace_id: i.workspaceId, brand_id: i.brandId, week_start: week.period.weekStart, content: asJson(content) }, { onConflict: "brand_id,week_start" }));
  return { digestId: earlier?.id ?? id };
}

async function askWriter(i: { workspaceId: string; brandId: string }, vars: Record<string, string>): Promise<WeeklyDigest | null> {
  try {
    const { llm } = await integrationsFor(i.workspaceId);
    return (await llm.object({ task: "digest", promptKey: "digest", vars, schema: WeeklyDigest, schemaName: "WeeklyDigest", ctx: { workspaceId: i.workspaceId } })).object;
  } catch (e) {
    reportError(e, "digest", { workspaceId: i.workspaceId });
    return null;
  }
}

/** The same summary from the figures alone, for when the writer cannot be asked or a sentence of it did not check out. */
async function plainDigest(w: Week, top: LessonRow[], line: (c: WeekCampaign, w: WeekCampaign) => string): Promise<Pick<DigestContent, "verdict" | "subject" | "learned" | "nextCampaign">> {
  const main = w.campaigns[0], idea = (await newCampaignFor(w.workspace, w.brand, [])).suggestions[0];
  const against = main && main.cost !== null && main.target !== null ? (main.cost <= main.target ? " That is within your target." : " That is above your target.") : "";
  return {
    verdict: main ? `${main.name}: ${line(main, main)}.${against}${main.final ? "" : " These numbers can still change a little."}` : "No ads ran this week.",
    subject: main ? `${main.name}: ${formatNumber(main.results)} ${main.resultWord} this week` : "No ads ran this week",
    learned: top.map((l) => ({ lesson: l.text, evidence: evidenceLine(l, w.platformNames), lessonId: l.id })),
    nextCampaign: idea ? { sentence: idea.request, why: idea.why } : { sentence: "Advertise what we sell best this month", why: "You have nothing new planned yet." },
  };
}

/** Turns the suggested sentence into a real campaign, planned and waiting on the plan screen. Nothing is made or spent until someone opens it. */
export async function draftNext(i: { workspaceId: string; digestId: string }): Promise<{ campaignId: string | null }> {
  const db = serviceDb(), d = must(await db.from("digests").select("*").eq("id", i.digestId).eq("workspace_id", i.workspaceId).maybeSingle());
  if (d.draft_campaign_id) return { campaignId: d.draft_campaign_id };
  const request = (d.content as unknown as DigestContent).nextCampaign.sentence.slice(0, 500);
  // A step that stopped between making the campaign and saving its id finds it again here
  const made = must(await db.from("campaigns").select("id").eq("workspace_id", i.workspaceId).eq("brand_id", d.brand_id).eq("request_text", request).is("created_by", null).gte("created_at", d.created_at).limit(1))[0];
  const campaignId = made?.id ?? (await startCampaign({ workspaceId: i.workspaceId, brandId: d.brand_id, request })).campaignId;
  ok(await db.from("digests").update({ draft_campaign_id: campaignId }).eq("id", d.id));
  return { campaignId };
}

export async function deliverDigest(i: { workspaceId: string; digestId: string }): Promise<{ emailed: boolean }> {
  const db = serviceDb(), env = serverEnv();
  const [d, workspace] = await Promise.all([db.from("digests").select("*").eq("id", i.digestId).eq("workspace_id", i.workspaceId).maybeSingle().then(must), db.from("workspaces").select("settings").eq("id", i.workspaceId).single().then(must)]);
  const c = d.content as unknown as DigestContent;
  await notify({ workspaceId: i.workspaceId, kind: "digest_ready", title: "Your week is ready", body: c.verdict, href: routes.learning, dedupeKey: `digest:${d.id}` });
  if (d.emailed_at || !preferencesOf(workspace).digestEmail || !env.RESEND_API_KEY || !env.RESEND_FROM) return { emailed: false };
  const part = (title: string, lines: string[]) => (lines.length ? `${title}\n${lines.join("\n")}` : "");
  const body = [
    c.verdict, part("What we learned", c.learned.map((l, n) => `${n + 1}. ${l.lesson} ${l.evidence}`)), c.watch ? part("Keep an eye on", [c.watch]) : "",
    part("What to do next", [c.nextCampaign.sentence, c.nextCampaign.why, d.draft_campaign_id ? "It is already drafted. Open it to check the plan." : ""].filter(Boolean)),
  ].filter(Boolean).join("\n\n");
  const href = d.draft_campaign_id ? routes.plan(d.draft_campaign_id) : routes.learning;
  const { sent } = await sendEmail({ workspaceId: i.workspaceId, to: await workspaceEmails(i.workspaceId), subject: c.subject, ...simpleEmail({ title: c.subject, body, href, button: d.draft_campaign_id ? "See the draft" : undefined }), idempotencyKey: `digest-${d.id}` });
  if (sent) ok(await db.from("digests").update({ emailed_at: new Date().toISOString() }).eq("id", d.id));
  return { emailed: sent };
}
