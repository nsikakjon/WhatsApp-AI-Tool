-- Paid guest list packages, one price per event by the number of invites
-- (yarnoga.com/events.html#pricing, 1 Dec 2026). The free first try of 100
-- stays as it is. Prices in kobo. Above 1,000 invites is agreed per event, so
-- it has no row: set that event's allowance on its dashboard panel.
insert into public.guest_list_packages (code, name, guests, price_kobo, sort_order)
values
  ('up-to-300',  'Up to 300 guest invites',   300,   4500000, 10),
  ('up-to-600',  'Up to 600 guest invites',   600,   8000000, 20),
  ('up-to-1000', 'Up to 1,000 guest invites', 1000, 12000000, 30)
on conflict (code) do update
  set name = excluded.name, guests = excluded.guests, price_kobo = excluded.price_kobo,
      sort_order = excluded.sort_order, active = true;
