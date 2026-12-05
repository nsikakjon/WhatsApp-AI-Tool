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
- **New businesses** tap **List your business free** on the directory page (or
  scan a QR poster, or tap an ad). WhatsApp opens on the yarnOga quotes line
  with "List my business" typed. The bot asks the business's name, what it
  sells, its area and city and the WhatsApp number customers should message
  (the one they're writing from, or another), then an optional photo for the
  card. Only then is the business made: a **Free plan** account, switched off
  like every chat sign-up until its own number is connected. Its shop page
  opens straight away with a "Chat on WhatsApp" button to the owner's number,
  and you get an alert. The owner can send **prices** next to add a price list.
  **unlist** on the quotes line takes them off. Anything after "List my
  business" in the first message (like `shops lekki` or a poster's code) is
  kept as where they came from.
- yarnOga can hide a listing from the dashboard (spam, a fake business, a
  complaint). Hiding doesn't change the owner's own choice.

## How businesses hear about it

- **Shop pages** have "Run a business? Get your own free shop page" at the
  bottom, opening the "List my business" chat. Every customer of every shop
  sees it.
- **Existing owners** get one line, once, under the next reply their bot sends
  them: "New and free: put your shop on the yarnOga directory… Send *list me*".
  It's a reply to a message they sent, so it costs nothing and isn't marketing.
- **Quotes and order confirmations on the Free plan** end with "Powered by
  yarnOga · Run a business too? Get a free shop page: yarnoga.com/shops"
  (English businesses; it was already "Powered by yarnOga").
- **Shop invites shop**: an owner who sends **referral** to their bot gets
  their code and, with the directory on, an invite link that opens
  "List my business KAHNP4821" on the yarnOga line. The new business lists
  itself free, the code is kept, and when it first upgrades it gets the code's
  discount and the owner who invited it a free month (the usual referral
  reward, only once they pay). A code typed after "List my business" on a
  poster or ad works the same way, but only typed exactly.
- **Free tools** (link generator, cost calculator, reply generator and the
  free tools page) end with "Get found on the yarnOga directory".
- **Unfinished listings**: someone who stops part way gets one reminder,
  3 to 22 hours later, in Lagos daytime, inside WhatsApp's free 24-hour window,
  with a "reply cancel" way out. They don't also get the Demo Shop follow-up.

## Your controls: /dashboard/directory

- How many businesses are on the directory, how many listed this week, and
  where this week's "List my business" chats came from.
- Every listing, with **Hide** (off the page within a minute; the owner isn't
  messaged and can't bring it back) and **Show again**.
- **Make business of the week** on any showing listing puts its card at the
  top of the directory for 7 days (needs migration 0109). Picking another
  replaces it; **Stop** ends it early. Tell the owner, and share their card on
  yarnOga's status and socials.
- You get a WhatsApp alert for each new listing.
- **Do not contact**: check an email or number before anyone reaches out, and
  add anyone who says STOP, no thanks, or asks for their listing to come down.

## The page

- **/shops**: every business on the directory, newest first, with a search
  box and chips for what they sell and where they are.
- A page for each category and place, for Google: `/shops/printing-in-lekki`
  ("Printing and signs in Lekki"), `/shops/food`, `/shops/in-uyo`. A place
  is an area or a city the owners typed. Pages with nobody on them aren't
  shown to Google.
- **/shops/sitemap.xml** lists every page that has a business on it. The
  website's robots.txt points Google at it. Pages tell Google their real
  address is app.yarnoga.com/shops/..., since yarnoga.com/shops forwards there.

The list refreshes every minute.

## Categories

Printing and signs, Food and drinks, Fashion and tailoring, Beauty, hair and
spa, Pharmacy and health, Phones and gadgets, Events and parties, Home and
building, Services, Other. They're fixed in `src/products/quote/directory.ts`
(a WhatsApp list holds at most 10).

## Switching it on

1. In Supabase, run `supabase/migrations/0108_shop_directory.sql`, then
   `0109_directory_business_of_the_week.sql` (SQL Editor > New query > paste > Run).
2. Shop pages must be on (`QUOTE_SHOP`). Then turn on **Shop directory**
   on /dashboard/switches (or add `QUOTE_DIRECTORY` = `true` on Railway) and
   Deploy.
3. On Hostinger, add the forwarding so **yarnoga.com/shops** opens the page
   (same place as the short shop links, docs/SHOP.md): in `public_html/.htaccess`,
   under the `/s/` line, add

   ```
   # The shop directory: yarnoga.com/shops and its pages open on the app.
   RewriteRule ^shops(/.*)?$ https://app.yarnoga.com/shops$1 [R=301,L]
   ```

   Open `https://yarnoga.com/shops` on your phone to check.
4. Only then, on Railway, add `DIRECTORY_LINK=https://yarnoga.com/shops`, so
   the links the bot and owner app give out use it.

5. Upload the website (the `site` folder) to Hostinger as usual: it adds
   **Shops** to the menu, a "List my business free" section on the Small
   business page, and the directory to the privacy page and terms.

Until steps 1 and 2 are done nothing changes: "list me" is answered like any other
message and the owner app doesn't show the directory box.
