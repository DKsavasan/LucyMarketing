-- Takes the sample campaigns of one workspace away again, with their results and what was learned from them, in one transaction.
-- Campaigns people made themselves are never touched, not even simulated ones.
create or replace function public.remove_examples(p_workspace uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_campaigns uuid[]; v_ads uuid[]; v_lessons uuid[];
begin
  perform 1 from public.demo_settings where workspace_id = p_workspace for update;
  select coalesce(array_agg(id), '{}') into v_campaigns from public.campaigns where workspace_id = p_workspace and is_history and source = 'demo';
  select coalesce(array_agg(id), '{}') into v_ads from public.ads where workspace_id = p_workspace and campaign_id = any (v_campaigns);
  select coalesce(array_agg(id), '{}') into v_lessons from public.lessons where workspace_id = p_workspace and campaign_id = any (v_campaigns);
  -- The rows below are not tied to a campaign by a foreign key, so they would stay behind
  delete from public.metrics_raw where workspace_id = p_workspace and pull_id in (select id from public.metric_pulls where workspace_id = p_workspace and campaign_id = any (v_campaigns));
  delete from public.memory_outbox where workspace_id = p_workspace and (payload ->> 'campaignId' = any (v_campaigns::text[]) or payload ->> 'adId' = any (v_ads::text[]) or payload ->> 'insightId' = any (v_lessons::text[]));
  delete from public.progress_events where workspace_id = p_workspace and subject_type in ('campaign', 'ad') and subject_id = any (v_campaigns || v_ads);
  delete from public.notifications n where n.workspace_id = p_workspace and exists (select 1 from unnest(v_campaigns) c where n.href like '%' || c::text || '%');
  delete from public.digests d where d.workspace_id = p_workspace and exists (select 1 from unnest(v_campaigns || v_ads || v_lessons) x where d.content::text like '%' || x::text || '%');
  delete from public.lessons where id = any (v_lessons);
  delete from public.campaigns where id = any (v_campaigns);
  update public.demo_settings set history_plan = null, history_seeded = false, account_profile = coalesce(account_profile, '{}'::jsonb) || '{"past": false}'::jsonb where workspace_id = p_workspace;
  return jsonb_build_object('campaigns', cardinality(v_campaigns), 'lessons', cardinality(v_lessons));
end $$;
revoke execute on function public.remove_examples(uuid) from public, anon, authenticated;
grant execute on function public.remove_examples(uuid) to service_role;
notify pgrst, 'reload schema';
