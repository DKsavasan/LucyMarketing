import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { admin, type Person } from "./db.ts";

export type Any = Record<string, unknown>;
export interface Column { table: string; column: string; type: string; array: boolean; required: boolean; enumerated: string[] | null; ref: { table: string; column: string } | null }
/** Straight to Postgres, because the API hides tables it gives nobody access to, and those are the ones worth checking. */
export const sql = (query: string): string => execFileSync("docker", ["exec", "-i", "supabase_db_marketone", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-AtX"], { input: query, encoding: "utf8" }).trim();

export function readSchema(): { tables: string[]; columns: Column[] } {
  const tables = JSON.parse(sql(`select coalesce(json_agg(distinct c.table_name), '[]') from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and c.column_name = 'workspace_id' and t.table_type = 'BASE TABLE'`)) as string[];
  const columns = JSON.parse(sql(`
    select json_agg(json_build_object('table', cl.relname, 'column', a.attname, 'type', format_type(coalesce(nullif(t.typelem, 0), t.oid), null), 'array', t.typelem <> 0 and t.typcategory = 'A',
      'required', a.attnotnull and not a.atthasdef and a.attidentity = '',
      'enumerated', (select array_agg(m[1]) from pg_constraint k, regexp_matches(pg_get_constraintdef(k.oid), '''([a-z_0-9]+)''::text', 'g') m where k.conrelid = cl.oid and k.contype = 'c' and k.conkey = array[a.attnum]),
      'ref', (select json_build_object('table', rc.relname, 'column', ra.attname) from pg_constraint k join pg_class rc on rc.oid = k.confrelid join pg_namespace rn on rn.oid = rc.relnamespace and rn.nspname = 'public'
        join pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[1] where k.conrelid = cl.oid and k.contype = 'f' and k.conkey = array[a.attnum] limit 1)
    ) order by cl.relname, a.attnum)
    from pg_class cl join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public' join pg_attribute a on a.attrelid = cl.oid and a.attnum > 0 and not a.attisdropped join pg_type t on t.oid = a.atttypid
    where cl.relkind in ('r', 'p')`)) as Column[];
  return { tables, columns };
}

/** Makes one valid row per tenant table for a workspace, parents first, from the live schema. A new table is covered without touching this test. */
export async function fill(tables: string[], columns: Column[], person: Person): Promise<Map<string, Any>> {
  const made = new Map<string, Any>();
  const exists = async (table: string, column: string) => ((await admin.from(table as "goals").select("*").limit(1)).data?.[0] as Any | undefined)?.[column];
  const value = async (c: Column): Promise<unknown> => {
    if (c.column === "workspace_id") return person.workspaceId;
    if (c.ref) return tables.includes(c.ref.table) ? (await make(c.ref.table))[c.ref.column] : await exists(c.ref.table, c.ref.column);
    if (c.column === "user_id") return person.id;
    if (c.enumerated?.length) return c.enumerated[0];
    if (c.column === "email") return `test-${randomUUID().slice(0, 8)}@example.com`;
    if (c.column === "token_hash") return randomUUID().replaceAll("-", "").repeat(2);
    if (c.array) return [];
    if (c.type === "uuid") return randomUUID();
    if (c.type === "jsonb") return {};
    if (c.type === "date") return "2026-01-05";
    if (c.type.startsWith("timestamp")) return new Date().toISOString();
    if (c.type === "boolean") return false;
    if (["integer", "bigint", "numeric", "smallint", "double precision"].includes(c.type)) return 1;
    return `test-${randomUUID().slice(0, 8)}`;
  };
  async function make(table: string): Promise<Any> {
    const done = made.get(table);
    if (done) return done;
    const row: Any = {};
    for (const c of columns.filter((x) => x.table === table)) {
      if (c.column === "workspace_id" || c.required) row[c.column] = await value(c);
    }
    if (table === "judge_scores") row.ad_id = (await make("ads")).id;
    if (table === "workspace_members") return (made.set(table, { workspace_id: person.workspaceId, user_id: person.id }), made.get(table)!);
    const { data, error } = await admin.from(table as "goals").upsert(row as never).select("*").single();
    if (error) throw new Error(`Could not make a ${table} row: ${error.message} ${JSON.stringify(row)}`);
    made.set(table, data as Any);
    return data as Any;
  }
  for (const table of tables) await make(table);
  return made;
}
