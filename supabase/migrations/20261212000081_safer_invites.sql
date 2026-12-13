-- Two ways in that the invite rules left open.
-- 1. Addresses listed in signup_settings can open the admin page. Anyone could sign up with one and a password of their own;
--    when the real owner then opened the confirmation email, that password worked. Only the web server may now make the account
--    for a listed address, with a ticket it has just written down and without a password anyone knows.
-- 2. An account for an address does not prove who holds it, so someone with an account is now sent a link to accept, like everyone else.

create table if not exists public.signup_tickets (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'), email text not null, expires_at timestamptz not null default now() + interval '5 minutes'
);
alter table public.signup_tickets enable row level security;
revoke all on public.signup_tickets from anon, authenticated;
grant all on public.signup_tickets to service_role;

create or replace function private.gate_new_account() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_settings public.signup_settings;
  v_invite public.workspace_invites;
  v_email text := lower(btrim(coalesce(new.email, '')));
  v_hash text := encode(sha256(convert_to(new.raw_user_meta_data ->> 'invite', 'UTF8')), 'hex');
  v_google boolean := coalesce(new.raw_app_meta_data ->> 'provider' = 'google', false);
  v_listed boolean;
begin
  select * into v_settings from public.signup_settings;
  v_listed := coalesce(v_email = any (v_settings.allowed_emails), false);
  if v_listed and not v_google then
    delete from public.signup_tickets where email = v_email and expires_at > now() and token_hash = encode(sha256(convert_to(new.raw_user_meta_data ->> 'ticket', 'UTF8')), 'hex');
    if not found then raise exception using errcode = 'PT403', message = 'This address signs in with an emailed link'; end if;
  end if;

  -- Google has already checked that the address belongs to this person. Anyone can type any address next to a password
  -- or into an emailed link, so there the secret from the invite is needed as well.
  update public.workspace_invites set used_at = now(), used_by = new.id
  where id = (
    select i.id from public.workspace_invites i
    where i.email = v_email and i.used_at is null and i.revoked_at is null and i.expires_at > now() and (v_google or i.token_hash = v_hash)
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
  if v_settings.mode = 'open' or v_listed then return null; end if;
  raise exception using errcode = 'PT403', message = 'New accounts need an invite';
end $$;

-- Anyone signed in can ask the auth server to change their address, so a listed one cannot be taken that way either
create or replace function private.keep_listed_addresses() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_listed text[] := (select allowed_emails from public.signup_settings);
begin
  if (new.email_change is distinct from old.email_change and lower(btrim(new.email_change)) = any (v_listed) and lower(btrim(new.email_change)) is distinct from lower(btrim(old.email)))
    or (new.email is distinct from old.email and lower(btrim(new.email)) = any (v_listed) and lower(new.email) = lower(old.email_change)) then
    raise exception using errcode = 'PT403', message = 'This address cannot be used';
  end if;
  return new;
end $$;
revoke execute on function private.keep_listed_addresses() from public, anon, authenticated;
drop trigger if exists keep_listed_addresses on auth.users;
create trigger keep_listed_addresses before update of email, email_change on auth.users for each row execute function private.keep_listed_addresses();

-- Answers 'created', 'not_admin', 'has_account', 'member' or 'too_many'. With a role, someone who already has an account can be asked too.
create or replace function public.create_workspace_invite(p_workspace uuid, p_actor uuid, p_email text, p_role text, p_token_hash text)
returns text language plpgsql security invoker set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  perform pg_advisory_xact_lock(hashtextextended('workspace_invites:' || p_workspace::text, 0));
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace and user_id = p_actor and role in ('owner', 'admin')) then return 'not_admin'; end if;
  if p_role is null and exists (select 1 from public.profiles where lower(email) = v_email) then return 'has_account'; end if;
  if exists (select 1 from public.profiles p join public.workspace_members m on m.user_id = p.id where m.workspace_id = p_workspace and lower(p.email) = v_email) then return 'member'; end if;
  if (select count(*) from public.workspace_invites where workspace_id = p_workspace and (used_at is not null or (revoked_at is null and expires_at > now() and email <> v_email)))
    >= (select max_invites_per_workspace from public.signup_settings) then return 'too_many'; end if;
  update public.workspace_invites set revoked_at = now() where workspace_id = p_workspace and email = v_email and used_at is null and revoked_at is null;
  insert into public.workspace_invites (workspace_id, email, role, token_hash, created_by) values (p_workspace, v_email, p_role, p_token_hash, p_actor);
  return 'created';
end $$;

-- For someone who already has an account. The address comes from the account, never from the caller. Null when the link is used, withdrawn,
-- too old, made for another address, or gives no place in a workspace.
create or replace function public.accept_workspace_invite(p_user uuid, p_token_hash text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_invite public.workspace_invites;
begin
  update public.workspace_invites set used_at = now(), used_by = p_user
  where id = (
    select i.id from public.workspace_invites i
    where i.token_hash = p_token_hash and i.role is not null and i.used_at is null and i.revoked_at is null and i.expires_at > now()
      and i.email = (select lower(btrim(u.email)) from auth.users u where u.id = p_user)
    for update
  )
  returning * into v_invite;
  if v_invite.id is null then return null; end if;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_invite.workspace_id, p_user, v_invite.role) on conflict do nothing;
  return v_invite.workspace_id;
end $$;
revoke execute on function public.accept_workspace_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.accept_workspace_invite(uuid, text) to service_role;
