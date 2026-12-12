-- Results: how much one report call may ask each platform for, and the sums behind the dashboard.

create table if not exists public.report_limits (
  platform text not null references public.platforms (key), granularity text not null check (granularity in ('day', 'hour', 'total', 'breakdown')),
  max_days int check (max_days > 0), max_ids int check (max_ids > 0), calls int not null check (calls > 0), per_seconds int not null check (per_seconds > 0),
  note text, verified boolean not null default false, checked_at date not null, primary key (platform, granularity)
);
comment on table public.report_limits is 'Longest period and most IDs per report call, and calls allowed per period. Null means the platform sets no limit';
alter table public.report_limits enable row level security;
drop policy if exists signed_in_read on public.report_limits;
create policy signed_in_read on public.report_limits for select to authenticated using (true);
revoke all on public.report_limits from anon, authenticated;
grant select on public.report_limits to authenticated;
grant all on public.report_limits to service_role;

-- Slices added up over the ads of a campaign, so a quarter of a whole workspace can be summed while somebody waits.
create table if not exists public.breakdown_rollup_daily (
  workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade, platform text not null references public.platforms (key), source text not null,
  date date not null, breakdown text not null, value text not null, spend numeric not null, impressions bigint not null, link_clicks bigint not null, results numeric not null, conversion_value numeric not null,
  primary key (campaign_id, date, platform, breakdown, value, source)
);
create index if not exists breakdown_rollup_ws_idx on public.breakdown_rollup_daily (workspace_id, date);
alter table public.breakdown_rollup_daily enable row level security;
drop policy if exists member_read on public.breakdown_rollup_daily;
create policy member_read on public.breakdown_rollup_daily for select to authenticated using (workspace_id in (select private.my_workspaces()));
revoke all on public.breakdown_rollup_daily from anon, authenticated;
grant select on public.breakdown_rollup_daily to authenticated;
grant all on public.breakdown_rollup_daily to service_role;

-- Call after writing metric_breakdowns_daily, the way refresh_rollups follows metrics_daily. Running it twice changes nothing
create or replace function public.refresh_breakdown_rollups(p_campaign_ids uuid[], p_since date, p_until date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_rows int;
begin
  insert into public.breakdown_rollup_daily as r (workspace_id, campaign_id, platform, source, date, breakdown, value, spend, impressions, link_clicks, results, conversion_value)
  select workspace_id, campaign_id, platform, source, date, breakdown, value, sum(spend_ws), sum(impressions), sum(coalesce(link_clicks, 0)), sum(coalesce(results, 0)), sum(coalesce(conversion_value_ws, 0))
  from public.metric_breakdowns_daily where campaign_id = any (p_campaign_ids) and date between p_since and p_until group by 1, 2, 3, 4, 5, 6, 7 order by 2, 5, 3, 6, 7, 4
  on conflict (campaign_id, date, platform, breakdown, value, source) do update set spend = excluded.spend, impressions = excluded.impressions, link_clicks = excluded.link_clicks, results = excluded.results, conversion_value = excluded.conversion_value;
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;
revoke execute on function public.refresh_breakdown_rollups(uuid[], date, date) from public, anon, authenticated;
grant execute on function public.refresh_breakdown_rollups(uuid[], date, date) to service_role;

-- Who is responding: one row per platform, breakdown and value, summed over days and ads. Split by campaign and audience only when asked.
-- The filters are written out per call, so a view of one ad uses the index on ads instead of reading the whole workspace
create or replace function public.breakdowns_query(p_workspace uuid, p_source text, p_since date, p_until date, p_platforms text[] default null, p_campaigns uuid[] default null, p_group uuid default null, p_ad uuid default null, p_by_group boolean default false)
returns table (platform text, campaign_id uuid, group_id uuid, breakdown text, value text, spend numeric, impressions numeric, link_clicks numeric, results numeric, conversion_value numeric)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_where text := 'workspace_id = $1 and source = $2 and date between $3 and $4' || case when p_platforms is null then '' else ' and platform = any ($5)' end || case when p_campaigns is null then '' else ' and campaign_id = any ($6)' end;
begin
  if p_group is null and p_ad is null and not p_by_group then
    return query execute 'select platform, null::uuid, null::uuid, breakdown, value, sum(spend), sum(impressions), sum(link_clicks), sum(results), sum(conversion_value) from public.breakdown_rollup_daily where ' || v_where || ' group by 1, 4, 5'
      using p_workspace, p_source, p_since, p_until, p_platforms, p_campaigns;
  else
    v_where := v_where || case when p_group is null then '' else ' and group_id = $7' end || case when p_ad is null then '' else ' and ad_id = $8' end;
    return query execute 'select platform, ' || case when p_by_group then 'campaign_id, group_id' else 'null::uuid, null::uuid' end || ', breakdown, value, sum(spend_ws), sum(impressions)::numeric, sum(coalesce(link_clicks, 0))::numeric, sum(coalesce(results, 0)), sum(coalesce(conversion_value_ws, 0)) from public.metric_breakdowns_daily where ' || v_where || ' group by 1, 2, 3, 4, 5'
      using p_workspace, p_source, p_since, p_until, p_platforms, p_campaigns, p_group, p_ad;
  end if;
end $$;

create or replace function public.hourly_query(p_workspace uuid, p_source text, p_since date, p_until date, p_platforms text[] default null, p_campaigns uuid[] default null, p_group uuid default null, p_ad uuid default null)
returns table (platform text, date date, hour int, spend numeric, impressions numeric, link_clicks numeric, results numeric)
language sql stable security invoker set search_path = '' as $$
  select h.platform, h.date, h.hour, sum(h.spend_ws), sum(h.impressions), sum(coalesce(h.link_clicks, 0)), sum(coalesce(h.results, 0))
  from public.metrics_hourly h
  where h.workspace_id = p_workspace and h.source = p_source and h.date between p_since and p_until
    and (p_platforms is null or h.platform = any (p_platforms)) and (p_campaigns is null or h.campaign_id = any (p_campaigns)) and (p_group is null or h.group_id = p_group) and (p_ad is null or h.ad_id = p_ad)
  group by 1, 2, 3
$$;

-- Metrics only one platform has. Counts use total; rates and times use weighted / impressions
create or replace function public.extras_query(p_workspace uuid, p_source text, p_since date, p_until date, p_platform text, p_dims text[], p_campaigns uuid[] default null, p_group uuid default null, p_ad uuid default null)
returns table (campaign_id uuid, group_id uuid, ad_id uuid, key text, total numeric, weighted numeric, impressions numeric, latest text)
language sql stable security invoker set search_path = '' as $$
  select case when 'campaign' = any (p_dims) then m.campaign_id end, case when 'group' = any (p_dims) then m.group_id end, case when 'ad' = any (p_dims) then m.ad_id end, e.key,
    sum(case when jsonb_typeof(e.value) = 'number' then (e.value #>> '{}')::numeric end),
    sum(case when jsonb_typeof(e.value) = 'number' then (e.value #>> '{}')::numeric * m.impressions end),
    sum(case when jsonb_typeof(e.value) = 'number' then m.impressions end),
    (array_agg(e.value #>> '{}' order by m.date desc) filter (where jsonb_typeof(e.value) = 'string'))[1]
  from public.metrics_daily m cross join lateral jsonb_each(m.extras) e
  where m.workspace_id = p_workspace and m.source = p_source and m.platform = p_platform and m.level = 'ad' and m.date between p_since and p_until
    and (p_campaigns is null or m.campaign_id = any (p_campaigns)) and (p_group is null or m.group_id = p_group) and (p_ad is null or m.ad_id = p_ad)
  group by 1, 2, 3, 4
$$;

create or replace function public.site_results_query(p_workspace uuid, p_source text, p_since date, p_until date, p_platforms text[] default null, p_campaigns uuid[] default null, p_ads uuid[] default null)
returns table (platform text, visits numeric, results numeric)
language sql stable security invoker set search_path = '' as $$
  select s.platform, sum(s.visits), sum(s.results) from public.site_results_daily s
  where s.workspace_id = p_workspace and s.source = p_source and s.date between p_since and p_until
    and (p_platforms is null or s.platform = any (p_platforms)) and (p_campaigns is null or s.campaign_id = any (p_campaigns)) and (p_ads is null or s.ad_id = any (p_ads))
  group by 1
$$;

-- The latest pull per platform and kind, and the attribution setting the newest rows were counted under, for the freshness line
create index if not exists metric_pulls_latest_idx on public.metric_pulls (workspace_id, source, platform, kind, status, finished_at desc);
drop function if exists public.latest_pulls(uuid, text);
create function public.latest_pulls(p_workspace uuid, p_source text)
returns table (platform text, kind text, status text, until date, started_at timestamptz, finished_at timestamptz, error text, attribution text)
language sql stable security invoker set search_path = '' as $$
  select p.key, k.kind, s.status, m.until, m.started_at, m.finished_at, m.error, a.attribution
  from public.platforms p cross join unnest(array['daily', 'hourly', 'breakdown', 'reach', 'status', 'backfill']) k (kind) cross join unnest(array['done', 'failed']) s (status)
  cross join lateral (
    select x.until, x.started_at, x.finished_at, x.error from public.metric_pulls x
    where x.workspace_id = p_workspace and x.source = p_source and x.platform = p.key and x.kind = k.kind and x.status = s.status and x.finished_at is not null order by x.finished_at desc limit 1
  ) m
  left join lateral (select d.attribution from public.metrics_daily d where d.workspace_id = p_workspace and d.platform = p.key and d.level = 'ad' and d.source = p_source order by d.date desc limit 1) a on true
$$;

-- Spend in the currency each ad account is billed in, shown next to the workspace currency
create or replace function public.billed_spend_query(p_workspace uuid, p_source text, p_since date, p_until date, p_dims text[], p_platforms text[] default null, p_campaigns uuid[] default null, p_group uuid default null, p_ad uuid default null)
returns table (platform text, campaign_id uuid, group_id uuid, ad_id uuid, currency text, spend numeric)
language sql stable security invoker set search_path = '' as $$
  select case when 'platform' = any (p_dims) then m.platform end, case when 'campaign' = any (p_dims) then m.campaign_id end, case when 'group' = any (p_dims) then m.group_id end, case when 'ad' = any (p_dims) then m.ad_id end, m.currency, sum(m.spend)
  from public.metrics_daily m
  where m.workspace_id = p_workspace and m.source = p_source and m.level = 'ad' and m.date between p_since and p_until
    and (p_platforms is null or m.platform = any (p_platforms)) and (p_campaigns is null or m.campaign_id = any (p_campaigns)) and (p_group is null or m.group_id = p_group) and (p_ad is null or m.ad_id = p_ad)
  group by 1, 2, 3, 4, 5
$$;

-- Days older than a platform's correction window can no longer change
create or replace function public.finalise_metrics(p_workspace uuid, p_platform text, p_before date)
returns int language plpgsql security invoker set search_path = '' as $$
declare v_rows int;
begin
  update public.metrics_daily set is_final = true, updated_at = now() where workspace_id = p_workspace and platform = p_platform and date < p_before and not is_final;
  get diagnostics v_rows = row_count;
  update public.metrics_rollup_daily set is_final = true, updated_at = now() where workspace_id = p_workspace and platform = p_platform and date < p_before and not is_final;
  return v_rows;
end $$;

create or replace function public.campaigns_changed_since(p_workspace uuid, p_since timestamptz)
returns setof uuid language sql stable security invoker set search_path = '' as $$
  select distinct campaign_id from public.metrics_rollup_daily where workspace_id = p_workspace and updated_at > p_since
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.breakdowns_query(uuid, text, date, date, text[], uuid[], uuid, uuid, boolean)', 'public.hourly_query(uuid, text, date, date, text[], uuid[], uuid, uuid)',
    'public.extras_query(uuid, text, date, date, text, text[], uuid[], uuid, uuid)', 'public.site_results_query(uuid, text, date, date, text[], uuid[], uuid[])', 'public.latest_pulls(uuid, text)',
    'public.billed_spend_query(uuid, text, date, date, text[], text[], uuid[], uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['public.finalise_metrics(uuid, text, date)', 'public.campaigns_changed_since(uuid, timestamptz)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Follow-up work after a pull only looks at what changed
create index if not exists rollup_updated_idx on public.metrics_rollup_daily (workspace_id, updated_at);

-- The word next to each ad ("Winner", "Tiring"), worked out once when new numbers arrive so the dashboard only has to read it.
create table if not exists public.result_labels (
  ad_id uuid primary key references public.ads (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade, workspace_id uuid not null references public.workspaces (id) on delete cascade,
  label text not null, why text not null, updated_at timestamptz not null default now()
);
comment on table public.result_labels is 'An ad with enough data and nothing special about it has no row';
create index if not exists result_labels_campaign_idx on public.result_labels (campaign_id);
create index if not exists result_labels_workspace_idx on public.result_labels (workspace_id);
alter table public.result_labels enable row level security;
drop policy if exists member_read on public.result_labels;
create policy member_read on public.result_labels for select to authenticated using (workspace_id in (select private.my_workspaces()));
revoke all on public.result_labels from anon, authenticated;
grant select on public.result_labels to authenticated;
grant all on public.result_labels to service_role;

-- When budgets were last weighed, on the workspace's own clock, so a fast demo clock and a real one follow the same rhythm.
create table if not exists public.budget_reviews (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade, workspace_id uuid not null references public.workspaces (id) on delete cascade, reviewed_at timestamptz not null
);
create index if not exists budget_reviews_workspace_idx on public.budget_reviews (workspace_id);
alter table public.budget_reviews enable row level security;
drop policy if exists member_read on public.budget_reviews;
create policy member_read on public.budget_reviews for select to authenticated using (workspace_id in (select private.my_workspaces()));
revoke all on public.budget_reviews from anon, authenticated;
grant select on public.budget_reviews to authenticated;
grant all on public.budget_reviews to service_role;

-- Open dashboards listen to metric_pulls; this is the moment to read the totals again, a little later than "done"
alter table public.metric_pulls add column if not exists shown_at timestamptz;
comment on column public.metric_pulls.shown_at is 'When the numbers of this pull reached the dashboard totals';

-- Slices that were stored before this table existed
select public.refresh_breakdown_rollups(array(select distinct campaign_id from public.metric_breakdowns_daily), '2000-01-01', '2100-01-01');
