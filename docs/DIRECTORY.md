# The yarnOga shop directory

A public page at **yarnoga.com/shops** that lists businesses using yarnOga.
Each card shows the business's name, what it sells, its area and city, its
logo or cover photo and whether it's open now, and opens the business's own
shop page, where customers order on WhatsApp.

Nobody is on it without saying yes, and nothing on it comes from anywhere but
the business itself (Nigeria's data protection law, the NDPA, wants that
consent). The page never shows a phone number or email.

## How a business gets on (and off)

- **Owners already on yarnOga** send **list me** to their bot. They pick what
  they sell from a list and type their area and city ("Lekki, Lagos"). The
  card shows straight away. **unlist** takes it off.
- The same switch is in the owner app, on the **Posters** page under "Your
  shop link": tick "Show my shop in the directory", pick what you sell, type
  the area and city, Save.
- yarnOga can hide a listing from the dashboard (spam, a fake business, a
  complaint). Hiding doesn't change the owner's own choice.

## Categories

Printing and signs, Food and drinks, Fashion and tailoring, Beauty, hair and
spa, Pharmacy and health, Phones and gadgets, Events and parties, Home and
building, Services, Other. They're fixed in `src/products/quote/directory.ts`
(WhatsApp lists hold 10 rows, plus "Other").

## Switching it on

1. In Supabase, run `supabase/migrations/0108_shop_directory.sql`
   (SQL Editor > New query > paste > Run).
2. Shop pages must be on (`QUOTE_SHOP`). Then turn on **Shop directory**
   on /dashboard/switches (or add `QUOTE_DIRECTORY` = `true` on Railway) and
   Deploy.

Until both are done nothing changes: "list me" is answered like any other
message and the owner app doesn't show the directory box.
