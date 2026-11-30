-- Guest lists for invited-guest events: weddings, launches, corporate dinners
-- (QUOTE_GUEST_LISTS, src/products/quote/guests/).
-- Run this once in Supabase: SQL Editor > New query > paste > Run
-- (after 0068 and 0089). Running it again is safe and changes nothing.
--
-- The event runs as a shop (usually a partner's, on the 0704 line by
-- keyword). Its details below are all the AI may answer guests from. Each
-- guest on the list gets a personal invite picture with their own QR code
-- when they message the event's chat, says yes or no and how many they bring,
-- and the door screen lets each invite in once.

create table if not exists public.quote_guest_events (
  business_id        uuid primary key references public.quote_businesses(id) on delete cascade,
  -- "Traditional and white wedding"
  title              text not null check (length(title) between 1 and 80),
  -- Who invites: "Ekaette & Bassey"
  hosts              text not null check (length(hosts) between 1 and 80),
  event_date         date not null,
  ceremony_place     text,
  ceremony_address   text,
  ceremony_time      time,
  reception_place    text,
  reception_address  text,
  reception_time     time,
  dress_code         text,
  -- The invite's colours, e.g. #0f3d2e and #d4af37.
  colour_main        text check (colour_main ~ '^#[0-9a-fA-F]{6}$'),
  colour_accent      text check (colour_accent ~ '^#[0-9a-fA-F]{6}$'),
  parking            text,
  gifts              text,
  contact_name       text,
  contact_phone      text,
  -- Anything else guests may ask about (programme, children, after-party).
  notes              text check (length(notes) <= 2000),
  -- How many invites can go out. Empty: the free first-try package's number.
  guest_limit        integer check (guest_limit >= 0),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table if not exists public.quote_guests (
  id               uuid primary key default gen_random_uuid(),
  -- Shown as G1042 on the invite and at the door.
  number           bigint generated always as identity unique,
  business_id      uuid not null references public.quote_businesses(id) on delete cascade,
  name             text not null check (length(name) between 1 and 80),
  wa_id            text,
  -- A table or group: "Table 4", "Groom's family".
  group_name       text,
  -- How many people they may bring.
  plus_ones        integer not null default 0 check (plus_ones between 0 and 20),
  -- listed: on the list. asked: messaged but not on the list, waiting for the hosts. declined: the hosts said no.
  status           text not null default 'listed' check (status in ('listed', 'asked', 'declined')),
  -- Typed at the door when the QR code won't scan.
  code             text not null check (code ~ '^[0-9]{4}$'),
  invited_at       timestamptz,
  rsvp             text check (rsvp in ('yes', 'no')),
  -- How many of their plus-ones are coming.
  coming           integer check (coming between 0 and 20),
  rsvp_at          timestamptz,
  checked_in_at    timestamptz,
  week_reminded_at timestamptz,
  day_reminded_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (business_id, wa_id)
);

create index if not exists quote_guests_business_idx on public.quote_guests (business_id, status);

-- Guest list packages. The row with price 0 is the free first try (first 100
-- guest invites free); jay adds paid ones (price in kobo) and picks one for an
-- event on its dashboard panel once the hosts have paid.
create table if not exists public.guest_list_packages (
  code        text primary key,
  name        text not null,
  guests      integer not null check (guests > 0),
  price_kobo  bigint not null check (price_kobo >= 0),
  active      boolean not null default true,
  sort_order  integer not null default 0
);

insert into public.guest_list_packages (code, name, guests, price_kobo, sort_order)
values ('first-try', 'First try: 100 guest invites free', 100, 0, 0)
on conflict (code) do nothing;

-- Printed extras for an event (invite cards, wristbands, table cards), sold by
-- a print shop on its own price list. Its owner marks them with "addon 3 on".
alter table public.quote_products add column if not exists event_addon boolean not null default false;

-- Each venue's map pin, sent to guests as a WhatsApp location they tap for directions.
alter table public.quote_guest_events add column if not exists ceremony_lat double precision check (ceremony_lat between -90 and 90);
alter table public.quote_guest_events add column if not exists ceremony_lng double precision check (ceremony_lng between -180 and 180);
alter table public.quote_guest_events add column if not exists reception_lat double precision check (reception_lat between -90 and 90);
alter table public.quote_guest_events add column if not exists reception_lng double precision check (reception_lng between -180 and 180);

alter table public.quote_guest_events enable row level security;
alter table public.quote_guests enable row level security;
alter table public.guest_list_packages enable row level security;
