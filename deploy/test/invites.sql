-- Tries every way to create an account, with sign-ups open and then on invite. Everything is rolled back.
-- Run: docker exec -i supabase_db_marketone psql -U postgres -v ON_ERROR_STOP=1 -q < deploy/test/invites.sql
begin;
set local client_min_messages = notice;

-- What the auth server inserts: the provider is its own finding, the metadata is whatever the caller sent
create function pg_temp.join_as(p_email text, p_provider text, p_invite text default null, p_ticket text default null) returns text language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data)
    values (v_id, 'authenticated', 'authenticated', p_email, jsonb_build_object('provider', p_provider, 'providers', jsonb_build_array(p_provider)), jsonb_strip_nulls(jsonb_build_object('invite', p_invite, 'ticket', p_ticket)));
  return 'in';
exception when sqlstate 'PT403' then return 'refused';
end $$;
create function pg_temp.hash(t text) returns text language sql as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;
create function pg_temp.want(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAILED %: got %, wanted %', p_what, p_got, p_want; end if;
  raise notice 'ok  %', p_what;
end $$;

do $$
declare w uuid; w2 uuid; boss uuid; plain uuid; n int; r text;
begin
  perform pg_temp.want('the default is open', (select mode from public.signup_settings), 'open');
  perform pg_temp.want('open: a stranger with a password', pg_temp.join_as('stranger1@t.example', 'email'), 'in');
  perform pg_temp.want('open: a profile is still made', (select count(*)::text from public.profiles where email = 'stranger1@t.example'), '1');

  select id into boss from auth.users where email = 'stranger1@t.example';
  w := public.create_first_workspace(boss, 'Boss', 'USD', 'UTC');
  perform pg_temp.join_as('plain@t.example', 'email');
  select id into plain from auth.users where email = 'plain@t.example';
  w2 := public.create_first_workspace(plain, 'Plain', 'USD', 'UTC');
  insert into public.workspace_members (workspace_id, user_id, role) values (w, plain, 'editor');

  update public.signup_settings set mode = 'invite', allowed_emails = array['listed@t.example', 'listed2@t.example', 'listed3@t.example'];
  perform pg_temp.want('invite: a stranger with a password', pg_temp.join_as('stranger2@t.example', 'email'), 'refused');
  perform pg_temp.want('invite: a stranger with Google', pg_temp.join_as('stranger2@t.example', 'google'), 'refused');
  perform pg_temp.want('invite: no address at all', pg_temp.join_as(null, 'phone'), 'refused');
  perform pg_temp.want('invite: an invented token', pg_temp.join_as('stranger2@t.example', 'email', 'made-up'), 'refused');
  perform pg_temp.want('a refusal leaves nothing behind', (select count(*)::text from auth.users where email = 'stranger2@t.example') || (select count(*)::text from public.profiles where email = 'stranger2@t.example'), '00');
  perform pg_temp.want('invite: listed, a password of their own', pg_temp.join_as('listed@t.example', 'email'), 'refused');
  insert into public.signup_tickets (token_hash, email) values (pg_temp.hash('t1'), 'listed@t.example'), (pg_temp.hash('t2'), 'listed2@t.example');
  perform pg_temp.want('a ticket for another address', pg_temp.join_as('listed@t.example', 'email', null, 't2'), 'refused');
  perform pg_temp.want('invite: listed, with the ticket the server wrote', pg_temp.join_as('listed@t.example', 'email', null, 't1'), 'in');
  perform pg_temp.want('invite: listed, capitals', pg_temp.join_as('Listed2@T.example', 'email', null, 't2'), 'in');
  perform pg_temp.want('a ticket works once', (select count(*)::text from public.signup_tickets where email like 'listed%@t.example'), '0');
  perform pg_temp.want('invite: listed, Google', pg_temp.join_as('listed3@t.example', 'google'), 'in');

  perform pg_temp.want('an editor cannot invite', public.create_workspace_invite(w, plain, 'a@t.example', null, pg_temp.hash('a')), 'not_admin');
  perform pg_temp.want('an owner of another workspace cannot invite here', public.create_workspace_invite(w2, boss, 'a@t.example', null, pg_temp.hash('a')), 'not_admin');
  perform pg_temp.want('someone with an account is not invited again', public.create_workspace_invite(w, boss, 'PLAIN@t.example', null, pg_temp.hash('a')), 'has_account');
  perform pg_temp.want('an owner can invite', public.create_workspace_invite(w, boss, ' A@t.example ', null, pg_temp.hash('a')), 'created');
  perform pg_temp.want('invited, password, without the secret', pg_temp.join_as('a@t.example', 'email'), 'refused');
  perform pg_temp.want('the secret with another address', pg_temp.join_as('b@t.example', 'email', 'a'), 'refused');
  perform pg_temp.want('the server sees the invite', (select concat(open, listed, invited) from public.check_signup('A@t.example', pg_temp.hash('a'))), 'fft');
  perform pg_temp.want('invited, password, with the secret', pg_temp.join_as('a@t.example', 'email', 'a'), 'in');
  perform pg_temp.want('they own no place in the inviting workspace', (select count(*)::text from public.workspace_members m join auth.users u on u.id = m.user_id where u.email = 'a@t.example'), '0');
  delete from auth.users where email = 'a@t.example';
  perform pg_temp.want('an invite works once', pg_temp.join_as('a@t.example', 'email', 'a'), 'refused');

  perform public.create_workspace_invite(w, boss, 'g@t.example', 'viewer', pg_temp.hash('g'));
  perform pg_temp.want('invited, Google, no secret needed', pg_temp.join_as('g@t.example', 'google'), 'in');
  perform pg_temp.want('a role puts them in the workspace', (select m.role from public.workspace_members m join auth.users u on u.id = m.user_id where u.email = 'g@t.example' and m.workspace_id = w), 'viewer');

  perform public.create_workspace_invite(w, boss, 'late@t.example', null, pg_temp.hash('late'));
  update public.workspace_invites set expires_at = now() - interval '1 second' where email = 'late@t.example';
  perform pg_temp.want('an expired invite', pg_temp.join_as('late@t.example', 'email', 'late'), 'refused');
  perform public.create_workspace_invite(w, boss, 'twice@t.example', null, pg_temp.hash('one'));
  perform public.create_workspace_invite(w, boss, 'twice@t.example', null, pg_temp.hash('two'));
  perform pg_temp.want('a newer invite replaces the older link', pg_temp.join_as('twice@t.example', 'email', 'one'), 'refused');
  perform pg_temp.want('the newer link works', pg_temp.join_as('twice@t.example', 'email', 'two'), 'in');

  n := 0;
  loop
    r := public.create_workspace_invite(w, boss, 'many' || n || '@t.example', null, pg_temp.hash('many' || n));
    exit when r <> 'created' or n > 20; n := n + 1;
  end loop;
  perform pg_temp.want('invites run out', r || ' after ' || (select count(*) from public.workspace_invites where workspace_id = w and (used_at is not null or (revoked_at is null and expires_at > now()))), 'too_many after 10');

  delete from public.signup_settings;
  perform pg_temp.want('no settings row means closed', pg_temp.join_as('stranger3@t.example', 'email'), 'refused');
end $$;

do $$
declare r text; t text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    foreach t in array array['signup_settings', 'workspace_invites', 'signup_tickets'] loop
      if has_table_privilege(r, 'public.' || t, 'select, insert, update, delete') then raise exception 'FAILED % can reach %', r, t; end if;
    end loop;
    if has_function_privilege(r, 'public.check_signup(text, text)', 'execute') or has_function_privilege(r, 'public.create_workspace_invite(uuid, uuid, text, text, text)', 'execute') then raise exception 'FAILED % can call the invite functions', r; end if;
  end loop;
  raise notice 'ok  visitors and signed-in people cannot reach the tables or functions';
end $$;
rollback;
