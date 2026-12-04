-- The master on/off switch on /dashboard that pauses all of yarnOga at once.
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
--
-- One row. While paused is true, every WhatsApp number answers with a short
-- "back soon" message, the website chat says the same, and reminders,
-- broadcasts, birthday flyers, monthly charges and emails wait.

create table if not exists public.service_pause (
  id          smallint primary key default 1 check (id = 1),
  paused      boolean not null default false,
  changed_at  timestamptz not null default now()
);

insert into public.service_pause (id) values (1) on conflict (id) do nothing;

alter table public.service_pause enable row level security;
