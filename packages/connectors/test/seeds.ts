import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Goal, MetricMapRow, Platform } from "@marketone/core";

const read = (name: string): string => {
  const path = fileURLToPath(new URL(`../../../supabase/seeds/${name}`, import.meta.url));
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

/** The tuples of one `insert ... values` list, read the way Postgres reads them: 'text' with '' for a quote, $tag$text$tag$, numbers, true, false and null. */
function tuples(sql: string): (string | number | boolean | null)[][] {
  const out: (string | number | boolean | null)[][] = [];
  let i = 0, row: (string | number | boolean | null)[] | null = null;
  while (i < sql.length) {
    const c = sql[i] ?? "";
    const dollar = c === "$" ? /^\$\w*\$/.exec(sql.slice(i, i + 12))?.[0] : undefined;
    if (sql.startsWith("--", i)) i = sql.indexOf("\n", i);
    else if (c === "(" && !row) { row = []; i++; }
    else if (c === ")" && row) { out.push(row); row = null; i++; }
    else if (!row && !/[\s,]/.test(c)) break;
    else if (dollar) { const end = sql.indexOf(dollar, i + dollar.length); row?.push(sql.slice(i + dollar.length, end)); i = end + dollar.length; }
    else if (c === "'") {
      let text = "";
      for (i++; !(sql[i] === "'" && sql[i + 1] !== "'"); i++) { if (sql[i] === "'") i++; text += sql[i]; }
      row?.push(text); i++;
    } else if (/[\s,]/.test(c)) i++;
    else {
      const word = /^[\w.+-]+/.exec(sql.slice(i, i + 40))?.[0] ?? c;
      row?.push(word === "true" ? true : word === "false" ? false : word === "null" ? null : Number(word)); i += word.length;
    }
  }
  return out;
}
const after = (sql: string, ...marks: string[]): string => { let at = 0; for (const m of marks) { at = sql.indexOf(m, at); if (at < 0) throw new Error(`No "${m}" in the seeds`); at += m.length; } return sql.slice(at); };

const platformRows = tuples(after(read("10_platforms.sql"), "insert into public.platforms", "values"));
const metrics = read("20_metrics.sql");

export interface StatusWord { word: string; field: string; plain: string; phase: string; reason_field?: string }
export interface SeededPlatform { key: Platform; apiVersion: string; statuses: StatusWord[]; accountId: RegExp; hosts: string[]; attribution: string }
export const platforms: SeededPlatform[] = platformRows.map((r) => {
  const list = r.find((x) => typeof x === "string" && x.trim().startsWith("[")) as string;
  const at = r.indexOf(list);
  return {
    key: r[0] as Platform, apiVersion: String(r[2]), statuses: JSON.parse(list) as StatusWord[], accountId: new RegExp(String(r[at - 2])), hosts: String(r[at + 1]).replace(/[{}]/g, "").split(","), attribution: String(r[at + 2]),
  };
});
export const platform = (key: Platform): SeededPlatform => { const p = platforms.find((x) => x.key === key); if (!p) throw new Error(`No platforms row for ${key}`); return p; };

/** The metric_map as seeded, with the API version each platform's rows are joined to. */
export const metricMap: MetricMapRow[] = (() => {
  const body = after(metrics, "insert into public.metric_map", "values");
  const versions = new Map(tuples(after(body, "join (values")).map((v) => [v[0] as Platform, String(v[1])]));
  return tuples(body).map(([p, goal, targetField, sourceField, divisor, verified]) => ({
    platform: p as Platform, apiVersion: versions.get(p as Platform) ?? "", goal: goal as Goal | null, targetField: String(targetField), sourceField: String(sourceField), divisor: Number(divisor), verified: Boolean(verified),
  }));
})();

export const breakdowns: { platform: Platform; key: string; source: string }[] = tuples(after(metrics, "insert into public.platform_breakdowns", "values")).map((r) => ({ platform: r[0] as Platform, key: String(r[1]), source: String(r[3]) }));
