-- The yarnOga shop directory (yarnoga.com/shops) and "List your business free".
-- Run this once in Supabase: SQL Editor > New query > paste > Run
-- (after 0081_quote_shop_page.sql).
--
-- A business only shows in the directory once its owner says yes: "list me"
-- on WhatsApp, the switch in the owner app, or "List my business" on the
-- yarnOga quotes line. "unlist" takes it off straight away. yarnOga can hide a
-- listing from the dashboard (spam, a fake business, a complaint) without
-- touching the owner's choice.

alter table public.quote_businesses
  add column if not exists directory_listed boolean not null default false,
  -- One of the fixed categories in products/quote/directory.ts, e.g. 'printing'.
  add column if not exists directory_category text,
  -- Where the business is, as the owner typed it, e.g. 'Lekki' and 'Lagos'.
  add column if not exists directory_area text,
  add column if not exists directory_city text,
  add column if not exists directory_listed_at timestamptz,
  -- Hidden by yarnOga from the dashboard; the owner can't undo it.
  add column if not exists directory_hidden boolean not null default false,
  -- When the one-time "want a free listing?" message went to the owner.
  add column if not exists directory_offer_sent_at timestamptz;

create index if not exists quote_businesses_directory_idx
  on public.quote_businesses (directory_city, directory_category)
  where directory_listed and not directory_hidden;

-- "List my business" on the quotes line, one row per WhatsApp number, kept
-- after it finishes so unfinished ones can get one reminder the next day.
-- The business is only made at the last step, once the owner has seen what
-- the card will show.
create table if not exists public.directory_signups (
  wa_id        text primary key,
  step         text not null check (step in ('name', 'category', 'place', 'number', 'photo', 'done')),
  business_id  uuid references public.quote_businesses(id) on delete set null,
  -- Answers so far, kept until the business is made at the end.
  business_name    text,
  category         text,
  area             text,
  city             text,
  whatsapp_number  text,
  -- Where they came from: a QR poster's code, an ad, the website.
  source       text,
  started_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  finished_at  timestamptz,
  nudged_at    timestamptz
);

alter table public.directory_signups enable row level security;

-- People and businesses who asked never to be contacted by yarnOga again
-- (outreach emails, calls, visits). Checked before anyone on the team reaches out.
create table if not exists public.outreach_do_not_contact (
  -- An email address in lower case, or a phone number as digits only.
  contact     text primary key,
  name        text,
  note        text,
  created_at  timestamptz not null default now()
);

alter table public.outreach_do_not_contact enable row level security;
