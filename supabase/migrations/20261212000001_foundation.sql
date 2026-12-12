-- Extensions, helpers, accounts
create schema if not exists private;
create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists supabase_vault with schema vault;

revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create function private.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text, full_name text, created_at timestamptz not null default now()
);
create function private.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name) values (new.id, new.email, new.raw_user_meta_data ->> 'full_name') on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'UTC',
  ads_mode text check (ads_mode in ('demo', 'live')),
  platform_modes jsonb not null default '{}',
  memory_branch text not null default 'demo' check (memory_branch in ('demo', 'main')),
  judge_adapter text not null default 'simulated' check (judge_adapter in ('simulated', 'brox_demo_import', 'brox_live')),
  autopilot jsonb not null default '{"enabled": false, "maxDailyMovePerPlatform": 20, "canPauseAds": true, "canMoveBudget": true}',
  settings jsonb not null default '{}',
  monthly_generation_cap_usd numeric(10, 2) not null default 200,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
comment on column public.workspaces.ads_mode is 'Null means use the ADS_MODE environment variable';
comment on column public.workspaces.platform_modes is 'Per-platform override, for example {"meta":"live"}';

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'admin', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

-- Security definer so the membership lookup does not recurse through RLS
create function private.my_workspaces() returns setof uuid language sql stable security definer set search_path = '' as $$
  select workspace_id from public.workspace_members where user_id = (select auth.uid())
$$;
revoke all on function private.my_workspaces() from public;
grant execute on function private.my_workspaces() to authenticated, service_role;

-- Reference data: global, seeded, editable from the admin screen
create table public.platforms (
  key text primary key, name text not null, api_version text not null, launch_order int not null,
  character text not null, color text not null, feed_style text not null,
  correction_window_days int not null, final_after_hours int not null,
  connection_lasts_days int, account_id_format text not null, currency_unit_divisor numeric not null default 1,
  statuses jsonb not null default '[]', api_hosts text[] not null, default_attribution text not null,
  enabled boolean not null default true, notes text, checked_at date not null
);
comment on column public.platforms.statuses is 'Platform status word to plain status, in the order a launch moves through them';

create table public.goals (
  key text primary key, label text not null, description text not null, result_singular text not null, result_plural text not null,
  action_verb text not null, cost_label text not null, sort int not null
);
create table public.goal_platforms (
  goal text not null references public.goals (key), platform text not null references public.platforms (key),
  objective text not null, optimization text not null, billing_event text, result_event text,
  needs_pixel boolean not null default false, needs_app boolean not null default false, best_formats text[] not null,
  base_weight numeric not null default 1, reason text not null, params jsonb not null default '{}', verified boolean not null default false,
  source_url text, checked_at date, primary key (goal, platform)
);
create index goal_platforms_platform_idx on public.goal_platforms (platform);
create table public.sectors (key text primary key, label text not null, brox_prior numeric not null, brox_prior_source text not null);
create table public.industries (key text primary key, label text not null, sector text not null references public.sectors (key), benchmark_key text not null, default_special_category text);
create index industries_sector_idx on public.industries (sector);
create table public.special_categories (key text primary key, label text not null, description text not null, limits jsonb not null default '{}', platform_values jsonb not null default '{}', source_url text, checked_at date);
create table public.setup_guides (
  platform text primary key references public.platforms (key), intro text not null, minutes int not null,
  questions jsonb not null default '[]', steps jsonb not null, gotchas jsonb not null default '[]', permissions jsonb not null default '[]', checked_at date not null
);

create table public.platform_rules (
  id uuid primary key default gen_random_uuid(), platform text not null references public.platforms (key), api_version text not null,
  rule_key text not null, level text not null check (level in ('connection', 'campaign', 'group', 'ad', 'asset')), goal text references public.goals (key),
  kind text not null, field text not null, params jsonb not null default '{}', fix text not null default 'ask',
  severity text not null default 'block' check (severity in ('block', 'warn')), message text not null, question text,
  effective_from date, verified boolean not null default false, source_url text, checked_at date not null, enabled boolean not null default true,
  unique nulls not distinct (platform, rule_key, goal)
);
create table public.metric_catalog (
  key text primary key, label text not null, meaning text not null, why text, format text not null check (format in ('money', 'number', 'percent', 'ratio', 'seconds')),
  better text not null default 'none' check (better in ('higher', 'lower', 'none')), kind text not null check (kind in ('base', 'ratio', 'platform')),
  platform text references public.platforms (key), formula text, default_visible boolean not null default false, sort int not null default 100
);
create index metric_catalog_platform_idx on public.metric_catalog (platform);
create table public.metric_map (
  id uuid primary key default gen_random_uuid(), platform text not null references public.platforms (key), api_version text not null,
  goal text references public.goals (key), source_field text not null, target_field text not null, divisor numeric not null default 1,
  verified boolean not null default false, note text, source_url text, checked_at date,
  unique nulls not distinct (platform, api_version, goal, target_field)
);
create table public.platform_breakdowns (
  platform text not null references public.platforms (key), key text not null, label text not null, source_field text not null,
  needs_async boolean not null default false, delay_hours int not null default 0, limits text, primary key (platform, key)
);
create table public.model_registry (
  task text primary key, provider text not null, model_id text not null, params jsonb not null default '{}', price jsonb not null,
  fallback_provider text, fallback_model_id text, fallback_params jsonb, enabled boolean not null default true, checked_at date not null, updated_at timestamptz not null default now()
);
create table public.prompt_templates (
  id uuid primary key default gen_random_uuid(), key text not null, version int not null default 1, task text not null references public.model_registry (task),
  system text not null, template text not null, active boolean not null default true, notes text, created_at timestamptz not null default now(), unique (key, version)
);
create unique index prompt_templates_one_active on public.prompt_templates (key) where active;
create index prompt_templates_task_idx on public.prompt_templates (task);
create table public.frameworks (
  key text primary key, name text not null, version int not null default 1, description text not null, when_to_use text not null,
  slots jsonb not null, hook_types text[] not null, best_goals text[] not null default '{}', best_platforms text[] not null default '{}', example text, enabled boolean not null default true
);
create table public.playbooks (
  key text primary key, label text not null, match jsonb not null, angles jsonb not null, formats jsonb not null, proof_to_find text[] not null, pitfalls text[] not null, seasonality jsonb not null default '[]', enabled boolean not null default true
);
create table public.banned_phrases (
  id uuid primary key default gen_random_uuid(), workspace_id uuid references public.workspaces (id) on delete cascade, phrase text not null,
  kind text not null default 'phrase' check (kind in ('phrase', 'pattern')), scope text not null default 'generic' check (scope in ('generic', 'policy', 'visual')),
  reason text, learned_from text, created_at timestamptz not null default now(), unique nulls not distinct (workspace_id, phrase)
);
create table public.benchmarks (
  id uuid primary key default gen_random_uuid(), platform text not null references public.platforms (key), industry text not null default 'all', goal text references public.goals (key),
  country text not null default 'all', metric text not null, low numeric, mid numeric not null, high numeric, unit text not null, currency text,
  derived boolean not null default false, derivation text, source text not null, source_url text not null, published_on date not null, checked_at date not null,
  unique nulls not distinct (platform, industry, goal, country, metric)
);
create table public.insight_rules (kind text primary key, label text not null, params jsonb not null, enabled boolean not null default true, sort int not null);
create table public.fx_rates (base text not null, quote text not null, date date not null, rate numeric not null check (rate > 0), source text not null, primary key (base, quote, date));
