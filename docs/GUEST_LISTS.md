# Guest lists: personal WhatsApp invites for weddings and invited events

For events where guests are invited rather than buying tickets: weddings,
launches, corporate dinners, conferences. Each guest on the list gets their
own invite picture on WhatsApp, in the hosts' colours, with their name, table,
how many it admits and a QR code. They say yes or no, ask questions, get
reminders, and the door team checks them in.

## What a guest sees

1. The hosts post the event's chat link (or its QR picture) in their WhatsApp
   groups and on any printed cards. A guest taps it, and WhatsApp opens a chat
   with the event's keyword typed in.
2. If their number is on the list, they get their personal invite straight
   away, with **Yes, I'll be there** and **Sorry, I can't come** buttons. If
   their invite admits more than one person, they pick how many are coming
   (Just me, Me + 1, ...). Each venue with a map pin comes as a WhatsApp
   location under the invite: one tap opens directions in their maps app.
3. They can ask anything: "where is the reception?", "what colour should I
   wear?", "is there parking?". The AI answers only from the event details on
   the dashboard. If those don't say, it tells the guest it has asked the
   hosts, and the hosts get the question with a button to reply in the app.
   It never guesses a time, place or amount. A question about where, or just
   **map** or **directions**, also gets the map pins.
4. A week before and the day before, guests who haven't said no get a
   reminder with the venues and their map pins. Guests who haven't answered get
   the Yes/No buttons again.
5. **my invite** sends their invite again. **change RSVP** lets them change
   their answer.
6. Someone who taps the link but isn't on the list is told the hosts will
   confirm them. The hosts get **Add to the list** and **Not invited**
   buttons. Once added, the guest gets their invite.

Nobody is messaged who didn't message first: guests haven't agreed to hear
from us, and messages they didn't ask for would hurt the 0704 number's quality
rating with WhatsApp. Invites go out inside WhatsApp's free 24-hour window
after the guest taps the link. Sending to guests who never tap would need an
approved template and jay's OK, and isn't built.

## What the hosts do on WhatsApp

The hosts' number is the shop's account owner (made on the partner panel with
"account owner" ticked). From that number, they send the event's keyword to
0704 897 1600 once, then any of these:

- **guests**: who's on the list, how many invites have gone out, who's coming
  (with plus-ones), who can't, who hasn't opened the link, checked in, and the
  same by table.
- **invite link**: the link and a QR picture to post in their groups, and a
  message they can forward.
- **add guests** then one guest a line: `Okon Etim, 0803 123 4567, Table 4, 1`.
- **test invite**: what a guest gets (the sample's QR code lets nobody in).
- **waiting**, **approve G12**, **decline G12**: people not on the list.
- **print**: printed extras from the print partner, with prices (see below).
- **door**: the door screen link.

## At the door

The same door screen as event tickets (docs/EVENT_TICKETS.md). Scanning an
invite's QR code shows **Let them in** with the guest's name, table and how
many are coming, and lets the whole party in once. A second scan shows
**Already used at 3:41pm**. If a QR code won't scan, type the code under it,
for example `G12 4827`. Someone who asked to come but isn't on the list shows
**Not on the guest list**. The top of the screen counts invites and people
in.

## Setting up an event (yarnOga team, on the dashboard)

1. On **Partnerships**, add the hosts as a lead marked **Agreed** with the
   event day, then in their package **Create their shop** and give it a
   keyword on the 0704 line (e.g. `EKABASS`). Make the hosts' login with
   "account owner" ticked, so their number gets the alerts and commands.
2. Open **Guest list** in the package and fill in the event details: who's
   inviting, the event, the day, the ceremony and reception (venue, address,
   time, map pin), dress code, the two invite colours, the contact on the day, parking,
   gifts and anything else guests may ask. This is all the bot tells guests.
   For a map pin, open Google Maps, press and hold the venue, and copy the
   numbers it shows at the top (like `4.9757, 8.3417`), or paste a full
   Google Maps link. A short `maps.app.goo.gl` link doesn't hold the numbers,
   so it won't work. Check the pin is on the right building: guests will
   follow it.
3. Paste the guest list from their spreadsheet: one guest a line, name,
   WhatsApp number, table or group, plus-ones. Only name and number are needed.
4. Send the hosts **invite link** (or they send it themselves) to post in
   their groups, ideally 2 to 3 weeks before the day.
5. **Download the guest list (CSV)** at any time for the hosts or the door
   team.

## Packages and the free first try

Every event starts on the free first try: the first 100 guest invites are
free. That number is the row with price 0 in `guest_list_packages`. When the
hosts' 100 invites have gone out, the next guest is told their invite is being
prepared and the hosts are told to ask yarnOga for a bigger package.

jay adds paid packages as rows in `guest_list_packages` (Supabase > Table
Editor), with the number of invites and the price in kobo (₦50,000 =
5000000). Once the hosts have paid, pick their package under **Guest package**
on the panel. Prices are only ever read from that table.

## Printed extras (KahnPrints)

KahnPrints sells printed invite cards, wristbands, table and seat cards, name
tags and programme booklets from its own price list:

1. Add each item to KahnPrints's price list as usual, with jay's prices.
2. From KahnPrints's owner number, send **addons** to its bot to see the
   price list with numbers, then **addon 3 on** for each item to offer to
   event hosts (**addon 3 off** to stop).
3. Hosts who send **print** see those items with their prices and a link to
   KahnPrints's chat. KahnPrints's bot quotes from the same prices and sends
   a pay link, so the money goes to KahnPrints as with any order.

## Switching it on

1. In Supabase, run `supabase/migrations/0100_guest_lists.sql` (SQL Editor >
   New query > paste > Run). Running it again is safe.
2. In Railway, set `QUOTE_GUEST_LISTS=true`. It needs `QUOTE_EVENT_TICKETS=true`
   (for the door screen), which is already on.
3. Optional, for reminders to guests who haven't messaged in the last day:
   in WhatsApp Manager (the 0704 number's account) create a template:
   category **Utility**, name `guest_reminder`, language English, body:
   `Reminder: you're invited to {{1}} on {{2}} at {{3}}. Please have your invite's QR code ready at the door. Reply MY INVITE if you can't find it.`
   Samples: `Traditional and White Wedding`, `Wednesday 23 December 2026 at 10am`,
   `St Mary's Cathedral, Calabar`. Once approved, set
   `GUEST_REMINDER_TEMPLATE_NAME=guest_reminder` in Railway. Without it, the
   reminders only reach guests who messaged in the last day.

## How it's built

- `src/products/quote/guests/`: the guest flow and the hosts' commands
  (`index.ts`), the invite and link pictures (`card.ts`), the AI answers
  (`answers.ts`), printed extras (`print.ts`) and the database (`store.ts`).
- `src/dashboard/partner-guests.ts`: the Guest list part of a partner package.
- The door screen (`tickets/door.ts`) checks invites as well as tickets. An
  invite's QR code holds a signed link, so nobody can make one up, and
  checking in only succeeds while `checked_in_at` is empty.
- An invite is marked as sent before it goes, and each reminder is marked
  before it goes, so a retried message or a second server can't send either
  twice.
