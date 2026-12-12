-- Helpers for the web server. Every function here is callable by the service role only.

-- First sign-in: one workspace per new user, even when several requests arrive at once
create or replace function public.create_first_workspace(p_user uuid, p_name text, p_currency text, p_timezone text, p_settings jsonb default '{}')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('first_workspace:' || p_user::text, 0));
  select workspace_id into v_id from public.workspace_members where user_id = p_user order by created_at limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.workspaces (name, currency, timezone, settings, created_by) values (p_name, p_currency, p_timezone, p_settings, p_user) returning id into v_id;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_id, p_user, 'owner');
  insert into public.demo_settings (workspace_id, seed) values (v_id, abs(hashtextextended(v_id::text, 0)) % 1000000000);
  insert into public.audit_log (workspace_id, actor_id, action, target_type, target_id, detail)
    values (v_id, p_user, 'workspace.created', 'workspace', v_id::text, jsonb_build_object('currency', p_currency, 'timezone', p_timezone));
  return v_id;
end $$;

-- What has been spent on generation: this calendar month for the workspace, and in total for one campaign
create or replace function public.generation_spend(p_workspace uuid, p_campaign uuid default null)
returns table (workspace_month numeric, campaign_total numeric) language sql stable security invoker set search_path = '' as $$
  select
    (select coalesce(sum(cost_usd), 0) from public.usage_costs where workspace_id = p_workspace and created_at >= date_trunc('month', now())),
    (select coalesce(sum(cost_usd), 0) from public.usage_costs where p_campaign is not null and campaign_id = p_campaign)
$$;

-- Runs one or more row changes and their memory_outbox rows in the same transaction.
-- p_writes: [{"table": "ads", "op": "insert" | "upsert" | "update", "values": {...} | [{...}], "match": {...}, "onConflict": ["id"]}]
-- p_outbox: [{"workspace_id", "kind", "payload", "source", "idempotency_key"}]
-- Returns one array of changed rows per write.
create or replace function public.write_with_outbox(p_writes jsonb, p_outbox jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  w jsonb; v_table text; v_op text; v_values jsonb; v_match jsonb; v_cols text; v_set text; v_where text; v_conflict text; v_rows jsonb; v_out jsonb := '[]';
begin
  for w in select value from jsonb_array_elements(coalesce(p_writes, '[]')) loop
    v_table := w ->> 'table'; v_op := w ->> 'op'; v_match := w -> 'match';
    v_values := case when jsonb_typeof(w -> 'values') = 'array' then w -> 'values' else jsonb_build_array(w -> 'values') end;
    if v_table is null or to_regclass(format('public.%I', v_table)) is null then raise exception 'write_with_outbox: unknown table %', v_table; end if;

    if v_op in ('insert', 'upsert') then
      select string_agg(format('%I', k), ', '), string_agg(format('%I = excluded.%I', k, k), ', ')
        into v_cols, v_set from (select distinct jsonb_object_keys(v) as k from jsonb_array_elements(v_values) v) s;
      if v_cols is null then raise exception 'write_with_outbox: no values for %', v_table; end if;
      v_conflict := '';
      if v_op = 'upsert' then
        select string_agg(format('%I', c), ', ') into v_conflict from jsonb_array_elements_text(w -> 'onConflict') c;
        if v_conflict is null then raise exception 'write_with_outbox: upsert into % needs onConflict', v_table; end if;
        v_conflict := format(' on conflict (%s) do update set %s', v_conflict, v_set);
      end if;
      execute format(
        'with changed as (insert into public.%I as t (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)%s returning t.*) select coalesce(jsonb_agg(to_jsonb(changed)), ''[]'') from changed',
        v_table, v_cols, v_cols, v_table, v_conflict) into v_rows using v_values;

    elsif v_op = 'update' then
      select string_agg(format('%I = v.%I', k, k), ', ') into v_set from jsonb_object_keys(v_values -> 0) k;
      select string_agg(format('t.%I = m.%I', k, k), ' and ') into v_where from jsonb_object_keys(v_match) k;
      if v_set is null or v_where is null then raise exception 'write_with_outbox: update of % needs values and match', v_table; end if;
      execute format(
        'with changed as (update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) v, jsonb_populate_record(null::public.%I, $2) m where %s returning t.*) select coalesce(jsonb_agg(to_jsonb(changed)), ''[]'') from changed',
        v_table, v_set, v_table, v_table, v_where) into v_rows using v_values -> 0, v_match;

    else raise exception 'write_with_outbox: unknown operation %', v_op;
    end if;
    v_out := v_out || jsonb_build_array(v_rows);
  end loop;

  insert into public.memory_outbox (workspace_id, kind, payload, source, idempotency_key)
    select (o ->> 'workspace_id')::uuid, o ->> 'kind', o -> 'payload', o ->> 'source', o ->> 'idempotency_key' from jsonb_array_elements(coalesce(p_outbox, '[]')) o
    on conflict (idempotency_key) do nothing;
  return v_out;
end $$;

-- Takes due outbox rows for sending and leases them, so two senders never take the same row.
-- Rows stay in order per workspace: anything behind a row that is waiting to retry waits too.
drop function if exists public.claim_memory_outbox(int, int);
create or replace function public.claim_memory_outbox(p_limit int default 100, p_lease_seconds int default 120, p_workspace uuid default null)
returns setof public.memory_outbox language sql volatile security invoker set search_path = '' as $$
  update public.memory_outbox o set attempts = o.attempts + 1, next_attempt_at = now() + make_interval(secs => p_lease_seconds)
  where o.id in (
    select d.id from public.memory_outbox d
    where d.status = 'pending' and d.next_attempt_at <= now() and (p_workspace is null or d.workspace_id = p_workspace)
      and not exists (select 1 from public.memory_outbox e where e.workspace_id = d.workspace_id and e.status = 'pending' and e.seq < d.seq and e.next_attempt_at > now())
    order by d.seq limit p_limit for update skip locked
  )
  returning o.*
$$;

-- Fixed-window request limits. Unlogged: losing the counters after a crash is harmless
create unlogged table if not exists public.rate_limits (
  key text primary key, used int not null default 0, window_ends_at timestamptz not null
);
create index if not exists rate_limits_ends_idx on public.rate_limits (window_ends_at);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant all on public.rate_limits to service_role;

create or replace function public.take_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns table (allowed boolean, remaining int, resets_at timestamptz) language plpgsql volatile security invoker set search_path = '' as $$
declare v_used int; v_ends timestamptz;
begin
  insert into public.rate_limits as r (key, used, window_ends_at) values (p_key, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update set
    used = case when r.window_ends_at <= now() then 1 else r.used + 1 end,
    window_ends_at = case when r.window_ends_at <= now() then excluded.window_ends_at else r.window_ends_at end
  returning r.used, r.window_ends_at into v_used, v_ends;
  if random() < 0.01 then delete from public.rate_limits where window_ends_at < now() - interval '1 hour'; end if;
  return query select v_used <= p_limit, greatest(p_limit - v_used, 0), v_ends;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.create_first_workspace(uuid, text, text, text, jsonb)', 'public.generation_spend(uuid, uuid)', 'public.write_with_outbox(jsonb, jsonb)',
    'public.claim_memory_outbox(int, int, uuid)', 'public.take_rate_limit(text, int, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
