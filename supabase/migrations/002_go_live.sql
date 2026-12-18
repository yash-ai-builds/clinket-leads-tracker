-- Go-live update: run ONCE in the Supabase SQL Editor (New query -> paste all -> Run). Safe to run again.
-- It includes 001_clinket_setup.sql, so you don't need to run that one separately.
--
-- What it adds:
--   1. Clinket profile columns (if missing) and a server timestamp for reliable syncing
--   2. Data checks on every new write
--   3. Server-side merge rules: an old change arriving late never overwrites a newer one, but its
--      history notes are kept; a device with a wrong clock can't push changes "into the future"
--   4. A permanent change log of every change (who, when, before and after): nothing is ever lost
--   5. Recovery tools for the SQL Editor (see supabase/recovery.sql for how to use them)
--   6. Least privilege: the team list can only be changed here in the SQL Editor

-- ---------------------------------------------------------------- 1. columns
alter table public.lead_progress
  add column if not exists setup_stage text,        -- adding | created | live | skip  (Clinket profile)
  add column if not exists clinket_ref text,        -- Clinket ID of their profile
  add column if not exists setup_note  text,        -- e.g. why we're not adding it
  add column if not exists setup_at    timestamptz, -- when the profile stage last changed
  add column if not exists setup_by    text,        -- who changed it
  add column if not exists server_at   timestamptz not null default now(); -- set by the server on every write
create index if not exists lead_progress_setup_idx on public.lead_progress (dataset, setup_stage);
create index if not exists lead_progress_server_at_idx on public.lead_progress (dataset, server_at);

-- ---------------------------------------------------------------- 2. data checks (new writes only; existing rows are left alone)
do $$ begin
  alter table public.lead_progress add constraint lead_progress_status_ok
    check (status in ('new', 'queued', 'contacted', 'interested', 'onboarded', 'not_interested', 'bad_data')) not valid;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.lead_progress add constraint lead_progress_setup_ok
    check (setup_stage is null or setup_stage in ('adding', 'created', 'live', 'skip', 'profile')) not valid;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.lead_progress add constraint lead_progress_sizes_ok
    check (char_length(dataset) between 1 and 40 and char_length(lead_id) between 1 and 64
           and char_length(coalesce(notes, '')) <= 10000 and char_length(coalesce(owner, '')) <= 120
           and char_length(coalesce(clinket_ref, '')) <= 64 and char_length(coalesce(setup_note, '')) <= 1000
           and jsonb_typeof(history) = 'array') not valid;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- 4. change log (append-only)
create table if not exists public.lead_progress_log (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  actor   text,                -- sign-in email of whoever made the change ('postgres' = SQL Editor)
  action  text not null,       -- insert | update | delete | ignored_older
  dataset text not null,
  lead_id text not null,
  old_row jsonb,               -- the row before
  new_row jsonb                -- the row after (for ignored_older: the change that arrived late)
);
create index if not exists lead_progress_log_lead_idx on public.lead_progress_log (dataset, lead_id, at desc);
create index if not exists lead_progress_log_at_idx on public.lead_progress_log (at desc);
create index if not exists lead_progress_log_actor_idx on public.lead_progress_log (actor, at desc);

create or replace function public.current_actor() returns text
language sql stable as $$ select coalesce(auth.jwt() ->> 'email', current_user::text) $$;

create or replace function public.lead_progress_log_locked() returns trigger language plpgsql as $$
begin
  raise exception 'The change log is append-only. (To prune very old entries on purpose: alter table public.lead_progress_log disable trigger lead_progress_log_locked;)';
end $$;
drop trigger if exists lead_progress_log_locked on public.lead_progress_log;
create trigger lead_progress_log_locked before update or delete on public.lead_progress_log
  for each row execute function public.lead_progress_log_locked();

alter table public.lead_progress_log enable row level security;
drop policy if exists "log: admins can read" on public.lead_progress_log;
create policy "log: admins can read" on public.lead_progress_log for select to authenticated using (public.is_team_admin());
revoke all on public.lead_progress_log from anon, authenticated;
grant select on public.lead_progress_log to authenticated;

-- ---------------------------------------------------------------- 3. merge rules (replaces lead_progress_keep_newest)
create or replace function public.lead_progress_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  merged jsonb;
begin
  new.server_at := now();
  -- a device whose clock is ahead can't stamp changes in the future
  if new.updated_at > now() + interval '2 minutes' then
    new.updated_at := now();
  end if;
  if new.history is null or jsonb_typeof(new.history) <> 'array' then
    new.history := '[]'::jsonb;
  end if;
  if tg_op = 'INSERT' then
    return new;
  end if;

  -- keep every history event from both versions (same time + same person = same event), newest 50
  select coalesce(jsonb_agg(ev order by t), '[]'::jsonb) into merged
  from (
    select ev, t from (
      select distinct on (t, who) ev, t, who
      from (
        select ev,
               case when (ev ->> 't') ~ '^\d{1,15}$' then (ev ->> 't')::bigint else 0 end as t,
               coalesce(ev ->> 'by', '') as who
        from jsonb_array_elements(coalesce(old.history, '[]'::jsonb) || new.history) as ev
      ) x
      order by t, who
    ) y
    order by t desc
    limit 50
  ) z;

  if new.updated_at < old.updated_at then
    -- An older change arrived late (e.g. from a laptop that was offline). Keep the newer values,
    -- keep its history notes, and log it so it can still be recovered.
    insert into public.lead_progress_log (actor, action, dataset, lead_id, old_row, new_row)
    values (public.current_actor(), 'ignored_older', old.dataset, old.lead_id, to_jsonb(old), to_jsonb(new));
    if merged = old.history then
      return null; -- nothing new at all
    end if;
    new := old;
    new.history := merged;
    new.server_at := now();
    return new;
  end if;

  new.history := merged;
  return new;
end $$;

drop trigger if exists lead_progress_keep_newest on public.lead_progress;
drop trigger if exists lead_progress_guard on public.lead_progress;
create trigger lead_progress_guard before insert or update on public.lead_progress
  for each row execute function public.lead_progress_guard();

create or replace function public.lead_progress_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.lead_progress_log (actor, action, dataset, lead_id, old_row)
    values (public.current_actor(), 'delete', old.dataset, old.lead_id, to_jsonb(old));
    return old;
  end if;
  insert into public.lead_progress_log (actor, action, dataset, lead_id, old_row, new_row)
  values (public.current_actor(), lower(tg_op), new.dataset, new.lead_id,
          case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  return new;
end $$;
drop trigger if exists lead_progress_audit on public.lead_progress;
create trigger lead_progress_audit after insert or update or delete on public.lead_progress
  for each row execute function public.lead_progress_audit();

-- shared settings (scoring, intro message, weekly goal): keep every previous value too
create table if not exists public.app_settings_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor     text,
  key       text not null,
  old_value jsonb,
  new_value jsonb
);
alter table public.app_settings_log enable row level security;
revoke all on public.app_settings_log from anon, authenticated;
create or replace function public.app_settings_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.app_settings_log (actor, key, old_value) values (public.current_actor(), old.key, old.value);
    return old;
  elsif tg_op = 'UPDATE' then
    insert into public.app_settings_log (actor, key, old_value, new_value) values (public.current_actor(), new.key, old.value, new.value);
  else
    insert into public.app_settings_log (actor, key, new_value) values (public.current_actor(), new.key, new.value);
  end if;
  return new;
end $$;
drop trigger if exists app_settings_audit on public.app_settings;
create trigger app_settings_audit after insert or update or delete on public.app_settings
  for each row execute function public.app_settings_audit();

-- ---------------------------------------------------------------- 5. recovery tools (SQL Editor only)
-- Everything that happened to one business, newest first.
create or replace function public.lead_history(p_dataset text, p_lead_id text)
returns table (at timestamptz, actor text, action text, status text, owner text, profile text, clinket_id text, notes text)
language sql stable security definer set search_path = public as $$
  select l.at, l.actor, l.action,
         l.new_row ->> 'status', l.new_row ->> 'owner', l.new_row ->> 'setup_stage', l.new_row ->> 'clinket_ref', l.new_row ->> 'notes'
  from public.lead_progress_log l
  where l.dataset = p_dataset and l.lead_id = p_lead_id
  order by l.at desc, l.id desc;
$$;

-- Put one business back exactly the way it was at a moment in time.
create or replace function public.restore_lead(p_dataset text, p_lead_id text, p_at timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare
  snap jsonb;
  note jsonb := jsonb_build_object('t', (extract(epoch from now()) * 1000)::bigint, 'by', 'admin', 'note', 'Restored to how it was at ' || to_char(p_at, 'YYYY-MM-DD HH24:MI'));
begin
  if not exists (select 1 from public.lead_progress where dataset = p_dataset and lead_id = p_lead_id) then
    return 'No such business in lead_progress: ' || p_dataset || '/' || p_lead_id;
  end if;
  select l.new_row into snap from public.lead_progress_log l
  where l.dataset = p_dataset and l.lead_id = p_lead_id and l.at <= p_at and l.action in ('insert', 'update')
  order by l.at desc, l.id desc limit 1;

  if snap is null then -- nobody had touched it yet at that time
    update public.lead_progress
       set status = 'new', owner = null, notes = null, follow_up = null,
           setup_stage = null, clinket_ref = null, setup_note = null, setup_at = now(), setup_by = 'admin',
           history = history || note, updated_at = now(), updated_by = 'admin'
     where dataset = p_dataset and lead_id = p_lead_id;
    return p_lead_id || ': reset to untouched';
  end if;

  update public.lead_progress
     set status = snap ->> 'status', owner = snap ->> 'owner', notes = snap ->> 'notes',
         follow_up = (snap ->> 'follow_up')::date,
         setup_stage = snap ->> 'setup_stage', clinket_ref = snap ->> 'clinket_ref', setup_note = snap ->> 'setup_note',
         setup_at = now(), setup_by = 'admin',
         history = history || note, updated_at = now(), updated_by = 'admin'
   where dataset = p_dataset and lead_id = p_lead_id;
  return p_lead_id || ': restored to ' || to_char(p_at, 'YYYY-MM-DD HH24:MI');
end $$;

-- Undo everything one person changed since a time (restores each business they touched to just
-- before that time; note this also undoes later changes other people made to those same businesses).
create or replace function public.undo_changes_by(p_actor_email text, p_since timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select distinct dataset, lead_id from public.lead_progress_log
    where lower(actor) = lower(p_actor_email) and at >= p_since and action in ('insert', 'update')
  loop
    perform public.restore_lead(r.dataset, r.lead_id, p_since - interval '1 millisecond');
    n := n + 1;
  end loop;
  return n || ' businesses restored to how they were before ' || to_char(p_since, 'YYYY-MM-DD HH24:MI');
end $$;

-- Reset just the Clinket profile of one business back to "Not on Clinket" (outreach is untouched).
create or replace function public.reset_profile(p_dataset text, p_lead_id text)
returns text language plpgsql security definer set search_path = public as $$
begin
  update public.lead_progress
     set setup_stage = null, clinket_ref = null, setup_note = null, setup_at = now(), setup_by = 'admin',
         history = history || jsonb_build_object('t', (extract(epoch from now()) * 1000)::bigint, 'by', 'admin', 'k', 'none', 'note', 'Profile reset by admin'),
         updated_at = now(), updated_by = 'admin'
   where dataset = p_dataset and lead_id = p_lead_id;
  return case when found then p_lead_id || ': profile reset' else 'No such business: ' || p_lead_id end;
end $$;

-- A full copy of the progress table at this moment, kept in a private "backups" schema.
create schema if not exists backups;
revoke all on schema backups from public, anon, authenticated;
create or replace function public.snapshot_progress()
returns text language plpgsql security definer set search_path = public as $$
declare
  t text := 'lead_progress_' || to_char(now(), 'YYYYMMDD_HH24MI');
begin
  execute format('create table backups.%I as select * from public.lead_progress', t);
  return 'Saved backups.' || t;
end $$;

revoke all on function public.lead_history(text, text) from public, anon, authenticated;
revoke all on function public.restore_lead(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.undo_changes_by(text, timestamptz) from public, anon, authenticated;
revoke all on function public.reset_profile(text, text) from public, anon, authenticated;
revoke all on function public.snapshot_progress() from public, anon, authenticated;
revoke all on function public.lead_progress_guard() from public, anon, authenticated;
revoke all on function public.lead_progress_audit() from public, anon, authenticated;
revoke all on function public.app_settings_audit() from public, anon, authenticated;

-- ---------------------------------------------------------------- 6. least privilege
-- People are added and removed only here (add_teammate / remove_teammate), never from the website.
drop policy if exists "team: admins can manage" on public.team_members;
revoke insert, update, delete on public.team_members from authenticated;
-- Nobody can delete progress rows from the website.
revoke delete on public.lead_progress from authenticated;
-- The local backup script (npm run backup) reads with the secret key.
grant select on public.lead_progress, public.lead_progress_log, public.app_settings, public.app_settings_log, public.team_members to service_role;

-- Make the API see the changes right away.
notify pgrst, 'reload schema';

select 'Go-live update done' as result;
