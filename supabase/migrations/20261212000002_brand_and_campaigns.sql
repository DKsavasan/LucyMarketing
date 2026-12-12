create table public.brands (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade,
  url text, name text not null default '', status text not null default 'scanning' check (status in ('scanning', 'ready', 'partial', 'failed')),
  card jsonb, positioning jsonb, design_profile jsonb, market_map jsonb, answers jsonb not null default '{}', corrections jsonb not null default '{}',
  creative_settings jsonb not null default '{}', socials jsonb not null default '[]', scan_error text, last_scanned_at timestamptz, next_scan_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index brands_workspace_idx on public.brands (workspace_id);
create index brands_next_scan_idx on public.brands (next_scan_at) where next_scan_at is not null;

create table public.competitors (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  name text not null, url text not null, card jsonb, why text, source text not null default 'found' check (source in ('found', 'user')),
  status text not null default 'ready' check (status in ('queued', 'reading', 'ready', 'failed', 'removed')), snapshot jsonb, last_change jsonb, last_checked_at timestamptz,
  created_at timestamptz not null default now(), unique (brand_id, url)
);
create index competitors_workspace_idx on public.competitors (workspace_id);

create table public.web_pages (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  competitor_id uuid references public.competitors (id) on delete cascade, url text not null, kind text not null default 'other', title text, markdown text, summary text,
  screenshot_path text, content_hash text, fetched_at timestamptz not null default now(), unique nulls not distinct (brand_id, competitor_id, url)
);
create index web_pages_workspace_idx on public.web_pages (workspace_id);
create index web_pages_competitor_idx on public.web_pages (competitor_id);

create table public.products (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  kind text not null default 'product' check (kind in ('product', 'service', 'plan', 'offer', 'event', 'app')), name text not null, description text, price numeric, currency text, price_text text,
  url text, category text, best_seller boolean not null default false, active boolean not null default true, meta jsonb not null default '{}', created_at timestamptz not null default now(), unique (brand_id, name)
);
create index products_workspace_idx on public.products (workspace_id);

create table public.brand_assets (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null, kind text not null check (kind in ('logo', 'logo_light', 'product_photo', 'product_cutout', 'photo', 'person', 'screenshot', 'upload', 'font')),
  source_url text, storage_path text, mime text, width int, height int, description text, tags text[] not null default '{}', usable boolean not null default true, consent boolean not null default true,
  meta jsonb not null default '{}', created_at timestamptz not null default now()
);
create index brand_assets_brand_idx on public.brand_assets (brand_id, kind);
create index brand_assets_workspace_idx on public.brand_assets (workspace_id);
create index brand_assets_product_idx on public.brand_assets (product_id);

create table public.facts (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null, kind text not null, text text not null, value text, quote text, attribution text, rating numeric, source_url text,
  source text not null default 'website' check (source in ('website', 'user', 'review_site')), active boolean not null default true, embedding extensions.vector(384), created_at timestamptz not null default now(), unique (brand_id, text)
);
create index facts_brand_idx on public.facts (brand_id) where active;
create index facts_workspace_idx on public.facts (workspace_id);
create index facts_product_idx on public.facts (product_id);

create table public.personas (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  name text not null, description text not null, why text, brief jsonb not null, targeting jsonb not null, source text not null default 'ai' check (source in ('ai', 'user', 'winner', 'split')),
  active boolean not null default true, created_at timestamptz not null default now()
);
create index personas_brand_idx on public.personas (brand_id) where active;
create index personas_workspace_idx on public.personas (workspace_id);

create table public.phrases (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  persona_id uuid references public.personas (id) on delete set null, kind text not null check (kind in ('phrase', 'pain', 'objection', 'desire', 'situation')), text text not null,
  source_url text, source_type text not null check (source_type in ('own_reviews', 'review_site', 'community', 'competitor_reviews', 'twin', 'user')), simulated boolean not null default false,
  active boolean not null default true, embedding extensions.vector(384), created_at timestamptz not null default now(), unique (brand_id, text)
);
create index phrases_workspace_idx on public.phrases (workspace_id);
create index phrases_persona_idx on public.phrases (persona_id);

create table public.ad_connections (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, platform text not null references public.platforms (key),
  mode text not null check (mode in ('demo', 'live')), status text not null default 'connected' check (status in ('connected', 'expiring', 'expired', 'error', 'disconnected')),
  external_account_id text not null, account_name text not null, currency text not null, timezone text not null, pixel_id text, pixel_status text, profile_id text, profile_name text,
  extra jsonb not null default '{}', scopes text[] not null default '{}', vault_secret_id uuid, token_expires_at timestamptz, connection_expires_at timestamptz, health jsonb not null default '{}',
  connected_by uuid references auth.users (id) on delete set null, connected_at timestamptz not null default now(), last_checked_at timestamptz, updated_at timestamptz not null default now(),
  unique (workspace_id, platform, mode, external_account_id)
);
create unique index ad_connections_one_active on public.ad_connections (workspace_id, platform, mode) where status <> 'disconnected';
create index ad_connections_platform_idx on public.ad_connections (platform);
comment on column public.ad_connections.vault_secret_id is 'The token lives in Supabase Vault; this table never holds it';
create table public.setup_progress (
  workspace_id uuid not null references public.workspaces (id) on delete cascade, platform text not null references public.platforms (key), answers jsonb not null default '{}',
  done_steps text[] not null default '{}', skipped boolean not null default false, updated_at timestamptz not null default now(), primary key (workspace_id, platform)
);
create index setup_progress_platform_idx on public.setup_progress (platform);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  name text not null, goal text not null references public.goals (key), status text not null default 'draft' check (status in ('draft', 'planning', 'plan_ready', 'generating', 'review', 'publishing', 'live', 'paused', 'ended', 'failed')),
  request_text text, plan jsonb, advanced jsonb not null default '{}', currency text not null default 'USD', total_budget numeric, starts_on date, ends_on date, target_cost numeric, landing_url text,
  product_id uuid references public.products (id) on delete set null, duplicated_from uuid references public.campaigns (id) on delete set null, is_template boolean not null default false, is_history boolean not null default false,
  source text not null default 'demo' check (source in ('demo', 'live')), compare_generic jsonb, error text, created_by uuid references auth.users (id) on delete set null,
  launched_at timestamptz, ended_at timestamptz, graded_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index campaigns_workspace_idx on public.campaigns (workspace_id, created_at desc);
create index campaigns_brand_idx on public.campaigns (brand_id);
create index campaigns_status_idx on public.campaigns (status) where status in ('planning', 'generating', 'publishing', 'live');

create table public.audience_groups (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade,
  persona_id uuid references public.personas (id) on delete set null, name text not null, description text not null, brief jsonb not null, targeting jsonb not null, is_test boolean not null default false,
  budget_share numeric not null default 1 check (budget_share between 0 and 1), panel_key text not null, position int not null default 0, status text not null default 'active' check (status in ('active', 'paused', 'merged')), created_at timestamptz not null default now()
);
create index audience_groups_campaign_idx on public.audience_groups (campaign_id);
create index audience_groups_workspace_idx on public.audience_groups (workspace_id);
create index audience_groups_persona_idx on public.audience_groups (persona_id);

create table public.campaign_platforms (
  campaign_id uuid not null references public.campaigns (id) on delete cascade, platform text not null references public.platforms (key), workspace_id uuid not null references public.workspaces (id) on delete cascade,
  connection_id uuid references public.ad_connections (id) on delete set null, objective text not null, reason text, formats text[] not null default '{}', status text not null default 'planned' check (status in ('planned', 'publishing', 'in_review', 'live', 'paused', 'failed', 'ended', 'excluded')),
  error text, updated_at timestamptz not null default now(), primary key (campaign_id, platform)
);
create index campaign_platforms_workspace_idx on public.campaign_platforms (workspace_id);
create index campaign_platforms_connection_idx on public.campaign_platforms (connection_id);
create index campaign_platforms_platform_idx on public.campaign_platforms (platform);
create table public.budget_allocations (
  campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid not null references public.audience_groups (id) on delete cascade, platform text not null references public.platforms (key),
  workspace_id uuid not null references public.workspaces (id) on delete cascade, daily_budget numeric not null check (daily_budget >= 0), updated_at timestamptz not null default now(), primary key (group_id, platform)
);
comment on table public.budget_allocations is 'Daily budget per audience group and platform, in the campaign currency. The only place budgets are changed';
create index budget_allocations_campaign_idx on public.budget_allocations (campaign_id);
create index budget_allocations_workspace_idx on public.budget_allocations (workspace_id);

create table public.concepts (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade,
  group_id uuid not null references public.audience_groups (id) on delete cascade, draft jsonb not null, framework_key text references public.frameworks (key), explores boolean not null default false,
  status text not null default 'candidate' check (status in ('candidate', 'selected', 'runner_up', 'rejected')), score numeric, rank int, position int not null default 0, embedding extensions.vector(384), created_at timestamptz not null default now()
);
create index concepts_campaign_idx on public.concepts (campaign_id);
create index concepts_group_idx on public.concepts (group_id);
create index concepts_workspace_idx on public.concepts (workspace_id);
create index concepts_framework_idx on public.concepts (framework_key);

create table public.ads (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid not null references public.audience_groups (id) on delete cascade, concept_id uuid references public.concepts (id) on delete set null,
  based_on_ad_id uuid references public.ads (id) on delete set null, name text not null, version int not null default 1, format text not null check (format in ('image', 'carousel', 'video', 'text')),
  status text not null default 'generating' check (status in ('generating', 'ready', 'approved', 'runner_up', 'declined', 'failed', 'archived')), copy jsonb, visual_spec jsonb, video_script jsonb, traits jsonb, critic jsonb, critic_attempts int not null default 0,
  why jsonb not null default '[]', fact_ids uuid[] not null default '{}', locks text[] not null default '{}', prompt_versions jsonb not null default '{}', judge_score numeric, judge_rank int, explores boolean not null default false, ai_generated boolean not null default true,
  error text, embedding extensions.vector(384), approved_at timestamptz, approved_by uuid references auth.users (id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index ads_campaign_idx on public.ads (campaign_id, group_id);
create index ads_group_idx on public.ads (group_id);
create index ads_workspace_idx on public.ads (workspace_id);
create index ads_brand_idx on public.ads (brand_id);
create index ads_concept_idx on public.ads (concept_id);
create index ads_based_on_idx on public.ads (based_on_ad_id);
create index ads_embedding_idx on public.ads using hnsw (embedding extensions.vector_cosine_ops);

create table public.ad_edits (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, ad_id uuid not null references public.ads (id) on delete cascade, field text not null, instruction text,
  before jsonb, after jsonb, edited_by uuid references auth.users (id) on delete set null, created_at timestamptz not null default now()
);
create index ad_edits_ad_idx on public.ad_edits (ad_id);
create index ad_edits_workspace_idx on public.ad_edits (workspace_id);

create table public.assets (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, brand_id uuid not null references public.brands (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete cascade, ad_id uuid references public.ads (id) on delete cascade, kind text not null check (kind in ('image', 'carousel_frame', 'video', 'audio', 'music', 'poster', 'raw_image', 'raw_video')),
  aspect text, position int not null default 0, status text not null default 'queued' check (status in ('queued', 'running', 'ready', 'failed')), storage_path text, mime text, width int, height int, duration_seconds numeric,
  task text references public.model_registry (task), model_id text, request_id text, prompt text, params jsonb not null default '{}', seed bigint, cost_usd numeric not null default 0, latency_ms int, source_asset_ids uuid[] not null default '{}', cache_key text, error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index assets_ad_idx on public.assets (ad_id, kind, aspect);
create index assets_campaign_idx on public.assets (campaign_id);
create index assets_workspace_idx on public.assets (workspace_id);
create index assets_brand_idx on public.assets (brand_id);
create index assets_task_idx on public.assets (task);
create unique index assets_request_idx on public.assets (request_id) where request_id is not null;
create index assets_cache_idx on public.assets (cache_key) where cache_key is not null and status = 'ready';

create table public.design_references (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid references public.campaigns (id) on delete cascade, concept_id uuid references public.concepts (id) on delete cascade, ad_id uuid references public.ads (id) on delete cascade,
  reference_id text not null, title text not null, source_url text, takeaway text not null, detail jsonb not null default '{}', influence text not null default 'layout', created_at timestamptz not null default now()
);
create index design_references_ad_idx on public.design_references (ad_id);
create index design_references_concept_idx on public.design_references (concept_id);
create index design_references_campaign_idx on public.design_references (campaign_id);
create index design_references_workspace_idx on public.design_references (workspace_id);

create table public.brox_studies (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid not null references public.audience_groups (id) on delete cascade,
  round int not null check (round in (1, 2)), adapter text not null, external_study_id text, status text not null default 'queued' check (status in ('queued', 'running', 'complete', 'failed')), progress numeric not null default 0,
  input jsonb not null, result jsonb, summary text, error text, created_at timestamptz not null default now(), completed_at timestamptz
);
create index brox_studies_campaign_idx on public.brox_studies (campaign_id);
create index brox_studies_group_idx on public.brox_studies (group_id);
create index brox_studies_workspace_idx on public.brox_studies (workspace_id);
create table public.judge_scores (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces (id) on delete cascade, study_id uuid not null references public.brox_studies (id) on delete cascade, campaign_id uuid not null references public.campaigns (id) on delete cascade, group_id uuid not null references public.audience_groups (id) on delete cascade,
  concept_id uuid references public.concepts (id) on delete cascade, ad_id uuid references public.ads (id) on delete cascade, round int not null, rank int not null, score numeric not null, confidence numeric, result jsonb not null, adapter text not null, created_at timestamptz not null default now(),
  check (num_nonnulls(concept_id, ad_id) = 1)
);
create index judge_scores_study_idx on public.judge_scores (study_id);
create index judge_scores_ad_idx on public.judge_scores (ad_id);
create index judge_scores_concept_idx on public.judge_scores (concept_id);
create index judge_scores_campaign_idx on public.judge_scores (campaign_id);
create index judge_scores_group_idx on public.judge_scores (group_id);
create index judge_scores_workspace_idx on public.judge_scores (workspace_id);

-- Live progress for every long job: brand scan, planning, generation
create table public.progress_events (
  id bigint generated always as identity primary key, workspace_id uuid not null references public.workspaces (id) on delete cascade, subject_type text not null check (subject_type in ('brand', 'campaign', 'ad', 'demo')), subject_id uuid not null,
  step text not null, label text not null, status text not null default 'running' check (status in ('running', 'done', 'failed', 'info')), detail jsonb not null default '{}', created_at timestamptz not null default now()
);
create index progress_events_subject_idx on public.progress_events (subject_type, subject_id, id);
create index progress_events_workspace_idx on public.progress_events (workspace_id);
