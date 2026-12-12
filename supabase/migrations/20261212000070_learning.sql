-- Learning: the numbers behind every lesson, the review of each finished campaign, and helpers for the settings and admin screens.

-- How results become lessons. Rows, so they can be tuned from the admin screen.
create table if not exists public.learning_rules (key text primary key, label text not null, params jsonb not null, updated_at timestamptz not null default now());
alter table public.learning_rules enable row level security;
revoke all on public.learning_rules from anon, authenticated;
grant all on public.learning_rules to service_role;
insert into public.learning_rules (key, label, params) values
  ('lessons', 'When a lesson is kept', '{"minAds": 2, "margin": 0.1, "agreeShare": 0.6, "clearAds": 4, "maxPerCampaign": 6, "maxEvidence": 24}'),
  ('recall', 'What the planner is reminded of', '{"timeoutMs": 3000, "lessons": 8, "traits": 5, "similarAds": 5, "minSimilarity": 0.2}'),
  ('judge', 'How fast the audience test earns trust', '{"priorComparisons": 10}'),
  ('digest', 'The weekly summary', '{"weekday": 1, "hour": 8, "lessons": 3}'),
  ('voice', 'When an edit becomes a preference', '{"minAds": 3}')
on conflict (key) do nothing;

alter table public.lessons
  add column if not exists next_time text, add column if not exists confidence text not null default 'clear', add column if not exists updated_at timestamptz not null default now(),
  add column if not exists retired_at timestamptz, add column if not exists retired_reason text;
alter table public.lessons drop constraint if exists lessons_confidence_check;
alter table public.lessons add constraint lessons_confidence_check check (confidence in ('clear', 'early'));
comment on column public.lessons.effect is 'Share better (above 0) or worse (below 0) than comparable ads without the trait';
comment on column public.lessons.retired_at is 'Set when later results contradicted it. A lesson the owner switched off has enabled = false and no retired_at';

create table if not exists public.campaign_reviews (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade, workspace_id uuid not null references public.workspaces (id) on delete cascade,
  verdict text not null, to_test jsonb not null default '[]', kept int not null default 0, refused int not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
comment on table public.campaign_reviews is 'What the analyst said when a campaign ended, and how many of its lessons the numbers did not support';
create index if not exists campaign_reviews_workspace_idx on public.campaign_reviews (workspace_id);
alter table public.campaign_reviews enable row level security;
drop policy if exists member_read on public.campaign_reviews;
create policy member_read on public.campaign_reviews for select to authenticated using (workspace_id in (select private.my_workspaces()));
revoke all on public.campaign_reviews from anon, authenticated;
grant select on public.campaign_reviews to authenticated;
grant all on public.campaign_reviews to service_role;

create index if not exists prompt_templates_key_idx on public.prompt_templates (key, version desc);
create index if not exists usage_costs_created_idx on public.usage_costs (created_at desc);
create index if not exists progress_events_created_idx on public.progress_events (created_at desc);
create index if not exists memory_outbox_failed_idx on public.memory_outbox (workspace_id, seq) where status = 'failed';

-- Win rate of each copy framework: the newest checkpoint per ad and platform that spent enough. Null brand means every brand of the workspace
create or replace function public.framework_results(p_workspace uuid, p_source text, p_brand uuid default null)
returns table (framework text, goal text, ads bigint, wins bigint, avg_index numeric) language sql stable security invoker set search_path = '' as $$
  with last as (
    select distinct on (o.ad_id, o.platform) o.ad_id, o.quality_index from public.outcomes o
    where o.workspace_id = p_workspace and o.source = p_source and o.enough_spend order by o.ad_id, o.platform, o.day desc
  ), per_ad as (select ad_id, avg(quality_index) as idx from last group by ad_id)
  select a.traits ->> 'framework', c.goal, count(*), count(*) filter (where p.idx > 1), round(avg(p.idx), 3)
  from per_ad p join public.ads a on a.id = p.ad_id join public.campaigns c on c.id = a.campaign_id
  where a.workspace_id = p_workspace and (p_brand is null or a.brand_id = p_brand) and a.traits ->> 'framework' is not null group by 1, 2
$$;

-- What making ads has cost, by whatever the screen asks for
create or replace function public.usage_summary(p_since timestamptz, p_until timestamptz, p_by text[], p_workspace uuid default null)
returns table (workspace_id uuid, campaign_id uuid, vendor text, task text, model_id text, day date, calls bigint, failed bigint, cached bigint, cost_usd numeric, avg_latency_ms numeric)
language sql stable security invoker set search_path = '' as $$
  select case when 'workspace' = any (p_by) then u.workspace_id end, case when 'campaign' = any (p_by) then u.campaign_id end, case when 'vendor' = any (p_by) then u.vendor end,
    case when 'task' = any (p_by) then u.task end, case when 'model' = any (p_by) then u.model_id end, case when 'day' = any (p_by) then u.created_at::date end,
    count(*), count(*) filter (where not u.ok), count(*) filter (where u.cached), sum(u.cost_usd), round(avg(u.latency_ms) filter (where not u.cached))
  from public.usage_costs u where u.created_at >= p_since and u.created_at < p_until and (p_workspace is null or u.workspace_id = p_workspace)
  group by 1, 2, 3, 4, 5, 6
$$;

-- The jobs people started, newest first: one row per brand, campaign, ad or demo that reported progress
create or replace function public.pipeline_subjects(p_since timestamptz, p_limit int default 50, p_workspace uuid default null)
returns table (workspace_id uuid, subject_type text, subject_id uuid, started_at timestamptz, last_at timestamptz, events bigint, failed bigint)
language sql stable security invoker set search_path = '' as $$
  select e.workspace_id, e.subject_type, e.subject_id, min(e.created_at), max(e.created_at), count(*), count(*) filter (where e.status = 'failed')
  from public.progress_events e where e.created_at >= p_since and (p_workspace is null or e.workspace_id = p_workspace)
  group by 1, 2, 3 order by 5 desc limit least(p_limit, 200)
$$;

create or replace function public.outbox_health()
returns table (workspace_id uuid, pending bigint, failed bigint, done bigint, oldest_pending timestamptz, last_sent timestamptz, last_error text)
language sql stable security invoker set search_path = '' as $$
  select o.workspace_id, count(*) filter (where o.status = 'pending'), count(*) filter (where o.status = 'failed'), count(*) filter (where o.status = 'done'), min(o.created_at) filter (where o.status = 'pending'), max(o.sent_at),
    (array_agg(o.error order by o.seq desc) filter (where o.error is not null and o.status <> 'done'))[1]
  from public.memory_outbox o group by 1 order by 3 desc, 2 desc
$$;

-- Everything a workspace stored, so deleting it leaves no files behind
create or replace function public.workspace_files(p_workspace uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o where o.bucket_id = 'media' and (storage.foldername(o.name))[1] = p_workspace::text
$$;

-- One version of a prompt is active at a time. New versions start from the highest number there is
create or replace function public.save_prompt_version(p_key text, p_system text, p_template text, p_notes text, p_activate boolean)
returns public.prompt_templates language plpgsql security invoker set search_path = '' as $$
declare v public.prompt_templates; v_task text; v_last int;
begin
  perform pg_advisory_xact_lock(hashtextextended('prompt:' || p_key, 0));
  select task, version into v_task, v_last from public.prompt_templates where key = p_key order by version desc limit 1;
  if v_task is null then raise exception 'unknown prompt %', p_key; end if;
  if p_activate then update public.prompt_templates set active = false where key = p_key and active; end if;
  insert into public.prompt_templates (key, version, task, system, template, notes, active) values (p_key, v_last + 1, v_task, p_system, p_template, p_notes, p_activate) returning * into v;
  return v;
end $$;
create or replace function public.activate_prompt_version(p_key text, p_version int)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('prompt:' || p_key, 0));
  if not exists (select 1 from public.prompt_templates where key = p_key and version = p_version) then return false; end if;
  update public.prompt_templates set active = false where key = p_key and active and version <> p_version;
  update public.prompt_templates set active = true where key = p_key and version = p_version;
  return true;
end $$;

-- Changes or removes one member. A workspace always keeps an owner, also when two people are changed at the same moment. Null role removes
create or replace function public.change_member(p_workspace uuid, p_user uuid, p_role text)
returns text language plpgsql security invoker set search_path = '' as $$
declare v_role text;
begin
  perform 1 from public.workspaces where id = p_workspace for update;
  select role into v_role from public.workspace_members where workspace_id = p_workspace and user_id = p_user;
  if v_role is null then return 'missing'; end if;
  if v_role = 'owner' and p_role is distinct from 'owner' and (select count(*) from public.workspace_members where workspace_id = p_workspace and role = 'owner') <= 1 then return 'last_owner'; end if;
  if p_role is null then delete from public.workspace_members where workspace_id = p_workspace and user_id = p_user;
  else update public.workspace_members set role = p_role where workspace_id = p_workspace and user_id = p_user; end if;
  return 'ok';
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.framework_results(uuid, text, uuid)', 'public.usage_summary(timestamptz, timestamptz, text[], uuid)', 'public.pipeline_subjects(timestamptz, int, uuid)', 'public.outbox_health()', 'public.workspace_files(uuid)',
    'public.save_prompt_version(text, text, text, text, boolean)', 'public.activate_prompt_version(text, int)', 'public.change_member(uuid, uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
