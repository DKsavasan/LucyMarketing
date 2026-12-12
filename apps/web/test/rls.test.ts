import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonymous, hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";

type Any = Record<string, unknown>;
interface Column { table: string; column: string; type: string; array: boolean; required: boolean; enumerated: string[] | null; ref: { table: string; column: string } | null }
/** Straight to Postgres, because the API hides tables it gives nobody access to, and those are the ones worth checking. */
const sql = (query: string): string => execFileSync("docker", ["exec", "-i", "supabase_db_marketone", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-AtX"], { input: query, encoding: "utf8" }).trim();

/** Not even the owner may read these in the browser. Other tables may be closed too; these must be. */
const SERVER_ONLY = new Set(["sim_ads", "demo_settings", "memory_outbox", "metrics_raw"]);

function readSchema(): { tables: string[]; columns: Column[] } {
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
async function fill(tables: string[], columns: Column[], person: Person): Promise<Map<string, Any>> {
  const made = new Map<string, Any>();
  const exists = async (table: string, column: string) => ((await admin.from(table as "goals").select("*").limit(1)).data?.[0] as Any | undefined)?.[column];
  const value = async (c: Column): Promise<unknown> => {
    if (c.column === "workspace_id") return person.workspaceId;
    if (c.ref) return tables.includes(c.ref.table) ? (await make(c.ref.table))[c.ref.column] : await exists(c.ref.table, c.ref.column);
    if (c.column === "user_id") return person.id;
    if (c.enumerated?.length) return c.enumerated[0];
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

describe.skipIf(!hasLocalDb)("one workspace can never read another", () => {
  let a: Person;
  let b: Person;
  let tables: string[] = [];
  const temporary: string[] = [];
  beforeAll(async () => {
    const schema = readSchema();
    tables = schema.tables;
    // Reference rows the tenant rows point at. Only added, and later removed, when the seeds are not in yet
    const need = async (table: string, key: string, row: Any) => {
      if ((await admin.from(table as "goals").select("*", { head: true, count: "exact" })).count) return;
      const { error } = await admin.from(table as "goals").insert(row as never);
      if (error) throw new Error(`${table}: ${error.message}`);
      temporary.push(`delete from public.${table} where ${key} = 'test_rls'`);
    };
    await need("platforms", "key", { key: "test_rls", name: "Test", api_version: "v0", launch_order: 99, character: "x", color: "#000000", feed_style: "x", correction_window_days: 1, final_after_hours: 1, account_id_format: "x", api_hosts: [], default_attribution: "x", checked_at: "2026-01-01" });
    await need("goals", "key", { key: "test_rls", label: "x", description: "x", result_singular: "x", result_plural: "x", action_verb: "x", cost_label: "x", sort: 99 });
    await need("insight_rules", "kind", { kind: "test_rls", label: "x", params: {}, sort: 99 });
    [a, b] = [await makePerson("rls-a"), await makePerson("rls-b")];
    await fill(tables, schema.columns, a);
    await fill(tables, schema.columns, b);
  });
  afterAll(async () => {
    sql(`delete from public.metrics_raw where workspace_id in (${[a, b].filter(Boolean).map((p) => `'${p.workspaceId}'`).join(",") || "null"})`);
    await removePeople();
    for (const statement of temporary.reverse()) sql(statement);
  });

  it("covers every table that belongs to a workspace, each with row-level security on", () => {
    expect(tables.length).toBeGreaterThan(40);
    expect(sql("select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity")).toBe("");
  });

  it("shows B its own rows and none of A's, on every tenant table", async () => {
    const open: string[] = [];
    for (const table of tables) {
      const everyone = await admin.from(table as "ads").select("*", { head: true, count: "exact" }).eq("workspace_id", a.workspaceId);
      expect(everyone.count, `${table} has a row of A to hide`).toBeGreaterThan(0);

      const direct = await b.db.from(table as "ads").select("*").eq("workspace_id", a.workspaceId);
      const all = await b.db.from(table as "ads").select("*");
      if (SERVER_ONLY.has(table) || direct.error?.code === "42501") {
        expect(direct.error?.code, `${table} is closed to the browser`).toBe("42501");
        expect(all.error?.code, `${table} is closed to the browser`).toBe("42501");
        continue;
      }
      open.push(table);
      expect(direct.error, table).toBeNull();
      expect(direct.data, `${table} leaks to another workspace`).toEqual([]);
      const owners = new Set((all.data as Any[] | null)?.map((r) => r.workspace_id));
      owners.delete(null);
      expect([...owners], `${table} shows B exactly its own rows`).toEqual([b.workspaceId]);
    }
    expect(open.length, "tables people can read in the browser").toBeGreaterThan(30);
    expect(open).toEqual(expect.arrayContaining(["brands", "campaigns", "ads", "notifications", "progress_events"]));
  });

  it("hides the other workspace and its people", async () => {
    expect((await b.db.from("workspaces").select("id")).data).toEqual([{ id: b.workspaceId }]);
    expect((await b.db.from("profiles").select("id")).data).toEqual([{ id: b.id }]);
  });

  it("lets nobody write from the browser, not even to their own workspace", async () => {
    const insert = await b.db.from("notifications").insert({ workspace_id: b.workspaceId, kind: "x", title: "x" });
    const update = await b.db.from("workspaces").update({ monthly_generation_cap_usd: 99999 }).eq("id", b.workspaceId);
    const join = await b.db.from("workspace_members").insert({ workspace_id: a.workspaceId, user_id: b.id, role: "owner" });
    const remove = await b.db.from("campaigns").delete().eq("workspace_id", b.workspaceId);
    for (const r of [insert, update, join, remove]) expect(r.error?.code).toBe("42501");
  });

  it("keeps the server's own functions out of reach", async () => {
    const call = (name: string, args: Any) => (b.db.rpc.bind(b.db) as unknown as (n: string, x: Any) => PromiseLike<{ error: { code: string } | null }>)(name, args);
    const closed: [string, Any][] = [
      ["create_first_workspace", { p_user: b.id, p_name: "x", p_currency: "USD", p_timezone: "UTC" }], ["generation_spend", { p_workspace: a.workspaceId }],
      ["write_with_outbox", { p_writes: [], p_outbox: [] }], ["claim_memory_outbox", {}], ["take_rate_limit", { p_key: "x", p_limit: 1, p_window_seconds: 1 }],
      ["read_connection_secret", { p_connection: randomUUID() }], ["demo_now", { p_workspace: a.workspaceId }],
    ];
    for (const [name, args] of closed) expect((await call(name, args)).error?.code, name).toBe("42501");
    const metrics = await b.db.rpc("metrics_query", { p_workspace: a.workspaceId, p_source: "demo", p_since: "2020-01-01", p_until: "2030-01-01", p_dims: ["platform"] });
    expect(metrics.data).toEqual([]);
  });

  it("hides A's files from B, and everything from someone signed out", async () => {
    const path = `${a.workspaceId}/x/secret.csv`;
    await admin.storage.from("media").upload(path, new TextEncoder().encode("a"), { contentType: "text/csv", upsert: true });
    expect((await a.db.storage.from("media").download(path)).error).toBeNull();
    expect((await b.db.storage.from("media").download(path)).error).not.toBeNull();
    expect((await b.db.storage.from("media").list(a.workspaceId)).data).toEqual([]);
    expect((await b.db.storage.from("media").upload(`${b.workspaceId}/y.csv`, new Uint8Array([1]), { contentType: "text/csv" })).error).not.toBeNull();
    await admin.storage.from("media").remove([path]);
    const out = anonymous();
    for (const table of ["brands", "campaigns", "platforms"] as const) expect((await out.from(table).select("*")).error?.code, table).toBe("42501");
  });
});
