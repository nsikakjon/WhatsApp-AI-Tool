import { RATE, STARS } from "./ratings.js";
import type { OutgoingButtons } from "../../core/whatsapp/client.js";
import { aboutForAi, nextOpenText, openState, type BusinessAbout } from "./about.js";
import { guessLanguage, type Lang } from "../../core/i18n.js";
import { formatMoney, type Currency } from "../../core/money.js";
import { QUOTE_TEXTS, type QuoteTexts } from "./texts.js";
import { CREDIT_LINE } from "./plan.js";
import type { Notice, Product, ProductContext, Reply } from "../../core/product.js";
import { CHECK_IN_CALL, CHECK_IN_OK } from "./usage-drop.js";
import type { OutgoingImage } from "../../core/whatsapp/client.js";
import type { IncomingMessage } from "../../core/whatsapp/types.js";
import type { DeliveryCharge, Dispatch } from "./delivery/index.js";
import { formatDocDate, renderDocument, type DocumentInput, type Pickup } from "./documents.js";
import { isStopRequest } from "./followups.js";
import { quoteLine, quoteTotal, type QuoteLine, type Variant } from "./pricing.js";
import { CARDS_PAGE, type Catalogue } from "./catalogue.js";
import type { AiCredits } from "./credits.js";
import { customerCode, discountCommand, discountLine, type DiscountStore } from "./discounts.js";
import type { MessageAllowance } from "./messages.js";
import { createKeywordUnderstander } from "./fallback.js";
import type { PlanFeatures } from "./features.js";
import type { PlanGate } from "./plan.js";
import type { BrandingStore, CatalogStore, OrderDetails, OrderStore, SavedOrder } from "./store.js";
import type { Understander } from "./understand.js";
import { isPhoneNumber, showWaId } from "../../core/whatsapp/ids.js";
import { customerWelcome, ownerMenu, QUOTE_CHOICE, TEAM_CHOICE, welcomeAsk } from "./welcome.js";
import { declineKind } from "./decline.js";
import type { EventTickets } from "./tickets/index.js";
import type { Appointments } from "./appointments/index.js";
import type { GuestLists } from "./guests/index.js";
import type { WalkIn, WalkInMode } from "./walkin/index.js";
import { describeFile, fileKind, MAX_FILE_BYTES, RECENT_ORDER_DAYS, type CustomerFile, type CustomerFileStore, type FileKind } from "./customer-files.js";
import { PaymentsHeld } from "./paylinks.js";
import { buyNowItems } from "./buy-now.js";

// The quote and order bot. Any business can use it with its own price list
// (see store.ts and businesses.ts for how several businesses share it).
//
// 1. The customer says what they want.
// 2. The AI works out which items and how many (understand.ts).
// 3. Code prices it from the database (pricing.ts) and saves the quote.
// 4. The customer replies YES, the quote becomes an order, the customer gets
//    an invoice (a picture with the business logo) and the owner gets a
//    WhatsApp alert.
// 5. When the customer has paid, the owner sends "paid KP-1001" and the
//    customer gets a receipt.
//
// The owner can also send the business logo (a photo captioned "logo"),
// "invoice KP-1001" or "receipt KP-1001" for a copy to forward or print, and
// "orders" for the link to their order board and sales (board.ts), and
// "stock" or product photos (catalogue.ts), and a Google Sheet link,
// "refresh" or "update prices" to keep prices in step with it (sheet-sync.ts).
// With discount codes on (discounts.ts), the owner makes codes such as XMAS
// and customers send them after a quote.
//
// With a plan set (QUOTE_PLAN, see plan.ts), the free plan stops confirming
// orders after its monthly limit and adds a "Powered by yarnOga" line, and
// the owner can send "plan" to see their use and how to upgrade.
//
// With plan features on (QUOTE_PLAN_FEATURES, see features.ts and credits.ts),
// each plan gets a monthly number of AI replies; after that the bot keeps
// quoting with simple menu replies (fallback.ts). Voice notes and invoice
// pictures follow the plan too.
//
// With delivery switched on (delivery/index.ts) and on the plan, the bot asks
// where to deliver between the YES and the order, and the owner sends riders
// out from WhatsApp.
//
// With pay links on (paylinks.ts), the invoice comes with a Paystack link.
// Once Paystack confirms the payment, orderPaid marks the order paid and the
// customer gets a receipt, as if the owner had sent "paid KP-1001".
//
// With walk-in orders on (walkin/), the bot skips delivery, paid orders go
// to the kitchen and bar screens, and the receipt carries a QR code that
// staff scan when the customer collects.
//
// "hi" gets a welcome with how ordering works (welcome.ts); "menu" brings it
// back, or the owner's command list when the owner sends it.
//
// With customer files on (customer-files.ts), a file a customer sends
// (artwork, a style photo, a payment screenshot) is kept and linked to their
// quote or order, and the details they give beyond items and quantities
// (measurements, names to print, colours) are saved as the order's notes.
// A product can say what the bot asks for before it confirms an order.

export interface QuoteProductOptions {
  businessName: string;
  /** Prefix for order numbers shown to people, e.g. "KP" gives KP-1001. */
  orderPrefix: string;
  /** WhatsApp number (digits only) that gets new-order alerts. Optional. */
  ownerWaId?: string;
  /** The owner app's page for a customer's chat, so alerts can open it (the owner app's inbox). */
  chatLink?: (contactId: string) => string;
  catalog: CatalogStore;
  orders: OrderStore;
  ai: Understander;
  /** Where the logo for invoices and receipts is kept. Without it, documents have no logo. */
  branding?: BrandingStore;
  /** Address or phone printed under the business name on invoices and receipts. */
  businessDetails?: string;
  /** Saves a customer's rating for their own order (migration 0054). False when it isn't theirs or was rated already. */
  saveRating?(orderNumber: number, customerWaId: string, stars: number): Promise<boolean>;
  /** What the owner wrote about the business and its opening hours (migration 0054), read fresh every minute. */
  about?: () => Promise<BusinessAbout | null>;
  /** Bank details printed on invoices, e.g. "GTBank 0123456789, Example Ltd". */
  paymentDetails?: string;
  /** Delivery addresses, fees and riders. Without it, the team arranges delivery themselves. */
  delivery?: Dispatch;
  /** Draws invoices and receipts. Tests swap in a fake; normally documents.ts. */
  renderDocument?: (input: DocumentInput) => Promise<Uint8Array>;
  /**
   * Stops quote reminders to this customer (they replied STOP). Only set
   * while quote follow-ups are on (see followups.ts); otherwise STOP is
   * understood like any other message.
   */
  optOutOfFollowUps?: (contactId: string) => Promise<void>;
  /** The business's plan (order limit, credit line). Without it, no limits apply. */
  plan?: PlanGate;
  /** What the plan includes (voice notes, invoices). Without it, everything is included. */
  features?: PlanFeatures;
  /** The plan's monthly AI replies. Without it, the AI reads every message. */
  credits?: AiCredits;
  /** Reads messages without AI once credits run out. Normally fallback.ts. */
  simpleAi?: Understander;
  /** AI reply packs the owner can buy with "top up" (topups.ts). Without it, the plan's replies are all there is. */
  topUps?: { ownerCommand(text: string, ownerWaId: string): Promise<string | null>; summaryLine(): Promise<string | null> };
  /**
   * QUOTE_LIMIT_ALERTS: limit warnings reach the owner with one-tap Upgrade
   * and Top up buttons, and a customer whose order is over the month's limit
   * is handed to the owner instead of getting more bot replies.
   */
  limitAlerts?: boolean;
  /**
   * QUOTE_OFFERS: the owner's upgrade offer when a monthly limit runs out, a
   * promo code row (offers.ts). Null when the code is switched off.
   */
  limitOffer?: () => Promise<{ code: string; percentOff: number } | null>;
  /** The owner tapped "Please call me" on yarnOga's check-in (usage-drop.ts): tell yarnOga. */
  askYarnogaToCall?: (ownerWaId: string) => Promise<void>;
  /** The plan's monthly WhatsApp messages on a number yarnOga pays for (messages.ts). Without it, nothing is checked. */
  botMessages?: MessageAllowance;
  /** Product photos and stock levels (catalogue.ts). Without it, stock isn't counted. */
  catalogue?: Catalogue;
  /** The owner's Google Sheet commands (sheet-sync.ts): a sheet link, "refresh", "update prices". */
  sheets?: { ownerCommand(msg: IncomingMessage): Promise<Reply | null> };
  /** The owner's private orders page (board.ts), sent when they send "orders". */
  ordersLink?: string;
  /** The public shop page (shop.ts): "shop" sends its link, "shop link <name>" changes it. */
  shop?: { ownerCommand(msg: IncomingMessage): Promise<string | null> };
  /** The yarnOga shop directory (directory.ts): "list me" and "unlist". */
  directory?: { ownerCommand(msg: IncomingMessage): Promise<Reply | null>; offerOnce(): Promise<string | null>; link?: string };
  /** The business's discount codes for its customers (discounts.ts). Without it, codes aren't read. */
  discounts?: DiscountStore;
  /** The owner's "referral" reply: their referral code and how often it's been used (referrals.ts). */
  referral?: () => Promise<string>;
  /** Makes an online payment link for a confirmed order (paylinks.ts). Without it, customers pay the business directly. */
  payLink?: (order: SavedOrder, waId: string) => Promise<string>;
  /** Walk-in orders for restaurants, bars and events (walkin/). Without it, every order is delivered or arranged by the team. */
  walkIn?: WalkIn;
  /** Event tickets with a QR code each, checked in at the door (tickets/). */
  tickets?: EventTickets;
  /** Appointment booking for gyms, clinics, salons and coaches (appointments/). */
  appointments?: Appointments;
  /** Guest list invites, RSVPs and questions for an invited-guest event (guests/). Its chat is all guests'. */
  guests?: GuestLists;
  /** Files customers send and their order details (QUOTE_CUSTOMER_FILES, migration 0085). Without it, a file is only checked as a payment screenshot. */
  customerFiles?: CustomerFileStore;
  /** The owner app's order board found at one order (e.g. KP-1001), for the Open order button on alerts. */
  orderLink?: (ref: string) => string;
  /** The language of the business's fixed messages (default English). Customers who write in the other language get theirs. */
  language?: Lang;
  /** What the price list is in (default naira). Amounts are always whole hundredths: kobo or centimes. */
  currency?: Currency;
  /** Who takes pay-link payments, named in the owner's "paid online" message (default Paystack). */
  payProvider?: string;
  log?: Pick<Console, "error">;
}

/** How an order was paid outside the owner's "paid KP-1001": online by pay link (with yarnOga's fee, in kobo), or at a walk-in counter. */
/** How an order was paid: by pay link, at a walk-in counter, or marked paid by staff in the owner app (e.g. a bank transfer). */
/** How an order was paid. Online, `courierKobo` is a Shipbubble courier's fee that came to yarnOga in the same payment. */
export type PaidVia = { how: "online"; feeKobo: number; courierKobo?: number } | { how: "counter" } | { how: "app" };

export interface QuoteProduct extends Product {
  /** Marks an order paid after Paystack confirmed its pay link (or staff took payment at the counter), and returns the receipt and owner messages. */
  orderPaid(orderNumber: number, via?: PaidVia): Promise<Notice[]>;
  /** The owner paid an order's courier fee by link: books the courier. */
  courierPaid(orderNumber: number): Promise<Notice[]>;
  /**
   * Reminder 1 or 2 for a confirmed order that isn't paid yet, with a fresh
   * pay link (or the bank details). Null when it no longer needs one.
   */
  paymentReminder(orderNumber: number, n: 1 | 2): Promise<string | null>;
  /** "How did we do with your order?" with Great / OK / Not good buttons. */
  ratingAsk(orderNumber: number): { text: string; buttons: OutgoingButtons };
}

const WALK_IN_OFF: WalkInMode = { on: false, paused: false };
/** The "Order again" button's id, and the words that mean the same. */
const ORDER_AGAIN_ID = "order again";
/** How long the bot stays out of a chat it handed to the owner because the month's orders ran out. */
const HAND_OVER_HOURS = 24;
/** A tap on "Payment receipt" or "Design or photo" under a file (the id of the kept file). */
const FILE_TAP = /^file (payment|order) ([0-9a-z-]{1,64})$/i;
const DAY = 86_400_000;
const ORDER_AGAIN = /^(🔁\s*)?(order again|reorder|re-order|same as last time|same again|same order|recommander|même commande|la même chose)[.!]*$/i;

export function createQuoteProduct(opts: QuoteProductOptions): QuoteProduct {
  const log = opts.log ?? console;
  const ref = (o: SavedOrder) => `${opts.orderPrefix}-${o.orderNumber}`;
  const draw = opts.renderDocument ?? renderDocument;
  const simpleAi = opts.simpleAi ?? createKeywordUnderstander();
  const businessLang: Lang = opts.language ?? "en";
  // Messages to the owner, and to customers outside a chat (receipts after an online payment), use the business's language.
  const own = QUOTE_TEXTS[businessLang];
  const money = (minor: number) => formatMoney(minor, opts.currency ?? "NGN");
  const credit = async (t: QuoteTexts) => {
    const line = opts.plan ? await opts.plan.credit() : null;
    // On the Free plan, quotes and order confirmations point customers who run a business to the directory.
    return line === CREDIT_LINE ? t.poweredBy(opts.directory?.link) : line;
  };

  const product: QuoteProduct = {
    name: "quote",
    async handle(msg, ctx): Promise<Reply> {
      if (opts.customerFiles && (msg.type === "image" || msg.type === "document") && msg.mediaId && msg.from !== opts.ownerWaId) {
        const t = QUOTE_TEXTS[guessLanguage(msg.caption) ?? businessLang];
        const kept = await keepFile(opts.customerFiles, msg, ctx, t);
        if (kept.reply) return kept.reply;
        // The words typed under the file are answered like a message.
        const reply = (await product.handle({ ...msg, type: "text", text: msg.caption, mediaId: undefined }, ctx)) ?? { text: "" };
        reply.text = reply.text ? `${t.fileGot()}\n\n${reply.text}` : t.fileGot();
        if (kept.notice) reply.notify = [...(reply.notify ?? []), kept.notice];
        return reply;
      }
      // The customer's language for this reply: a quick guess first, then the AI's answer below.
      let lang: Lang = guessLanguage(msg.text) ?? businessLang;
      let t = QUOTE_TEXTS[lang];
      if (opts.ownerWaId && msg.from === opts.ownerWaId) {
        const ownerReply = await ownerCommand(msg, ctx);
        if (ownerReply) {
          // Once per business: an invitation onto the yarnOga directory under an ordinary reply.
          const offer = ownerReply.text && businessLang === "en" && opts.directory && !/directory/i.test(ownerReply.text) ? await opts.directory.offerOnce() : null;
          return offer ? { ...ownerReply, text: `${ownerReply.text}\n\n${offer}` } : ownerReply;
        }
      } else if (opts.guests) {
        // An invited-guest event's chat is all its guests': invites, RSVPs and questions.
        const guestReply = await opts.guests.customerMessage(msg, { contactId: ctx.contactId, history: ctx.history, canMessageFreely: ctx.canMessageFreely });
        if (guestReply) return guestReply;
      }
      const venue = await walkInMode();
      if (venue.on) {
        const spotReply = await opts.walkIn!.customerMessage(msg, ctx.contactId);
        if (spotReply) return spotReply;
      }
      if (opts.tickets) {
        const ticketReply = await opts.tickets.customerMessage(msg, ctx.contactId, lang);
        if (ticketReply) return ticketReply;
      }
      if (opts.appointments) {
        const bookingReply = await opts.appointments.customerMessage(msg, {
          contactId: ctx.contactId,
          waId: msg.from,
          name: msg.contactName ?? null,
          checkout: (customer, line) => chargeLine(customer, line),
        });
        if (bookingReply) return bookingReply;
      }
      const walkIn = venue.on && (await walkInChat(ctx.contactId)) ? venue : WALK_IN_OFF;
      if (!walkIn.on && opts.delivery && (await deliveryOnPlan())) {
        const deliveryReply = await opts.delivery.handle(msg, ctx);
        if (deliveryReply) return deliveryReply;
      }

      // With customer files on, handle() has kept the file already.
      if (!opts.customerFiles && (msg.type === "image" || msg.type === "document") && msg.mediaId && opts.ownerWaId && msg.from !== opts.ownerWaId) {
        const order = await unpaidOrder(ctx.contactId);
        if (order) {
          const file = msg.type === "image" ? await ctx.downloadMedia(msg.mediaId) : null;
          return paymentProof(msg, order, t, file && { data: new Uint8Array(await file.data.arrayBuffer()), mimeType: file.mimeType });
        }
      }
      const fileTap = opts.customerFiles && msg.text?.trim().match(FILE_TAP);
      if (fileTap) return fileTapped(opts.customerFiles!, fileTap[1]!.toLowerCase() as FileKind, fileTap[2]!, msg, ctx.contactId, t);

      // A customer whose WhatsApp hides their number has just shared it (the core saved it).
      if (msg.type === "contacts" && ctx.sharedPhone && !isPhoneNumber(msg.from)) return { text: t.numberSaved(`+${ctx.sharedPhone}`) };

      // Voice notes arrive here with `text` already filled in by the core.
      if (msg.type === "audio" && opts.features && !(await opts.features.has("voice_notes"))) {
        return { text: t.voiceNotOnLine() };
      }
      if (!msg.text) {
        return {
          text: msg.type === "audio" ? t.voiceUnclear() : t.sendRequest(),
          stage: "unclear",
        };
      }

      // A tap on a rating button: saved in code, no AI.
      const rate = msg.text.trim().match(RATE);
      if (rate && opts.saveRating && rate[1]!.toUpperCase().startsWith(`${opts.orderPrefix.toUpperCase()}-`)) {
        const orderNumber = Number(rate[1]!.split("-")[1]);
        const stars = Number(rate[2]);
        if (!(await opts.saveRating(orderNumber, msg.from, stars))) return { text: t.ratingAlready };
        const reply: Reply = { text: t.ratingThanks(stars, opts.businessName) };
        if (stars <= 1 && opts.ownerWaId) {
          reply.notify = [{ to: opts.ownerWaId, text: own.ownerLowRating(`${opts.orderPrefix}-${orderNumber}`, msg.contactName ?? own.aCustomer(), showWaId(msg.from)) }];
        }
        return reply;
      }

      if (opts.optOutOfFollowUps && isStopRequest(msg.text)) {
        await opts.optOutOfFollowUps(ctx.contactId);
        return { text: t.stopReminders() };
      }

      if (opts.discounts) {
        const codeReply = await customerCode(opts.discounts, msg.text, () => opts.orders.latestOpenQuote(ctx.contactId), ref, money);
        if (codeReply) return { text: codeReply };
      }

      const variants = await opts.catalog.activeVariants();
      if (variants.length === 0) {
        return { text: t.noPriceList(opts.businessName) };
      }
      // Spam and requests for money get a short no in the shop's name, not the AI, unless
      // they name something the shop sells (an airtime seller's "send me airtime 1k").
      // "unclear" so a spammer who keeps going stops getting replies.
      const decline = msg.from === opts.ownerWaId ? null : declineKind(msg.text);
      if (decline && !namesAnItem(msg.text, variants)) {
        return { text: decline === "spam" ? t.declineSpam(opts.businessName) : t.declineBegging(opts.businessName), stage: "unclear" };
      }
      const welcome = await welcomeReply(msg, variants, walkIn, lang, ctx.contactId);
      if (welcome) return welcome;

      // A tap on "See more" under the product cards: no need for the AI.
      const page = msg.text.trim().match(CARDS_PAGE);
      if (page && opts.catalogue) {
        const cards = await opts.catalogue.cards(variants, Number(page[1]), undefined, lang);
        if (cards) return cards;
      }

      // "Get your ticket" on a ticket card quotes one of it, and "tickets" shows the cards: no need for the AI.
      if (opts.tickets) {
        const tap = opts.tickets.tapped(msg.text, variants, lang);
        if (tap) {
          if (walkIn.paused) return closedReply(t);
          const quote = await makeQuote([{ variantId: tap.variant.id, quantity: tap.variant.minQuantity }], variants, ctx.contactId, msg.contactName, msg.from, t, ctx.sharedPhone);
          if (tap.variant.minQuantity === 1) quote.text += `\n\n${tap.more}`;
          return quote;
        }
        if (opts.tickets.asksForTickets(msg.text)) {
          const tickets = await opts.tickets.showcase(variants, lang);
          if (tickets) return tickets;
        }
      }

      // "Buy now" on the shop page names each option and quantity in a code: priced and confirmed in code, no AI.
      const bought = buyNowItems(msg.text, variants);
      if (bought) {
        if (walkIn.paused) return closedReply(t);
        const quote = await makeQuote(bought, variants, ctx.contactId, msg.contactName, msg.from, t, ctx.sharedPhone, null, true);
        // Anything not taken as asked (below a minimum, short of stock, priced by the team) waits for the customer's YES as usual.
        if (!quote.ready) return quote;
        const reply = await confirm(ctx.contactId, msg.contactName, msg.from, walkIn, t, lang, variants, ctx.sharedPhone);
        if (!walkIn.on) await addClosedNote(reply, lang);
        return reply;
      }

      // Out of AI credits: simple menu replies instead, and the owner hears about it.
      const credit = opts.credits ? await opts.credits.spend() : { useAi: true, ownerNotice: null };
      const input = {
        text: msg.text,
        history: ctx.history,
        catalog: variants.map((v) => ({ id: v.id, name: v.name, minQuantity: v.minQuantity, ...(v.details ? { details: v.details } : {}) })),
        language: lang,
        about: aboutForAi(opts.about ? await opts.about() : null),
      };
      let understanding;
      let simple = !credit.useAi;
      try {
        understanding = await (simple ? simpleAi : opts.ai).understand(input);
      } catch (err) {
        log.error("Quote bot could not understand message:", err);
        // With plan features on, an AI outage falls back to the menu too.
        if (simple || !opts.credits) return { text: t.didntCatch() };
        simple = true;
        understanding = await simpleAi.understand(input);
      }

      // The AI says which language the customer wrote in; fixed messages follow it.
      if (understanding.language) {
        lang = understanding.language;
        t = QUOTE_TEXTS[lang];
      }

      const notes = opts.customerFiles && opts.orders.addNotes && understanding.notes ? understanding.notes : null;
      // Details for a quote go on the new quote; otherwise on the open quote or a recent order, before any confirming.
      const noted = notes && understanding.intent !== "quote" ? await saveNotes(ctx.contactId, notes, msg) : null;

      let reply: Reply;
      switch (understanding.intent) {
        case "quote":
          reply = walkIn.paused
            ? closedReply(t)
            : await makeQuote(understanding.items, variants, ctx.contactId, msg.contactName, msg.from, t, ctx.sharedPhone, notes);
          if (!understanding.items.length) reply.stage = "unclear";
          break;
        case "confirm":
          reply = walkIn.paused ? closedReply(t) : await confirm(ctx.contactId, msg.contactName, msg.from, walkIn, t, lang, variants, ctx.sharedPhone);
          // Out of hours, the customer knows the order waits for opening time.
          if (!walkIn.on) await addClosedNote(reply, lang);
          break;
        case "cancel":
          reply = await cancel(ctx.contactId, t);
          break;
        case "catalogue": {
          const message = simple ? understanding.message : safeMessage(understanding.message);
          // A tap on a card's Order button names the product without a number: ask how many, don't show the card again.
          const ticketCards = opts.tickets && (await showsOnlyTickets(understanding.show, variants)) ? await opts.tickets.showcase(variants, lang, understanding.show, message) : null;
          if (ticketCards) {
            reply = ticketCards;
            break;
          }
          const cards = opts.catalogue && !isOrderTap(msg.text, variants) ? await opts.catalogue.cards(variants, 1, understanding.show, lang) : null;
          // Cards for the products they named come with the AI's question, e.g. "How many flyers do you need?".
          if (cards && message && understanding.show?.length) {
            if (cards.carousel) cards.carousel.body = message;
            else cards.text = message;
          }
          reply = cards || { text: message ?? defaultHelp(variants, t) };
          break;
        }
        default:
          // Details sent on their own (measurements, a name to print) are thanked for, not asked about.
          reply = noted
            ? { text: t.notesSaved(ref(noted.order), shown(noted.notes), noted.on) }
            : // The simple replies are written in code, not by the AI, so they can list items freely.
              { text: (simple ? understanding.message : safeMessage(understanding.message)) ?? defaultHelp(variants, t), stage: "unclear" };
      }
      if (noted?.notice) reply.notify = [...(reply.notify ?? []), noted.notice];
      const messagesNotice = opts.botMessages ? await opts.botMessages.check() : null;
      for (const notice of [credit.ownerNotice, messagesNotice]) {
        if (notice && opts.ownerWaId) {
          const ai = notice === credit.ownerNotice;
          reply.notify = [...(reply.notify ?? []), await limitNotice(notice, { aiReplies: ai, usedUp: ai && credit.usedUp === true })];
        }
      }
      return reply;
    },

    async orderPaid(orderNumber, via = { how: "online", feeKobo: 0 }) {
      const label = `${opts.orderPrefix}-${orderNumber}`;
      const order = await opts.orders.findOrder(orderNumber);
      if (!order) throw new Error(`Order ${label} was paid online but can't be found`);
      const toOwner = (text: string): Notice[] => (opts.ownerWaId ? [{ to: opts.ownerWaId, text }] : []);
      const who = order.customerName ?? showWaId(order.customerWaId);
      if (order.status === "paid" || order.status === "cancelled" || !(await opts.orders.markPaid(order.id))) {
        if (via.how !== "online") return [];
        return toOwner(own.paidTwice(who, label, money(order.totalKobo), order.status === "cancelled"));
      }
      const pickup = await walkInPaid(order);
      const delivery = opts.delivery ? await opts.delivery.charge(order.id) : null;
      // The courier fee came with the payment: book the courier straight away.
      const booked = via.how === "online" && (via.courierKobo ?? 0) > 0 && opts.delivery ? await opts.delivery.bookCourier(orderNumber) : [];
      const receipt = await documentImage("receipt", { ...order, paidAt: new Date() }, delivery, pickup, own);
      const tickets = await ticketsPaid(order);
      const appointments = await appointmentsPaid(order);
      const note = !pickup && opts.delivery && (await deliveryOnPlan()) ? await opts.delivery.ownerNote(order) : null;
      const total = money(order.totalKobo);
      const how =
        via.how === "counter"
          ? own.paidCounter(label, total, who)
          : via.how === "app"
            ? own.paidApp(label, total, who)
            : own.paidOnline(label, total, who, via.feeKobo > 0 ? money(via.feeKobo) : null, opts.payProvider ?? "Paystack");
      const receiptMsg = receiptNote(order, label, receipt, pickup, own);
      if (appointments) receiptMsg.text += `\n\n${appointments.customer}`;
      return [
        receiptMsg,
        ...(tickets ? [tickets] : []),
        ...toOwner(how + (appointments ? `\n\n${appointments.owner}` : "") + (pickup ? `\n\n${own.onPickupScreens(pickup.stations)}` : "") + (tickets ? `\n\n${own.ticketsSent(tickets.images?.length ?? 0)}` : "") + (note ? `\n\n${note}` : "")),
        ...booked,
      ];
    },

    async courierPaid(orderNumber) {
      return opts.delivery ? opts.delivery.bookCourier(orderNumber) : [];
    },

    ratingAsk(orderNumber) {
      const label = `${opts.orderPrefix}-${orderNumber}`;
      const b = own.ratingButtons;
      return {
        text: "",
        buttons: {
          body: own.ratingAsk(opts.businessName, label),
          buttons: [
            { id: `rate ${label} ${STARS.great}`, title: b.great },
            { id: `rate ${label} ${STARS.ok}`, title: b.ok },
            { id: `rate ${label} ${STARS.bad}`, title: b.bad },
          ],
        },
      };
    },

    async paymentReminder(orderNumber, n) {
      const order = await opts.orders.findOrder(orderNumber);
      if (!order || order.status !== "confirmed") return null;
      const { url } = await payLinkFor(order, order.customerWaId);
      const how = url ? own.payLine(url, opts.currency ?? "NGN") : opts.paymentDetails ? opts.paymentDetails : null;
      return own.payReminder(n, opts.businessName, ref(order), money(order.totalKobo), how);
    },
  };
  return product;

  /** Whether the products the AI picked to show (or, with none picked, the whole price list) are all tickets. */
  async function showsOnlyTickets(show: string[] | undefined, variants: Variant[]): Promise<boolean> {
    if (!opts.tickets) return false;
    const shown = show?.length ? variants.filter((v) => show.includes(v.id)) : variants;
    return opts.tickets.allTickets(shown);
  }

  async function welcomeReply(msg: IncomingMessage, variants: Variant[], walkIn: WalkInMode, lang: Lang, contactId: string): Promise<Reply | null> {
    const text = msg.text!.trim();
    const t = QUOTE_TEXTS[lang];
    // "Order again": the last order's items at today's prices, quoted as usual.
    if (ORDER_AGAIN.test(text) && opts.orders.lastOrder && (await orderAgainOnPlan())) {
      if (walkIn.paused) return closedReply(t);
      const last = await opts.orders.lastOrder(contactId);
      if (!last) return { text: t.noLastOrder };
      const active = new Set(variants.map((v) => v.id));
      const items = last.lines.filter((l) => active.has(l.variantId)).map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
      const gone = last.lines.filter((l) => !active.has(l.variantId)).map((l) => l.name);
      if (!items.length) return { text: `${t.someGone(gone.join(", "))}\n\n${t.noLastOrder}` };
      const quote = await makeQuote(items, variants, contactId, msg.contactName, msg.from, t);
      if (gone.length) quote.text = `${t.someGone(gone.join(", "))}\n\n${quote.text}`;
      return quote;
    }
    if (text.toLowerCase() === QUOTE_CHOICE) return { text: defaultHelp(variants, t) };
    if (text.toLowerCase() === TEAM_CHOICE && opts.ownerWaId) {
      const closed = await closedNote(lang);
      return {
        text: closed ? `${t.teamNotified(opts.businessName)}\n\n${closed}` : t.teamNotified(opts.businessName),
        notify: [
          {
            to: opts.ownerWaId,
            text: own.talkRequest(msg.contactName ?? own.aCustomer(), showWaId(msg.from), Boolean(opts.chatLink)),
            ...(opts.chatLink ? { link: { label: own.openChat(), url: opts.chatLink(contactId) } } : {}),
          },
        ],
      };
    }
    const ask = welcomeAsk(text);
    if (!ask) return null;
    // An event's own shop (every product a ticket) greets with its tickets to swipe through.
    if ((ask === "greeting" || ask === "catalogue") && opts.tickets && (await opts.tickets.allTickets(variants))) {
      const firstName = msg.contactName?.trim().split(/\s+/)[0];
      const hello = lang === "fr" ? `Bonjour${firstName ? ` ${firstName}` : ""} ! Bienvenue chez ${opts.businessName}.` : `Hi${firstName ? ` ${firstName}` : ""}! Welcome to ${opts.businessName}.`;
      const tickets = await opts.tickets.showcase(variants, lang, undefined, ask === "greeting" ? hello : null);
      if (tickets) return tickets;
    }
    if (ask === "catalogue" && opts.catalogue) {
      const cards = await opts.catalogue.cards(variants, 1, undefined, lang);
      if (cards) return cards;
    }
    const reply = customerWelcome({
      lang,
      businessName: opts.businessName,
      customerName: msg.contactName,
      items: variants,
      voiceNotes: opts.features ? await opts.features.has("voice_notes") : true,
      delivery: !walkIn.on && !!opts.delivery && (await deliveryOnPlan()),
      invoices: await documentsIncluded(),
      catalogue: !!opts.catalogue,
      team: !!opts.ownerWaId,
    });
    // A returning customer can repeat their last order with one tap.
    if (ask === "greeting" && reply.buttons && opts.orders.lastOrder && reply.buttons.buttons.length < 3 && (await orderAgainOnPlan())) {
      const last = await opts.orders.lastOrder(contactId).catch(() => null);
      const active = new Set(variants.map((v) => v.id));
      const still = last?.lines.filter((l) => active.has(l.variantId)) ?? [];
      if (still.length) {
        reply.buttons.body += `\n\n${t.lastTime(still.map((l) => `${l.quantity} x ${l.name}`).join(", "))}`;
        reply.buttons.buttons.push({ id: ORDER_AGAIN_ID, title: t.orderAgainButton });
      }
    }
    if (opts.ownerWaId && msg.from === opts.ownerWaId && reply.buttons) {
      reply.buttons.body += `\n\n${own.ownerHint()}`;
    } else if (reply.buttons && !walkIn.on) {
      const closed = await closedNote(lang);
      if (closed) reply.buttons.body += `\n\n${closed}`;
    }
    return reply;
  }

  /** "We're closed right now and open again tomorrow at 08:00", or null when open or no hours are set. */
  async function closedNote(lang: Lang): Promise<string | null> {
    const about = opts.about ? await opts.about() : null;
    const state = openState(about?.hours ?? null, new Date());
    if (!state || state.open) return null;
    return QUOTE_TEXTS[lang].closedNow(state.next ? nextOpenText(state.next, lang) : null);
  }

  async function addClosedNote(reply: Reply, lang: Lang): Promise<void> {
    const closed = await closedNote(lang);
    if (closed) reply.text = reply.text ? `${reply.text}\n\n${closed}` : closed;
  }

  function receiptNote(order: OrderDetails, label: string, receipt: OutgoingImage | null, pickup: Pickup | null, t: QuoteTexts): Notice {
    const thanks = t.paymentThanks(label, money(order.totalKobo), opts.businessName);
    if (pickup) {
      const where = pickup.table ? t.pickupAtTable(pickup.table) : t.pickupWhenReady();
      return {
        to: order.customerWaId,
        text: `${thanks} ${where} ${receipt ? t.pickupShowQr() : t.pickupShowCode(pickup.code)}`,
        ...(receipt ? { images: [receipt] } : {}),
      };
    }
    return {
      to: order.customerWaId,
      text: `${thanks}${receipt ? ` ${t.hereIsReceipt()}` : ""}`,
      ...(receipt ? { images: [receipt] } : {}),
    };
  }

  /**
   * A transfer screenshot or receipt from a customer with an unpaid order:
   * the owner gets it with buttons that send "paid KP-1001" or
   * "not paid KP-1001", so confirming is one tap.
   */
  function paymentProof(msg: IncomingMessage, order: OrderDetails, t: QuoteTexts, file: { data: Uint8Array; mimeType: string } | null): Reply {
    const label = ref(order);
    // Only JPEG and PNG can go on top of a message with buttons.
    const image: OutgoingImage | undefined = file && (file.mimeType === "image/jpeg" || file.mimeType === "image/png") ? { data: file.data, mimeType: file.mimeType } : undefined;
    const who = msg.contactName ?? showWaId(msg.from);
    return {
      text: t.proofPassedOn(label, opts.businessName),
      notify: [
        {
          to: opts.ownerWaId!,
          text: "",
          buttons: {
            ...(image ? { image } : {}),
            body: own.proofCheck(who, label, money(order.totalKobo), !image, msg.caption?.trim() || undefined),
            buttons: [
              { id: `paid ${label}`, title: own.proofButtons.confirm },
              { id: `not paid ${label}`, title: own.proofButtons.notReceived },
            ],
          },
        },
      ],
    };
  }

  /** The customer's latest order if it's confirmed and waiting for payment. */
  async function unpaidOrder(contactId: string): Promise<OrderDetails | null> {
    const last = opts.orders.lastOrder ? await opts.orders.lastOrder(contactId) : null;
    const order = last && (await opts.orders.findOrder(last.orderNumber));
    return order?.status === "confirmed" ? order : null;
  }

  /** Where a customer's file or details go: the quote waiting for their YES, else an unpaid order, else one paid in the last few days. */
  async function orderForDetails(contactId: string): Promise<{ order: SavedOrder; on: "quote" | "order" } | null> {
    const quote = await opts.orders.latestOpenQuote(contactId);
    if (quote) return { order: quote, on: "quote" };
    const last = opts.orders.lastOrder ? await opts.orders.lastOrder(contactId) : null;
    const order = last && (await opts.orders.findOrder(last.orderNumber));
    if (!order) return null;
    const recent = Date.now() - order.createdAt.getTime() <= RECENT_ORDER_DAYS * DAY;
    return order.status === "confirmed" || (order.status === "paid" && recent) ? { order, on: "order" } : null;
  }

  /**
   * Keeps a file a customer sent and links it to their quote or order. Returns
   * the reply, or no reply when the words under the file should be answered
   * like a message (with a notice for the owner, if the order is confirmed).
   */
  async function keepFile(files: CustomerFileStore, msg: IncomingMessage, ctx: ProductContext, t: QuoteTexts): Promise<{ reply?: Reply; notice?: Notice }> {
    const media = await ctx.downloadMedia(msg.mediaId!);
    const data = new Uint8Array(await media.data.arrayBuffer());
    if (data.byteLength > MAX_FILE_BYTES) return { reply: { text: t.fileTooBig(MAX_FILE_BYTES / 1024 / 1024) } };
    const unpaid = opts.ownerWaId ? await unpaidOrder(ctx.contactId) : null;
    const kind = fileKind({ caption: msg.caption, mimeType: media.mimeType, fileName: msg.fileName }, !!unpaid);
    // A file waiting for the customer's answer goes on an order once they tap one of the buttons.
    const target = kind === "order" ? await orderForDetails(ctx.contactId) : kind === "payment" ? { order: unpaid!, on: "order" as const } : null;
    const file = await files.save({
      contactId: ctx.contactId,
      orderId: target?.order.id ?? null,
      waMessageId: msg.waMessageId,
      kind: kind === "payment" ? "payment" : "order",
      mimeType: media.mimeType,
      fileName: msg.fileName ?? null,
      caption: msg.caption?.trim() || null,
      data,
    });
    if (kind === "payment") return { reply: paymentProof(msg, unpaid!, t, { data, mimeType: media.mimeType }) };
    if (kind === "ask") {
      return {
        reply: {
          text: "",
          buttons: {
            body: t.fileWhich(ref(unpaid!)),
            buttons: [
              { id: `file payment ${file.id}`, title: t.fileButtons.payment },
              { id: `file order ${file.id}`, title: t.fileButtons.order },
            ],
          },
        },
      };
    }
    const notice = target?.on === "order" ? fileAlert(msg, target.order, file, data) : undefined;
    if (msg.caption?.trim()) return { notice };
    return { reply: { text: t.fileSaved(target ? ref(target.order) : null, target?.on ?? null), ...(notice ? { notify: [notice] } : {}) } };
  }

  /** The customer said what a file is with one of the buttons under it. */
  async function fileTapped(files: CustomerFileStore, kind: FileKind, fileId: string, msg: IncomingMessage, contactId: string, t: QuoteTexts): Promise<Reply> {
    const file = await files.get(fileId);
    if (!file || file.contactId !== contactId) return { text: t.sendRequest() };
    const unpaid = await unpaidOrder(contactId);
    if (kind === "payment" && unpaid) {
      // A second tap doesn't send the owner a second payment check.
      if (file.kind === "payment") return { text: t.proofPassedOn(ref(unpaid), opts.businessName) };
      await files.update(file.id, { kind: "payment", orderId: unpaid.id });
      const data = await files.download(file);
      return paymentProof({ ...msg, caption: file.caption ?? undefined }, unpaid, t, data && { data, mimeType: file.mimeType });
    }
    const target = await orderForDetails(contactId);
    if (!target) return { text: t.fileSaved(null, null) };
    const moved = file.orderId !== target.order.id || file.kind !== "order";
    if (moved) await files.update(file.id, { kind: "order", orderId: target.order.id });
    const notice = moved && target.on === "order" ? fileAlert(msg, target.order, file, await files.download(file)) : undefined;
    return { text: t.fileSaved(ref(target.order), target.on), ...(notice ? { notify: [notice] } : {}) };
  }

  /** Tells the owner a customer sent a file for a confirmed order, with the picture when it is one. */
  function fileAlert(msg: IncomingMessage, order: SavedOrder, file: CustomerFile, data: Uint8Array | null): Notice | undefined {
    if (!opts.ownerWaId) return undefined;
    const label = ref(order);
    const picture = data && (file.mimeType === "image/jpeg" || file.mimeType === "image/png") && data.byteLength <= 5 * 1024 * 1024;
    return {
      to: opts.ownerWaId,
      text: own.ownerNewFile(msg.contactName ?? showWaId(msg.from), label, describeFile(file)),
      ...(opts.orderLink ? { link: { label: own.openOrder(), url: opts.orderLink(label) } } : {}),
      ...(picture ? { images: [{ data: data!, mimeType: file.mimeType }] } : {}),
    };
  }

  /** Saves details the customer sent on their quote or recent order. The owner hears about details for a confirmed order. */
  async function saveNotes(contactId: string, notes: string, msg: IncomingMessage): Promise<{ order: SavedOrder; on: "quote" | "order"; notes: string; notice?: Notice } | null> {
    const target = await orderForDetails(contactId);
    if (!target) return null;
    try {
      await opts.orders.addNotes!(target.order.id, notes);
    } catch (err) {
      log.error(`Couldn't save the details for ${ref(target.order)}:`, err);
      return null;
    }
    const label = ref(target.order);
    const notice: Notice | undefined =
      target.on === "order" && opts.ownerWaId
        ? {
            to: opts.ownerWaId,
            text: own.ownerNewNotes(msg.contactName ?? showWaId(msg.from), label, notes),
            ...(opts.orderLink ? { link: { label: own.openOrder(), url: opts.orderLink(label) } } : {}),
          }
        : undefined;
    return { ...target, notes, notice };
  }

  /**
   * A limit warning for the owner. With QUOTE_LIMIT_ALERTS it comes under
   * Upgrade (and, for AI replies, Top up) buttons. Once a limit is used up,
   * QUOTE_OFFERS adds the upgrade offer code.
   */
  async function limitNotice(text: string, kind: { aiReplies?: boolean; usedUp?: boolean } = {}): Promise<Notice> {
    const to = opts.ownerWaId!;
    const offer = kind.usedUp && opts.limitOffer ? await opts.limitOffer().catch((err) => (log.error("Couldn't read the limit offer:", err), null)) : null;
    const body = offer ? `${text}\n\n${own.limitOffer(offer.code, offer.percentOff)}` : text;
    if (!opts.limitAlerts) return { to, text: body };
    const next = await opts.plan?.nextPlan?.().catch((err) => {
      log.error("Couldn't find the next plan up for the Upgrade button:", err);
      return null;
    });
    const buttons = [
      next
        ? { id: `upgrade ${next.name.toLowerCase()}${offer ? ` ${offer.code}` : ""}`, title: own.limitButtons.upgrade(next.name) }
        : { id: "plan", title: own.limitButtons.plans },
      ...(kind.aiReplies && opts.topUps ? [{ id: "top up", title: own.limitButtons.topUp }] : []),
    ];
    return { to, text: "", buttons: { body, buttons } };
  }

  function closedReply(t: QuoteTexts): Reply {
    return { text: t.closed(opts.businessName) };
  }

  /** Walk-in mode, read each time so "walk-in on" takes effect at once. Off if it can't be read. */
  async function walkInMode(): Promise<WalkInMode> {
    if (!opts.walkIn) return WALK_IN_OFF;
    try {
      return await opts.walkIn.mode();
    } catch (err) {
      log.error("Could not read the walk-in setting:", err);
      return WALK_IN_OFF;
    }
  }

  /**
   * Whether this chat is a walk-in one. A business that delivers keeps
   * delivering to everyone who hasn't checked in at the venue.
   */
  async function walkInChat(contactId: string): Promise<boolean> {
    if (!opts.delivery || !(await deliveryOnPlan())) return true;
    try {
      return await opts.walkIn!.checkedIn(contactId);
    } catch (err) {
      log.error("Could not read the customer's check-in:", err);
      return false;
    }
  }

  /** A paid walk-in order goes to its screens; the receipt gets the pickup box. Null for other orders. */
  async function walkInPaid(order: SavedOrder): Promise<Pickup | null> {
    if (!opts.walkIn) return null;
    try {
      return await opts.walkIn.paid(order);
    } catch (err) {
      log.error(`Couldn't send order ${ref(order)} to the pickup screens:`, err);
      return null;
    }
  }

  /**
   * The order's pay link, or null so the customer pays the business directly
   * if Paystack is down, the order is over an unverified business's limit or
   * yarnOga paused the business's payments (`held` says which).
   */
  async function payLinkFor(order: SavedOrder, waId: string): Promise<{ url: string | null; held: PaymentsHeld["reason"] | null }> {
    if (!opts.payLink) return { url: null, held: null };
    try {
      return { url: await opts.payLink(order, waId), held: null };
    } catch (err) {
      if (err instanceof PaymentsHeld) return { url: null, held: err.reason };
      log.error(`Couldn't make a pay link for order ${ref(order)}:`, err);
      return { url: null, held: null };
    }
  }

  async function makeQuote(
    items: Array<{ variantId: string; quantity: number }>,
    variants: Variant[],
    contactId: string,
    name: string | undefined,
    waId: string,
    t: QuoteTexts,
    phone?: string,
    notes?: string | null,
    /** From "Buy now": when every item is taken as asked, `ready` says to confirm straight away. */
    buyNow = false,
  ): Promise<Reply & { ready?: boolean }> {
    // A bookable service (a session, a class) is booked for a time, not quoted.
    if (opts.appointments && !buyNow) {
      const booking = await opts.appointments.forQuote(items.map((i) => i.variantId), variants);
      if (booking) return booking;
    }
    const byId = new Map(variants.map((v) => [v.id, v]));
    let lines: QuoteLine[] = [];
    const problems: string[] = [];
    // Items with no price in the database (priced by the team case by case).
    const manual: string[] = [];

    for (const item of items) {
      const variant = byId.get(item.variantId);
      if (!variant) continue;
      const result = quoteLine(variant, item.quantity);
      if (result.ok) lines.push(result.line);
      else if (result.reason === "below_minimum")
        problems.push(t.minimum(variant.name, result.minQuantity));
      else manual.push(`${item.quantity} x ${variant.name}`);
    }

    if (opts.catalogue && lines.length > 0) {
      const short = await opts.catalogue.shortages(lines, t === QUOTE_TEXTS.fr ? "fr" : "en");
      problems.push(...short.values());
      lines = lines.filter((l) => !short.has(l.variantId));
    }

    // Hand items without a set price to the owner instead of guessing.
    const manualNote = manual.length > 0 ? t.teamWillPrice(manual.join(", ")) : null;
    const notify =
      manual.length > 0 && opts.ownerWaId
        ? [
            {
              to: opts.ownerWaId,
              text: [own.manualQuote(name ?? own.aCustomer(), showWaId(phone ?? waId)), ...manual.map((m) => `• ${m}`)].join("\n"),
            },
          ]
        : undefined;

    if (lines.length === 0) {
      const text = [...problems, ...(manualNote ? [t.thanks(manualNote)] : [])].join("\n") || defaultHelp(variants, t);
      return notify ? { text, notify } : { text };
    }

    // A changed request makes a new quote: the old one's details and files come along.
    const previous = opts.customerFiles ? await opts.orders.latestOpenQuote(contactId) : null;
    const order = await opts.orders.createQuote(contactId, lines, quoteTotal(lines));
    const orderNotes = opts.customerFiles ? await carryDetails(opts.customerFiles, order, previous, notes ?? null, contactId) : null;
    if (buyNow && problems.length === 0 && manual.length === 0) return { text: "", ready: true };
    const notesLine = orderNotes && shown(orderNotes);
    const creditLine = await credit(t);
    const text = [
      t.quoteHeader(ref(order)),
      "",
      ...lines.map((l) => `• ${l.quantity} x ${l.name} @ ${money(l.unitPriceKobo)} = ${money(l.totalKobo)}`),
      "",
      t.quoteTotal(money(order.totalKobo)),
      ...(notesLine ? ["", t.orderNotes(notesLine)] : []),
      ...(problems.length > 0 ? ["", ...problems] : []),
      ...(manualNote ? ["", manualNote] : []),
      "",
      t.replyYes(),
      ...(creditLine ? ["", creditLine] : []),
    ].join("\n");
    const photos = opts.catalogue ? await opts.catalogue.photos(lines) : [];
    return { text, ...(photos.length ? { images: photos } : {}), ...(notify ? { notify } : {}) };
  }

  /** Puts the earlier quote's details, the new ones and the customer's recent files on a new quote. Returns its notes. */
  async function carryDetails(files: CustomerFileStore, order: SavedOrder, previous: SavedOrder | null, notes: string | null, contactId: string): Promise<string | null> {
    try {
      await files.moveToQuote(contactId, order.id, new Date(Date.now() - 14 * DAY));
      let all: string | null = null;
      for (const n of [previous?.notes, notes]) if (n && opts.orders.addNotes) all = await opts.orders.addNotes(order.id, n);
      return all;
    } catch (err) {
      log.error(`Couldn't carry the customer's details over to ${ref(order)}:`, err);
      return null;
    }
  }

  /** What the order's products ask the customer for, e.g. "Agbada: Measurements: chest, waist, length". */
  function detailsWanted(order: SavedOrder, variants: Variant[]): string[] {
    const byId = new Map(variants.map((v) => [v.id, v]));
    const asks = new Map<string, string>();
    for (const line of order.lines) {
      const v = byId.get(line.variantId);
      if (v?.askFor) asks.set(v.askFor.toLowerCase(), `${v.name.split(":")[0]!.trim()}: ${v.askFor}`);
    }
    return [...asks.values()];
  }

  async function confirm(
    contactId: string,
    name: string | undefined,
    waId: string,
    walkIn: WalkInMode,
    t: QuoteTexts,
    lang: Lang,
    variants: Variant[],
    phone?: string,
  ): Promise<Reply> {
    const order = await opts.orders.latestOpenQuote(contactId);
    const number = showWaId(phone ?? waId);
    // The owner, rider and courier need a number to call, which a WhatsApp username hides.
    const askNumber = isPhoneNumber(waId) || phone ? undefined : t.shareNumber(opts.businessName);
    const noQuote = { text: t.noQuoteWaiting() };
    if (!order) return noQuote;

    // Over the plan's monthly limit: the quote stays open and the owner takes
    // it from here, so the sale isn't lost.
    const check = opts.plan ? await opts.plan.checkOrder() : ({ allowed: true, warning: null } as const);
    if (!check.allowed) {
      const reply: Reply = { text: t.overLimitCustomer(opts.businessName, ref(order), money(order.totalKobo)) };
      if (!opts.ownerWaId) return reply;
      reply.notify = [
        {
          to: opts.ownerWaId,
          text: [
            own.wantsToOrder(name ?? own.aCustomer(), number, ref(order)),
            ...order.lines.map((l) => `• ${l.quantity} x ${l.name} = ${money(l.totalKobo)}`),
            ...(order.discount ? [discountLine(order.discount, money)] : []),
            own.total(money(order.totalKobo)),
          ].join("\n"),
        },
      ];
      const limitText = own.overLimitOwner(check.limit, check.planName, ref(order));
      if (opts.limitAlerts) {
        reply.handOver = { hours: HAND_OVER_HOURS };
        reply.notify.push(await limitNotice(`${limitText}\n\n${own.handedOver(HAND_OVER_HOURS)}`, { usedUp: true }));
      } else {
        reply.notify[0]!.text += `\n\n${(await limitNotice(limitText, { usedUp: true })).text}`;
      }
      return reply;
    }

    // Products that need something from the customer (artwork, measurements) ask for it once before confirming.
    const wanted = opts.customerFiles ? detailsWanted(order, variants) : [];
    const orderFiles = opts.customerFiles ? await opts.customerFiles.forOrders([order.id]) : [];
    const missing = wanted.length > 0 && !order.notes && !orderFiles.length;
    if (missing && opts.orders.askForDetails && (await opts.orders.askForDetails(order.id))) {
      return { text: t.askDetails(ref(order), wanted) };
    }

    // A tickets-only order has nothing to deliver or collect: the tickets come in the chat.
    const ticketsOnly = await isTicketsOnly(order);
    const dispatch = !ticketsOnly && !walkIn.on && opts.delivery && (await deliveryOnPlan()) ? opts.delivery : undefined;
    if (dispatch) {
      const ask = await dispatch.beforeConfirm(order, { waId, name, phone }, lang);
      if (ask) return ask.locationRequest && askNumber ? { ...ask, contactRequest: askNumber } : ask;
    }
    if (!(await opts.orders.setStatus(order.id, "confirmed"))) return noQuote;
    const lowStock = (await opts.catalogue?.confirmed(order.id, order.lines)) ?? [];
    let spot: { code: string; table: string | null } | null = null;
    if (walkIn.on && !ticketsOnly) {
      try {
        spot = await opts.walkIn!.confirmed(order, contactId);
      } catch (err) {
        log.error(`Couldn't give order ${ref(order)} a pickup code:`, err);
      }
    }

    const delivery = dispatch ? await dispatch.charge(order.id) : null;
    const { url: payUrl, held } = await payLinkFor(order, waId);
    const invoice = await documentImage("invoice", { ...order, customerWaId: waId, customerName: name ?? null, createdAt: new Date() }, delivery, null, t, lang, !!payUrl);
    const payLine = payUrl ? t.payLine(payUrl, opts.currency ?? "NGN") : null;
    if (invoice && payLine) invoice.caption = `${invoice.caption}\n\n${payLine}`;
    const next = ticketsOnly
      ? t.nextTickets(!!payUrl, opts.businessName)
      : spot
      ? payUrl
        ? t.nextWalkInLink()
        : t.nextWalkInCounter(ref(order))
      : dispatch
      ? delivery
        ? t.nextDeliveryLink()
        : t.nextReady(opts.businessName)
      : t.nextContactDelivery(opts.businessName);
    const total = money(order.totalKobo);
    const reply: Reply = {
      text: invoice
        ? t.confirmedInvoice(ref(order), total, next)
        : payLine || spot || ticketsOnly
          ? `${t.confirmedTotal(ref(order), total, next)}${payLine ? `\n\n${payLine}` : ""}`
          : t.confirmedContact(ref(order), total, opts.businessName, !dispatch),
      ...(invoice ? { images: [invoice] } : {}),
      // With delivery, the number was asked for with the address.
      ...(askNumber && !dispatch ? { contactRequest: askNumber } : {}),
    };
    const creditLine = await credit(t);
    if (creditLine) reply.text += `\n\n${creditLine}`;
    if (opts.ownerWaId) {
      const note = dispatch ? await dispatch.ownerNote(order) : null;
      reply.notify = [
        {
          to: opts.ownerWaId,
          text: [
            own.newOrder(!!spot, ref(order), name ?? own.aCustomer(), number, spot?.table ?? null),
            ...order.lines.map((l) => `• ${l.quantity} x ${l.name} = ${money(l.totalKobo)}`),
            ...(order.discount ? [discountLine(order.discount, money)] : []),
            ...(delivery ? [`• ${delivery.label} = ${money(delivery.feeKobo)}`] : []),
            own.total(money(order.totalKobo)),
            ...(order.notes ? ["", own.orderNotes(order.notes)] : []),
            ...(orderFiles.length ? [own.orderFiles(orderFiles.map(describeFile))] : []),
            ...(missing ? [own.detailsMissing(wanted.join("; "))] : []),
            ...(note ? ["", note] : []),
            "",
            spot ? own.walkInScreensNote(!!payUrl, ref(order)) : payUrl ? own.payLinkSentNote(ref(order)) : own.replyPaidNote(ref(order)),
            ...(held ? ["", held === "paused" ? own.paymentsPaused() : own.overPayLinkLimit()] : []),
            ...(check.warning && !opts.limitAlerts ? ["", check.warning] : []),
            ...(lowStock.length ? ["", own.lowStock(lowStock.map((l) => ({ name: l.name, left: l.left })))] : []),
          ].join("\n"),
          ...(opts.orderLink && (order.notes || orderFiles.length) ? { link: { label: own.openOrder(), url: opts.orderLink(ref(order)) } } : {}),
        },
      ];
      if (check.warning && opts.limitAlerts) reply.notify.push(await limitNotice(check.warning));
    }
    return reply;
  }

  // Orders already out for delivery keep their fee on invoices and receipts
  // even if the plan later drops delivery; only new deliveries need the plan.
  async function deliveryOnPlan(): Promise<boolean> {
    return opts.features ? opts.features.has("delivery") : true;
  }

  async function documentsIncluded(): Promise<boolean> {
    return opts.features ? opts.features.has("invoices") : true;
  }

  // "Order again" comes with Starter and above (plan feature "order_again").
  async function orderAgainOnPlan(): Promise<boolean> {
    return opts.features ? opts.features.has("order_again") : true;
  }

  /** Draws an invoice or receipt for an order. Returns null if drawing fails, so the chat carries on in text. */
  async function documentImage(
    kind: "invoice" | "receipt",
    order: Pick<OrderDetails, "orderNumber" | "lines" | "discount" | "totalKobo" | "customerWaId" | "customerName" | "createdAt" | "notes"> & { paidAt?: Date | null },
    delivery: DeliveryCharge | null,
    pickup: Pickup | null = null,
    t: QuoteTexts = own,
    lang: Lang = businessLang,
    /** Paid through our pay link, so the business's bank details stay off the invoice and nobody pays round the link. */
    payOnline = false,
  ): Promise<OutgoingImage | null> {
    if (!(await documentsIncluded())) return null;
    try {
      const [logo, look] = await Promise.all([
        opts.branding ? opts.branding.logo() : null,
        // A missing look shouldn't stop the invoice: it's drawn plain instead.
        opts.branding?.look ? opts.branding.look().catch(() => null) : null,
      ]);
      const data = await draw({
        kind,
        businessName: opts.businessName,
        logo: logo ?? undefined,
        accent: look?.accent,
        shopUrl: look?.shopUrl,
        socials: look?.socials,
        businessDetails: opts.businessDetails,
        ref: `${opts.orderPrefix}-${order.orderNumber}`,
        date: kind === "receipt" ? (order.paidAt ?? new Date()) : order.createdAt,
        customerName: order.customerName ?? undefined,
        customerWaId: order.customerWaId,
        lines: order.lines,
        ...(order.discount ? { discount: order.discount } : {}),
        ...(delivery ? { delivery } : {}),
        totalKobo: order.totalKobo,
        paymentDetails: payOnline ? undefined : opts.paymentDetails,
        ...(order.notes && shown(order.notes) ? { orderNotes: order.notes } : {}),
        ...(pickup ? { pickup } : {}),
        lang,
        currency: opts.currency ?? "NGN",
      });
      const label = kind === "invoice" ? t.invoice() : t.receipt();
      return { data, mimeType: "image/jpeg", caption: `${label} ${opts.orderPrefix}-${order.orderNumber}` };
    } catch (err) {
      log.error(`Could not draw the ${kind} for order ${order.orderNumber}:`, err);
      return null;
    }
  }

  /**
   * Messages only the business owner can send: the logo, and invoice, receipt
   * and paid commands. Returns null for anything else, so the owner can still
   * try the bot like a customer.
   */
  async function ownerCommand(msg: IncomingMessage, ctx: ProductContext): Promise<Reply | null> {
    const guestReply = opts.guests ? await opts.guests.ownerCommand(msg, ctx) : null;
    if (guestReply) return guestReply;
    const sheetReply = opts.sheets ? await opts.sheets.ownerCommand(msg) : null;
    if (sheetReply) return sheetReply;
    const catalogueReply = opts.catalogue ? await opts.catalogue.ownerCommand(msg, ctx) : null;
    if (catalogueReply) return catalogueReply;
    const walkInReply = opts.walkIn ? await opts.walkIn.ownerCommand(msg) : null;
    if (walkInReply) return walkInReply;
    const ticketReply = opts.tickets ? await opts.tickets.ownerCommand(msg) : null;
    if (ticketReply) return ticketReply;
    const bookingReply = opts.appointments ? await opts.appointments.ownerCommand(msg) : null;
    if (bookingReply) return bookingReply;
    const shopReply = opts.shop ? await opts.shop.ownerCommand(msg) : null;
    if (shopReply) return { text: shopReply };
    const directoryReply = opts.directory ? await opts.directory.ownerCommand(msg) : null;
    if (directoryReply) return directoryReply;
    const caption = (msg.caption ?? "").trim();
    if ((msg.type === "image" || msg.type === "document") && msg.mediaId) {
      if (!/^logo$/i.test(caption)) {
        return opts.branding ? { text: own.logoHint(!!opts.catalogue) } : null;
      }
      if (!opts.branding) return { text: own.logoCantSave() };
      const file = await ctx.downloadMedia(msg.mediaId);
      if (!/^image\/(jpeg|png|webp)$/.test(file.mimeType)) {
        return { text: own.logoFormat() };
      }
      await opts.branding.saveLogo(new Uint8Array(await file.data.arrayBuffer()), file.mimeType);
      return { text: own.logoSaved() };
    }

    const text = (msg.text ?? "").trim();
    if (opts.askYarnogaToCall && text === CHECK_IN_CALL) {
      await opts.askYarnogaToCall(msg.from);
      return { text: own.checkInCall() };
    }
    if (text === CHECK_IN_OK) return { text: own.checkInOk() };
    const discountReply = opts.discounts ? await discountCommand(opts.discounts, text, new Date(), money) : null;
    if (discountReply) return { text: discountReply };
    if (opts.plan && /^(my )?(plan|upgrade)$/i.test(text)) {
      const lines = await Promise.all([opts.topUps?.summaryLine() ?? null, opts.botMessages?.summaryLine() ?? null]);
      return { text: await opts.plan.summary(lines.filter((l): l is string => l !== null)) };
    }
    const topUpReply = opts.topUps ? await opts.topUps.ownerCommand(text, msg.from) : null;
    if (topUpReply) return { text: topUpReply };
    if (opts.ordersLink && /^(my )?(orders|order board|board|sales|dashboard)$/i.test(text)) return { text: await ordersReply(opts.ordersLink) };
    if (opts.referral && /^(my )?(referral|refer|invite)( code)?$/i.test(text)) return { text: await opts.referral() };
    const upgrade = text.match(/^upgrade\s+(?:to\s+)?(.+)$/i);
    if (opts.plan?.upgrade && upgrade) return { text: await opts.plan.upgrade(upgrade[1]!, msg.from) };
    if (/^(logo|invoice|receipt|paid)$/i.test(text)) return { text: own.ownerHelp(opts.orderPrefix) };
    if (welcomeAsk(text) === "help" || /^menu$/i.test(text)) {
      return {
        text: ownerMenu({
          lang: businessLang,
          orderPrefix: opts.orderPrefix,
          ordersLink: !!opts.ordersLink,
          invoices: await documentsIncluded(),
          logo: !!opts.branding,
          catalogue: !!opts.catalogue && (opts.features ? await opts.features.has("catalogue") : true),
          plan: !!opts.plan,
          referral: !!opts.referral,
          delivery: !!opts.delivery && (await deliveryOnPlan()),
          walkIn: !!opts.walkIn && (opts.features ? await opts.features.has("walk_in") : true),
          tickets: !!opts.tickets && (opts.features ? await opts.features.has("event_tickets") : true),
          appointments: !!opts.appointments && (opts.features ? await opts.features.has("appointments") : true),
          shop: !!opts.shop,
        }),
      };
    }
    const notPaid = text.match(/^not\s+paid\s*#?\s*(?:[a-z]+\s*-?\s*)?(\d+)\.?$/i);
    if (notPaid) {
      const order = await opts.orders.findOrder(Number(notPaid[1]));
      const label = `${opts.orderPrefix}-${notPaid[1]}`;
      if (!order) return { text: own.cantFind(label) };
      if (order.status === "paid") return { text: own.paidSoNotTold(label) };
      const who = order.customerName ?? showWaId(order.customerWaId);
      return { text: own.notReceivedTold(label, who), notify: [{ to: order.customerWaId, text: own.notReceived(label, opts.businessName) }] };
    }
    const command = text.match(/^(invoice|receipt|paid)\s*#?\s*(?:[a-z]+\s*-?\s*)?(\d+)\.?$/i);
    if (!command) return null;

    const action = command[1]!.toLowerCase();
    const number = Number(command[2]);
    const label = `${opts.orderPrefix}-${number}`;
    const order = await opts.orders.findOrder(number);
    if (!order) return { text: own.cantFind(label) };
    const delivery = opts.delivery ? await opts.delivery.charge(order.id) : null;

    if (action !== "paid" && !(await documentsIncluded())) {
      return { text: own.noDocuments() };
    }

    if (action === "invoice") {
      const invoice = await documentImage("invoice", order, delivery);
      return invoice ? { text: own.invoiceFor(label, money(order.totalKobo)), images: [invoice] } : { text: own.drawFailed() };
    }

    if (action === "receipt") {
      if (order.status !== "paid") return { text: own.notPaidYet(label) };
      const receipt = await documentImage("receipt", order, delivery, await walkInPickup(order));
      return receipt ? { text: own.receiptFor(label), images: [receipt] } : { text: own.drawFailed() };
    }

    // paid
    if (order.status === "cancelled") return { text: own.cancelledCantPay(label) };
    if (order.status === "paid") {
      const receipt = await documentImage("receipt", order, delivery, await walkInPickup(order));
      return {
        text: own.alreadyPaid(label, order.paidAt ? formatDocDate(order.paidAt, businessLang) : null),
        ...(receipt ? { images: [receipt] } : {}),
      };
    }
    if (!(await opts.orders.markPaid(order.id))) {
      return { text: own.justUpdated(label) };
    }
    const pickup = await walkInPaid(order);
    const receipt = await documentImage("receipt", { ...order, paidAt: new Date() }, delivery, pickup);
    const tickets = await ticketsPaid(order);
    const note = !pickup && opts.delivery && (await deliveryOnPlan()) ? await opts.delivery.ownerNote(order) : null;
    const who = order.customerName ?? showWaId(order.customerWaId);
    return {
      text:
        (receipt
          ? own.markedPaidSent(label, money(order.totalKobo), who)
          : own.markedPaidTold(label, money(order.totalKobo), who, await documentsIncluded())) +
        (tickets ? `\n\n${own.ticketsSent(tickets.images?.length ?? 0)}` : "") +
        (note ? `\n\n${note}` : ""),
      ...(receipt ? { images: [receipt] } : {}),
      notify: [receiptNote(order, label, receipt, pickup, own), ...(tickets ? [tickets] : [])],
    };
  }

  async function isTicketsOnly(order: SavedOrder): Promise<boolean> {
    if (!opts.tickets) return false;
    try {
      return await opts.tickets.ticketsOnly(order.lines);
    } catch (err) {
      log.error(`Couldn't check whether ${ref(order)} is all tickets:`, err);
      return false;
    }
  }

  /** The bookings a paid order held, now booked. Null when it has none, or if booking them fails (the owner sees the payment either way). */
  async function appointmentsPaid(order: OrderDetails): Promise<{ customer: string; owner: string } | null> {
    if (!opts.appointments) return null;
    try {
      return await opts.appointments.paid(order.id);
    } catch (err) {
      log.error(`Couldn't book the appointment for ${ref(order)}:`, err);
      return null;
    }
  }

  /** One line (a booking, a deposit) as a confirmed order with its pay link. */
  async function chargeLine(customer: { contactId: string; waId: string }, line: QuoteLine): Promise<{ orderId: string; label: string; url: string | null }> {
    const order = await opts.orders.createQuote(customer.contactId, [line], line.totalKobo);
    await opts.orders.setStatus(order.id, "confirmed");
    const { url } = await payLinkFor(order, customer.waId);
    return { orderId: order.id, label: ref(order), url };
  }

  /** The tickets in a paid order, sent to the customer. Null when it has none, or if making them fails (the owner can ask the customer to send "my tickets" later). */
  async function ticketsPaid(order: OrderDetails): Promise<Notice | null> {
    if (!opts.tickets) return null;
    try {
      return await opts.tickets.paid(order);
    } catch (err) {
      log.error(`Couldn't make the tickets for ${ref(order)}:`, err);
      return null;
    }
  }

  async function walkInPickup(order: SavedOrder): Promise<Pickup | null> {
    try {
      return opts.walkIn ? await opts.walkIn.pickup(order) : null;
    } catch (err) {
      log.error(`Couldn't read the pickup code for ${ref(order)}:`, err);
      return null;
    }
  }

  async function ordersReply(link: string): Promise<string> {
    if (opts.features && !(await opts.features.has("order_board")) && !(await opts.features.has("sales_dashboard"))) {
      return own.boardNotOnPlan();
    }
    return own.boardLink(link);
  }

  async function cancel(contactId: string, t: QuoteTexts): Promise<Reply> {
    const order = await opts.orders.latestOpenQuote(contactId);
    if (!order) return { text: t.noProblem() };
    await opts.orders.setStatus(order.id, "cancelled");
    return { text: t.cancelledQuote(ref(order)) };
  }
}

function defaultHelp(variants: Variant[], t: QuoteTexts): string {
  const names = [...new Set(variants.map((v) => v.name.split(":")[0]!.trim()))];
  return t.defaultHelp(names.join(", "));
}

// Anything that looks like money, in English or French. The AI is told never
// to mention prices; this is the safety net that keeps a model-made amount
// from reaching a customer.
const MONEY =
  /₦|naira|\bngn\b|kobo|\bN\s?\d|\d\s*k\b|\bprice (is|of)\b|\bcosts?\b|\btotal\b|\d{1,3}(,\d{3})+|fcfa|\bcfa\b|\bxof\b|\bxaf\b|francs?\b|\d\s*f\b|\bprix (est|de)\b|co[uû]te|\d{1,3}([ .\u00a0\u202f]\d{3})+/i;

/** The customer's details as they can be repeated back to them: never anything that looks like money (see MONEY). */
function shown(notes: string): string | null {
  return MONEY.test(notes) ? null : notes;
}

/** True when the message has a word (four letters or more) from one of the shop's item names. */
function namesAnItem(text: string, variants: Array<{ name: string }>): boolean {
  const words = new Set(text.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
  return variants.some((v) => (v.name.toLowerCase().match(/\p{L}{4,}/gu) ?? []).some((w) => words.has(w)));
}

/** "I'd like T-shirts": what a card's Order button sends, naming one product on the price list. */
function isOrderTap(text: string, variants: Variant[]): boolean {
  // Just the button's label, if WhatsApp ever sends that instead: still never send the cards again.
  if (/^(order this|commander)$/i.test(text.trim())) return true;
  const named = text.trim().match(/^(?:I'd like|Je voudrais) (.+)$/i)?.[1]?.toLowerCase();
  return !!named && variants.some((v) => v.name.split(":")[0]!.trim().toLowerCase() === named);
}

export function safeMessage(message: string | null): string | null {
  if (!message || !message.trim()) return null;
  return MONEY.test(message) ? null : message.trim();
}
