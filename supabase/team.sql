-- Team access tools. This file adds NOBODY and changes no one's password: it only installs the
-- two commands below. It's already installed on our project; re-running it is optional.
--
-- To give someone access, run one line in the SQL Editor when you need it:
--   select public.add_teammate('their@email.com', 'Their Name', 'a-password-of-10-or-more');
-- Same line with an existing email = new password for them. Add 'admin' as a 4th value for an admin.
--   select public.remove_teammate('their@email.com');                   -- take access away
--   select email, name, role from public.team_members order by name;    -- who has access
-- Share the password privately; they sign in on the site with email + password.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.add_teammate(p_email text, p_name text, p_password text, p_role text default 'member')
returns text
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  e   text := lower(trim(p_email));
  uid uuid;
begin
  if length(coalesce(p_password, '')) < 10 then
    raise exception 'Password must be at least 10 characters';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'Role must be admin or member';
  end if;

  select id into uid from auth.users where lower(email) = e;
  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new
    ) values (
      '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', e,
      crypt(p_password, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name', p_name), now(), now(),
      '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text, 'email',
            jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true), now(), now(), now());
  else
    -- existing account (e.g. created earlier by an email link): set the password and confirm it
    update auth.users
       set encrypted_password = crypt(p_password, gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()),
           updated_at = now()
     where id = uid;
    if not exists (select 1 from auth.identities where user_id = uid and provider = 'email') then
      insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), uid, uid::text, 'email',
              jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true), now(), now(), now());
    end if;
  end if;

  insert into public.team_members (email, name, role) values (e, p_name, p_role)
  on conflict (email) do update set name = excluded.name, role = excluded.role;

  return format('%s (%s) can now sign in with that password.', p_name, e);
end $$;

create or replace function public.remove_teammate(p_email text)
returns text
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  e text := lower(trim(p_email));
begin
  delete from public.team_members where email = e;
  delete from auth.users where lower(email) = e;  -- signs them out everywhere; their pipeline history stays
  return format('%s no longer has access.', e);
end $$;

-- Only callable from the SQL Editor / service role, never from the website.
revoke all on function public.add_teammate(text, text, text, text) from public, anon, authenticated;
revoke all on function public.remove_teammate(text) from public, anon, authenticated;
