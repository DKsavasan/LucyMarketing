-- Every ad, picture and page read is paid for by whoever runs this site, not by the person pressing the button.
-- A workspace already has a limit for the month. This adds a ceiling for the whole site per day, the most a workspace may
-- set for itself, and a record of spending that stays when a workspace is deleted, so deleting one does not start a new budget.

create table if not exists public.spending_limits (
  key text primary key default 'site' check (key = 'site'),
  daily_cap_usd numeric(10, 2) not null default 50 check (daily_cap_usd >= 0),
  new_workspace_month_usd numeric(10, 2) not null default 50 check (new_workspace_month_usd >= 0),
  max_workspace_month_usd numeric(10, 2) not null default 200 check (max_workspace_month_usd >= 0),
  updated_at timestamptz not null default now()
);
comment on column public.spending_limits.daily_cap_usd is 'What the whole site may spend on paid services in one day, counted in UTC';
insert into public.spending_limits default values on conflict (key) do nothing;

-- For services that report units and not a cost. A unit without a row counts as 0
create table if not exists public.service_prices (
  vendor text not null, unit text not null, usd numeric not null check (usd >= 0), note text, checked_at date not null default current_date, updated_at timestamptz not null default now(),
  primary key (vendor, unit)
);
insert into public.service_prices (vendor, unit, usd, note) values
  ('firecrawl', 'credits', 0.006, 'One credit on the smallest paid plan, rounded up'),
  ('firecrawl', 'searches', 0.012, 'Two credits for a search of up to ten results'),
  ('firecrawl', 'pagesRead', 0.006, 'One credit for each result that is read')
on conflict (vendor, unit) do nothing;

-- No foreign keys on purpose: these rows outlive the workspace and the person
create table if not exists public.spending_days (
  day date not null, workspace_id uuid not null, owner_id uuid, cost_usd numeric not null default 0, primary key (day, workspace_id)
);
comment on table public.spending_days is 'What each workspace cost per UTC day. Written by a trigger on usage_costs. The zero id stands for work that belongs to no workspace';
create index if not exists spending_days_owner_idx on public.spending_days (owner_id, day);

alter table public.spending_limits enable row level security;
alter table public.service_prices enable row level security;
alter table public.spending_days enable row level security;
revoke all on public.spending_limits, public.service_prices, public.spending_days from anon, authenticated;
grant all on public.spending_limits, public.service_prices, public.spending_days to service_role;
drop trigger if exists touch_updated_at on public.spending_limits;
create trigger touch_updated_at before update on public.spending_limits for each row execute function private.touch_updated_at();
drop trigger if exists touch_updated_at on public.service_prices;
create trigger touch_updated_at before update on public.service_prices for each row execute function private.touch_updated_at();

insert into public.spending_days (day, workspace_id, owner_id, cost_usd)
select (u.created_at at time zone 'UTC')::date, coalesce(u.workspace_id, '00000000-0000-0000-0000-000000000000'), w.created_by, sum(u.cost_usd)
from public.usage_costs u left join public.workspaces w on w.id = u.workspace_id
where u.cost_usd > 0 group by 1, 2, 3
on conflict (day, workspace_id) do nothing;

create or replace function private.add_to_spending_days() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.spending_days as d (day, workspace_id, owner_id, cost_usd)
  values ((new.created_at at time zone 'UTC')::date, coalesce(new.workspace_id, '00000000-0000-0000-0000-000000000000'), (select created_by from public.workspaces where id = new.workspace_id), new.cost_usd)
  on conflict (day, workspace_id) do update set cost_usd = d.cost_usd + excluded.cost_usd, owner_id = coalesce(d.owner_id, excluded.owner_id);
  return null;
end $$;
revoke execute on function private.add_to_spending_days() from public, anon, authenticated;
drop trigger if exists add_to_spending_days on public.usage_costs;
create trigger add_to_spending_days after insert on public.usage_costs for each row when (new.cost_usd > 0) execute function private.add_to_spending_days();

-- Same shape as before. The month now includes what the same person spent in workspaces they have since deleted
create or replace function public.generation_spend(p_workspace uuid, p_campaign uuid default null)
returns table (workspace_month numeric, campaign_total numeric) language sql stable security invoker set search_path = '' as $$
  select
    (select coalesce(sum(d.cost_usd), 0) from public.spending_days d
      where d.day >= date_trunc('month', now() at time zone 'UTC')::date
        and (d.workspace_id = p_workspace
          or (d.owner_id = (select w.created_by from public.workspaces w where w.id = p_workspace)
            and not exists (select 1 from public.workspaces w where w.id = d.workspace_id)))),
    (select coalesce(sum(cost_usd), 0) from public.usage_costs where p_campaign is not null and campaign_id = p_campaign)
$$;

-- Read before every paid call. No settings row counts as a limit of 0
create or replace function public.site_spending() returns table (daily_cap numeric, spent_today numeric, new_workspace_month numeric, max_workspace_month numeric)
language sql stable security invoker set search_path = '' as $$
  select coalesce(l.daily_cap_usd, 0),
    (select coalesce(sum(cost_usd), 0) from public.spending_days where day = (now() at time zone 'UTC')::date),
    coalesce(l.new_workspace_month_usd, 0), coalesce(l.max_workspace_month_usd, 0)
  from (select 1) one left join public.spending_limits l on true
$$;
revoke execute on function public.site_spending() from public, anon, authenticated;
grant execute on function public.site_spending() to service_role;

-- As in 20261212000006, with the month's limit taken from the table
create or replace function public.create_first_workspace(p_user uuid, p_name text, p_currency text, p_timezone text, p_settings jsonb default '{}')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('first_workspace:' || p_user::text, 0));
  select workspace_id into v_id from public.workspace_members where user_id = p_user order by created_at limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.workspaces (name, currency, timezone, settings, created_by, monthly_generation_cap_usd)
    values (p_name, p_currency, p_timezone, p_settings, p_user, coalesce((select new_workspace_month_usd from public.spending_limits), 0)) returning id into v_id;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_id, p_user, 'owner');
  insert into public.demo_settings (workspace_id, seed) values (v_id, abs(hashtextextended(v_id::text, 0)) % 1000000000);
  insert into public.audit_log (workspace_id, actor_id, action, target_type, target_id, detail)
    values (v_id, p_user, 'workspace.created', 'workspace', v_id::text, jsonb_build_object('currency', p_currency, 'timezone', p_timezone));
  return v_id;
end $$;
