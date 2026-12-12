create table public.platform_entities (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade, platform text not null references public.platforms (key),
  connection_id uuid not null references public.ad_connections (id) on delete cascade, level text not null check (level in ('campaign', 'group', 'ad')), external_id text not null, parent_external_id text, group_id uuid references public.audience_groups (id) on delete set null,
  ad_id uuid references public.ads (id) on delete set null, related_ids jsonb not null default '{}', platform_status jsonb not null default '{}', plain_status text not null default 'created' check (plain_status in ('created', 'submitted', 'in_review', 'live', 'learning', 'paused', 'rejected', 'ended', 'error')),
  review_reason text, objective text, bid_strategy text, daily_budget numeric, is_demo boolean not null default true, last_synced_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (platform, connection_id, external_id)
);
create index platform_entities_external_idx on public.platform_entities (external_id);
create index platform_entities_campaign_idx on public.platform_entities (campaign_id, platform, level);
create index platform_entities_ad_idx on public.platform_entities (ad_id);
create index platform_entities_group_idx on public.platform_entities (group_id);
create index platform_entities_connection_idx on public.platform_entities (connection_id);
create index platform_entities_workspace_idx on public.platform_entities (workspace_id);

create table public.publish_runs (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade,
  status text not null default 'preflight' check (status in ('preflight', 'needs_answer', 'publishing', 'done', 'partial', 'failed')), platforms text[] not null, ad_ids uuid[] not null, preflight jsonb, rejection jsonb,
  requested_by uuid references auth.users (id) on delete set null, started_at timestamptz not null default now(), finished_at timestamptz
);
create index publish_runs_campaign_idx on public.publish_runs (campaign_id, started_at desc);
create index publish_runs_workspace_idx on public.publish_runs (workspace_id);
create table public.publish_steps (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, run_id uuid not null references public.publish_runs (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade,
  platform text not null references public.platforms (key), seq int not null, kind text not null, label text not null, level text, group_id uuid, ad_id uuid, entity_id uuid references public.platform_entities (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed', 'skipped')), attempt int not null default 0, method text, url text, request jsonb, response jsonb, platform_status text, plain_status text,
  error_plain text, error_raw jsonb, auto_fix jsonb, started_at timestamptz, finished_at timestamptz, created_at timestamptz not null default now(), unique (run_id, platform, seq)
);
create index publish_steps_campaign_idx on public.publish_steps (campaign_id);
create index publish_steps_workspace_idx on public.publish_steps (workspace_id);
create index publish_steps_entity_idx on public.publish_steps (entity_id);

create table public.metric_pulls (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, connection_id uuid not null references public.ad_connections (id) on delete cascade, campaign_id uuid references public.campaigns (id) on delete cascade, platform text not null references public.platforms (key),
  kind text not null check (kind in ('daily', 'hourly', 'breakdown', 'reach', 'status', 'backfill')), request jsonb not null, since date, until date, status text not null default 'running' check (status in ('running', 'done', 'failed')), rows int, error text, source text not null check (source in ('demo', 'live')), started_at timestamptz not null default now(), finished_at timestamptz
);
create index metric_pulls_fresh_idx on public.metric_pulls (workspace_id, platform, finished_at desc);
create index metric_pulls_connection_idx on public.metric_pulls (connection_id);
create index metric_pulls_campaign_idx on public.metric_pulls (campaign_id);

create table public.metrics_raw (
  id bigint generated always as identity, workspace_id uuid not null, pull_id uuid not null, platform text not null, api_version text not null, response jsonb not null, source text not null check (source in ('demo', 'live')), fetched_at timestamptz not null default now(), primary key (id, fetched_at)
) partition by range (fetched_at);
create index metrics_raw_workspace_idx on public.metrics_raw (workspace_id, platform, fetched_at desc);
create index metrics_raw_pull_idx on public.metrics_raw (pull_id);
create table private.metrics_raw_default partition of public.metrics_raw default;
create function private.ensure_metrics_raw_partition(p_month date) returns void language plpgsql security definer set search_path = '' as $$
declare v_start date := date_trunc('month', p_month)::date; v_name text := 'metrics_raw_' || to_char(p_month, 'YYYY_MM');
begin
  if to_regclass('private.' || v_name) is null then
    execute format('create table private.%I partition of public.metrics_raw for values from (%L) to (%L)', v_name, v_start, (v_start + interval '1 month')::date);
  end if;
end $$;
do $$ begin for i in -1..12 loop perform private.ensure_metrics_raw_partition((date_trunc('month', now()) + make_interval(months => i))::date); end loop; end $$;

create table public.metrics_daily (
  id bigint generated always as identity primary key, workspace_id uuid not null references public.workspaces (id) on delete cascade, connection_id uuid not null references public.ad_connections (id) on delete cascade, entity_id uuid not null references public.platform_entities (id) on delete cascade,
  platform text not null, level text not null check (level in ('campaign', 'group', 'ad')), campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid references public.audience_groups (id) on delete cascade, ad_id uuid references public.ads (id) on delete cascade, date date not null, attribution text not null,
  currency text not null, fx_rate numeric not null default 1, spend numeric not null default 0, spend_ws numeric not null default 0, impressions bigint not null default 0, reach bigint, clicks bigint, link_clicks bigint, results numeric, conversion_value numeric, conversion_value_ws numeric,
  video_starts bigint, video_views_short bigint, video_views_long bigint, video_p25 bigint, video_p50 bigint, video_p75 bigint, video_p100 bigint, watch_seconds numeric, engagement bigint, extras jsonb not null default '{}', is_final boolean not null default false,
  source text not null check (source in ('demo', 'live')), updated_at timestamptz not null default now(), unique (entity_id, date, attribution)
);
create index metrics_daily_ws_idx on public.metrics_daily (workspace_id, platform, level, date);
create index metrics_daily_campaign_idx on public.metrics_daily (campaign_id, level, date);
create index metrics_daily_ad_idx on public.metrics_daily (ad_id, date);
create index metrics_daily_group_idx on public.metrics_daily (group_id);
create index metrics_daily_connection_idx on public.metrics_daily (connection_id);
create table public.metrics_hourly (
  entity_id uuid not null references public.platform_entities (id) on delete cascade, date date not null, hour int not null check (hour between 0 and 23), workspace_id uuid not null references public.workspaces (id) on delete cascade, platform text not null, campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid, ad_id uuid,
  spend_ws numeric not null default 0, impressions bigint not null default 0, link_clicks bigint, results numeric, source text not null, updated_at timestamptz not null default now(), primary key (entity_id, date, hour)
);
create index metrics_hourly_ws_idx on public.metrics_hourly (workspace_id, date);
create index metrics_hourly_campaign_idx on public.metrics_hourly (campaign_id, date);
create table public.metric_breakdowns_daily (
  id bigint generated always as identity primary key, workspace_id uuid not null references public.workspaces (id) on delete cascade, entity_id uuid not null references public.platform_entities (id) on delete cascade, platform text not null, campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid references public.audience_groups (id) on delete cascade, ad_id uuid references public.ads (id) on delete cascade,
  date date not null, breakdown text not null, value text not null, spend_ws numeric not null default 0, impressions bigint not null default 0, link_clicks bigint, results numeric, conversion_value_ws numeric, source text not null, updated_at timestamptz not null default now(), unique (entity_id, date, breakdown, value)
);
create index metric_breakdowns_ws_idx on public.metric_breakdowns_daily (workspace_id, breakdown, date);
create index metric_breakdowns_campaign_idx on public.metric_breakdowns_daily (campaign_id, breakdown);
create index metric_breakdowns_group_idx on public.metric_breakdowns_daily (group_id);
create index metric_breakdowns_ad_idx on public.metric_breakdowns_daily (ad_id);
-- Reach is never summed across days or platforms; it comes from its own range pulls
create table public.metric_reach (
  entity_id uuid not null references public.platform_entities (id) on delete cascade, range_key text not null, since date not null, until date not null, workspace_id uuid not null references public.workspaces (id) on delete cascade, platform text not null, campaign_id uuid not null references public.campaigns (id) on delete cascade,
  reach bigint not null, impressions bigint not null, source text not null, updated_at timestamptz not null default now(), primary key (entity_id, range_key)
);
create index metric_reach_campaign_idx on public.metric_reach (campaign_id, platform);
create index metric_reach_workspace_idx on public.metric_reach (workspace_id);
-- Site-side cross-check from the app's own UTM tags
create table public.site_results_daily (
  ad_id uuid not null references public.ads (id) on delete cascade, platform text not null, date date not null, workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade, visits bigint not null default 0, results numeric not null default 0, source text not null, primary key (ad_id, platform, date)
);
create index site_results_campaign_idx on public.site_results_daily (campaign_id, date);
create index site_results_workspace_idx on public.site_results_daily (workspace_id, date);

-- Dashboard rollups, built only from ad-level rows
create table public.metrics_rollup_daily (
  workspace_id uuid not null references public.workspaces (id) on delete cascade, source text not null, date date not null, platform text not null, campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid not null references public.audience_groups (id) on delete cascade, ad_id uuid not null references public.ads (id) on delete cascade,
  spend numeric not null, impressions bigint not null, clicks bigint not null, link_clicks bigint not null, results numeric not null, conversion_value numeric not null, video_starts bigint not null, video_views_short bigint not null, video_views_long bigint not null, video_p25 bigint not null, video_p50 bigint not null, video_p75 bigint not null, video_p100 bigint not null, watch_seconds numeric not null, engagement bigint not null,
  is_final boolean not null, updated_at timestamptz not null default now(), primary key (ad_id, platform, date, source)
);
create index rollup_ws_date_idx on public.metrics_rollup_daily (workspace_id, source, date) include (platform, campaign_id, spend, results);
create index rollup_campaign_idx on public.metrics_rollup_daily (campaign_id, date);
create index rollup_group_idx on public.metrics_rollup_daily (group_id);

create function public.refresh_rollups(p_campaign_ids uuid[], p_since date, p_until date) returns int language plpgsql security definer set search_path = '' as $$
declare v_rows int;
begin
  insert into public.metrics_rollup_daily as r
  select workspace_id, source, date, platform, campaign_id, group_id, ad_id, sum(spend_ws), sum(impressions), sum(coalesce(clicks, 0)), sum(coalesce(link_clicks, 0)), sum(coalesce(results, 0)), sum(coalesce(conversion_value_ws, 0)),
    sum(coalesce(video_starts, 0)), sum(coalesce(video_views_short, 0)), sum(coalesce(video_views_long, 0)), sum(coalesce(video_p25, 0)), sum(coalesce(video_p50, 0)), sum(coalesce(video_p75, 0)), sum(coalesce(video_p100, 0)), sum(coalesce(watch_seconds, 0)), sum(coalesce(engagement, 0)), bool_and(is_final), now()
  from public.metrics_daily
  where level = 'ad' and campaign_id = any (p_campaign_ids) and date between p_since and p_until and ad_id is not null and group_id is not null
  group by workspace_id, source, date, platform, campaign_id, group_id, ad_id
  on conflict (ad_id, platform, date, source) do update set spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks, link_clicks = excluded.link_clicks, results = excluded.results, conversion_value = excluded.conversion_value,
    video_starts = excluded.video_starts, video_views_short = excluded.video_views_short, video_views_long = excluded.video_views_long, video_p25 = excluded.video_p25, video_p50 = excluded.video_p50, video_p75 = excluded.video_p75, video_p100 = excluded.video_p100, watch_seconds = excluded.watch_seconds, engagement = excluded.engagement, is_final = excluded.is_final, updated_at = now();
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- One query for every dashboard view. Security invoker, so row-level security applies to the caller
create function public.metrics_query(p_workspace uuid, p_source text, p_since date, p_until date, p_dims text[], p_platforms text[] default null, p_campaigns uuid[] default null, p_group uuid default null, p_ad uuid default null, p_goal text default null, p_format text default null)
returns table (platform text, campaign_id uuid, group_id uuid, ad_id uuid, date date, spend numeric, impressions numeric, clicks numeric, link_clicks numeric, results numeric, conversion_value numeric, video_starts numeric, video_views_short numeric, video_views_long numeric, video_p25 numeric, video_p50 numeric, video_p75 numeric, video_p100 numeric, watch_seconds numeric, engagement numeric, is_final boolean)
language sql stable security invoker set search_path = '' as $$
  select case when 'platform' = any (p_dims) then r.platform end, case when 'campaign' = any (p_dims) then r.campaign_id end, case when 'group' = any (p_dims) then r.group_id end, case when 'ad' = any (p_dims) then r.ad_id end, case when 'date' = any (p_dims) then r.date end,
    sum(r.spend), sum(r.impressions), sum(r.clicks), sum(r.link_clicks), sum(r.results), sum(r.conversion_value), sum(r.video_starts), sum(r.video_views_short), sum(r.video_views_long), sum(r.video_p25), sum(r.video_p50), sum(r.video_p75), sum(r.video_p100), sum(r.watch_seconds), sum(r.engagement), bool_and(r.is_final)
  from public.metrics_rollup_daily r
  where r.workspace_id = p_workspace and r.source = p_source and r.date between p_since and p_until
    and (p_platforms is null or r.platform = any (p_platforms)) and (p_campaigns is null or r.campaign_id = any (p_campaigns)) and (p_group is null or r.group_id = p_group) and (p_ad is null or r.ad_id = p_ad)
    and (p_goal is null or exists (select 1 from public.campaigns c where c.id = r.campaign_id and c.goal = p_goal)) and (p_format is null or exists (select 1 from public.ads a where a.id = r.ad_id and a.format = p_format))
  group by 1, 2, 3, 4, 5
$$;

create table public.insights (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid references public.brands (id) on delete cascade, campaign_id uuid references public.campaigns (id) on delete cascade, group_id uuid references public.audience_groups (id) on delete cascade, ad_id uuid references public.ads (id) on delete cascade,
  platform text, kind text not null references public.insight_rules (kind), severity text not null default 'info' check (severity in ('good', 'info', 'warn', 'urgent')), what text not null, why text not null, money_at_stake numeric, action_label text, evidence jsonb not null default '[]', dedupe_key text not null,
  status text not null default 'open' check (status in ('open', 'acted', 'dismissed', 'expired')), source text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index insights_open_dedupe on public.insights (workspace_id, dedupe_key) where status = 'open';
create index insights_open_idx on public.insights (workspace_id, campaign_id, money_at_stake desc nulls last) where status = 'open';
create index insights_campaign_idx on public.insights (campaign_id);
create index insights_brand_idx on public.insights (brand_id);
create index insights_group_idx on public.insights (group_id);
create index insights_ad_idx on public.insights (ad_id);
create index insights_kind_idx on public.insights (kind);
create table public.suggested_actions (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, insight_id uuid references public.insights (id) on delete set null, campaign_id uuid references public.campaigns (id) on delete cascade, payload jsonb not null, label text not null, reason text,
  moves_money boolean not null default false, status text not null default 'proposed' check (status in ('proposed', 'applying', 'applied', 'dismissed', 'undone', 'failed', 'expired')), applied_by text check (applied_by in ('user', 'autopilot')), applied_user uuid references auth.users (id) on delete set null, undo jsonb, error text,
  created_at timestamptz not null default now(), applied_at timestamptz, undone_at timestamptz
);
create index suggested_actions_ws_idx on public.suggested_actions (workspace_id, status, created_at desc);
create index suggested_actions_campaign_idx on public.suggested_actions (campaign_id);
create index suggested_actions_insight_idx on public.suggested_actions (insight_id);

create table public.outcomes (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade, ad_id uuid not null references public.ads (id) on delete cascade, platform text not null, day int not null check (day in (1, 3, 7, 14)),
  quality_index numeric not null, benchmark_index numeric, cost_per_result numeric, ctr numeric, hook_rate numeric, frequency numeric, spend numeric not null, results numeric not null, is_final boolean not null, enough_spend boolean not null, source text not null, scored_at timestamptz not null default now(), unique (ad_id, platform, day)
);
create index outcomes_campaign_idx on public.outcomes (campaign_id);
create index outcomes_workspace_idx on public.outcomes (workspace_id);
create table public.judge_grades (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid references public.campaigns (id) on delete cascade, sector text not null, platform text not null, round int not null, comparisons int not null, matches int not null, match_rate numeric, weight numeric not null, source text not null, created_at timestamptz not null default now()
);
create index judge_grades_ws_idx on public.judge_grades (workspace_id, created_at desc);
create index judge_grades_campaign_idx on public.judge_grades (campaign_id);
create table public.lessons (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade, campaign_id uuid references public.campaigns (id) on delete set null, text text not null, trait text, value text, platform text, audience text, effect numeric, evidence jsonb not null default '[]',
  enabled boolean not null default true, branch text not null check (branch in ('demo', 'main')), graph_commit text, created_at timestamptz not null default now()
);
create index lessons_brand_idx on public.lessons (brand_id, branch) where enabled;
create index lessons_workspace_idx on public.lessons (workspace_id);
create index lessons_campaign_idx on public.lessons (campaign_id);
create table public.digests (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade, week_start date not null, content jsonb not null, draft_campaign_id uuid references public.campaigns (id) on delete set null, emailed_at timestamptz, created_at timestamptz not null default now(), unique (brand_id, week_start)
);
create index digests_workspace_idx on public.digests (workspace_id);
create index digests_draft_idx on public.digests (draft_campaign_id);

create table public.memory_outbox (
  id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, workspace_id uuid not null references public.workspaces (id) on delete cascade, kind text not null check (kind in ('brand', 'lineage', 'platform_ads', 'brox_run', 'outcome', 'insight', 'edit')), payload jsonb not null, source text not null check (source in ('real', 'simulated')), idempotency_key text not null unique,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')), attempts int not null default 0, next_attempt_at timestamptz not null default now(), error text, created_at timestamptz not null default now(), sent_at timestamptz
);
create index memory_outbox_pending_idx on public.memory_outbox (next_attempt_at, seq) where status = 'pending';
create index memory_outbox_workspace_idx on public.memory_outbox (workspace_id, seq);

create table public.usage_costs (
  id bigint generated always as identity primary key, workspace_id uuid references public.workspaces (id) on delete cascade, campaign_id uuid references public.campaigns (id) on delete set null, ad_id uuid references public.ads (id) on delete set null, vendor text not null, task text, model_id text, units jsonb not null default '{}', cost_usd numeric not null default 0, latency_ms int, cached boolean not null default false, ok boolean not null default true, error text, created_at timestamptz not null default now()
);
create index usage_costs_ws_idx on public.usage_costs (workspace_id, created_at desc);
create index usage_costs_campaign_idx on public.usage_costs (campaign_id);
create index usage_costs_ad_idx on public.usage_costs (ad_id);
create table public.audit_log (
  id bigint generated always as identity primary key, workspace_id uuid references public.workspaces (id) on delete cascade, actor_id uuid references auth.users (id) on delete set null, actor text not null default 'user' check (actor in ('user', 'autopilot', 'system')), action text not null, target_type text, target_id text, detail jsonb not null default '{}', created_at timestamptz not null default now()
);
create index audit_log_ws_idx on public.audit_log (workspace_id, created_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, kind text not null, title text not null, body text, href text, dedupe_key text, read_at timestamptz, created_at timestamptz not null default now(), unique (workspace_id, dedupe_key)
);
create index notifications_ws_idx on public.notifications (workspace_id, created_at desc);

-- Internal: webhooks, caches, demo engine. No browser access
create table public.webhook_events (provider text not null, event_id text not null, payload jsonb not null default '{}', received_at timestamptz not null default now(), primary key (provider, event_id));
create table public.integration_cache (key text primary key, vendor text not null, response jsonb not null, expires_at timestamptz, created_at timestamptz not null default now());
create index integration_cache_expiry_idx on public.integration_cache (expires_at) where expires_at is not null;
create table public.demo_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade, seed bigint not null, account_profile jsonb not null default '{"age":"established"}', clock_speed numeric not null default 1, clock_real_anchor timestamptz not null default now(), clock_sim_anchor timestamptz not null default now(), reject_platform text references public.platforms (key), show_api_requests boolean not null default true, replay_mode boolean not null default false, history_seeded boolean not null default false, updated_at timestamptz not null default now()
);
create index demo_settings_reject_idx on public.demo_settings (reject_platform);
create table public.sim_ads (
  ad_id uuid primary key references public.ads (id) on delete cascade, workspace_id uuid not null references public.workspaces (id) on delete cascade, appeal numeric not null, components jsonb not null, created_at timestamptz not null default now()
);
create index sim_ads_workspace_idx on public.sim_ads (workspace_id);
comment on table public.sim_ads is 'Hidden appeal per simulated ad. Never shown to the app, the judge or the learning loop';

-- Demo clock: the simulated "now" for a workspace
create function public.demo_now(p_workspace uuid) returns timestamptz language sql stable security definer set search_path = '' as $$
  select coalesce((select clock_sim_anchor + (now() - clock_real_anchor) * clock_speed::double precision from public.demo_settings where workspace_id = p_workspace), now())
$$;

-- Ad account tokens live in Vault; only the service role can touch them
create function public.store_connection_secret(p_connection uuid, p_secret text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select vault_secret_id into v_id from public.ad_connections where id = p_connection for update;
  if not found then raise exception 'connection not found'; end if;
  if v_id is null then
    v_id := vault.create_secret(p_secret, 'ad_connection_' || p_connection::text);
    update public.ad_connections set vault_secret_id = v_id where id = p_connection;
  else
    perform vault.update_secret(v_id, p_secret);
  end if;
  return v_id;
end $$;
create function public.read_connection_secret(p_connection uuid) returns text language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from public.ad_connections c join vault.decrypted_secrets s on s.id = c.vault_secret_id where c.id = p_connection
$$;
create function private.delete_connection_secret() returns trigger language plpgsql security definer set search_path = '' as $$
begin if old.vault_secret_id is not null then delete from vault.secrets where id = old.vault_secret_id; end if; return old; end $$;
create trigger ad_connections_secret_cleanup after delete on public.ad_connections for each row execute function private.delete_connection_secret();

-- Similar past winners for the planner
create function public.match_ads(p_brand uuid, p_embedding extensions.vector(384), p_limit int default 5, p_source text default 'demo')
returns table (ad_id uuid, similarity double precision, quality_index numeric) language sql stable security definer set search_path = '' as $$
  select a.id, 1 - (a.embedding operator(extensions.<=>) p_embedding), o.quality_index from public.ads a
  join lateral (select avg(quality_index) as quality_index from public.outcomes o where o.ad_id = a.id and o.enough_spend and o.source = p_source) o on o.quality_index is not null
  where a.brand_id = p_brand and a.embedding is not null order by a.embedding operator(extensions.<=>) p_embedding limit p_limit
$$;
