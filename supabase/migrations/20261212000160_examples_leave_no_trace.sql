-- Removing the examples kept too little and too much: a weekly summary of somebody's own campaigns went when one of its lessons came from an example,
-- and the notice about a summary that was gone stayed. Same function, same way to call it.
create or replace function public.remove_examples(p_workspace uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_campaigns uuid[]; v_ads uuid[]; v_lessons uuid[]; v_touched uuid[];
begin
  perform 1 from public.demo_settings where workspace_id = p_workspace for update;
  select coalesce(array_agg(id), '{}') into v_campaigns from public.campaigns where workspace_id = p_workspace and is_history and source = 'demo';
  select coalesce(array_agg(id), '{}') into v_ads from public.ads where workspace_id = p_workspace and campaign_id = any (v_campaigns);
  select coalesce(array_agg(id), '{}') into v_lessons from public.lessons where workspace_id = p_workspace and campaign_id = any (v_campaigns);
  -- The rows below are not tied to a campaign by a foreign key, so they would stay behind
  delete from public.metrics_raw where workspace_id = p_workspace and pull_id in (select id from public.metric_pulls where workspace_id = p_workspace and campaign_id = any (v_campaigns));
  delete from public.memory_outbox where workspace_id = p_workspace and (payload ->> 'campaignId' = any (v_campaigns::text[]) or payload ->> 'adId' = any (v_ads::text[]) or payload ->> 'insightId' = any (v_lessons::text[]));
  delete from public.progress_events where workspace_id = p_workspace and subject_type in ('campaign', 'ad') and subject_id = any (v_campaigns || v_ads);

  -- A summary keeps the person's own campaigns and lessons. One that has none of its own goes
  select coalesce(array_agg(d.id), '{}') into v_touched from public.digests d
    where d.workspace_id = p_workspace and exists (select 1 from unnest(v_campaigns || v_ads || v_lessons) x where d.content::text like '%' || x::text || '%');
  update public.digests d set content = d.content
    || jsonb_build_object('learned', coalesce((
      select jsonb_agg(l.item order by l.n) from jsonb_array_elements(case jsonb_typeof(d.content -> 'learned') when 'array' then d.content -> 'learned' else '[]' end) with ordinality as l (item, n)
      where coalesce(l.item ->> 'lessonId', '') <> all (v_lessons::text[])), '[]'))
    || case when exists (select 1 from unnest(v_campaigns) c where d.content -> 'numbers' -> 'campaigns' @> jsonb_build_array(jsonb_build_object('id', c)))
      then (select jsonb_build_object('numbers', (d.content -> 'numbers') || jsonb_build_object('campaigns', coalesce(jsonb_agg(w.item order by w.n), '[]'), 'spend', coalesce(sum((w.item ->> 'spend')::numeric), 0), 'previousSpend', 0))
        from jsonb_array_elements(d.content -> 'numbers' -> 'campaigns') with ordinality as w (item, n) where coalesce(w.item ->> 'id', '') <> all (v_campaigns::text[]))
      else '{}' end
    where d.id = any (v_touched);
  delete from public.digests d where d.id = any (v_touched) and d.content -> 'learned' = '[]' and coalesce(d.content -> 'numbers' -> 'campaigns', '[]') = '[]';

  -- Notices that lead nowhere: about an example, or about a summary that is not there
  delete from public.notifications n where n.workspace_id = p_workspace and exists (select 1 from unnest(v_campaigns) c where n.href like '%' || c::text || '%' or n.dedupe_key like '%' || c::text || '%');
  delete from public.notifications n where n.workspace_id = p_workspace and n.kind = 'digest_ready' and n.dedupe_key like 'digest:%'
    and not exists (select 1 from public.digests d where d.workspace_id = p_workspace and n.dedupe_key = 'digest:' || d.id::text);

  delete from public.lessons where id = any (v_lessons);
  delete from public.campaigns where id = any (v_campaigns);
  update public.demo_settings set history_plan = null, history_seeded = false, account_profile = coalesce(account_profile, '{}'::jsonb) || '{"past": false}'::jsonb where workspace_id = p_workspace;
  return jsonb_build_object('campaigns', cardinality(v_campaigns), 'lessons', cardinality(v_lessons));
end $$;
revoke execute on function public.remove_examples(uuid) from public, anon, authenticated;
grant execute on function public.remove_examples(uuid) to service_role;
notify pgrst, 'reload schema';
