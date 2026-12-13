-- What the platforms answered, word for word, was the one table with a workspace id and no tie to the workspace, so deleting a workspace left it behind.
delete from public.metrics_raw r where not exists (select 1 from public.workspaces w where w.id = r.workspace_id);
alter table public.metrics_raw add constraint metrics_raw_workspace_id_fkey foreign key (workspace_id) references public.workspaces (id) on delete cascade;
