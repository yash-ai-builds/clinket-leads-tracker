-- Clinket setup tracking: which businesses have an account in the admin suite.
-- Run once in the Supabase SQL editor (safe to run again). schema.sql already includes this for new projects.
alter table public.lead_progress
  add column if not exists setup_stage text,        -- created | profile | live | skip
  add column if not exists clinket_ref text,        -- Clinket ID from the admin suite (e.g. YWXOHP)
  add column if not exists setup_note  text,        -- e.g. why it was skipped
  add column if not exists setup_at    timestamptz, -- when the stage last changed
  add column if not exists setup_by    text;        -- who changed it
create index if not exists lead_progress_setup_idx on public.lead_progress (dataset, setup_stage);

-- Make the API see the new columns right away.
notify pgrst, 'reload schema';

-- Handy checks:
--   select dataset, setup_stage, count(*) from public.lead_progress where setup_stage is not null group by 1, 2 order by 1, 2;
--   select setup_by, count(*) from public.lead_progress where setup_at > now() - interval '7 days' group by 1;
