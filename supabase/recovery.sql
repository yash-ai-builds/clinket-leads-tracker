-- Recovery cookbook: copy the line you need into the Supabase SQL Editor, change the values, run it.
-- Needs migrations/002_go_live.sql. Every change anyone makes is kept in public.lead_progress_log,
-- so you can always see what happened and put things back. Times are in UTC unless you add a zone,
-- e.g. '2026-12-19 14:00 America/Toronto' or '2026-12-19 14:00 Asia/Kolkata'.
-- dataset is 'ontario' or 'india'. lead_id is shown in the app (export) or found with the query in step 1.

-- 1. Find a business's lead_id by its current Clinket ID, or list what someone touched today
select dataset, lead_id, status, owner, setup_stage, clinket_ref, updated_by, updated_at
from public.lead_progress where clinket_ref = 'ABC123';

select distinct on (dataset, lead_id) dataset, lead_id, at, action, new_row ->> 'status' as status, new_row ->> 'setup_stage' as profile
from public.lead_progress_log
where actor = 'teammate@example.com' and at > now() - interval '1 day'
order by dataset, lead_id, at desc;

-- 2. Everything that happened to one business (newest first)
select * from public.lead_history('ontario', 'LEAD_ID_HERE');

-- 3. Put one business back the way it was at a moment (it updates live on everyone's screen)
select public.restore_lead('ontario', 'LEAD_ID_HERE', '2026-12-19 14:00 America/Toronto');

-- 4. Reset just the Clinket profile of one business to "Not on Clinket" (outreach is untouched)
select public.reset_profile('ontario', 'LEAD_ID_HERE');

-- 5. Undo everything one person did since a time (e.g. a bulk action by mistake)
select public.undo_changes_by('teammate@example.com', '2026-12-19 14:00 America/Toronto');

-- 6. Take a full copy of the progress table before anything risky (kept in the private "backups" schema)
select public.snapshot_progress();
-- list copies:   select table_name from information_schema.tables where table_schema = 'backups' order by 1;
-- see a copy:    select * from backups.lead_progress_20261219_1400 limit 50;

-- 7. Health checks
select dataset, status, count(*) from public.lead_progress group by 1, 2 order by 1, 2;                 -- outreach
select dataset, coalesce(setup_stage, 'not on Clinket') as profile, count(*) from public.lead_progress group by 1, 2 order by 1, 2;
select actor, count(*) as changes, max(at) as last_change from public.lead_progress_log
where at > now() - interval '7 days' group by 1 order by 2 desc;                                       -- who did what this week
select * from public.lead_progress_log where action = 'ignored_older' order by at desc limit 20;        -- late changes that were kept aside
