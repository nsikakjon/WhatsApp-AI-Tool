-- Flyer designs made in the design console (/dashboard/designs), usually from
-- an uploaded Photoshop file. The layers (artwork, photo, logo, text spots)
-- are kept as JSON in `doc`; the artwork pictures, masks, the original
-- Photoshop file and extra fonts are in the private "flyer-designs" bucket.
create table if not exists public.flyer_designs (
  id text primary key,
  label text not null,
  label_fr text not null,
  -- The cheapest flyer plan that gets this design.
  plan text not null default 'standard' check (plan in ('free', 'standard', 'premium', 'deluxe')),
  -- Off until the owner switches it on, so groups never see a half-made design.
  active boolean not null default false,
  sort_order integer not null default 0,
  doc jsonb not null,
  -- Path of the uploaded Photoshop file, for "Download Photoshop file".
  source_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.flyer_designs enable row level security;

insert into storage.buckets (id, name, public)
values ('flyer-designs', 'flyer-designs', false)
on conflict (id) do nothing;
