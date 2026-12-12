-- Saving a plan, and the choices offered in the Advanced drawer.

-- Writes a plan with its audiences, platforms and daily budgets in one transaction.
-- p_statuses: the campaign must be in one of these. p_seen: the updated_at the caller worked from; null skips that check.
-- p_values: campaign columns to change. "advanced" is merged into what is there, one level deep.
-- Returns {"ok": true, "updated_at"} or {"ok": false, "reason": "missing" | "status" | "stale", "status"}.
create or replace function public.save_campaign_plan(p_workspace uuid, p_campaign uuid, p_statuses text[], p_seen timestamptz, p_values jsonb, p_groups jsonb, p_platforms jsonb, p_allocations jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare c public.campaigns; n public.campaigns; v_updated timestamptz;
begin
  select * into c from public.campaigns where id = p_campaign and workspace_id = p_workspace for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'missing'); end if;
  if c.status <> all (p_statuses) then return jsonb_build_object('ok', false, 'reason', 'status', 'status', c.status); end if;
  if p_seen is not null and c.updated_at <> p_seen then return jsonb_build_object('ok', false, 'reason', 'stale', 'status', c.status); end if;

  n := jsonb_populate_record(c, p_values - 'advanced');
  update public.campaigns set
    name = n.name, goal = n.goal, status = n.status, plan = n.plan, currency = n.currency, total_budget = n.total_budget, starts_on = n.starts_on, ends_on = n.ends_on,
    target_cost = n.target_cost, landing_url = n.landing_url, product_id = n.product_id, error = n.error, advanced = c.advanced || coalesce(p_values -> 'advanced', '{}')
  where id = p_campaign returning updated_at into v_updated;

  -- An audience that already has ideas or ads keeps them: it is switched off instead of removed
  delete from public.audience_groups g where g.campaign_id = p_campaign and g.status <> 'merged'
    and not exists (select 1 from jsonb_array_elements(p_groups) x where (x ->> 'id')::uuid = g.id)
    and not exists (select 1 from public.ads a where a.group_id = g.id) and not exists (select 1 from public.concepts k where k.group_id = g.id);
  update public.audience_groups g set status = 'paused', budget_share = 0 where g.campaign_id = p_campaign and g.status = 'active'
    and not exists (select 1 from jsonb_array_elements(p_groups) x where (x ->> 'id')::uuid = g.id);
  insert into public.audience_groups as g (id, workspace_id, campaign_id, persona_id, name, description, brief, targeting, is_test, budget_share, panel_key, position, status)
    select r.id, p_workspace, p_campaign, r.persona_id, r.name, r.description, r.brief, r.targeting, r.is_test, r.budget_share, r.panel_key, r.position, r.status
    from jsonb_populate_recordset(null::public.audience_groups, p_groups) r
  on conflict (id) do update set persona_id = excluded.persona_id, name = excluded.name, description = excluded.description, brief = excluded.brief, targeting = excluded.targeting,
    is_test = excluded.is_test, budget_share = excluded.budget_share, panel_key = excluded.panel_key, position = excluded.position, status = excluded.status
    where g.campaign_id = p_campaign and g.status <> 'merged';

  -- Rows that have been published keep their state
  delete from public.campaign_platforms p where p.campaign_id = p_campaign and p.status in ('planned', 'excluded') and not exists (select 1 from jsonb_array_elements(p_platforms) x where x ->> 'platform' = p.platform);
  insert into public.campaign_platforms as p (campaign_id, platform, workspace_id, connection_id, objective, reason, formats, status)
    select p_campaign, r.platform, p_workspace, r.connection_id, r.objective, r.reason, r.formats, 'planned' from jsonb_populate_recordset(null::public.campaign_platforms, p_platforms) r
  on conflict (campaign_id, platform) do update set connection_id = excluded.connection_id, objective = excluded.objective, reason = excluded.reason, formats = excluded.formats,
    status = case when p.status = 'excluded' then 'planned' else p.status end;

  delete from public.budget_allocations where campaign_id = p_campaign;
  insert into public.budget_allocations (campaign_id, group_id, platform, workspace_id, daily_budget)
    select p_campaign, r.group_id, r.platform, p_workspace, r.daily_budget from jsonb_populate_recordset(null::public.budget_allocations, p_allocations) r;
  return jsonb_build_object('ok', true, 'updated_at', v_updated);
end $$;
revoke all on function public.save_campaign_plan(uuid, uuid, text[], timestamptz, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_campaign_plan(uuid, uuid, text[], timestamptz, jsonb, jsonb, jsonb, jsonb) to service_role;

-- What the Advanced drawer offers on each platform. Nothing chosen means the platform decides.
create table if not exists public.advanced_options (
  platform text not null references public.platforms (key) on delete cascade,
  field text not null check (field in ('bidStrategy', 'attributionWindow', 'frequencyCap', 'excludedAudiences', 'placements', 'dayparting')),
  value text not null default '',
  kind text not null default 'choice' check (kind in ('choice', 'number', 'ids')),
  label text not null, detail text not null,
  goals text[] not null default '{}',
  min numeric, max numeric,
  is_default boolean not null default false, needs_amount boolean not null default false,
  position int not null default 0, enabled boolean not null default true, verified boolean not null default false, source_url text, checked_at date not null default current_date,
  primary key (platform, field, value)
);
comment on column public.advanced_options.value is 'The platform''s own word for a choice. Empty for a number or a list of ids';
comment on column public.advanced_options.goals is 'Goals this can be used with. Empty means all';
comment on column public.advanced_options.needs_amount is 'The person also has to enter an amount, in the campaign''s currency';
alter table public.advanced_options enable row level security;
drop policy if exists signed_in_read on public.advanced_options;
create policy signed_in_read on public.advanced_options for select to authenticated using (true);
revoke all on public.advanced_options from anon, authenticated;
grant select on public.advanced_options to authenticated;
grant all on public.advanced_options to service_role;
notify pgrst, 'reload schema';
