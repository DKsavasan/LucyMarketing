-- The publish ledger: which step made which object. A retry reads it to carry on after the last success instead of creating anything twice.
alter table public.publish_steps add column if not exists step_key text, add column if not exists external_id text, add column if not exists fingerprint text;
comment on column public.publish_steps.step_key is 'Stable name of the step inside its campaign and platform, for example group:<id> or creative:<id>';
comment on column public.publish_steps.external_id is 'What the platform returned for this step, kept for uploads and creatives too, which have no platform_entities row';
comment on column public.publish_steps.fingerprint is 'The ad text or file a step was made from. When an ad is edited before it runs, its parts are made again';
create unique index if not exists publish_steps_key_idx on public.publish_steps (run_id, platform, step_key) where step_key is not null;
create index if not exists publish_steps_made_idx on public.publish_steps (campaign_id, platform) where status = 'done' and external_id is not null;
notify pgrst, 'reload schema';

-- One rejection per ad and platform on a run. Platforms report side by side, so each change locks the run and touches only its own entry.
-- p_expect: only change an entry in this state ('none' means there must be no entry yet). Returns whether anything changed.
create or replace function public.publish_set_rejection(p_run uuid, p_ad uuid, p_platform text, p_value jsonb, p_expect text default null)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_list jsonb; v_at int; v_state text;
begin
  select case when jsonb_typeof(rejection) = 'array' then rejection else '[]'::jsonb end into v_list from public.publish_runs where id = p_run for update;
  if not found then return false; end if;
  select (e.n - 1)::int, e.v ->> 'status' into v_at, v_state from jsonb_array_elements(v_list) with ordinality as e(v, n) where e.v ->> 'adId' = p_ad::text and e.v ->> 'platform' = p_platform limit 1;
  if p_expect is not null and coalesce(v_state, 'none') <> p_expect then return false; end if;
  if v_at is null then v_list := v_list || jsonb_build_array(jsonb_build_object('adId', p_ad, 'platform', p_platform) || p_value);
  else v_list := jsonb_set(v_list, array[v_at::text], (v_list -> v_at) || p_value);
  end if;
  update public.publish_runs set rejection = v_list where id = p_run;
  return true;
end $$;
revoke execute on function public.publish_set_rejection(uuid, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.publish_set_rejection(uuid, uuid, text, jsonb, text) to service_role;
notify pgrst, 'reload schema';
