-- Every tenant table: members can read their own workspace. All writes go through server code with the service role.
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'workspace_id' and x.table_type = 'BASE TABLE'
      and c.table_name not in ('sim_ads', 'demo_settings', 'memory_outbox', 'metrics_raw', 'banned_phrases', 'workspace_members', 'usage_costs')
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy member_read on public.%I for select to authenticated using (workspace_id in (select private.my_workspaces()))', t);
  end loop;
end $$;

alter table public.workspace_members enable row level security;
create policy member_read on public.workspace_members for select to authenticated using (workspace_id in (select private.my_workspaces()));
alter table public.workspaces enable row level security;
create policy member_read on public.workspaces for select to authenticated using (id in (select private.my_workspaces()));
alter table public.profiles enable row level security;
create policy own_or_teammate on public.profiles for select to authenticated using (id = (select auth.uid()) or id in (select m.user_id from public.workspace_members m where m.workspace_id in (select private.my_workspaces())));
alter table public.usage_costs enable row level security;
create policy member_read on public.usage_costs for select to authenticated using (workspace_id in (select private.my_workspaces()));
alter table public.banned_phrases enable row level security;
create policy shared_or_member on public.banned_phrases for select to authenticated using (workspace_id is null or workspace_id in (select private.my_workspaces()));

-- Server-only tables: RLS on, no policies
alter table public.sim_ads enable row level security;
alter table public.demo_settings enable row level security;
alter table public.memory_outbox enable row level security;
alter table public.metrics_raw enable row level security;
alter table public.webhook_events enable row level security;
alter table public.integration_cache enable row level security;
alter table public.model_registry enable row level security;
alter table public.prompt_templates enable row level security;
alter table public.playbooks enable row level security;
alter table public.insight_rules enable row level security;

-- Shared reference data any signed-in user may read
do $$
declare t text;
begin
  foreach t in array array['platforms', 'goals', 'goal_platforms', 'sectors', 'industries', 'special_categories', 'setup_guides', 'platform_rules', 'metric_catalog', 'metric_map', 'platform_breakdowns', 'frameworks', 'benchmarks', 'fx_rates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy signed_in_read on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

-- Grants: anonymous gets nothing, signed-in users can only read, the server does everything
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.sim_ads, public.demo_settings, public.memory_outbox, public.metrics_raw, public.webhook_events, public.integration_cache, public.model_registry, public.prompt_templates, public.playbooks, public.insight_rules from authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function public.metrics_query to authenticated;
grant execute on function private.ensure_metrics_raw_partition(date) to service_role;
alter default privileges in schema public revoke execute on functions from public;

do $$
declare t text;
begin
  for t in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'updated_at' and table_name in ('workspaces', 'brands', 'ad_connections', 'setup_progress', 'campaigns', 'campaign_platforms', 'budget_allocations', 'ads', 'assets', 'platform_entities', 'insights', 'demo_settings', 'model_registry') loop
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;

-- Private media bucket: browser access is through short-lived signed links made by the server
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('media', 'media', false, 104857600, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif', 'image/avif', 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/mp4', 'font/woff2', 'font/woff', 'font/ttf', 'font/otf', 'text/csv'])
on conflict (id) do nothing;
create policy media_member_read on storage.objects for select to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] in (select w::text from private.my_workspaces() w));

-- Live updates in the browser; row-level security still applies
do $$
declare t text;
begin
  foreach t in array array['brands', 'competitors', 'campaigns', 'campaign_platforms', 'concepts', 'ads', 'assets', 'brox_studies', 'progress_events', 'publish_runs', 'publish_steps', 'platform_entities', 'metric_pulls', 'insights', 'suggested_actions', 'ad_connections', 'notifications'] loop
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
