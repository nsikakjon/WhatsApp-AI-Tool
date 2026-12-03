-- The My group page for flyer group admins (FLYER_GROUP_PAGE).
-- Run this once in Supabase: SQL Editor > New query > paste > Run
-- (after 0005_flyers.sql and 0032).
--
-- An admin sends "manage" to the flyer bot and gets a link that works once,
-- for 15 minutes. Only a hash of each link's secret is kept, so a database
-- leak can't log anyone in.

create table if not exists public.flyer_login_links (
  token_hash  text primary key,
  -- The admin's WhatsApp number, digits only, e.g. 2348012345678.
  wa_id       text not null,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists flyer_login_links_wa_id_idx on public.flyer_login_links (wa_id, created_at desc);

alter table public.flyer_login_links enable row level security;
