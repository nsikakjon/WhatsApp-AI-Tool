-- "Business of the week" on the yarnOga shop directory (yarnoga.com/shops).
-- Run this once in Supabase: SQL Editor > New query > paste > Run
-- (after 0108_shop_directory.sql).
--
-- Picked on /dashboard/directory with "Make business of the week". The card
-- sits at the top of the directory until this time, then the page goes back
-- to normal by itself.

alter table public.quote_businesses
  add column if not exists directory_featured_until timestamptz;
