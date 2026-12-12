-- Demo engine: what happened to each simulated ad object and when, on the demo clock. Only ever added to, so a later change cannot rewrite earlier results.
create table if not exists public.demo_entity_events (
  id bigint generated always as identity primary key, workspace_id uuid not null references public.workspaces (id) on delete cascade, entity_id uuid not null references public.platform_entities (id) on delete cascade,
  kind text not null check (kind in ('submitted', 'in_review', 'learning', 'live', 'rejected', 'paused', 'resumed', 'budget')), at timestamptz not null, reason text, daily_budget numeric check (daily_budget >= 0), created_at timestamptz not null default now()
);
comment on table public.demo_entity_events is 'Simulated review, pauses and budget changes per platform object. Server only';
create index if not exists demo_entity_events_entity_idx on public.demo_entity_events (entity_id, at, id);
create index if not exists demo_entity_events_workspace_idx on public.demo_entity_events (workspace_id);
-- An object goes through review once
create unique index if not exists demo_entity_events_review_once on public.demo_entity_events (entity_id, kind) where kind in ('submitted', 'in_review', 'learning', 'live', 'rejected');

-- What the simulator was told about an audience group when it first ran. Kept, so a new seed, profile or audience edit only affects later campaigns.
create table if not exists public.sim_groups (
  group_id uuid primary key references public.audience_groups (id) on delete cascade, workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade,
  campaign_key text not null, group_key text not null, seed bigint not null, profile jsonb not null, targeting jsonb not null, audience jsonb not null, created_at timestamptz not null default now()
);
comment on table public.sim_groups is 'Hidden inputs of the simulator per audience group. Server only';
create index if not exists sim_groups_workspace_idx on public.sim_groups (workspace_id);
create index if not exists sim_groups_campaign_idx on public.sim_groups (campaign_id);

alter table public.demo_settings add column if not exists clock_run jsonb, add column if not exists history_plan jsonb;
comment on column public.demo_settings.clock_run is 'The fast clock: {id, status, campaignId, days, realSeconds, ticks, tick, from, to, startedAt, beatAt}';
comment on column public.demo_settings.history_plan is 'The past campaigns planned for this account, so a platform connected later gets the same past. Holds hidden values';

do $$
declare t text;
begin
  foreach t in array array['demo_entity_events', 'sim_groups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Every pause, start and budget change the app saves is kept with the demo time it happened at, whoever made it.
create or replace function private.record_demo_entity_event() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz; v_kind text; v_was text;
begin
  if not new.is_demo or (select is_history from public.campaigns where id = new.campaign_id) then return new; end if;
  v_at := public.demo_now(new.workspace_id);
  v_was := case when tg_op = 'UPDATE' then old.plain_status else 'created' end;

  if new.daily_budget is not null and (tg_op = 'INSERT' or new.daily_budget is distinct from old.daily_budget) then
    insert into public.demo_entity_events (workspace_id, entity_id, kind, at, daily_budget) values (new.workspace_id, new.id, 'budget', v_at, new.daily_budget);
  end if;

  if new.plain_status is distinct from v_was then
    if new.plain_status = 'paused' and v_was not in ('created', 'ended', 'error') then v_kind := 'paused';
    elsif new.plain_status in ('submitted', 'in_review', 'learning', 'live') and v_was in ('created', 'paused', 'error') then
      v_kind := case when exists (select 1 from public.demo_entity_events where entity_id = new.id and kind = 'submitted') then 'resumed' else 'submitted' end;
    end if;
    if v_kind is not null then
      insert into public.demo_entity_events (workspace_id, entity_id, kind, at) values (new.workspace_id, new.id, v_kind, v_at) on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists record_demo_entity_event on public.platform_entities;
create trigger record_demo_entity_event after insert or update of plain_status, daily_budget on public.platform_entities for each row execute function private.record_demo_entity_event();

-- The fast clock. The demo time stands still inside a tick and moves between ticks, so the same seed plays the same way. It never moves back.
create or replace function public.demo_clock_start(p_workspace uuid, p_run text, p_days int, p_seconds int, p_ticks int, p_campaign uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v public.demo_settings; v_now timestamptz;
begin
  select * into v from public.demo_settings where workspace_id = p_workspace for update;
  if not found then raise exception 'no demo settings for this workspace'; end if;
  if v.clock_run ->> 'id' = p_run then return case when v.clock_run ->> 'status' = 'playing' then v.clock_run end; end if;
  if v.clock_run ->> 'status' = 'playing' and (v.clock_run ->> 'beatAt')::timestamptz > now() - interval '3 minutes' then return null; end if;
  v_now := public.demo_now(p_workspace);
  update public.demo_settings set clock_speed = 0, clock_real_anchor = now(), clock_sim_anchor = v_now, clock_run = jsonb_build_object(
    'id', p_run, 'status', 'playing', 'campaignId', p_campaign, 'days', p_days, 'realSeconds', p_seconds, 'ticks', p_ticks, 'tick', 0,
    'from', v_now, 'to', v_now + make_interval(days => p_days), 'startedAt', now(), 'beatAt', now())
    where workspace_id = p_workspace returning clock_run into v.clock_run;
  return v.clock_run;
end $$;

-- Null when the run was paused or replaced
create or replace function public.demo_clock_tick(p_workspace uuid, p_run text, p_tick int)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v public.demo_settings; v_from timestamptz; v_to timestamptz; v_at timestamptz;
begin
  select * into v from public.demo_settings where workspace_id = p_workspace for update;
  if not found or v.clock_run ->> 'id' is distinct from p_run or v.clock_run ->> 'status' <> 'playing' then return null; end if;
  v_from := (v.clock_run ->> 'from')::timestamptz; v_to := (v.clock_run ->> 'to')::timestamptz;
  v_at := greatest(public.demo_now(p_workspace), v_from + (v_to - v_from) * least(1, p_tick::double precision / (v.clock_run ->> 'ticks')::int));
  update public.demo_settings set clock_speed = 0, clock_real_anchor = now(), clock_sim_anchor = v_at,
    clock_run = v.clock_run || jsonb_build_object('tick', greatest(p_tick, (v.clock_run ->> 'tick')::int), 'beatAt', now())
    where workspace_id = p_workspace returning clock_run into v.clock_run;
  return v.clock_run || jsonb_build_object('now', v_at);
end $$;

-- Ends a run where it stands, after which demo time passes as real time does. Without p_run it ends whichever run is playing
create or replace function public.demo_clock_stop(p_workspace uuid, p_status text, p_run text default null)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare v public.demo_settings; v_now timestamptz;
begin
  select * into v from public.demo_settings where workspace_id = p_workspace for update;
  if not found then return now(); end if;
  v_now := public.demo_now(p_workspace);
  if v.clock_run ->> 'status' <> 'playing' or (p_run is not null and v.clock_run ->> 'id' is distinct from p_run) then return v_now; end if;
  update public.demo_settings set clock_speed = 1, clock_real_anchor = now(), clock_sim_anchor = v_now, clock_run = v.clock_run || jsonb_build_object('status', p_status, 'beatAt', now()) where workspace_id = p_workspace;
  return v_now;
end $$;

-- Takes a workspace back to the start in one go: either everything below is gone or nothing is
create or replace function public.demo_reset(p_workspace uuid, p_keep_scan boolean default true, p_keep_connections boolean default true)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_campaigns int; v_lessons int;
begin
  perform 1 from public.demo_settings where workspace_id = p_workspace for update;
  delete from public.metrics_raw where workspace_id = p_workspace;
  delete from public.metric_pulls where workspace_id = p_workspace;
  delete from public.memory_outbox where workspace_id = p_workspace;
  delete from public.suggested_actions where workspace_id = p_workspace;
  delete from public.insights where workspace_id = p_workspace;
  delete from public.judge_grades where workspace_id = p_workspace;
  delete from public.digests where workspace_id = p_workspace;
  delete from public.lessons where workspace_id = p_workspace;
  get diagnostics v_lessons = row_count;
  delete from public.notifications where workspace_id = p_workspace;
  delete from public.progress_events where workspace_id = p_workspace and subject_type <> 'demo' and (not p_keep_scan or subject_type <> 'brand');
  delete from public.banned_phrases where workspace_id = p_workspace and learned_from is not null;
  delete from public.campaigns where workspace_id = p_workspace;
  get diagnostics v_campaigns = row_count;
  -- What the audience tests and past winners added is part of the demo, not of the brand
  delete from public.phrases where workspace_id = p_workspace and (simulated or source_type = 'twin');
  delete from public.personas where workspace_id = p_workspace and source in ('winner', 'split');
  update public.brands set creative_settings = creative_settings - 'voicePreferences' where workspace_id = p_workspace and creative_settings ? 'voicePreferences';
  if not p_keep_connections then
    delete from public.ad_connections where workspace_id = p_workspace and mode = 'demo';
    delete from public.setup_progress where workspace_id = p_workspace;
  end if;
  if not p_keep_scan then
    delete from public.phrases where workspace_id = p_workspace;
    delete from public.personas where workspace_id = p_workspace;
    delete from public.facts where workspace_id = p_workspace;
    delete from public.brand_assets where workspace_id = p_workspace;
    delete from public.products where workspace_id = p_workspace;
    delete from public.web_pages where workspace_id = p_workspace;
    delete from public.competitors where workspace_id = p_workspace;
    update public.brands set status = 'scanning', card = null, positioning = null, design_profile = null, market_map = null, answers = '{}', corrections = '{}', creative_settings = '{}', socials = '[]', scan_error = null, last_scanned_at = null, next_scan_at = null where workspace_id = p_workspace;
  end if;
  update public.demo_settings set clock_speed = 1, clock_real_anchor = now(), clock_sim_anchor = now(), clock_run = null, history_plan = null, history_seeded = false where workspace_id = p_workspace;
  return jsonb_build_object('campaigns', v_campaigns, 'lessons', v_lessons);
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.demo_clock_start(uuid, text, int, int, int, uuid)', 'public.demo_clock_tick(uuid, text, int)', 'public.demo_clock_stop(uuid, text, text)', 'public.demo_reset(uuid, boolean, boolean)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
