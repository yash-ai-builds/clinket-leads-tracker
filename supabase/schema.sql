-- Clinket Lead Control Center: Supabase setup.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to re-run. Then run team.sql to add people.

-- ---------------------------------------------------------------- team allowlist
-- Only emails in this table can read or change anything. Admins manage it from the app (Settings -> Team).
create table if not exists public.team_members (
  email      text primary key check (email = lower(email)),
  name       text not null,
  role       text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

create or replace function public.is_team_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where email = lower(auth.jwt() ->> 'email'));
$$;

create or replace function public.is_team_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where email = lower(auth.jwt() ->> 'email') and role = 'admin');
$$;

alter table public.team_members enable row level security;
drop policy if exists "team: members can read" on public.team_members;
create policy "team: members can read" on public.team_members for select to authenticated using (public.is_team_member());
drop policy if exists "team: admins can manage" on public.team_members;
create policy "team: admins can manage" on public.team_members for all to authenticated using (public.is_team_admin()) with check (public.is_team_admin());

-- ---------------------------------------------------------------- pipeline progress (one row per lead touched)
create table if not exists public.lead_progress (
  dataset    text not null,            -- 'ontario' | 'india'
  lead_id    text not null,            -- id from the lead dataset
  status     text not null default 'new',
  owner      text,                     -- team member name
  notes      text,
  follow_up  date,
  history    jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (dataset, lead_id)
);
-- Clinket setup (admin-suite account), separate from outreach. Same as migrations/001_clinket_setup.sql.
alter table public.lead_progress
  add column if not exists setup_stage text,        -- created | profile | live | skip
  add column if not exists clinket_ref text,        -- Clinket ID from the admin suite
  add column if not exists setup_note  text,
  add column if not exists setup_at    timestamptz,
  add column if not exists setup_by    text;
create index if not exists lead_progress_setup_idx on public.lead_progress (dataset, setup_stage);
create index if not exists lead_progress_owner_idx on public.lead_progress (dataset, owner);

-- Last change wins: ignore an update that is older than what is stored (e.g. a laptop that was offline).
create or replace function public.lead_progress_keep_newest() returns trigger language plpgsql as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists lead_progress_keep_newest on public.lead_progress;
create trigger lead_progress_keep_newest before update on public.lead_progress for each row execute function public.lead_progress_keep_newest();

alter table public.lead_progress enable row level security;
drop policy if exists "progress: members can read" on public.lead_progress;
create policy "progress: members can read" on public.lead_progress for select to authenticated using (public.is_team_member());
drop policy if exists "progress: members can add" on public.lead_progress;
create policy "progress: members can add" on public.lead_progress for insert to authenticated with check (public.is_team_member());
drop policy if exists "progress: members can update" on public.lead_progress;
create policy "progress: members can update" on public.lead_progress for update to authenticated using (public.is_team_member()) with check (public.is_team_member());

-- live updates to everyone's screen
do $$ begin
  alter publication supabase_realtime add table public.lead_progress;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- shared settings (scoring weights, intro message)
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text default (auth.jwt() ->> 'email')
);
alter table public.app_settings enable row level security;
drop policy if exists "settings: members can read" on public.app_settings;
create policy "settings: members can read" on public.app_settings for select to authenticated using (public.is_team_member());
drop policy if exists "settings: members can add" on public.app_settings;
create policy "settings: members can add" on public.app_settings for insert to authenticated with check (public.is_team_member());
drop policy if exists "settings: members can update" on public.app_settings;
create policy "settings: members can update" on public.app_settings for update to authenticated using (public.is_team_member()) with check (public.is_team_member());

-- ---------------------------------------------------------------- API access for signed-in users
-- Newer projects don't expose new tables to the API automatically. Grant signed-in users access;
-- the row-level-security policies above still limit it to team members. Anonymous visitors get nothing.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.team_members to authenticated;
grant select, insert, update on public.lead_progress to authenticated;
grant select, insert, update on public.app_settings to authenticated;
grant execute on function public.is_team_member(), public.is_team_admin() to authenticated;
revoke all on public.team_members, public.lead_progress, public.app_settings from anon;

-- ---------------------------------------------------------------- private bucket for the lead data files
insert into storage.buckets (id, name, public) values ('lead-data', 'lead-data', false) on conflict (id) do nothing;
drop policy if exists "lead-data: team can read" on storage.objects;
create policy "lead-data: team can read" on storage.objects for select to authenticated using (bucket_id = 'lead-data' and public.is_team_member());
-- uploads happen with the service-role key from `npm run upload:data`, which bypasses these policies.

-- ---------------------------------------------------------------- people
-- Next: run supabase/team.sql, then add yourself with
--   select public.add_teammate('you@example.com', 'Your Name', 'a-strong-password', 'admin');
