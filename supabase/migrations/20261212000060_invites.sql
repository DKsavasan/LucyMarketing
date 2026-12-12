-- Who may create an account. 'open' lets anyone in, which is how it stays on a developer's machine.
-- 'invite' lets in listed addresses and people holding an invite. deploy/push-database.sh switches the hosted project to it.
-- The rule runs inside the insert into auth.users, so calling the public sign-up address directly cannot get around it.

create table if not exists public.signup_settings (
  id boolean primary key default true check (id),
  mode text not null default 'open' check (mode in ('open', 'invite')),
  allowed_emails text[] not null default '{}',
  -- Everyone who joins can invite in turn, and every account can spend on paid services, so each workspace gets a fixed number
  max_invites_per_workspace int not null default 10 check (max_invites_per_workspace >= 0),
  updated_at timestamptz not null default now()
);
insert into public.signup_settings default values on conflict (id) do nothing;

create table if not exists public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  role text check (role in ('admin', 'editor', 'viewer')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz, used_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz
);
comment on column public.workspace_invites.role is 'Null: the person starts with a workspace of their own. Otherwise they join the inviting workspace with this role';
comment on column public.workspace_invites.token_hash is 'SHA-256 of the secret in the link. The secret itself is never stored';
create index if not exists workspace_invites_workspace_idx on public.workspace_invites (workspace_id, created_at desc);
create index if not exists workspace_invites_waiting_idx on public.workspace_invites (email) where used_at is null and revoked_at is null;

-- Server only: row-level security on, no policies
alter table public.signup_settings enable row level security;
alter table public.workspace_invites enable row level security;
revoke all on public.signup_settings, public.workspace_invites from anon, authenticated;
grant all on public.signup_settings, public.workspace_invites to service_role;
drop trigger if exists touch_updated_at on public.signup_settings;
create trigger touch_updated_at before update on public.signup_settings for each row execute function private.touch_updated_at();

create or replace function private.gate_new_account() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_settings public.signup_settings;
  v_invite public.workspace_invites;
  v_email text := lower(btrim(coalesce(new.email, '')));
  v_hash text := encode(sha256(convert_to(new.raw_user_meta_data ->> 'invite', 'UTF8')), 'hex');
begin
  -- Google has already checked that the address belongs to this person. Anyone can type any address next to a password
  -- or into an emailed link, so there the secret from the invite is needed as well.
  update public.workspace_invites set used_at = now(), used_by = new.id
  where id = (
    select i.id from public.workspace_invites i
    where i.email = v_email and i.used_at is null and i.revoked_at is null and i.expires_at > now()
      and (new.raw_app_meta_data ->> 'provider' = 'google' or i.token_hash = v_hash)
    order by i.created_at limit 1 for update
  )
  returning * into v_invite;

  if v_invite.id is not null then
    if v_invite.role is not null then
      insert into public.workspace_members (workspace_id, user_id, role) values (v_invite.workspace_id, new.id, v_invite.role) on conflict do nothing;
    end if;
    return null;
  end if;

  -- A missing settings row counts as closed
  select * into v_settings from public.signup_settings;
  if v_settings.mode = 'open' or v_email = any (v_settings.allowed_emails) then return null; end if;
  raise exception using errcode = 'PT403', message = 'New accounts need an invite';
end $$;
drop trigger if exists gate_new_account on auth.users;
create trigger gate_new_account after insert on auth.users for each row execute function private.gate_new_account();

-- The same rule for the web server, so it can say no politely before it asks the auth server
create or replace function public.check_signup(p_email text, p_token_hash text default null)
returns table (open boolean, listed boolean, invited boolean) language sql stable security invoker set search_path = '' as $$
  select
    coalesce((select s.mode = 'open' from public.signup_settings s), false),
    coalesce((select lower(btrim(p_email)) = any (s.allowed_emails) from public.signup_settings s), false),
    exists (select 1 from public.workspace_invites i where i.email = lower(btrim(p_email)) and i.token_hash = p_token_hash and i.used_at is null and i.revoked_at is null and i.expires_at > now())
$$;

-- Answers 'created', 'not_admin', 'has_account' or 'too_many'. A new invite for the same address replaces the one still waiting.
create or replace function public.create_workspace_invite(p_workspace uuid, p_actor uuid, p_email text, p_role text, p_token_hash text)
returns text language plpgsql security invoker set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  perform pg_advisory_xact_lock(hashtextextended('workspace_invites:' || p_workspace::text, 0));
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace and user_id = p_actor and role in ('owner', 'admin')) then return 'not_admin'; end if;
  if exists (select 1 from public.profiles where lower(email) = v_email) then return 'has_account'; end if;
  if (select count(*) from public.workspace_invites where workspace_id = p_workspace and (used_at is not null or (revoked_at is null and expires_at > now() and email <> v_email)))
    >= (select max_invites_per_workspace from public.signup_settings) then return 'too_many'; end if;
  update public.workspace_invites set revoked_at = now() where workspace_id = p_workspace and email = v_email and used_at is null and revoked_at is null;
  insert into public.workspace_invites (workspace_id, email, role, token_hash, created_by) values (p_workspace, v_email, p_role, p_token_hash, p_actor);
  return 'created';
end $$;

revoke execute on function public.check_signup(text, text), public.create_workspace_invite(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.check_signup(text, text), public.create_workspace_invite(uuid, uuid, text, text, text) to service_role;
