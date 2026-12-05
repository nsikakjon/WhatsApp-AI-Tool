import type { Lang } from "../../core/i18n.js";
import { isCfa, type Currency } from "../../core/money.js";

/** The phone wallet a pay link offers first outside naira: M-Pesa in Kenya, the local Mobile Money elsewhere. */
function wallet(currency: Currency): string {
  if (currency === "KES") return "M-Pesa";
  return isCfa(currency) ? "Mobile Money (MTN MoMo, Orange Money)" : "Mobile Money";
}

// Every fixed message the quote bot sends, in English and French, and the
// customer messages in Nigerian Pidgin and Hausa too. Messages to a customer follow the
// customer's language (see index.ts); messages to the owner use the
// business's language. Amounts arrive already written out (formatMoney), so
// nothing here works out a price.
//
// To change a wording, change it in English and French (TypeScript refuses a
// language that is missing a message), and in Pidgin and Hausa if a customer
// sees it. A message missing from those goes out in English.

export interface QuoteTexts {
  // Customers
  voiceNotOnLine(): string;
  voiceUnclear(): string;
  sendRequest(): string;
  /** Above the "Share your number" button, for a customer whose WhatsApp hides their number. */
  shareNumber(business: string): string;
  /** After they've shared it. `number` is "+234…". */
  numberSaved(number: string): string;
  stopReminders(): string;
  ratingAsk(business: string, ref: string): string;
  orderAgainButton: string;
  lastTime(items: string): string;
  noLastOrder: string;
  someGone(items: string): string;
  ratingButtons: { great: string; ok: string; bad: string };
  ratingThanks(stars: number, business: string): string;
  ratingAlready: string;
  ownerLowRating(ref: string, who: string, phone: string): string;
  lowStock(items: Array<{ name: string; left: number }>): string;
  noPriceList(business: string): string;
  didntCatch(): string;
  declineSpam(business: string): string;
  declineBegging(business: string): string;
  teamNotified(business: string): string;
  /** Added when the business is closed: `when` is like "tomorrow at 08:00". */
  closedNow(when: string | null): string;
  closed(business: string): string;
  minimum(item: string, min: number): string;
  teamWillPrice(items: string): string;
  thanks(note: string): string;
  quoteHeader(ref: string): string;
  quoteTotal(total: string): string;
  replyYes(): string;
  noQuoteWaiting(): string;
  overLimitCustomer(business: string, ref: string, total: string): string;
  payLine(url: string, currency: Currency): string;
  /** Reminder 1 or 2 for a confirmed order that hasn't been paid; `how` is the pay link line or the bank details. */
  payReminder(n: 1 | 2, business: string, ref: string, total: string, how: string | null): string;
  nextWalkInLink(): string;
  nextWalkInCounter(ref: string): string;
  nextDeliveryLink(): string;
  nextReady(business: string): string;
  nextContactDelivery(business: string): string;
  /** A tickets-only order: where the tickets come once paid (tickets/). */
  nextTickets(payLink: boolean, business: string): string;
  confirmedInvoice(ref: string, total: string, next: string): string;
  confirmedTotal(ref: string, total: string, next: string): string;
  confirmedContact(ref: string, total: string, business: string, withDelivery: boolean): string;
  invoice(): string;
  receipt(): string;
  paymentThanks(ref: string, total: string, business: string): string;
  pickupAtTable(table: string): string;
  pickupWhenReady(): string;
  pickupShowQr(): string;
  pickupShowCode(code: string): string;
  hereIsReceipt(): string;
  noProblem(): string;
  cancelledQuote(ref: string): string;
  defaultHelp(names: string): string;
  /** The Free plan's credit line; with the directory's link, it also offers a free shop page. */
  poweredBy(directoryLink?: string): string;
  // Owner
  aCustomer(): string;
  talkRequest(who: string, number: string, inbox: boolean): string;
  openChat(): string;
  manualQuote(who: string, number: string): string;
  wantsToOrder(who: string, number: string, ref: string): string;
  total(total: string): string;
  overLimitOwner(limit: number, plan: string, ref: string): string;
  newOrder(walkIn: boolean, ref: string, who: string, number: string, table: string | null): string;
  walkInScreensNote(online: boolean, ref: string): string;
  payLinkSentNote(ref: string): string;
  replyPaidNote(ref: string): string;
  overPayLinkLimit(): string;
  paymentsPaused(): string;
  paidTwice(who: string, ref: string, total: string, cancelled: boolean): string;
  paidCounter(ref: string, total: string, who: string): string;
  paidApp(ref: string, total: string, who: string): string;
  paidOnline(ref: string, total: string, who: string, fee: string | null, provider: string): string;
  onPickupScreens(stations: string[]): string;
  ticketsSent(count: number): string;
  ownerHint(): string;
  logoHint(catalogue: boolean): string;
  logoCantSave(): string;
  logoFormat(): string;
  logoSaved(): string;
  cantFind(ref: string): string;
  noDocuments(): string;
  invoiceFor(ref: string, total: string): string;
  notPaidYet(ref: string): string;
  receiptFor(ref: string): string;
  cancelledCantPay(ref: string): string;
  alreadyPaid(ref: string, date: string | null): string;
  justUpdated(ref: string): string;
  markedPaidSent(ref: string, total: string, who: string): string;
  markedPaidTold(ref: string, total: string, who: string, couldntDraw: boolean): string;
  proofPassedOn(ref: string, business: string): string;
  proofCheck(who: string, ref: string, total: string, file: boolean, caption: string | undefined): string;
  proofButtons: { confirm: string; notReceived: string };
  /** QUOTE_CUSTOMER_FILES: a customer's file was kept, with the quote ("quote") or order ("order") it went with, if any. */
  fileSaved(ref: string | null, on: "quote" | "order" | null): string;
  /** Before the bot answers the words typed under a file. */
  fileGot(): string;
  fileTooBig(mb: number): string;
  fileWhich(ref: string): string;
  fileButtons: { payment: string; order: string };
  /** `notes` is null when they can't be repeated to the customer (they look like money). */
  notesSaved(ref: string, notes: string | null, on: "quote" | "order"): string;
  askDetails(ref: string, asks: string[]): string;
  /** To the owner: a customer sent a file, or details, for an order already confirmed. */
  ownerNewFile(who: string, ref: string, file: string): string;
  ownerNewNotes(who: string, ref: string, notes: string): string;
  /** Lines in the new-order alert. */
  orderNotes(notes: string): string;
  orderFiles(files: string[]): string;
  detailsMissing(asks: string): string;
  openOrder(): string;
  /** QUOTE_LIMIT_ALERTS: the bot stays out of an over-limit customer's chat for this many hours. */
  handedOver(hours: number): string;
  limitButtons: { upgrade(plan: string): string; topUp: string; plans: string };
  checkInOk(): string;
  /** QUOTE_OFFERS: a promo code for the first month of an upgrade. */
  limitOffer(code: string, percentOff: number): string;
  checkInCall(): string;
  notReceivedTold(ref: string, who: string): string;
  paidSoNotTold(ref: string): string;
  notReceived(ref: string, business: string): string;
  drawFailed(): string;
  boardNotOnPlan(): string;
  boardLink(link: string): string;
  ownerHelp(prefix: string): string;
}

const en: QuoteTexts = {
  voiceNotOnLine: () => "Sorry, I can't take voice notes on this line. Please type what you need (for example: 100 A5 flyers).",
  voiceUnclear: () => "Sorry, I couldn't make out that voice note. Could you type what you need (for example: 100 A5 flyers)?",
  shareNumber: (b) => `Your WhatsApp hides your phone number. Tap the button below to share it, so ${b} can call you about this order if needed.`,
  numberSaved: (n) => `Thank you, we've saved your number (${n}) for your orders.`,
  sendRequest: () => "Please send your request as a message or voice note (for example: 100 A5 flyers).",
  stopReminders: () => "Okay, I won't send you any more quote reminders. Message me any time you need a quote.",
  ratingAsk: (b, ref) => `How did we do with your order ${ref}? Your answer helps ${b} serve you better.`,
  orderAgainButton: "🔁 Order again",
  lastTime: (items) => `Last time you ordered: ${items}. Tap *Order again* for a fresh quote for the same.`,
  noLastOrder: "I can't find an earlier order for you. Tell me what you need and I'll send you a quote.",
  someGone: (items) => `Some of your last order isn't on the price list any more (${items}), so I've left it out.`,
  ratingButtons: { great: "😀 Great", ok: "🙂 OK", bad: "🙁 Not good" },
  ratingThanks: (stars, b) =>
    stars >= 5
      ? `Thank you! 🙏 We're glad you're happy. If you know someone who'd like ${b}, please share our number with them.`
      : stars >= 3
        ? "Thanks for telling us. If there's anything we could do better, just reply here."
        : `We're sorry it wasn't right. I've told the ${b} team and someone will contact you to put it right.`,
  ratingAlready: "Thanks, we already have your answer for that order. 🙏",
  ownerLowRating: (ref, who, phone) => `🙁 ${who} (${phone}) said order ${ref} was *not good*. Please contact them to put it right.`,
  lowStock: (items) =>
    [
      "📦 Running low after this order:",
      ...items.map((i) => `• ${i.name}: ${i.left === 0 ? "*sold out*" : `${i.left} left`}`),
      "Send *stock* to see everything, or update it in your app's price list.",
    ].join("\n"),
  noPriceList: (b) => `Thanks for messaging ${b}! Our price list isn't online yet, so someone from the team will get back to you.`,
  didntCatch: () => "Sorry, I didn't catch that. Could you tell me what you'd like and how many?",
  declineSpam: (b) => `No, thank you. I don't open links or take part in adult, betting, crypto, lottery or reward offers. You're chatting with the ${b} WhatsApp assistant. Tell me what you'd like to order.`,
  declineBegging: (b) => `Sorry, I can't help with money, airtime or gifts. You're chatting with the ${b} WhatsApp assistant. Tell me what you'd like to order.`,
  teamNotified: (b) => `I've let the ${b} team know. Someone will reply to you here shortly.`,
  closedNow: (when) => `🕗 We're closed right now${when ? ` and open again ${when}` : ""}. You can still order here; the team will take it from there when we open.`,
  closed: (b) => `Sorry, ${b} isn't taking new orders right now. Please ask a member of staff.`,
  minimum: (item, min) => `${item}: the minimum order is ${min}.`,
  teamWillPrice: (items) => `The team will send you a price for: ${items}.`,
  thanks: (note) => `Thanks! ${note}`,
  quoteHeader: (ref) => `Here's your quote (${ref}):`,
  quoteTotal: (total) => `*Total: ${total}*`,
  replyYes: () => "Reply YES to place this order, or tell me what to change.",
  noQuoteWaiting: () => "There's no quote waiting for confirmation. Tell me what you'd like and I'll send you one.",
  overLimitCustomer: (b, ref, total) => `Thank you! The ${b} team will contact you shortly to complete order ${ref} (total ${total}).`,
  payLine: (url, currency) =>
    currency === "NGN" ? `Pay online by card, bank transfer or USSD: ${url}` : `Pay online by ${wallet(currency)} or card: ${url}`,
  payReminder: (n, b, ref, total, how) =>
    [
      n === 1
        ? `Hi! A quick reminder from ${b}: your order ${ref} (${total}) is waiting for payment.`
        : `Hi again from ${b}: we're still holding your order ${ref} (${total}) for you.`,
      how ?? "",
      n === 1 ? "Already paid? Thank you, please ignore this." : "This is our last reminder. If you've changed your mind, just reply and let us know.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  nextWalkInLink: () => "Pay with the link, then show the QR code on your receipt when you collect.",
  nextWalkInCounter: (ref) => `Please pay at the counter and give them your order number, ${ref}.`,
  nextDeliveryLink: () => "We'll send you a link to follow your delivery once a rider is on the way.",
  nextReady: (b) => `The ${b} team will let you know when it's ready.`,
  nextContactDelivery: (b) => `The ${b} team will contact you shortly about delivery.`,
  nextTickets: (link, b) =>
    `${link ? "Pay with the link and your tickets" : `Once ${b} confirms your payment, your tickets`} come here on WhatsApp, one QR code per person.`,
  confirmedInvoice: (ref, total, next) => `Thank you! Order ${ref} is confirmed. Here's your invoice for ${total}. ${next}`,
  confirmedTotal: (ref, total, next) => `Thank you! Order ${ref} is confirmed (total ${total}). ${next}`,
  confirmedContact: (ref, total, b, withDelivery) =>
    `Thank you! Order ${ref} is confirmed (total ${total}). The ${b} team will contact you shortly about payment${withDelivery ? " and delivery" : ""}.`,
  invoice: () => "Invoice",
  receipt: () => "Receipt",
  paymentThanks: (ref, total, b) => `Payment received for order ${ref} (${total}). Thank you for choosing ${b}!`,
  pickupAtTable: (table) => `We'll bring it to ${table}.`,
  pickupWhenReady: () => "We'll message you when it's ready to collect.",
  pickupShowQr: () => "Show the QR code on this receipt when you collect.",
  pickupShowCode: (code) => `Show this message when you collect. Your code is ${code}.`,
  hereIsReceipt: () => "Here's your receipt:",
  noProblem: () => "No problem. Let me know if you need anything else.",
  cancelledQuote: (ref) => `No problem, I've cancelled quote ${ref}. Message me any time you need a new one.`,
  defaultHelp: (names) => `I can give you a quote for: ${names}. Tell me what you need and how many.`,
  poweredBy: (directoryLink) =>
    directoryLink ? `_Powered by yarnOga · Run a business too? Get a free shop page: ${directoryLink}_` : "_Powered by yarnOga · yarnoga.com_",
  aCustomer: () => "A customer",
  talkRequest: (who, number, inbox) =>
    `${who} (${number}) would like to talk to someone. ${inbox ? "Tap the button to carry on the chat in your inbox." : "Please reply to them on WhatsApp."}`,
  openChat: () => "Open chat",
  manualQuote: (who, number) => `Quote request from ${who} (${number}), please reply to them with a price:`,
  wantsToOrder: (who, number, ref) => `${who} (${number}) wants to order ${ref}:`,
  total: (total) => `Total: ${total}`,
  overLimitOwner: (limit, plan, ref) =>
    `You've used all ${limit} orders on your ${plan} plan this month, so I haven't confirmed it or sent an invoice. Please reply to them yourself. Send *paid ${ref}* once they've paid, or *plan* to see how to upgrade.`,
  newOrder: (walkIn, ref, who, number, table) => `New ${walkIn ? "walk-in " : ""}order ${ref} from ${who} (${number})${table ? ` at ${table}` : ""}:`,
  walkInScreensNote: (online, ref) =>
    `It goes to your pickup screens once it's paid${online ? " online" : `. If they pay at the counter, tap *Paid at counter* on the screen or reply *paid ${ref}*`}.`,
  payLinkSentNote: (ref) => `They've been sent a link to pay online. I'll tell you when it's paid and send them a receipt. If they pay you another way, reply *paid ${ref}*.`,
  replyPaidNote: (ref) => `When they've paid, reply *paid ${ref}* and I'll send them a receipt.`,
  overPayLinkLimit: () =>
    "This order is over the pay-link limit for businesses yarnOga hasn't verified yet, so the invoice went without a pay link. Verify your business in the owner app (More > Verify business) to take bigger payments by link.",
  paymentsPaused: () => "yarnOga has paused online payments for your business, so the invoice went without a pay link. Please message yarnOga support.",
  paidTwice: (who, ref, total, cancelled) =>
    `⚠️ ${who} paid ${ref} online (${total}), but it was already ${cancelled ? "cancelled" : "marked paid"}. If they've paid twice, message yarnOga support to refund the online payment.`,
  paidCounter: (ref, total, who) => `💰 ${ref} was paid at the counter (${total}). I've sent ${who} their receipt.`,
  paidApp: (ref, total, who) => `💰 ${ref} was marked paid in the app (${total}). I've sent ${who} their receipt.`,
  paidOnline: (ref, total, who, fee, provider) =>
    `💰 ${ref} paid online (${total}) by ${who}. I've sent them their receipt, and ${provider} pays the money into your account` +
    (fee ? `, less the yarnOga fee (${fee}) and ${provider}'s fee.` : "."),
  onPickupScreens: (stations) => `It's on your pickup ${stations.length > 1 ? "screens" : "screen"}: ${stations.join(", ")}.`,
  ticketsSent: (n) => `🎟 I've sent them ${n === 1 ? "their ticket" : `${n} tickets`}, each with its own QR code for the door.`,
  ownerHint: () => "You're the owner: send *menu* for your commands.",
  logoHint: (catalogue) =>
    "To use this picture as the logo on your invoices and receipts, send it again with the caption *logo*." +
    (catalogue ? " For a product photo, use the caption *photo* and the product's name, e.g. *photo T-shirts*." : ""),
  logoCantSave: () => "Logos can't be saved yet on this setup. Please let yarnOga support know.",
  logoFormat: () => "Please send the logo as a picture (PNG or JPEG). A PNG sent as a document keeps a see-through background.",
  logoSaved: () => "Logo saved ✅ It'll be on every invoice and receipt from now on.",
  cantFind: (ref) => `I can't find order ${ref}. Please check the number.`,
  noDocuments: () => "Invoice and receipt pictures aren't on your plan. Send *plan* to see your options.",
  invoiceFor: (ref, total) => `Invoice for ${ref} (${total}):`,
  notPaidYet: (ref) => `${ref} isn't marked paid yet. Send *paid ${ref}* once the customer has paid.`,
  receiptFor: (ref) => `Receipt for ${ref}:`,
  cancelledCantPay: (ref) => `${ref} was cancelled, so I can't mark it paid.`,
  alreadyPaid: (ref, date) => `${ref} was already marked paid${date ? ` on ${date}` : ""}. Here's the receipt again:`,
  justUpdated: (ref) => `${ref} has just been updated by another message. Send *receipt ${ref}* to see where it stands.`,
  markedPaidSent: (ref, total, who) =>
    `✅ ${ref} marked paid (${total}). I've sent ${who} this receipt. If they haven't messaged in the last 24 hours WhatsApp may hold it back, so you can forward this copy.`,
  markedPaidTold: (ref, total, who, couldntDraw) => `✅ ${ref} marked paid (${total}). I've told ${who}${couldntDraw ? ", but couldn't draw the receipt" : ""}.`,
  proofPassedOn: (ref, b) => `Thank you! I've passed this to ${b} to check against order ${ref}. Your receipt comes here as soon as they confirm the money has arrived.`,
  proofCheck: (who, ref, total, file, caption) =>
    `${who} sent ${file ? "a file (open it in your chats inbox)" : "this"} as payment for ${ref} (${total}).${caption ? `\n\nTheir note: "${caption}"` : ""}\n\nCheck your bank app that the money has arrived before you confirm. Fake transfer screenshots are common.`,
  proofButtons: { confirm: "✅ Confirm paid", notReceived: "Not received" },
  fileSaved: (ref, on) =>
    on === "quote"
      ? `Got your file, thank you. It's saved with your quote ${ref}. Reply YES to confirm the order, or tell me what to change.`
      : on === "order"
        ? `Got your file, thank you. It's saved with your order ${ref} and the team will use it. If it's for a new order, tell me what you need and how many.`
        : "Got your file, thank you. What would you like us to do with it, and how many?",
  fileGot: () => "Got your file, thank you.",
  fileTooBig: (mb) => `That file is too big for me to keep (over ${mb} MB). Please send a smaller copy, or a link to it (for example from Google Drive).`,
  fileWhich: (ref) => `Thank you! Is this a payment receipt for ${ref}, or a design or photo for your order?`,
  fileButtons: { payment: "Payment receipt", order: "Design or photo" },
  notesSaved: (ref, notes, on) =>
    `Thank you, I've added this to ${on === "quote" ? "your quote" : "your order"} ${ref}${notes ? `: ${notes}` : "."}${on === "quote" ? "\n\nReply YES to confirm the order, or tell me what to change." : ""}`,
  askDetails: (ref, asks) =>
    `Before I confirm ${ref}, please send:\n${asks.map((a) => `• ${a}`).join("\n")}\n\nYou can type it, send a voice note, or send a photo or file. Then reply YES.`,
  ownerNewFile: (who, ref, file) => `📎 ${who} sent a file for ${ref}: ${file}`,
  ownerNewNotes: (who, ref, notes) => `📝 ${who} added details to ${ref}: ${notes}`,
  orderNotes: (notes) => `📝 Details: ${notes}`,
  orderFiles: (files) => `📎 Files: ${files.join(", ")}`,
  detailsMissing: (asks) => `⚠️ They haven't sent what you ask for yet: ${asks}`,
  openOrder: () => "Open order",
  handedOver: (hours) => `I've handed this chat to you, so the bot won't answer them for the next ${hours} hours.`,
  limitButtons: { upgrade: (plan) => `Upgrade to ${plan}`, topUp: "Top up AI replies", plans: "See plans" },
  checkInOk: () => "Glad to hear it, thank you!",
  limitOffer: (code, pct) => `Upgrade now with code *${code}* for ${pct}% off your first month.`,
  checkInCall: () => "Thank you. Someone from yarnOga will call you soon.",
  notReceivedTold: (ref, who) => `OK. I've told ${who} the payment for ${ref} hasn't arrived yet.`,
  paidSoNotTold: (ref) => `${ref} is already marked paid, so I haven't sent the customer anything.`,
  notReceived: (ref, b) =>
    `${b} hasn't received the payment for order ${ref} yet. Transfers sometimes take a few minutes. If the money has left your account, please send the transfer receipt again or reply here to talk to them.`,
  drawFailed: () => "Sorry, I couldn't draw that just now. Please try again in a minute.",
  boardNotOnPlan: () => "The order board and sales dashboard come with Pro and above. Send *plan* to see how to upgrade.",
  boardLink: (link) => `Your orders and sales: ${link}\n\nKeep this link to yourself: anyone who has it can see your orders.`,
  ownerHelp: (prefix) =>
    [
      "Invoices and receipts:",
      "• Send your logo as a picture with the caption *logo* to put it on every invoice and receipt.",
      `• *paid ${prefix}-1001* marks an order paid and sends the customer a receipt. When a customer sends a transfer screenshot, you get it with a Confirm button.`,
      `• *invoice ${prefix}-1001* or *receipt ${prefix}-1001* sends you a copy.`,
      "Customers get their invoice automatically when they confirm an order.",
    ].join("\n"),
};

const fr: QuoteTexts = {
  voiceNotOnLine: () => "Désolé, je ne peux pas écouter les messages vocaux sur cette ligne. Écrivez-moi ce qu'il vous faut (par exemple : 100 flyers A5).",
  voiceUnclear: () => "Désolé, je n'ai pas compris ce message vocal. Pouvez-vous m'écrire ce qu'il vous faut (par exemple : 100 flyers A5) ?",
  shareNumber: (b) => `Votre WhatsApp masque votre numéro. Touchez le bouton ci-dessous pour le partager, afin que ${b} puisse vous appeler au sujet de cette commande si besoin.`,
  numberSaved: (n) => `Merci, nous avons enregistré votre numéro (${n}) pour vos commandes.`,
  sendRequest: () => "Envoyez votre demande par message ou par message vocal (par exemple : 100 flyers A5).",
  stopReminders: () => "D'accord, je ne vous enverrai plus de rappels de devis. Écrivez-moi quand vous voulez un devis.",
  ratingAsk: (b, ref) => `Comment s'est passée votre commande ${ref} ? Votre avis aide ${b} à mieux vous servir.`,
  orderAgainButton: "🔁 Recommander",
  lastTime: (items) => `Votre dernière commande : ${items}. Touchez *Recommander* pour un nouveau devis identique.`,
  noLastOrder: "Je ne trouve pas de commande précédente. Dites-moi ce qu'il vous faut et je vous envoie un devis.",
  someGone: (items) => `Une partie de votre dernière commande n'est plus sur la liste de prix (${items}), je l'ai donc retirée.`,
  ratingButtons: { great: "😀 Très bien", ok: "🙂 Correct", bad: "🙁 Pas bien" },
  ratingThanks: (stars, b) =>
    stars >= 5
      ? `Merci ! 🙏 Ravis que vous soyez satisfait. Si vous connaissez quelqu'un qui aimerait ${b}, partagez-lui notre numéro.`
      : stars >= 3
        ? "Merci de nous l'avoir dit. S'il y a quelque chose à améliorer, répondez simplement ici."
        : `Désolés que ce n'était pas bien. J'ai prévenu l'équipe de ${b}, quelqu'un va vous contacter pour arranger cela.`,
  ratingAlready: "Merci, nous avons déjà votre avis pour cette commande. 🙏",
  ownerLowRating: (ref, who, phone) => `🙁 ${who} (${phone}) a dit que la commande ${ref} n'était *pas bien*. Contactez-le pour arranger cela.`,
  lowStock: (items) =>
    [
      "📦 Stock bas après cette commande :",
      ...items.map((i) => `• ${i.name} : ${i.left === 0 ? "*épuisé*" : `il en reste ${i.left}`}`),
      "Envoyez *stock* pour tout voir, ou mettez-le à jour dans la liste de prix de votre appli.",
    ].join("\n"),
  noPriceList: (b) => `Merci d'avoir écrit à ${b} ! Notre liste de prix n'est pas encore en ligne : quelqu'un de l'équipe va vous répondre.`,
  didntCatch: () => "Désolé, je n'ai pas bien compris. Pouvez-vous me dire ce que vous voulez et en quelle quantité ?",
  declineSpam: (b) => `Non merci. Je n'ouvre pas de liens et je ne participe à aucune offre pour adultes, de paris, de crypto, de loterie ou de récompense. Vous discutez avec l'assistant WhatsApp de ${b}. Dites-moi ce que vous souhaitez commander.`,
  declineBegging: (b) => `Désolé, je ne peux pas aider avec de l'argent, du crédit ou des cadeaux. Vous discutez avec l'assistant WhatsApp de ${b}. Dites-moi ce que vous souhaitez commander.`,
  teamNotified: (b) => `J'ai prévenu l'équipe de ${b}. Quelqu'un va vous répondre ici très vite.`,
  closedNow: (when) => `🕗 Nous sommes fermés pour le moment${when ? ` et rouvrons ${when}` : ""}. Vous pouvez quand même commander ici ; l'équipe s'en occupera à l'ouverture.`,
  closed: (b) => `Désolé, ${b} ne prend pas de nouvelles commandes pour le moment. Adressez-vous à un membre du personnel.`,
  minimum: (item, min) => `${item} : la commande minimum est de ${min}.`,
  teamWillPrice: (items) => `L'équipe va vous envoyer un prix pour : ${items}.`,
  thanks: (note) => `Merci ! ${note}`,
  quoteHeader: (ref) => `Voici votre devis (${ref}) :`,
  quoteTotal: (total) => `*Total : ${total}*`,
  replyYes: () => "Répondez OUI pour passer la commande, ou dites-moi ce qu'il faut changer.",
  noQuoteWaiting: () => "Il n'y a pas de devis en attente de confirmation. Dites-moi ce que vous voulez et je vous en envoie un.",
  overLimitCustomer: (b, ref, total) => `Merci ! L'équipe de ${b} va vous contacter très vite pour finaliser la commande ${ref} (total ${total}).`,
  payLine: (url, currency) =>
    currency === "NGN"
      ? `Payez en ligne par carte, virement ou USSD : ${url}`
      : `Payez en ligne par ${wallet(currency)} ou par carte : ${url}`,
  payReminder: (n, b, ref, total, how) =>
    [
      n === 1
        ? `Bonjour ! Petit rappel de ${b} : votre commande ${ref} (${total}) attend votre paiement.`
        : `Rebonjour de la part de ${b} : nous gardons toujours votre commande ${ref} (${total}) pour vous.`,
      how ?? "",
      n === 1 ? "Déjà payé ? Merci, ignorez ce message." : "C'est notre dernier rappel. Si vous avez changé d'avis, répondez simplement pour nous le dire.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  nextWalkInLink: () => "Payez avec le lien, puis montrez le QR code de votre reçu au retrait.",
  nextWalkInCounter: (ref) => `Payez à la caisse en donnant votre numéro de commande, ${ref}.`,
  nextDeliveryLink: () => "Nous vous enverrons un lien pour suivre la livraison dès qu'un livreur sera en route.",
  nextReady: (b) => `L'équipe de ${b} vous préviendra quand ce sera prêt.`,
  nextContactDelivery: (b) => `L'équipe de ${b} va vous contacter très vite pour la livraison.`,
  nextTickets: (link, b) =>
    `${link ? "Payez avec le lien et vos billets" : `Dès que ${b} confirme votre paiement, vos billets`} arrivent ici sur WhatsApp, un code QR par personne.`,
  confirmedInvoice: (ref, total, next) => `Merci ! La commande ${ref} est confirmée. Voici votre facture de ${total}. ${next}`,
  confirmedTotal: (ref, total, next) => `Merci ! La commande ${ref} est confirmée (total ${total}). ${next}`,
  confirmedContact: (ref, total, b, withDelivery) =>
    `Merci ! La commande ${ref} est confirmée (total ${total}). L'équipe de ${b} va vous contacter très vite pour le paiement${withDelivery ? " et la livraison" : ""}.`,
  invoice: () => "Facture",
  receipt: () => "Reçu",
  paymentThanks: (ref, total, b) => `Paiement reçu pour la commande ${ref} (${total}). Merci d'avoir choisi ${b} !`,
  pickupAtTable: (table) => `Nous vous l'apportons à ${table}.`,
  pickupWhenReady: () => "Nous vous écrirons quand ce sera prêt à retirer.",
  pickupShowQr: () => "Montrez le QR code de ce reçu au retrait.",
  pickupShowCode: (code) => `Montrez ce message au retrait. Votre code est ${code}.`,
  hereIsReceipt: () => "Voici votre reçu :",
  noProblem: () => "Pas de souci. Dites-moi si vous avez besoin d'autre chose.",
  cancelledQuote: (ref) => `Pas de souci, j'ai annulé le devis ${ref}. Écrivez-moi quand vous voulez en refaire un.`,
  defaultHelp: (names) => `Je peux vous faire un devis pour : ${names}. Dites-moi ce qu'il vous faut et en quelle quantité.`,
  poweredBy: () => "_Propulsé par yarnOga · yarnoga.com_",
  aCustomer: () => "Un client",
  talkRequest: (who, number, inbox) =>
    `${who} (${number}) voudrait parler à quelqu'un. ${inbox ? "Touchez le bouton pour continuer la discussion dans votre boîte de réception." : "Répondez-lui sur WhatsApp."}`,
  openChat: () => "Ouvrir la discussion",
  manualQuote: (who, number) => `Demande de devis de ${who} (${number}), répondez-lui avec un prix :`,
  wantsToOrder: (who, number, ref) => `${who} (${number}) veut commander ${ref} :`,
  total: (total) => `Total : ${total}`,
  overLimitOwner: (limit, plan, ref) =>
    `Vous avez utilisé les ${limit} commandes de votre formule ${plan} ce mois-ci : je ne l'ai donc pas confirmée et je n'ai pas envoyé de facture. Répondez-lui vous-même. Envoyez *paid ${ref}* une fois payé, ou *plan* pour voir comment passer à la formule supérieure.`,
  newOrder: (walkIn, ref, who, number, table) => `Nouvelle commande${walkIn ? " sur place" : ""} ${ref} de ${who} (${number})${table ? ` à ${table}` : ""} :`,
  walkInScreensNote: (online, ref) =>
    `Elle apparaît sur vos écrans de retrait dès qu'elle est payée${online ? " en ligne" : `. S'il paie à la caisse, touchez *Paid at counter* sur l'écran ou répondez *paid ${ref}*`}.`,
  payLinkSentNote: (ref) => `Un lien de paiement en ligne lui a été envoyé. Je vous préviens quand c'est payé et je lui envoie le reçu. S'il vous paie autrement, répondez *paid ${ref}*.`,
  replyPaidNote: (ref) => `Une fois payé, répondez *paid ${ref}* et je lui enverrai le reçu.`,
  overPayLinkLimit: () =>
    "Cette commande dépasse la limite des liens de paiement pour les entreprises que yarnOga n'a pas encore vérifiées : la facture est donc partie sans lien de paiement. Vérifiez votre entreprise dans l'appli (More > Verify business) pour recevoir de plus gros paiements par lien.",
  paymentsPaused: () => "yarnOga a suspendu les paiements en ligne de votre entreprise : la facture est donc partie sans lien de paiement. Contactez le support yarnOga.",
  paidTwice: (who, ref, total, cancelled) =>
    `⚠️ ${who} a payé ${ref} en ligne (${total}), mais la commande était déjà ${cancelled ? "annulée" : "marquée payée"}. S'il a payé deux fois, écrivez au support yarnOga pour rembourser le paiement en ligne.`,
  paidCounter: (ref, total, who) => `💰 ${ref} a été payée à la caisse (${total}). J'ai envoyé le reçu à ${who}.`,
  paidApp: (ref, total, who) => `💰 ${ref} a été marquée payée dans l'appli (${total}). J'ai envoyé le reçu à ${who}.`,
  paidOnline: (ref, total, who, fee, provider) =>
    `💰 ${ref} payée en ligne (${total}) par ${who}. Je lui ai envoyé son reçu, et ${provider} verse l'argent sur votre compte` +
    (fee ? `, moins les frais yarnOga (${fee}) et les frais ${provider}.` : "."),
  onPickupScreens: (stations) => `Elle est sur ${stations.length > 1 ? "vos écrans" : "votre écran"} de retrait : ${stations.join(", ")}.`,
  ticketsSent: (n) => `🎟 Je lui ai envoyé ${n === 1 ? "son billet" : `${n} billets`}, chacun avec son code QR pour l'entrée.`,
  ownerHint: () => "Vous êtes le propriétaire : envoyez *menu* pour voir vos commandes.",
  logoHint: (catalogue) =>
    "Pour mettre cette image en logo sur vos factures et reçus, renvoyez-la avec la légende *logo*." +
    (catalogue ? " Pour une photo de produit, mettez la légende *photo* et le nom du produit, par exemple *photo T-shirts*." : ""),
  logoCantSave: () => "Les logos ne peuvent pas encore être enregistrés ici. Prévenez le support yarnOga.",
  logoFormat: () => "Envoyez le logo en image (PNG ou JPEG). Un PNG envoyé en document garde un fond transparent.",
  logoSaved: () => "Logo enregistré ✅ Il sera sur toutes vos factures et reçus.",
  cantFind: (ref) => `Je ne trouve pas la commande ${ref}. Vérifiez le numéro.`,
  noDocuments: () => "Les factures et reçus en image ne sont pas dans votre formule. Envoyez *plan* pour voir les options.",
  invoiceFor: (ref, total) => `Facture de ${ref} (${total}) :`,
  notPaidYet: (ref) => `${ref} n'est pas encore marquée payée. Envoyez *paid ${ref}* quand le client a payé.`,
  receiptFor: (ref) => `Reçu de ${ref} :`,
  cancelledCantPay: (ref) => `${ref} a été annulée, je ne peux donc pas la marquer payée.`,
  alreadyPaid: (ref, date) => `${ref} était déjà marquée payée${date ? ` le ${date}` : ""}. Voici à nouveau le reçu :`,
  justUpdated: (ref) => `${ref} vient d'être modifiée par un autre message. Envoyez *receipt ${ref}* pour voir où elle en est.`,
  markedPaidSent: (ref, total, who) =>
    `✅ ${ref} marquée payée (${total}). J'ai envoyé ce reçu à ${who}. S'il n'a pas écrit depuis 24 heures, WhatsApp peut le retenir : vous pouvez lui transférer cette copie.`,
  markedPaidTold: (ref, total, who, couldntDraw) => `✅ ${ref} marquée payée (${total}). J'ai prévenu ${who}${couldntDraw ? ", mais je n'ai pas pu créer le reçu" : ""}.`,
  proofPassedOn: (ref, b) => `Merci ! J'ai transmis ceci à ${b} pour vérifier le paiement de la commande ${ref}. Votre reçu arrive ici dès que l'argent est confirmé.`,
  proofCheck: (who, ref, total, file, caption) =>
    `${who} a envoyé ${file ? "un fichier (ouvrez-le dans votre boîte de discussions)" : "ceci"} comme paiement de ${ref} (${total}).${caption ? `\n\nSon message : « ${caption} »` : ""}\n\nVérifiez dans votre application bancaire que l'argent est bien arrivé avant de confirmer. Les fausses captures de virement sont courantes.`,
  proofButtons: { confirm: "✅ Paiement reçu", notReceived: "Pas reçu" },
  fileSaved: (ref, on) =>
    on === "quote"
      ? `Fichier bien reçu, merci. Il est enregistré avec votre devis ${ref}. Répondez OUI pour confirmer la commande, ou dites-moi quoi changer.`
      : on === "order"
        ? `Fichier bien reçu, merci. Il est enregistré avec votre commande ${ref} et l'équipe va l'utiliser. Si c'est pour une nouvelle commande, dites-moi ce qu'il vous faut et combien.`
        : "Fichier bien reçu, merci. Que voulez-vous qu'on en fasse, et en combien d'exemplaires ?",
  fileGot: () => "Fichier bien reçu, merci.",
  fileTooBig: (mb) => `Ce fichier est trop lourd pour que je le garde (plus de ${mb} Mo). Envoyez une copie plus légère, ou un lien (par exemple Google Drive).`,
  fileWhich: (ref) => `Merci ! Est-ce une preuve de paiement pour ${ref}, ou un design ou une photo pour votre commande ?`,
  fileButtons: { payment: "Preuve de paiement", order: "Design ou photo" },
  notesSaved: (ref, notes, on) =>
    `Merci, j'ai ajouté ceci à ${on === "quote" ? "votre devis" : "votre commande"} ${ref}${notes ? ` : ${notes}` : "."}${on === "quote" ? "\n\nRépondez OUI pour confirmer la commande, ou dites-moi quoi changer." : ""}`,
  askDetails: (ref, asks) =>
    `Avant de confirmer ${ref}, merci d'envoyer :\n${asks.map((a) => `• ${a}`).join("\n")}\n\nVous pouvez l'écrire, envoyer un message vocal, une photo ou un fichier. Puis répondez OUI.`,
  ownerNewFile: (who, ref, file) => `📎 ${who} a envoyé un fichier pour ${ref} : ${file}`,
  ownerNewNotes: (who, ref, notes) => `📝 ${who} a ajouté des précisions à ${ref} : ${notes}`,
  orderNotes: (notes) => `📝 Précisions : ${notes}`,
  orderFiles: (files) => `📎 Fichiers : ${files.join(", ")}`,
  detailsMissing: (asks) => `⚠️ Le client n'a pas encore envoyé ce que vous demandez : ${asks}`,
  openOrder: () => "Voir la commande",
  handedOver: (hours) => `Je vous passe cette discussion : le bot ne lui répondra pas pendant les ${hours} prochaines heures.`,
  limitButtons: { upgrade: (plan) => `Passer à ${plan}`, topUp: "Plus de réponses IA", plans: "Voir les formules" },
  checkInOk: () => "Ravi de l'entendre, merci !",
  limitOffer: (code, pct) => `Passez à la formule supérieure avec le code *${code}* : ${pct} % de réduction sur le premier mois.`,
  checkInCall: () => "Merci. Quelqu'un de yarnOga va vous appeler très vite.",
  notReceivedTold: (ref, who) => `D'accord. J'ai prévenu ${who} que le paiement de ${ref} n'est pas encore arrivé.`,
  paidSoNotTold: (ref) => `${ref} est déjà marquée payée, je n'ai donc rien envoyé au client.`,
  notReceived: (ref, b) =>
    `${b} n'a pas encore reçu le paiement de la commande ${ref}. Un virement peut prendre quelques minutes. Si l'argent a quitté votre compte, renvoyez la preuve de virement ou répondez ici pour leur parler.`,
  drawFailed: () => "Désolé, je n'ai pas pu créer ce document. Réessayez dans une minute.",
  boardNotOnPlan: () => "Le tableau des commandes et des ventes est inclus à partir de la formule Pro. Envoyez *plan* pour voir comment changer de formule.",
  boardLink: (link) => `Vos commandes et ventes : ${link}\n\nGardez ce lien pour vous : toute personne qui l'a peut voir vos commandes.`,
  ownerHelp: (prefix) =>
    [
      "Factures et reçus :",
      "• Envoyez votre logo en image avec la légende *logo* pour le mettre sur toutes vos factures et reçus.",
      `• *paid ${prefix}-1001* marque une commande payée et envoie le reçu au client. Quand un client envoie une capture de virement, vous la recevez avec un bouton pour confirmer.`,
      `• *invoice ${prefix}-1001* ou *receipt ${prefix}-1001* vous en envoie une copie.`,
      "Les clients reçoivent leur facture automatiquement quand ils confirment une commande.",
    ].join("\n"),
};

const pcm: QuoteTexts = {
  ...en,
  fileSaved: (ref, on) =>
    on === "quote"
      ? `I don collect your file, thank you. E dey with your quote ${ref}. Reply YES make we confirm the order, or tell me wetin to change.`
      : on === "order"
        ? `I don collect your file, thank you. E dey with your order ${ref} and the team go use am. If na for new order, tell me wetin you need and how many.`
        : "I don collect your file, thank you. Wetin you want make we do with am, and how many?",
  fileGot: () => "I don collect your file, thank you.",
  fileTooBig: (mb) => `That file too big for me to keep (pass ${mb} MB). Abeg send smaller copy, or send link to am (like Google Drive).`,
  fileWhich: (ref) => `Thank you! This one na payment receipt for ${ref}, or na design or photo for your order?`,
  notesSaved: (ref, notes, on) =>
    `Thank you, I don add am to ${on === "quote" ? "your quote" : "your order"} ${ref}${notes ? `: ${notes}` : "."}${on === "quote" ? "\n\nReply YES make we confirm the order, or tell me wetin to change." : ""}`,
  askDetails: (ref, asks) =>
    `Before I confirm ${ref}, abeg send:\n${asks.map((a) => `• ${a}`).join("\n")}\n\nYou fit type am, send voice note, or send photo or file. Then reply YES.`,
  voiceNotOnLine: () => "Sorry, I no fit listen to voice note for this line. Abeg type wetin you need (like: 100 A5 flyers).",
  voiceUnclear: () => "Sorry, I no hear that voice note well. Abeg you fit type wetin you need (like: 100 A5 flyers)?",
  shareNumber: (b) => `Your WhatsApp dey hide your phone number. Abeg tap the button wey dey below make you share am, so ${b} fit call you about this order if e need.`,
  numberSaved: (n) => `Thank you, we don save your number (${n}) for your orders.`,
  sendRequest: () => "Abeg send wetin you need as message or voice note (like: 100 A5 flyers).",
  stopReminders: () => "No wahala, I no go send you quote reminder again. Message me anytime you need quote.",
  ratingAsk: (b, ref) => `How we take do your order ${ref}? Wetin you talk go help ${b} serve you better.`,
  orderAgainButton: "🔁 Order am again",
  lastTime: (items) => `Last time, you order: ${items}. Tap *Order am again* make I send you fresh quote for the same thing.`,
  noLastOrder: "I no see any order wey you don do before. Tell me wetin you need, I go send you quote.",
  someGone: (items) => `Some things for your last order no dey the price list again (${items}), so I comot am.`,
  ratingButtons: { great: "😀 E sweet me", ok: "🙂 E dey okay", bad: "🙁 E no good" },
  ratingThanks: (stars, b) =>
    stars >= 5
      ? `Thank you well well! 🙏 We happy say e sweet you. If you know person wey go like ${b}, abeg share our number with dem.`
      : stars >= 3
        ? "Thank you for telling us. If anything dey wey we fit do better, just reply here."
        : `Sorry say e no good. I don tell the ${b} team, somebody go call you to fix am.`,
  ratingAlready: "Thank you, we don already get your answer for that order. 🙏",
  noPriceList: (b) => `Thank you for messaging ${b}! Our price list never dey online, so somebody from the team go reply you.`,
  didntCatch: () => "Sorry, I no understand well. Wetin you want, and how many?",
  declineSpam: (b) => `No, thank you. I no dey open link or join any adult, betting, crypto, lottery or reward offer. Na ${b} WhatsApp assistant you dey chat with. Tell me wetin you wan order.`,
  declineBegging: (b) => `Sorry, I no fit help with money, airtime or gift. Na ${b} WhatsApp assistant you dey chat with. Tell me wetin you wan order.`,
  teamNotified: (b) => `I don tell the ${b} team. Somebody go reply you here soon.`,
  closedNow: (when) => `🕗 We don close for now${when ? `, we go open again ${when}` : ""}. You fit still order here; the team go handle am once we open.`,
  closed: (b) => `Sorry, ${b} no dey take new order now. Abeg ask any of the staff.`,
  minimum: (item, min) => `${item}: the smallest order na ${min}.`,
  teamWillPrice: (items) => `The team go send you price for: ${items}.`,
  thanks: (note) => `Thank you! ${note}`,
  quoteHeader: (ref) => `See your quote (${ref}):`,
  replyYes: () => "Reply YES make I place this order, or tell me wetin to change.",
  noQuoteWaiting: () => "No quote dey wait to confirm. Tell me wetin you want, I go send you one.",
  overLimitCustomer: (b, ref, total) => `Thank you! The ${b} team go reach you soon to finish order ${ref} (total ${total}).`,
  payLine: (url, currency) =>
    currency === "NGN" ? `Pay online with card, bank transfer or USSD: ${url}` : `Pay online with ${wallet(currency)} or card: ${url}`,
  payReminder: (n, b, ref, total, how) =>
    [
      n === 1
        ? `Hello! Small reminder from ${b}: your order ${ref} (${total}) still dey wait for payment.`
        : `Hello again from ${b}: we still dey hold your order ${ref} (${total}) for you.`,
      how ?? "",
      n === 1 ? "You don pay already? Thank you, abeg ignore this one." : "This na our last reminder. If you don change your mind, just reply make we know.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  nextWalkInLink: () => "Pay with the link, then show the QR code for your receipt when you come collect.",
  nextWalkInCounter: (ref) => `Abeg pay for the counter and give dem your order number, ${ref}.`,
  nextDeliveryLink: () => "Once rider don start to come, we go send you link to follow your delivery.",
  nextReady: (b) => `The ${b} team go tell you when e ready.`,
  nextContactDelivery: (b) => `The ${b} team go reach you soon about delivery.`,
  nextTickets: (link, b) =>
    `${link ? "Pay with the link and your tickets" : `Once ${b} confirm your payment, your tickets`} go land here for WhatsApp, one QR code for each person.`,
  confirmedInvoice: (ref, total, next) => `Thank you! Order ${ref} don confirm. See your invoice for ${total}. ${next}`,
  confirmedTotal: (ref, total, next) => `Thank you! Order ${ref} don confirm (total ${total}). ${next}`,
  confirmedContact: (ref, total, b, withDelivery) =>
    `Thank you! Order ${ref} don confirm (total ${total}). The ${b} team go reach you soon about payment${withDelivery ? " and delivery" : ""}.`,
  paymentThanks: (ref, total, b) => `We don receive payment for order ${ref} (${total}). Thank you as you choose ${b}!`,
  pickupAtTable: (table) => `We go bring am come ${table}.`,
  pickupWhenReady: () => "We go message you when e ready to collect.",
  pickupShowQr: () => "Show the QR code for this receipt when you come collect.",
  pickupShowCode: (code) => `Show this message when you come collect. Your code na ${code}.`,
  hereIsReceipt: () => "See your receipt:",
  noProblem: () => "No wahala. Tell me if you need anything else.",
  cancelledQuote: (ref) => `No wahala, I don cancel quote ${ref}. Message me anytime you need new one.`,
  defaultHelp: (names) => `I fit give you quote for: ${names}. Tell me wetin you need and how many.`,
};

// Hausa as it's written on WhatsApp: plain letters, and the polite "ku" to a
// customer whether it's a man or a woman.
const ha: QuoteTexts = {
  ...en,
  fileSaved: (ref, on) =>
    on === "quote"
      ? `Mun karbi fayil dinku, mun gode. Yana tare da farashin ku ${ref}. Ku amsa YES don tabbatar da oda, ko ku fada mana abin da za a canza.`
      : on === "order"
        ? `Mun karbi fayil dinku, mun gode. Yana tare da odar ku ${ref} kuma ma'aikata za su yi amfani da shi. Idan na sabuwar oda ne, ku fada mana me kuke bukata da guda nawa.`
        : "Mun karbi fayil dinku, mun gode. Me kuke so mu yi da shi, kuma guda nawa?",
  fileGot: () => "Mun karbi fayil dinku, mun gode.",
  fileTooBig: (mb) => `Fayil din ya yi girma da yawa ba zan iya ajiye shi ba (ya wuce ${mb} MB). Don Allah ku turo karami, ko link dinsa (misali Google Drive).`,
  fileWhich: (ref) => `Mun gode! Wannan shaidar biyan kudi ne na ${ref}, ko zane ko hoto ne na odar ku?`,
  notesSaved: (ref, notes, on) =>
    `Mun gode, na sa wannan a ${on === "quote" ? "farashin ku" : "odar ku"} ${ref}${notes ? `: ${notes}` : "."}${on === "quote" ? "\n\nKu amsa YES don tabbatar da oda, ko ku fada mana abin da za a canza." : ""}`,
  askDetails: (ref, asks) =>
    `Kafin in tabbatar da ${ref}, don Allah ku turo:\n${asks.map((a) => `• ${a}`).join("\n")}\n\nKuna iya rubutawa, turo sakon murya, ko hoto ko fayil. Sannan ku amsa YES.`,
  voiceNotOnLine: () => "Yi hakuri, ba zan iya sauraron sakon murya a wannan layin ba. Don Allah ku rubuta abin da kuke bukata (misali: A5 flyers guda 100).",
  voiceUnclear: () => "Yi hakuri, ban ji sakon muryar nan sosai ba. Za ku iya rubuta abin da kuke bukata (misali: A5 flyers guda 100)?",
  shareNumber: (b) => `WhatsApp dinku yana boye lambar wayarku. Ku taba madannin da ke kasa don ku tura ta, domin ${b} su iya kiran ku game da wannan odar idan ana bukata.`,
  numberSaved: (n) => `Mun gode, mun adana lambarku (${n}) don odarku.`,
  sendRequest: () => "Don Allah ku turo abin da kuke bukata a rubuce ko da sakon murya (misali: A5 flyers guda 100).",
  stopReminders: () => "To shikenan, ba zan sake tura muku tunatarwar farashi ba. Ku turo sako kowane lokaci kuke son farashi.",
  ratingAsk: (b, ref) => `Yaya muka yi da odarku ${ref}? Amsarku za ta taimaka wa ${b} su kara inganta hidimarsu.`,
  orderAgainButton: "🔁 Sake yin oda",
  lastTime: (items) => `A karon da ya gabata kun yi odar: ${items}. Danna *Sake yin oda* don samun sabon farashi na abu iri daya.`,
  noLastOrder: "Ban ga wata oda da kuka yi a baya ba. Ku fada min abin da kuke bukata, zan turo muku farashi.",
  someGone: (items) => `Wasu daga cikin odarku ta karshe ba sa cikin jerin farashi yanzu (${items}), don haka na cire su.`,
  ratingButtons: { great: "😀 Mai kyau sosai", ok: "🙂 Ba laifi", bad: "🙁 Ba kyau" },
  ratingThanks: (stars, b) =>
    stars >= 5
      ? `Mun gode! 🙏 Muna farin ciki da ya yi muku dadi. Idan kun san wani da zai so ${b}, don Allah ku ba shi lambarmu.`
      : stars >= 3
        ? "Mun gode da kuka fada mana. Idan akwai abin da za mu iya gyarawa, ku amsa a nan kawai."
        : `Muna ba da hakuri da bai yi daidai ba. Na sanar da ma'aikatan ${b}, wani zai tuntube ku don gyara shi.`,
  ratingAlready: "Mun gode, mun riga mun karbi amsarku game da wannan odar. 🙏",
  noPriceList: (b) => `Mun gode da kuka turo wa ${b} sako! Jerin farashinmu bai hau intanet ba tukuna, don haka wani daga cikin ma'aikata zai amsa muku.`,
  didntCatch: () => "Yi hakuri, ban gane sosai ba. Me kuke so, kuma guda nawa?",
  teamNotified: (b) => `Na sanar da ma'aikatan ${b}. Wani zai amsa muku a nan ba da jimawa ba.`,
  closedNow: (when) => `🕗 Mun rufe yanzu${when ? `, za mu sake budewa ${when}` : ""}. Kuna iya yin oda a nan; ma'aikata za su karba idan mun bude.`,
  closed: (b) => `Yi hakuri, ${b} ba sa karbar sabuwar oda yanzu. Don Allah ku tambayi daya daga cikin ma'aikata.`,
  minimum: (item, min) => `${item}: mafi karancin oda guda ${min} ne.`,
  teamWillPrice: (items) => `Ma'aikata za su turo muku farashin: ${items}.`,
  thanks: (note) => `Mun gode! ${note}`,
  quoteHeader: (ref) => `Ga farashinku (${ref}):`,
  quoteTotal: (total) => `*Jimilla: ${total}*`,
  replyYes: () => "Ku amsa da YES don yin wannan odar, ko ku fada min abin da za a canza.",
  noQuoteWaiting: () => "Babu farashin da ke jiran tabbatarwa. Ku fada min abin da kuke so, zan turo muku.",
  overLimitCustomer: (b, ref, total) => `Mun gode! Ma'aikatan ${b} za su tuntube ku ba da jimawa ba don kammala oda ${ref} (jimilla ${total}).`,
  payLine: (url, currency) =>
    currency === "NGN" ? `Ku biya ta intanet da kati, tura kudi ta banki ko USSD: ${url}` : `Ku biya ta intanet da ${wallet(currency)} ko kati: ${url}`,
  payReminder: (n, b, ref, total, how) =>
    [
      n === 1
        ? `Sannu! Karamar tunatarwa daga ${b}: odarku ${ref} (${total}) tana jiran biya.`
        : `Sannu kuma daga ${b}: har yanzu muna ajiye muku odarku ${ref} (${total}).`,
      how ?? "",
      n === 1 ? "Kun riga kun biya? Mun gode, don Allah ku yi watsi da wannan." : "Wannan ce tunatarwarmu ta karshe. Idan kun canza ra'ayi, ku amsa kawai ku sanar da mu.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  nextWalkInLink: () => "Ku biya da link din, sannan ku nuna QR code na rasit dinku idan kun zo karba.",
  nextWalkInCounter: (ref) => `Don Allah ku biya a wurin biya (counter), ku ba su lambar odarku, ${ref}.`,
  nextDeliveryLink: () => "Da zarar mai kawo kaya ya kama hanya, za mu turo muku link don ku bi diddigin kayanku.",
  nextReady: (b) => `Ma'aikatan ${b} za su sanar da ku idan ya shirya.`,
  nextContactDelivery: (b) => `Ma'aikatan ${b} za su tuntube ku ba da jimawa ba game da kawo kaya.`,
  nextTickets: (link, b) =>
    `${link ? "Ku biya da link din, tikitinku" : `Da zarar ${b} sun tabbatar da biyan ku, tikitinku`} za su zo nan a WhatsApp, QR code daya ga kowane mutum.`,
  confirmedInvoice: (ref, total, next) => `Mun gode! An tabbatar da oda ${ref}. Ga invoice dinku na ${total}. ${next}`,
  confirmedTotal: (ref, total, next) => `Mun gode! An tabbatar da oda ${ref} (jimilla ${total}). ${next}`,
  confirmedContact: (ref, total, b, withDelivery) =>
    `Mun gode! An tabbatar da oda ${ref} (jimilla ${total}). Ma'aikatan ${b} za su tuntube ku ba da jimawa ba game da biya${withDelivery ? " da kawo kaya" : ""}.`,
  paymentThanks: (ref, total, b) => `An karbi kudin oda ${ref} (${total}). Mun gode da kuka zabi ${b}!`,
  pickupAtTable: (table) => `Za mu kawo muku shi a ${table}.`,
  pickupWhenReady: () => "Za mu turo muku sako idan ya shirya don karba.",
  pickupShowQr: () => "Ku nuna QR code na wannan rasit idan kun zo karba.",
  pickupShowCode: (code) => `Ku nuna wannan sakon idan kun zo karba. Lambarku ita ce ${code}.`,
  hereIsReceipt: () => "Ga rasit dinku:",
  noProblem: () => "Ba matsala. Ku sanar da ni idan kuna bukatar wani abu.",
  cancelledQuote: (ref) => `Ba matsala, na soke farashi ${ref}. Ku turo sako kowane lokaci kuke son sabo.`,
  defaultHelp: (names) => `Zan iya ba ku farashin: ${names}. Ku fada min abin da kuke bukata da yawansa.`,
};

// Standard Swahili that reads naturally in Kenya, Tanzania and Uganda.
const sw: QuoteTexts = {
  ...en,
  fileSaved: (ref, on) =>
    on === "quote"
      ? `Tumepokea faili lako, asante. Limehifadhiwa pamoja na bei yako ${ref}. Jibu YES kuthibitisha oda, au niambie nibadilishe nini.`
      : on === "order"
        ? `Tumepokea faili lako, asante. Limehifadhiwa pamoja na oda yako ${ref} na timu italitumia. Kama ni kwa oda mpya, niambie unachohitaji na idadi.`
        : "Tumepokea faili lako, asante. Ungependa tufanye nini nalo, na ngapi?",
  fileGot: () => "Tumepokea faili lako, asante.",
  fileTooBig: (mb) => `Faili hilo ni kubwa mno kwangu kulihifadhi (zaidi ya MB ${mb}). Tafadhali tuma nakala ndogo, au kiungo chake (mfano Google Drive).`,
  fileWhich: (ref) => `Asante! Hii ni risiti ya malipo ya ${ref}, au ni muundo au picha ya oda yako?`,
  fileButtons: { payment: "Risiti ya malipo", order: "Muundo au picha" },
  notesSaved: (ref, notes, on) =>
    `Asante, nimeongeza hii kwenye ${on === "quote" ? "bei yako" : "oda yako"} ${ref}${notes ? `: ${notes}` : "."}${on === "quote" ? "\n\nJibu YES kuthibitisha oda, au niambie nibadilishe nini." : ""}`,
  askDetails: (ref, asks) =>
    `Kabla sijathibitisha ${ref}, tafadhali tuma:\n${asks.map((a) => `• ${a}`).join("\n")}\n\nUnaweza kuandika, kutuma ujumbe wa sauti, au picha au faili. Kisha jibu YES.`,
  voiceNotOnLine: () => "Samahani, siwezi kusikiliza ujumbe wa sauti kwenye laini hii. Tafadhali andika unachohitaji (mfano: A5 flyers 100).",
  voiceUnclear: () => "Samahani, sikusikia vizuri ujumbe huo wa sauti. Unaweza kuandika unachohitaji (mfano: A5 flyers 100)?",
  shareNumber: (b) => `WhatsApp yako inaficha namba yako ya simu. Gusa kitufe hapa chini uishiriki, ili ${b} waweze kukupigia kuhusu oda hii ikihitajika.`,
  numberSaved: (n) => `Asante, tumehifadhi namba yako (${n}) kwa oda zako.`,
  sendRequest: () => "Tafadhali tuma unachohitaji kwa maandishi au ujumbe wa sauti (mfano: A5 flyers 100).",
  stopReminders: () => "Sawa, sitakutumia tena vikumbusho vya bei. Tuma ujumbe wakati wowote ukitaka bei.",
  ratingAsk: (b, ref) => `Tulifanyaje kwenye oda yako ${ref}? Jibu lako litasaidia ${b} kuboresha huduma yao.`,
  orderAgainButton: "🔁 Agiza tena",
  lastTime: (items) => `Mara ya mwisho uliagiza: ${items}. Bonyeza *Agiza tena* kupata bei mpya ya vitu hivyo hivyo.`,
  noLastOrder: "Sioni oda yoyote uliyoweka awali. Niambie unachohitaji, nitakutumia bei.",
  someGone: (items) => `Baadhi ya vitu vya oda yako ya mwisho havipo tena kwenye orodha ya bei (${items}), kwa hiyo nimeviondoa.`,
  ratingButtons: { great: "😀 Vizuri sana", ok: "🙂 Sawa", bad: "🙁 Si vizuri" },
  ratingThanks: (stars, b) =>
    stars >= 5
      ? `Asante! 🙏 Tunafurahi kwamba umeridhika. Kama unamjua mtu atakayependa ${b}, tafadhali mpe namba yetu.`
      : stars >= 3
        ? "Asante kwa kutuambia. Kama kuna kitu tunaweza kurekebisha, jibu hapa tu."
        : `Samahani kwamba haikwenda vizuri. Nimeiarifu timu ya ${b}, mtu atawasiliana nawe kurekebisha.`,
  ratingAlready: "Asante, tayari tumepokea jibu lako kuhusu oda hii. 🙏",
  noPriceList: (b) => `Asante kwa kuwasiliana na ${b}! Orodha yetu ya bei bado haijawekwa mtandaoni, kwa hiyo mtu wa timu yetu atakujibu.`,
  didntCatch: () => "Samahani, sikuelewa vizuri. Unahitaji nini, na ngapi?",
  teamNotified: (b) => `Nimeiarifu timu ya ${b}. Mtu atakujibu hapa hivi karibuni.`,
  closedNow: (when) => `🕗 Tumefunga sasa${when ? `, tutafungua tena ${when}` : ""}. Unaweza kuagiza hapa; timu itaishughulikia tukifungua.`,
  closed: (b) => `Samahani, ${b} hawapokei oda mpya kwa sasa. Tafadhali muulize mtu wa timu yetu.`,
  minimum: (item, min) => `${item}: oda ya chini kabisa ni ${min}.`,
  teamWillPrice: (items) => `Timu itakutumia bei ya: ${items}.`,
  thanks: (note) => `Asante! ${note}`,
  quoteHeader: (ref) => `Hii ndiyo bei yako (${ref}):`,
  quoteTotal: (total) => `*Jumla: ${total}*`,
  replyYes: () => "Jibu YES kuweka oda hii, au niambie nibadilishe nini.",
  noQuoteWaiting: () => "Hakuna bei inayosubiri uthibitisho. Niambie unachotaka, nitakutumia.",
  overLimitCustomer: (b, ref, total) => `Asante! Timu ya ${b} itawasiliana nawe hivi karibuni kukamilisha oda ${ref} (jumla ${total}).`,
  payLine: (url, currency) =>
    currency === "NGN" ? `Lipa mtandaoni kwa kadi, uhamisho wa benki au USSD: ${url}` : `Lipa mtandaoni kwa ${wallet(currency)} au kadi: ${url}`,
  payReminder: (n, b, ref, total, how) =>
    [
      n === 1
        ? `Habari! Kikumbusho kidogo kutoka ${b}: oda yako ${ref} (${total}) inasubiri malipo.`
        : `Habari tena kutoka ${b}: bado tunakuwekea oda yako ${ref} (${total}).`,
      how ?? "",
      n === 1 ? "Umeshalipa? Asante, tafadhali puuza ujumbe huu." : "Hiki ndicho kikumbusho chetu cha mwisho. Ukibadilisha mawazo, jibu tu utujulishe.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  nextWalkInLink: () => "Lipa kwa kiungo hicho, kisha onyesha QR code ya risiti yako ukija kuchukua.",
  nextWalkInCounter: (ref) => `Tafadhali lipa kaunta na uwape namba ya oda yako, ${ref}.`,
  nextDeliveryLink: () => "Mletaji akishaanza safari, tutakutumia kiungo cha kufuatilia mzigo wako.",
  nextReady: (b) => `Timu ya ${b} itakujulisha ikiwa tayari.`,
  nextContactDelivery: (b) => `Timu ya ${b} itawasiliana nawe hivi karibuni kuhusu usafirishaji.`,
  nextTickets: (link, b) =>
    `${link ? "Lipa kwa kiungo hicho, na tiketi zako" : `${b} wakishathibitisha malipo yako, tiketi zako`} zitakuja hapa WhatsApp, QR code moja kwa kila mtu.`,
  confirmedInvoice: (ref, total, next) => `Asante! Oda ${ref} imethibitishwa. Hii ndiyo invoice yako ya ${total}. ${next}`,
  confirmedTotal: (ref, total, next) => `Asante! Oda ${ref} imethibitishwa (jumla ${total}). ${next}`,
  confirmedContact: (ref, total, b, withDelivery) =>
    `Asante! Oda ${ref} imethibitishwa (jumla ${total}). Timu ya ${b} itawasiliana nawe hivi karibuni kuhusu malipo${withDelivery ? " na usafirishaji" : ""}.`,
  paymentThanks: (ref, total, b) => `Malipo ya oda ${ref} (${total}) yamepokelewa. Asante kwa kuchagua ${b}!`,
  pickupAtTable: (table) => `Tutakuletea kwenye ${table}.`,
  pickupWhenReady: () => "Tutakutumia ujumbe ikiwa tayari kuchukuliwa.",
  pickupShowQr: () => "Onyesha QR code ya risiti hii ukija kuchukua.",
  pickupShowCode: (code) => `Onyesha ujumbe huu ukija kuchukua. Namba yako ni ${code}.`,
  hereIsReceipt: () => "Hii ndiyo risiti yako:",
  noProblem: () => "Hakuna shida. Nijulishe ukihitaji kitu kingine.",
  cancelledQuote: (ref) => `Sawa, nimefuta bei ${ref}. Tuma ujumbe wakati wowote ukitaka mpya.`,
  defaultHelp: (names) => `Ninaweza kukupa bei ya: ${names}. Niambie unachohitaji na idadi.`,
};

export const QUOTE_TEXTS: Record<Lang, QuoteTexts> = { en, fr, pcm, ha, sw };
