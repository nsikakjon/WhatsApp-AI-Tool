-- On/off switches for features, flipped on /dashboard/switches instead of in
-- Railway's Variables. Run this once in Supabase: SQL Editor > New query > paste > Run.
--
-- One row per switch the owner has set on the dashboard. A row wins over
-- Railway's value; no row means Railway's value is used.

create table if not exists public.feature_switches (
  name        text primary key,
  is_on       boolean not null,
  changed_at  timestamptz not null default now()
);

alter table public.feature_switches enable row level security;
