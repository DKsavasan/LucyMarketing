-- The demo Brox server's own storage: invented people, the tests they took, and what each one answered. Only the server reads or writes it.
create table if not exists public.broxdemo_twins (
  ref text primary key, audience_key text not null, position int not null check (position >= 0),
  panel_name text not null, sector text not null, age int not null, country text not null, interests text[] not null default '{}',
  plan jsonb not null, profile jsonb, created_at timestamptz not null default now(), profiled_at timestamptz
);
-- Not unique: ref is already made from these two, and a second unique index would break inserts that skip people who exist
create index if not exists broxdemo_twins_panel_idx on public.broxdemo_twins (audience_key, position);
comment on column public.broxdemo_twins.ref is 'Made from the audience key and the position, so the same audience always gets the same refs';
comment on table public.broxdemo_twins is 'Synthetic panel members. Generated once per audience key and reused, so the same people answer every test';
comment on column public.broxdemo_twins.plan is 'Seeded traits decided in code before the person is written';
comment on column public.broxdemo_twins.profile is 'Null until the language model has written the person';

create table if not exists public.broxdemo_studies (
  id text primary key, idempotency_key text not null, round int not null check (round in (1, 2)), sector text not null,
  input jsonb not null, item_ids text[] not null, twin_refs text[] not null, requested int not null, match_quality numeric not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'complete', 'failed')), progress numeric not null default 0 check (progress between 0 and 1),
  result jsonb, error text, owner text, heartbeat_at timestamptz, attempts int not null default 0,
  created_at timestamptz not null default now(), completed_at timestamptz
);
comment on column public.broxdemo_studies.id is 'Made from the idempotency key, so one key can only ever name one test';
comment on column public.broxdemo_studies.heartbeat_at is 'Moved on every few seconds by the process running the test. When it goes stale another process picks the test up';
create index if not exists broxdemo_studies_open_idx on public.broxdemo_studies (heartbeat_at nulls first) where status in ('queued', 'running');

create table if not exists public.broxdemo_answers (
  study_id text not null references public.broxdemo_studies (id) on delete cascade, twin_ref text not null references public.broxdemo_twins (ref) on delete cascade,
  item_order text[] not null, gut_reaction text, answers jsonb not null, created_at timestamptz not null default now(),
  primary key (study_id, twin_ref)
);
create index if not exists broxdemo_answers_twin_idx on public.broxdemo_answers (twin_ref);

do $$
declare t text;
begin
  foreach t in array array['broxdemo_twins', 'broxdemo_studies', 'broxdemo_answers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
