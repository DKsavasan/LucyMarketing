import { formatMetric, formatMoney, formatPercent } from "@marketone/core";
import type { Column, Numbers, ResultsView } from "./types.ts";

const ROWS = 30, DAYS = 31;
/** Angle brackets could close the block this text is put in. */
const plain = (s: string) => s.replace(/\s+/g, " ").replaceAll("<", "(").replaceAll(">", ")").trim();
const cell = (c: Column, n: Numbers, currency: string) => { const v = n[c.key]; return v === null || v === undefined ? null : `${c.label} ${typeof v === "number" ? formatMetric(v, c.format, currency) : plain(String(v))}`; };
const line = (name: string, columns: Column[], n: Numbers, currency: string, more: (string | null | undefined)[] = []) => `${plain(name)}: ${[...columns.map((c) => cell(c, n, currency)), ...more].filter(Boolean).join(", ") || "no numbers"}`;

/** The numbers on screen as text, written the way the screen writes them, so an answer can only quote what the person sees. */
export function describeView(v: ResultsView): string {
  const base = v.catalogue.filter((c) => ["spend", "results", "cost_per_result", "roas", "conversion_value", "impressions", "link_clicks", "ctr", "cpc", "cpm", "conversion_rate", "hook_rate", "reach", "frequency"].includes(c.key));
  const short = base.filter((c) => ["spend", "results", "cost_per_result", "ctr"].includes(c.key)), money = (n: number) => formatMoney(n, v.currency);
  const part = (title: string, lines: (string | null)[]) => { const kept = lines.filter(Boolean); return kept.length ? `${title}\n${kept.join("\n")}` : null; };
  return [
    part("Where they are", [`Looking at: ${v.crumbs.map((c) => plain(c.name)).join(", then ")}`, `Platforms: ${v.state.platform ? (v.platforms[0]?.name ?? v.state.platform) : "all"}`, `Dates: ${v.range.label}, ${v.range.since} to ${v.range.until}`, `Goal: ${v.goal.label}. A result is one ${v.goal.singular}.`, v.examples ? "These campaigns are made-up examples. They never ran, and none of this money was spent." : v.source === "demo" ? "These are simulated results from demo data." : null]),
    part("Verdict", [v.verdict.sentence, v.verdict.spend.text]),
    part("Totals", [line("All of it", base, v.totals, v.currency), v.previousTotals && v.previousRange ? line(`${v.previousRange.label} (${v.previousRange.since} to ${v.previousRange.until})`, base, v.previousTotals, v.currency) : null]),
    part("By platform", v.platforms.map((p) => line(p.name, base, p.numbers, v.currency, [`status ${p.label.label}`, plain(p.label.why)]))),
    v.table.kind === "platforms" ? null : part(`By ${v.table.kind.slice(0, -1)}`, v.table.rows.slice(0, ROWS).map((r) => line(r.name, short, r.numbers, v.currency, [r.label ? `marked ${r.label.label}: ${plain(r.label.why)}` : null, r.statusWord, r.reason ? `reason given: ${plain(r.reason)}` : null, r.judgeScore === null ? null : `test panel score ${Math.round(r.judgeScore)}`]))),
    v.trend.grain === "day" ? part("By day", v.trend.points.slice(-DAYS).map((p) => line(p.date, short, p.numbers, v.currency, [p.isFinal ? null : "not final yet"]))) : part("By hour", v.trend.points.map((p) => line(`${p.date} ${String(p.hour).padStart(2, "0")}:00`, short, p.numbers, v.currency))),
    v.funnel ? part("Where people drop off", [...v.funnel.steps.map((s) => `${s.label}: ${Math.round(s.count).toLocaleString("en")}${s.rate === null ? "" : ` (${formatPercent(s.rate)} of the step before${s.normalRate === null ? "" : `, ${formatPercent(s.normalRate)} is usual`})`}`), v.funnel.weakest?.sentence ?? null]) : null,
    part("Who is responding", v.slices.flatMap((s) => [s.finding, ...s.rows.slice(0, 8).map((r) => line(`${s.label}, ${r.label}`, short, r.numbers, v.currency))])),
    v.siteCheck ? part("Counted on their own site", [v.siteCheck.sentence, ...v.siteCheck.rows.map((r) => `${r.name}: ${r.visits.toLocaleString("en")} visits, ${Math.round(r.results).toLocaleString("en")} ${v.goal.plural}`)]) : null,
    v.extras?.length ? part("Only on this platform", v.extras.map((e) => `${e.column.label} ${typeof e.value === "number" ? formatMetric(e.value, e.column.format, v.currency) : plain(String(e.value))}`)) : null,
    v.ad ? part("This ad", [v.ad.judge ? `Test panel score ${Math.round(v.ad.judge.score)}${v.ad.judge.rank ? `, ranked ${v.ad.judge.rank}` : ""}` : null, v.ad.real.rank ? `${v.source === "demo" ? "Rank in the simulated results" : "Real rank"} ${v.ad.real.rank} of ${v.ad.real.of} in its audience by cost` : null, ...v.ad.statuses.map((s) => `${s.name}: ${s.statusWord}${s.reason ? `, ${plain(s.reason)}` : ""}`)]) : null,
    part("How fresh the numbers are", v.freshness.map((f) => f.text)),
    part("Changes made lately", v.changes.slice(0, 8).map((c) => `${plain(c.label)} (${c.by === "autopilot" ? "by Autopilot" : "by a person"}${c.status === "undone" ? ", undone since" : ""})`)),
  ].filter(Boolean).join("\n\n").replace(/ {2,}/g, " ") + `\n\nMoney is in ${v.currency}. ${money(0)} means nothing was spent.`;
}
export const describeMeanings = (v: ResultsView): string => v.catalogue.map((c) => `${c.label}: ${plain(c.meaning)}`).join("\n");
export const describeInsights = (v: ResultsView): string => [...v.actions, ...v.moreActions].slice(0, 12).map((a) => `${plain(a.what)} ${plain(a.why)}${a.actionLabel ? ` Button on screen: "${plain(a.actionLabel)}".` : ""}`).join("\n") || "None.";
