import type { SupabaseClient } from "@supabase/supabase-js";
import { formatNaira } from "../../core/money.js";
import type { Product, ProductContext, Reply } from "../../core/product.js";
import { fetchSheet as defaultFetchSheet, parseCsv, sheetCsvUrl } from "../../core/sheets.js";
import type { IncomingMessage } from "../../core/whatsapp/types.js";
import {
  DRAFT_IMAGE_TYPES,
  MAX_DRAFT_IMAGE_BYTES,
  MAX_DRAFT_TEXT,
  draftToCsv,
  fitDraftCsv,
  type DraftImage,
  type DraftImageType,
  type PriceListDrafter,
} from "./drafter.js";
import { TEMPLATE_CSV_URL, TEMPLATE_SHEET_URL, priceListCsv, readPriceList, type PriceListItem } from "./pricelist.js";
import { PHARMACY_WARNING, looksLikePharmacy, prescriptionNote } from "./prescription.js";
import { SHEET_LINK, type SheetSync } from "./sheet-sync.js";
import { CONNECT_NUMBER_NOTE, FRESH_NUMBER_NOTE, NEW_SIM_STEPS, connectSteps, type createNumberCollector } from "./numbers.js";
import { lagosToday } from "./monthly.js";
import { CODE_WORDS, codeKept, findCode, mentionsCode, type SignupCode } from "./signup-codes.js";
import { starterList } from "./starter-lists.js";
import { yarnOgaAnswer } from "./yarnoga-faq.js";
import type { PlanStore } from "./plan.js";
import { asksAboutPlans, asksForWalkthrough, leavesDemo, planFacts, planList, readPlans, type SupportWriter } from "./support.js";
import type { SetupStore } from "./store.js";
import { QUOTE_CHOICE, welcomeAsk } from "./welcome.js";

// Sign-up by WhatsApp on the yarnOga quotes number. That number runs the demo
// shop; a business owner who sends "sign up" is instead walked through:
//
// 1. business name, 2. what they sell, 3. a referral code if they have one,
// 4. their prices: typed, as a voice note, as a photo of their price list or
// as a CSV file. For common trades (a barber, a salon, a bakery, ...) the bot
// first offers a starter list with typical prices (starter-lists.ts) that the
// owner can keep, change or replace. The AI drafts the
// price list (drafter.ts, as on the setup screen) and the bot shows it back.
// The owner corrects it in the chat or replies YES. Only then is the business
// created, on the Free plan and switched off until its own number is
// connected, so prices still only reach customers once the owner has
// confirmed them.
//
// The next question repeats the name with a Change name button, so a wrong
// name can be put right before the business is created. Demo shop buttons
// tapped part way through ("Get a quote", "Talk to someone") are never taken
// as answers: "talk to someone" goes to the yarnOga team, the rest ask again.
//
// Afterwards the owner can send "try" to chat with their own bot as a
// customer (test orders are not saved) and "prices" to change the list.
//
// Someone who isn't signed up and says hi meets yarnOga first, not the demo
// shop: what it does for a business, and "what do you sell?". Their answer
// gets a short pitch in their own words, with Sign up free and See it as a
// customer (the demo shop). The answer is kept, so sign-up skips that question.
// "Okay" to the intro starts the sign-up. Asking to see it as a customer, at
// the intro or part way through signing up, opens the demo shop.
// Two messages in a row the bot can't use get the sign-up message instead of
// another guess, at most once a day. Questions about yarnOga itself ("who are
// you?", "is this a bot?", "is it free?") get a fixed answer (yarnoga-faq.ts)
// instead of the demo shop's guess. All kept in memory: a restart only means
// a visitor may see the intro again.
//
// With support on, the number is yarnOga customer support first (support.ts):
// questions about features get an AI answer from facts written in code,
// questions about plans get the prices from the database, and "book a
// walkthrough" asks for a day and time and tells the yarnOga team. A visitor
// only meets the Demo Shop when they ask to try it (or start ordering), and
// "exit demo" brings them back. Whether someone is in the demo is kept in
// memory, like the rest of a visitor's state.
//
// With signUpToContinue on, a visitor trying the demo shop is asked to sign up
// right after choosing delivery or pickup, before the order is placed. Once
// they've signed up, YES finishes the demo order and shows its invoice.

export type SignupStep = "name" | "about" | "referral" | "prices" | "done";

export interface Signup {
  waId: string;
  step: SignupStep;
  businessName: string | null;
  description: string | null;
  /** A promo or referral code given at sign-up, used on the business's first upgrade. */
  referralCode: string | null;
  /** The drafted price list waiting for YES, in the setup screen's CSV format. */
  draftCsv: string | null;
  businessId: string | null;
  trying: boolean;
  aiDay: string | null;
  aiUsed: number;
  /** The Google Sheet the draft came from, kept in step once saved (sheet-sync.ts). */
  sheetUrl?: string | null;
}

export interface SignupStore {
  get(waId: string): Promise<Signup | null>;
  /** Creates or updates the sign-up for this number. */
  save(waId: string, change: Partial<Omit<Signup, "waId">> & { signedUpAt?: Date }): Promise<void>;
  remove(waId: string): Promise<void>;
  /** How many businesses have signed up by chat since this time. */
  signedUpSince(since: Date): Promise<number>;
  /** The promo and referral codes switched on for quote plans and not past their end date. */
  activeCodes(): Promise<SignupCode[]>;
  /** Puts a code on a signed-up business that has none yet, for its first upgrade. */
  saveBusinessCode(businessId: string, code: string): Promise<void>;
  /** Adds the business on the Free plan, switched off, with this number for order alerts. Returns its id. */
  createBusiness(b: { name: string; description: string | null; orderPrefix: string; ownerWaId: string; referralCode: string | null }): Promise<string>;
}

export interface ChatSignupOptions {
  /** Phone number ID of the yarnOga quotes number. Messages to other numbers pass straight through. */
  numberId: string;
  store: SignupStore;
  setup: Pick<SetupStore, "priceList" | "replacePriceList">;
  drafter: PriceListDrafter;
  /** The owner's own bot for "try", with test orders kept in memory. */
  tryBot?: (businessId: string, ownerWaId: string) => Promise<Product | null>;
  /** Keeps saved price lists in step with the owner's Google Sheet. Off when not given. */
  sheets?: Pick<SheetSync, "remember" | "ownerCommand">;
  /** Gets a WhatsApp message for each new sign-up (the yarnOga team). */
  alertWaId?: string;
  /** Asks a new owner for their email for setup tips; null when not to ask. Off when not given. */
  askEmail?: (a: { waId: string; businessId: string }) => Promise<string | null>;
  /** QUOTE_NUMBER_QUEUE: new owners are asked for a new SIM's number, which goes on the staff queue. */
  numbers?: ReturnType<typeof createNumberCollector>;
  /** The business's own link to connect its number with Facebook (/signup). Off when not given. */
  connectLink?: (businessId: string) => string;
  /** The chat in the owner app's inbox, for the button on alerts to the yarnOga team. */
  chatLink?: (contactId: string) => Promise<string | undefined>;
  /** QUOTE_DEMO_SIGNUP_GATE: demo visitors sign up after the delivery question to finish their order. */
  signUpToContinue?: boolean;
  /** yarnOga customer support (support.ts). Off when not given: visitors' questions go to the demo shop. */
  support?: { writer: SupportWriter; plans: Pick<PlanStore, "plan" | "paidPlans" | "addons" | "guestPackages"> };
  now?: () => Date;
  fetchSheet?: (link: string) => Promise<string>;
  log?: Pick<Console, "error">;
}

/** AI drafts plus test replies one person can use in a day. */
export const AI_PER_PERSON_PER_DAY = 30;
/** AI drafts across everyone in a day, so the AI bill can't run away. */
export const DRAFTS_PER_DAY = 200;
/** New businesses by chat in a day; more are passed to the yarnOga team. */
export const SIGNUPS_PER_DAY = 30;
const MAX_CSV_BYTES = 1024 * 1024;
const PREVIEW_ITEMS = 40;

const SIGN_UP = /\b(sign\s*-?\s*up|register|get started|onboard)\b/i;
const CANCEL = /^(cancel|stop|quit)[.!]*$/i;
const YES = /^(yes|yeah|yep|ok|okay|save|save it|confirm|correct)[.!]*$/i;
const TRY = /^(try|try it|test|test it|try my bot)[.!]*$/i;
const DONE_TRYING = /^(done|stop|exit|end|finish)[.!]*$/i;
const PRICES = /^(prices|price list|my prices|change prices|update prices)[.!]*$/i;
const NO_CODE = /^(no|nope|none|nah|skip|no code|i don'?t have (one|a code|any))[.!]*$/i;

const ASK_REFERRAL = "Do you have a referral code? Send it now, or send *no* to carry on.";

const ASK_PRICES =
  "Now your prices. Type them, send a voice note, or send a photo of your price list, for example:\n" +
  "_Cupcakes ₦600 each, box of 6 for ₦3,500. Birthday cakes from ₦25,000, minimum 2 boxes._\n\n" +
  `Have them in a spreadsheet? Send the CSV file or your Google Sheet link (shared as "Anyone with the link"). Templates: ${TEMPLATE_SHEET_URL} or ${TEMPLATE_CSV_URL}`;

const SEND_PRICES_ANOTHER_WAY =
  "I can't read that here. Please send a *photo* of your price list, a voice note, or type each item with its price, for example _Polo shirt 15k, Shoes 30k_.";

export function withChatSignup(next: Product, opts: ChatSignupOptions): Product {
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? console;
  const fetchSheet = opts.fetchSheet ?? defaultFetchSheet;
  const drafts = { day: "", count: 0 };
  const tryBots = new Map<string, Product>();
  // Visitors asked to sign up with a demo order waiting. Kept in memory: after
  // a restart their YES simply places the demo order.
  const waiting = new Set<string>();
  const visitors = new Map<string, Visitor>();
  // When each sign-up started, so a "sign up" sent straight after another
  // (or after an "okay" that already started it) doesn't ask the name twice.
  const started = new Map<string, number>();
  const visitor = (waId: string): Visitor => {
    let v = visitors.get(waId);
    if (!v) visitors.set(waId, (v = { askedSells: false, sells: null, unclear: 0, nudgedOn: null, setUpAskedOn: null, connectHelpOn: null, stuckOn: null, demo: false, walkthroughOn: null, awaitingTime: false }));
    return v;
  };
  // "Set it up for me" only shows when there's someone to tell.
  // With support on, the third button books a walkthrough; "set it up for me" is still offered in words.
  const guestButtons =
    opts.support && opts.alertWaId
      ? [SIGN_UP_BUTTON, WALKTHROUGH_BUTTON, DEMO_BUTTON]
      : opts.alertWaId
        ? [...GUEST_BUTTONS, SET_UP_BUTTON]
        : GUEST_BUTTONS;

  return {
    name: next.name,
    async handle(msg, ctx) {
      if (msg.businessNumberId !== opts.numberId) return next.handle(msg, ctx);
      const text = (msg.text ?? "").trim();

      let signup: Signup | null;
      try {
        signup = await opts.store.get(msg.from);
      } catch (err) {
        // Most likely migration 0039 hasn't been run yet: the demo shop carries on.
        log.error("Could not read the chat sign-up:", err);
        return next.handle(msg, ctx);
      }

      if (signup?.trying) return tryReply(signup, msg, ctx, text);
      if (opts.alertWaId && !signup?.businessId && SET_UP_FOR_ME.test(text)) return setUpForMe(msg, signup);
      if (opts.support && opts.alertWaId) {
        if (asksForWalkthrough(text)) return bookWalkthrough(msg, ctx, signup);
        const v = visitors.get(msg.from);
        if (v?.awaitingTime) {
          v.awaitingTime = false;
          if (looksLikeTime(msg, text)) return walkthroughTime(msg, ctx, signup);
        }
      }

      if (!signup || signup.step === "done") {
        if (signup?.businessId) {
          const sheetReply = opts.sheets ? await opts.sheets.ownerCommand(signup.businessId, msg) : null;
          if (sheetReply) return sheetReply;
          const owner = { businessId: signup.businessId, businessName: signup.businessName ?? "your business", ownerWaId: msg.from };
          const numberReply = opts.numbers ? await opts.numbers.received(owner, text) : null;
          if (numberReply) return numberReply;
          if (asksToConnect(text)) return connectHelp(msg, ctx, signup);
          if (SIGN_UP.test(text)) return { text: `You've already signed up as *${signup.businessName}*.\n\n${AFTER}` };
          const code = await lateCode(signup, msg.from, text);
          if (code) return { text: `${codeKept(code)}\n\n${AFTER}` };
          if (wantsToTry(text)) return startTrying(signup, msg);
          const which = opts.connectLink ? whichWhatsApp(text) : null;
          if (which) {
            const link = opts.connectLink!(signup.businessId);
            return { text: which === "regular" ? regularWhatsApp(link) : connectAnswer(link) };
          }
          if (TALK_TO_SOMEONE.test(plainWords(text))) {
            const handOff = await toTeam(msg, ctx, signup, "They asked to talk to someone");
            if (handOff) return handOff;
          }
          if (PRICES.test(text) || looksLikePrices(msg, text)) {
            const current = await opts.setup.priceList(signup.businessId);
            const draftCsv = current.length ? priceListCsv(current) : null;
            await opts.store.save(msg.from, { step: "prices", draftCsv });
            // "Shirts 20k vintage 16k": the new prices go straight into the list, shown back for YES.
            if (!PRICES.test(text)) return pricesStep({ ...signup, step: "prices", draftCsv }, msg, ctx, text);
            return { text: current.length ? `Tell me what to change, or send your whole new list.\n\n${preview(current)}` : ASK_PRICES };
          }
        }
        if (!signup?.businessId && asksToConnect(text)) return connectHelp(msg, ctx, signup);
        if (SIGN_UP.test(text)) return startSignup(msg.from);
        const guest = !signup?.businessId;
        const inDemo = Boolean(opts.support) && guest && visitor(msg.from).demo;
        if (inDemo && leavesDemo(text)) {
          Object.assign(visitor(msg.from), { demo: false, unclear: 0 });
          waiting.delete(msg.from);
          return { text: "", buttons: { body: BACK_FROM_DEMO, buttons: guestButtons } };
        }
        if (!inDemo && opts.support && asksAboutPlans(text)) {
          const plans = await plansMessage();
          if (plans) return { text: plans };
        }
        const answer = inDemo ? null : yarnOgaAnswer(text);
        if (answer) {
          if (signup?.businessId) return { text: answer };
          const v = visitor(msg.from);
          v.unclear = 0;
          return { text: "", buttons: { body: v.askedSells ? `${answer}\n\nWhat do you sell?` : answer, buttons: guestButtons } };
        }
        const gate = opts.signUpToContinue && !signup?.businessId;
        if (gate && waiting.has(msg.from) && YES.test(text)) return { text: "", buttons: { body: SIGN_UP_FIRST, buttons: [SIGN_UP_BUTTON] } };
        const ask = welcomeAsk(text);
        if (!inDemo) {
          if (guest && AS_CUSTOMER.test(text)) return showDemo(msg, ctx);
          if (guest && (ask === "greeting" || wantsToKnowMore(text))) {
            visitor(msg.from).askedSells = true;
            return intro(msg.contactName, guestButtons, Boolean(opts.support));
          }
          if (guest && visitor(msg.from).askedSells) {
            if (GO_AHEAD.test(text.toLowerCase().replace(/[.!]+$/, ""))) return startSignup(msg.from);
            const answer = whatTheySell(msg, text);
            if (answer) {
              Object.assign(visitor(msg.from), { askedSells: false, sells: answer, unclear: 0 });
              return pitch(answer, guestButtons);
            }
            if (answer === null) return unclear(msg.from) ?? { text: ASK_SELLS_AGAIN, stage: "unclear" };
            visitor(msg.from).askedSells = false;
          }
          if (opts.support && signup?.businessId && (ask === "greeting" || ask === "help")) return ownerWelcome(msg.contactName, signup.businessName);
          if (opts.support) {
            const helped = await supportReply(msg, ctx, signup, text);
            if (helped) return helped;
          }
        }

        const reply = await next.handle(msg, ctx);
        if (gate && reply?.stage === "delivery_chosen") {
          waiting.add(msg.from);
          return askToSignUp(reply);
        }
        if (signup?.businessId && reply) {
          if (reply.stage !== "unclear") visitor(msg.from).unclear = 0;
          else {
            // Two in a row: what they can do here. Two more: a person.
            const v = visitor(msg.from);
            if (++v.unclear === 2) return { text: OWNER_HELP };
            if (v.unclear >= 4) {
              const handOff = await toTeam(msg, ctx, signup, "The bot couldn't answer four messages in a row");
              if (handOff) return handOff;
            }
          }
        }
        if (guest && reply) {
          if (reply.stage !== "unclear") visitor(msg.from).unclear = 0;
          else if (ctx.history.length === 0) {
            visitor(msg.from).askedSells = true;
            return intro(msg.contactName, guestButtons);
          } else {
            const nudge = unclear(msg.from);
            if (nudge) return nudge;
          }
        }
        const welcome = ask === "greeting" || ask === "help";
        if (signup?.businessId && welcome && reply) return withoutStage(addNote(reply, AFTER));
        if (signup || (ctx.history.length > 0 && !welcome)) return reply && withoutStage(reply);
        if (!reply) return { text: INVITE };
        const invited = withoutStage(addNote(reply, INVITE));
        if (invited.buttons && invited.buttons.buttons.length < 3) {
          invited.buttons.buttons = [...invited.buttons.buttons, { id: "sign up", title: "Get my own bot" }];
        }
        return invited;
      }

      if (!signup.businessId && AS_CUSTOMER.test(text)) {
        // Their sign-up stops here; what they sell is kept for when they come back to it.
        await opts.store.remove(msg.from);
        started.delete(msg.from);
        visitor(msg.from).sells = signup.description;
        return showDemo(msg, ctx);
      }

      if (TALK_TO_SOMEONE.test(plainWords(text)) && !signup.businessId) {
        const handOff = await toTeam(msg, ctx, signup, "They asked to talk to someone while signing up");
        if (handOff) return handOff;
      }

      if (CANCEL.test(text)) {
        if (signup.businessId) {
          await opts.store.save(msg.from, { step: "done", draftCsv: null });
          return { text: "Okay, I've kept your price list as it was." };
        }
        await opts.store.remove(msg.from);
        return { text: "Okay, I've stopped the sign-up. Send *sign up* any time to start again." };
      }

      if (!signup.businessId && signup.step !== "prices") {
        if (CHANGE_NAME.test(plainWords(text))) {
          await opts.store.save(msg.from, { step: "name", businessName: null });
          return { text: "No problem. What's your business called?" };
        }
        if (isMenuChoice(text)) return { text: `${MENU_CHOICE}\n\n${askAgain(signup)}` };
      }

      switch (signup.step) {
        case "name": {
          const name = text.replace(/\s+/g, " ");
          if (SIGN_UP.test(name)) {
            // A second "sign up" sent while the first was being answered.
            if (now().getTime() - (started.get(msg.from) ?? 0) < REPEAT_MS) return null;
            return { text: "What's your business called?" };
          }
          if (name.length < 2 || name.length > 80 || FILLER.test(plainWords(name))) return { text: "Please type your business name (80 letters at most)." };
          if (signup.description) {
            // They told us what they sell before signing up.
            await opts.store.save(msg.from, { step: "referral", businessName: name });
            started.delete(msg.from);
            const thanks = `${nameIs(name)}\n\n`;
            return withChangeName(looksLikePharmacy(name, signup.description) ? `${thanks}${PHARMACY_WARNING}\n\n${ASK_REFERRAL}` : `${thanks}${ASK_REFERRAL}`);
          }
          await opts.store.save(msg.from, { step: "about", businessName: name });
          started.delete(msg.from);
          return withChangeName(`${nameIs(name)}\n\n${askAbout(name)}`);
        }
        case "about": {
          // "I don't know what you're doing... what we do is that we sell turkey and bread" is "turkey and bread".
          const about = (tradeFrom(text) ?? text).replace(/\s+/g, " ");
          if (!about) return { text: "In a few words, what do you sell?" };
          if (!isTrade(about)) return { text: askAbout(signup.businessName) };
          if (about.length > 120) return { text: "Please keep that short, a few words is enough (120 letters at most)." };
          await opts.store.save(msg.from, { step: "referral", description: about });
          return { text: looksLikePharmacy(signup.businessName, about) ? `${PHARMACY_WARNING}\n\n${ASK_REFERRAL}` : ASK_REFERRAL };
        }
        case "referral": {
          if (NO_CODE.test(text)) return askPrices(signup, msg.from, "");
          const found = findCode(text, await opts.store.activeCodes());
          if (found) return askPrices(signup, msg.from, codeKept(found), found.code);
          // "I cut hair" or "low cut" is an answer to something else; "my code is X" isn't.
          if (/\s/.test(text) && !CODE_WORDS.test(text)) return askPrices(signup, msg.from, "That doesn't look like a referral code, so let's carry on without one.");
          return { text: `I can't find the code *${text}*. Check the spelling and send it again, or send *no* to carry on without one.` };
        }
        default:
          return pricesStep(signup, msg, ctx, text);
      }
    },
  };

  async function pricesStep(signup: Signup, msg: IncomingMessage, ctx: ProductContext, text: string): Promise<Reply> {
    if (YES.test(text) && signup.draftCsv) return confirm(signup, msg.from, msg, ctx);

    const code = await lateCode(signup, msg.from, text);
    if (code) {
      return { text: `${codeKept(code)}\n\n${signup.draftCsv ? "Back to your price list: reply *YES* to save it, or tell me what to change." : ASK_PRICES}` };
    }

    // Put right what they sell while the starter list we guessed is still untouched.
    const said = tradeFrom(text);
    if (said && !/\d/.test(text) && !signup.businessId && signup.draftCsv === starterList(signup.businessName, signup.description)?.csv) {
      await opts.store.save(msg.from, { description: said });
      return askPrices({ ...signup, description: said }, msg.from, `Thanks, I've changed what you sell to *${said}*.`, signup.referralCode);
    }

    const sheetLink = text.match(SHEET_LINK)?.[0];
    if (sheetLink && sheetCsvUrl(sheetLink)) {
      try {
        return await showDraft(msg.from, await fetchSheet(sheetLink), [], sheetLink);
      } catch (err) {
        return { text: `I couldn't open that Google Sheet: ${err instanceof Error ? err.message : String(err)}.` };
      }
    }

    if (msg.type === "document" && msg.mediaId) {
      const file = await ctx.downloadMedia(msg.mediaId);
      const csv = await csvFrom(file);
      if (typeof csv !== "string") return csv;
      return showDraft(msg.from, csv, []);
    }

    // A starter list we suggested isn't theirs yet: a photo replaces it, and
    // typed words either change it or replace it with their own list.
    const starter = signup.draftCsv !== null && signup.draftCsv === starterList(signup.businessName, signup.description)?.csv;
    const soFar = starter ? null : signup.draftCsv;

    let images: DraftImage[] = [];
    let ownerText: string | null = text;
    if (msg.type === "image" && msg.mediaId) {
      const file = await ctx.downloadMedia(msg.mediaId);
      const type = file.mimeType.toLowerCase();
      if (!(DRAFT_IMAGE_TYPES as readonly string[]).includes(type) || file.data.size > MAX_DRAFT_IMAGE_BYTES) {
        return { text: "I couldn't read that picture. Please send a clear photo or screenshot of your price list (under 3.5 MB)." };
      }
      images = [{ mediaType: type as DraftImageType, data: Buffer.from(await file.data.arrayBuffer()).toString("base64") }];
      ownerText = null;
    } else if (!text) {
      if (msg.type === "audio") return { text: "Sorry, I couldn't make out that voice note. Could you type your prices instead?" };
      return { text: msg.type === "text" ? ASK_PRICES : SEND_PRICES_ANOTHER_WAY };
    }
    if (text.length > MAX_DRAFT_TEXT) return { text: "That's a long list. Please send it in parts, or as a photo or CSV file." };

    if (!(await useAi(signup, msg.from, true))) {
      return { text: "I've read as many price lists as I can for today. Please try again tomorrow, or send your list as a CSV file." };
    }
    const caption = (msg.caption ?? "").trim();
    const request = [
      starter && !images.length
        ? `A starter price list we suggested:\n${signup.draftCsv}\nIf the owner asks for changes to it (a new price, an item to add or remove), apply them and keep the rest. If they send their own list instead, use only theirs.`
        : soFar
          ? `The price list so far:\n${soFar}`
          : "",
      images.length ? [soFar ? "Add what's in the photo to it." : "", caption].filter(Boolean).join(" ") : signup.draftCsv ? `The owner's changes: ${text}` : text,
    ]
      .filter(Boolean)
      .join("\n\n");
    let draft;
    try {
      draft = await opts.drafter.draft({ businessName: signup.businessName ?? "the business", description: signup.description, text: request, images });
    } catch (err) {
      log.error("Chat sign-up price list draft failed:", err);
      return { text: "Sorry, I couldn't read that just now. Please try again in a minute." };
    }
    // Typed or spoken prices are checked word for word against what the owner
    // sent (and the list so far); prices read from a photo can't be.
    const { csv, droppedPrices } = draftToCsv(draft, ownerText === null ? null : request);
    const flags = [
      draft.notes ?? "",
      droppedPrices ? `I left ${droppedPrices} price${droppedPrices === 1 ? "" : "s"} empty because I couldn't find ${droppedPrices === 1 ? "it" : "them"} in what you sent. Tell me the price, or leave it for you to price by hand.` : "",
    ].filter(Boolean);
    return showDraft(msg.from, csv, flags);
  }

  async function showDraft(waId: string, csv: string, flags: string[], sheetUrl: string | null = null): Promise<Reply> {
    const table = parseCsv(csv);
    const { items, problems } = readPriceList(table);
    // Headings only: nothing was found, which is a question for the owner, not a list to fix.
    if (!items.length && (!problems.length || table.length <= 1)) {
      return { text: flags[0] || "I didn't find any products or prices in that. Send each item with its price, for example _Polo shirt 15k_, or a clearer photo." };
    }
    await opts.store.save(waId, { draftCsv: csv, ...(opts.sheets ? { sheetUrl } : {}) });
    if (problems.length) {
      const list = problems.slice(0, 5).map((p) => `• ${p.message}`).join("\n");
      return { text: `A few things need fixing before I can save this:\n${list}\n\nTell me the corrections, or send the list again.` };
    }
    const prescription = prescriptionNote(items.map((i) => (i.option === "Standard" ? i.product : `${i.product}, ${i.option}`)));
    if (prescription) flags = [...flags, prescription];
    return {
      text: [
        preview(items),
        ...(flags.length ? ["", ...flags] : []),
        "",
        "Please check every price. Reply *YES* to save it, or tell me what to change (you can also send another photo).",
      ].join("\n"),
    };
  }

  async function confirm(signup: Signup, waId: string, msg: IncomingMessage, ctx: ProductContext): Promise<Reply> {
    const { items, problems } = readPriceList(parseCsv(fitDraftCsv(signup.draftCsv!)));
    if (problems.length || !items.length) {
      // Saying YES to a list that can't be saved twice in a day: a person helps instead.
      const v = visitor(waId);
      const today = now().toISOString().slice(0, 10);
      if (v.stuckOn === today) {
        const handOff = await toTeam(msg, ctx, signup, "Their price list can't be saved and they've said YES twice");
        if (handOff) return handOff;
      }
      v.stuckOn = today;
      const list = problems.slice(0, 5).map((p) => `• ${p.message}`).join("\n");
      return {
        text: `That list still needs fixing${list ? `:\n${list}` : "."}\n\nSend your prices again, one item per line, for example _Polo shirt 15k_.`,
      };
    }

    if (signup.businessId) {
      await opts.setup.replacePriceList(signup.businessId, items);
      if (opts.sheets) await opts.sheets.remember(signup.businessId, signup.sheetUrl ?? null);
      await opts.store.save(waId, { step: "done", draftCsv: null });
      return { text: `Saved. ${signup.businessName}'s bot quotes from the new prices from now on.\n\n${AFTER}` };
    }

    const today = new Date(now());
    today.setUTCHours(0, 0, 0, 0);
    if ((await opts.store.signedUpSince(today)) >= SIGNUPS_PER_DAY) {
      return {
        text: "Thanks! We've had a lot of sign-ups today, so the yarnOga team will message you to finish setting up. Your price list is kept.",
        ...alert(`Sign-up waiting (daily limit reached): ${signup.businessName} (${signup.description}), +${waId}, ${items.length} items. Their list is saved in quote_signups.`),
      };
    }

    const businessId = await opts.store.createBusiness({
      name: signup.businessName!,
      description: signup.description,
      orderPrefix: orderPrefix(signup.businessName!),
      ownerWaId: waId,
      referralCode: signup.referralCode,
    });
    await opts.store.save(waId, { businessId });
    await opts.setup.replacePriceList(businessId, items);
    if (opts.sheets && signup.sheetUrl) await opts.sheets.remember(businessId, signup.sheetUrl);
    await opts.store.save(waId, { step: "done", draftCsv: null, signedUpAt: now() });
    if (opts.numbers) await opts.numbers.opened(businessId);
    const demoOrder = waiting.delete(waId);
    const emailAsk = opts.askEmail ? await opts.askEmail({ waId, businessId }) : null;
    return {
      text: [
        `Done! *${signup.businessName}* is set up on the yarnOga Free plan.`,
        ...(opts.sheets && signup.sheetUrl ? ["", "I'll check your Google Sheet every day and tell you when your prices change there."] : []),
        "",
        AFTER,
        "",
        opts.connectLink
          ? connectSteps(opts.connectLink(businessId), Boolean(opts.numbers))
          : opts.numbers
          ? NEW_SIM_STEPS
          : "Last step: your customers need your WhatsApp number to reach the bot. The yarnOga team will message you shortly to connect it.",
        ...(demoOrder ? ["", "Your demo order is still here: send *yes* to finish it and see the invoice your customers get."] : []),
        ...(emailAsk ? ["", emailAsk] : []),
      ].join("\n"),
      ...alert(
        `New quote bot sign-up: ${signup.businessName} (${signup.description}), +${waId}, ${items.length} items${signup.referralCode ? `, code ${signup.referralCode}` : ""}. ` +
          (opts.connectLink
            ? "It's switched off until they connect a number with Facebook (it then goes live by itself)" +
              (opts.numbers ? " or send a new SIM's number for /quote-setup/numbers." : ".")
            : opts.numbers
            ? "It's switched off until their new number is connected. They've been asked for it, and it will show on /quote-setup/numbers."
            : "It's switched off until their number is connected: add its Phone number ID on /quote-setup and switch it on."),
      ),
    };
  }

  async function startTrying(signup: Signup, msg: IncomingMessage): Promise<Reply> {
    const bot = opts.tryBot ? await opts.tryBot(signup.businessId!, msg.from) : null;
    if (!bot) return { text: "Trying your bot isn't available just now. The yarnOga team will show you once your number is connected." };
    tryBots.set(msg.from, bot);
    await opts.store.save(msg.from, { trying: true });
    return {
      text: `You're now chatting with *${signup.businessName}*'s bot, as your customers will. Ask for a quote for something on your price list. Test orders aren't saved, and the order alerts come to you.\n\nSend *done* to stop.`,
    };
  }

  async function tryReply(signup: Signup, msg: IncomingMessage, ctx: ProductContext, text: string): Promise<Reply | null> {
    if (DONE_TRYING.test(text) || !signup.businessId) {
      tryBots.delete(msg.from);
      await opts.store.save(msg.from, { trying: false });
      return { text: `You're back with yarnOga.\n\n${AFTER}` };
    }
    if (!(await useAi(signup, msg.from, false))) {
      return { text: "That's all the test messages for today. Send *done* to stop, and try again tomorrow." };
    }
    let bot = tryBots.get(msg.from);
    if (!bot) {
      bot = (await opts.tryBot?.(signup.businessId, msg.from)) ?? undefined;
      if (!bot) return { text: "Trying your bot isn't available just now. Send *done* to stop." };
      tryBots.set(msg.from, bot);
    }
    return bot.handle(msg, ctx);
  }

  async function startSignup(waId: string): Promise<Reply> {
    const sells = visitors.get(waId)?.sells ?? null;
    visitors.delete(waId);
    started.set(waId, now().getTime());
    await opts.store.save(waId, { step: "name", businessName: null, description: sells, referralCode: null, draftCsv: null, trying: false });
    return {
      text:
        "Let's set up your WhatsApp quote bot. It takes a few minutes, and you can send *cancel* any time.\n\n" +
        (opts.connectLink ? `${CONNECT_NUMBER_NOTE}\n\n` : opts.numbers ? `${FRESH_NUMBER_NOTE}\n\n` : "") +
        "First, what's your business called?",
    };
  }

  async function showDemo(msg: IncomingMessage, ctx: ProductContext, first: IncomingMessage = { ...msg, text: "hi" }): Promise<Reply> {
    Object.assign(visitor(msg.from), { askedSells: false, unclear: 0, demo: Boolean(opts.support) });
    const note = opts.support ? `${DEMO_NOTE} ${DEMO_EXIT}` : DEMO_NOTE;
    const shop = await next.handle(first, ctx);
    return shop ? withoutStage(addNote(shop, note, true)) : { text: note };
  }

  /** The plans with prices from the quote_plans table, or null when they can't be read. */
  async function plansMessage(): Promise<string | null> {
    const plans = await readPlans(opts.support!.plans, log);
    return plans && (plans.free || plans.paid.length) ? planList(plans.free, plans.paid, plans.addons, plans.guestPackages) : null;
  }

  /**
   * yarnOga support's answer to a question the code above didn't catch. Null
   * hands the message on as before: to the demo shop, and for an owner to the
   * help on what they can send.
   */
  async function supportReply(msg: IncomingMessage, ctx: ProductContext, signup: Signup | null, text: string): Promise<Reply | null> {
    if (!text || (msg.type !== "text" && msg.type !== "audio" && msg.type !== "interactive")) return null;
    const guest = !signup?.businessId;
    if (guest && TALK_TO_SOMEONE.test(plainWords(text))) {
      const handOff = await toTeam(msg, ctx, signup, "They asked to talk to someone");
      if (handOff) return handOff;
    }
    if (!signup && !(await guestAi(msg.from))) return null;
    if (signup && !(await useAi(signup, msg.from, false))) return null;
    const plans = await readPlans(opts.support!.plans, log);
    const reply = await opts.support!.writer.answer({
      question: text,
      history: ctx.history,
      plans: plans ? planFacts(plans.free, plans.paid) : "Free, Starter, Pro, Growth and Enterprise",
      businessName: signup?.businessId ? signup.businessName : null,
    });
    if (!reply) return null;
    const v = visitor(msg.from);
    switch (reply.kind) {
      case "answer":
        v.unclear = 0;
        return { text: reply.text };
      case "plans": {
        v.unclear = 0;
        const list = plans && (plans.free || plans.paid.length) ? planList(plans.free, plans.paid, plans.addons, plans.guestPackages) : null;
        return list ? { text: list } : null;
      }
      case "demo":
        return guest ? showDemo(msg, ctx, msg) : null;
      default:
        return guest ? (unclear(msg.from) ?? { text: SUPPORT_UNCLEAR, stage: "unclear" }) : null;
    }
  }

  /** A visitor who hasn't started signing up gets the same AI allowance a day, counted in memory. */
  async function guestAi(waId: string): Promise<boolean> {
    const v = visitor(waId);
    const today = now().toISOString().slice(0, 10);
    if (v.aiDay !== today) Object.assign(v, { aiDay: today, aiUsed: 0 });
    if ((v.aiUsed ?? 0) >= AI_PER_PERSON_PER_DAY) return false;
    v.aiUsed = (v.aiUsed ?? 0) + 1;
    return true;
  }

  /** "Book a 20-minute walkthrough": asks for a day and time, and tells the yarnOga team. Once a day per person. */
  async function bookWalkthrough(msg: IncomingMessage, ctx: ProductContext, signup: Signup | null): Promise<Reply> {
    const v = visitor(msg.from);
    const today = now().toISOString().slice(0, 10);
    v.awaitingTime = true;
    v.askedSells = false;
    if (v.walkthroughOn === today) return { text: WALKTHROUGH_AGAIN };
    v.walkthroughOn = today;
    return {
      text: WALKTHROUGH_ASK,
      notify: [await teamNotice(msg, ctx, signup, `Walkthrough request on the quotes line: ${who(msg, signup, v)}. They said: "${lastWords(msg)}"\n\nI've asked them for a day and time and will send it when they reply.`)],
    };
  }

  async function walkthroughTime(msg: IncomingMessage, ctx: ProductContext, signup: Signup | null): Promise<Reply> {
    const v = visitor(msg.from);
    return {
      text: "Thanks. I've passed that to the yarnOga team, and they'll confirm the time with you here.\n\nIn the meantime, ask me anything about yarnOga, or tap *See it as a customer* to try the Demo Shop.",
      notify: [await teamNotice(msg, ctx, signup, `Walkthrough time from ${who(msg, signup, v)}: "${lastWords(msg)}"\n\nPlease confirm it with them from the inbox.`)],
    };
  }

  async function teamNotice(msg: IncomingMessage, ctx: ProductContext, signup: Signup | null, body: string) {
    let url: string | undefined;
    try {
      url = await opts.chatLink?.(ctx.contactId);
    } catch (err) {
      log.error("Could not make the inbox link for the team alert:", err);
    }
    return { to: opts.alertWaId!, text: body, ...(url ? { link: { label: "Open chat", url } } : {}) };
  }

  /** Moves on to prices, offering a starter list when one fits the business. */
  async function askPrices(signup: Signup, waId: string, before: string, referralCode: string | null = null): Promise<Reply> {
    const starter = starterList(signup.businessName, signup.description);
    await opts.store.save(waId, { step: "prices", referralCode, draftCsv: starter?.csv ?? null });
    const lead = before ? `${before}\n\n` : "";
    if (!starter) return { text: lead + ASK_PRICES };
    const { items } = readPriceList(parseCsv(starter.csv));
    return {
      text: [
        `${lead}Now your prices. Here's a starter price list for ${starter.trade}, with prices many businesses like yours charge. Change them to your own.`,
        "",
        preview(items),
        "",
        "Reply *YES* to use it as it is, or tell me what to change, for example _" + changeExample(items) + "_.",
        "Or send your own list instead: type it, send a voice note, a photo of your price list, or a CSV file.",
      ].join("\n"),
    };
  }

  /**
   * A code sent after the referral question: "TEDXUNIUYO is the referral code"
   * with the prices, or after signing up. Kept for the first upgrade.
   */
  async function lateCode(signup: Signup, waId: string, text: string): Promise<SignupCode | null> {
    if (signup.referralCode || text.length > 200 || !mentionsCode(text)) return null;
    const found = findCode(text, await opts.store.activeCodes());
    if (!found) return null;
    await opts.store.save(waId, { referralCode: found.code });
    if (signup.businessId) await opts.store.saveBusinessCode(signup.businessId, found.code);
    return found;
  }

  /** Counts one AI call against the person's daily allowance (and, for drafts, everyone's). */
  async function useAi(signup: Signup, waId: string, isDraft: boolean): Promise<boolean> {
    const today = now().toISOString().slice(0, 10);
    const used = signup.aiDay === today ? signup.aiUsed : 0;
    if (used >= AI_PER_PERSON_PER_DAY) return false;
    if (isDraft) {
      if (drafts.day !== today) Object.assign(drafts, { day: today, count: 0 });
      if (drafts.count >= DRAFTS_PER_DAY) return false;
      drafts.count++;
    }
    await opts.store.save(waId, { aiDay: today, aiUsed: used + 1 });
    signup.aiDay = today;
    signup.aiUsed = used + 1;
    return true;
  }

  /** Counts a message the bot couldn't use; the second in a row gets the sign-up message, once a day. */
  function unclear(waId: string): Reply | null {
    const v = visitor(waId);
    v.unclear++;
    const today = now().toISOString().slice(0, 10);
    if (v.unclear < 2 || v.nudgedOn === today) return null;
    Object.assign(v, { unclear: 0, nudgedOn: today, askedSells: false });
    return { text: "", buttons: { body: NUDGE, buttons: guestButtons }, stage: "unclear" };
  }

  /** Hands the visitor to the yarnOga team, who set the bot up with them. Tells the team once a day per person. */
  function setUpForMe(msg: IncomingMessage, signup: Signup | null): Reply {
    const v = visitor(msg.from);
    const today = now().toISOString().slice(0, 10);
    if (v.setUpAskedOn === today) return { text: "Got it. Someone from the yarnOga team will message you here shortly." };
    Object.assign(v, { setUpAskedOn: today, askedSells: false, unclear: 0 });
    const name = msg.contactName?.trim();
    const sells = signup?.description ?? v.sells;
    const business = signup?.businessName;
    return {
      text:
        "No problem. Someone from the yarnOga team will message you here today and set up your assistant with you.\n\n" +
        "To get ready, have your prices to hand (a price list, a photo of one, or just tell us what you charge).",
      ...alert(
        `Set-up request on the quotes line: ${name ? `${name}, ` : ""}+${msg.from}` +
          `${business ? `, ${business}` : ""}${sells ? `, sells ${sells}` : ""}. They asked us to set their bot up for them: message them from the inbox today.`,
      ),
    };
  }

  /**
   * How to connect their number, in code so the AI never guesses (it once told
   * an owner to move her number and chats). Asked again the same day, the
   * yarnOga team is told to help instead.
   */
  async function connectHelp(msg: IncomingMessage, ctx: ProductContext, signup: Signup | null): Promise<Reply> {
    const v = visitor(msg.from);
    const today = now().toISOString().slice(0, 10);
    const businessId = signup?.businessId;
    if (v.connectHelpOn === today || (businessId && !opts.connectLink)) {
      const handOff = await toTeam(msg, ctx, signup, "They asked how to connect their WhatsApp number");
      if (handOff) return handOff;
    }
    v.connectHelpOn = today;
    v.unclear = 0;
    if (businessId && opts.connectLink) return { text: connectAnswer(opts.connectLink(businessId)) };
    return { text: "", buttons: { body: CONNECT_LATER, buttons: [SIGN_UP_BUTTON] } };
  }

  /**
   * Tells the yarnOga team to message this person, with a button to their chat,
   * once a day per person. Null when there's no one to tell.
   */
  async function toTeam(msg: IncomingMessage, ctx: ProductContext, signup: Signup | null, why: string): Promise<Reply | null> {
    if (!opts.alertWaId) return null;
    const v = visitor(msg.from);
    const today = now().toISOString().slice(0, 10);
    if (v.setUpAskedOn === today) return { text: TEAM_COMING };
    Object.assign(v, { setUpAskedOn: today, unclear: 0 });
    const name = msg.contactName?.trim();
    const business = signup?.businessName;
    let url: string | undefined;
    try {
      url = await opts.chatLink?.(ctx.contactId);
    } catch (err) {
      log.error("Could not make the inbox link for the team alert:", err);
    }
    return {
      text: "Let me get someone from the yarnOga team to help you with this. They'll message you here shortly.",
      notify: [
        {
          to: opts.alertWaId,
          text:
            `Help needed on the quotes line: ${name ? `${name}, ` : ""}+${msg.from}${business ? `, ${business}` : ""}. ${why}. ` +
            `Their last message: "${(msg.text ?? "").trim().slice(0, 300)}"\n\nPlease message them from the inbox.`,
          ...(url ? { link: { label: "Open chat", url } } : {}),
        },
      ],
    };
  }

  function alert(text: string): Pick<Reply, "notify"> {
    return opts.alertWaId ? { notify: [{ to: opts.alertWaId, text }] } : {};
  }
}

const SIGN_UP_FIRST =
  "That's how your customers will order from you. To finish this order and see the invoice and payment link, sign up free first. It takes about 5 minutes, right here in this chat.";
const SIGN_UP_BUTTON = { id: "sign up", title: "Sign up free" };

/** The delivery or pickup answer, with Sign up free in place of Confirm order. Change address stays. */
function askToSignUp({ stage: _, ...reply }: Reply): Reply {
  const keep = reply.buttons?.buttons.filter((b) => b.id !== "yes") ?? [];
  return { ...reply, buttons: { body: SIGN_UP_FIRST, buttons: [SIGN_UP_BUTTON, ...keep] } };
}

/** "How do I connect my WhatsApp Business to this?", "move this to my business account". */
const CONNECT_VERB = /\b(connect\w*|link|linking|mov(e|ing)|transfer\w*|switch\w*|integrat\w*|hook (it )?up)\b/i;
const CONNECT_WHAT = /\b(whats ?app|wa business|business (account|app)|(my|this|our|the) (number|line))\b/i;

function asksToConnect(text: string): boolean {
  return /^connect( (my|the) number)?[.!]*$/i.test(text) || (text.length <= 300 && CONNECT_VERB.test(text) && CONNECT_WHAT.test(text));
}

function connectAnswer(link: string): string {
  return [
    "You don't need to move your number or your chats. Keep using your WhatsApp Business app exactly as it is, and the assistant answers alongside you.",
    "",
    "To connect it (about 5 minutes):",
    `1. Open your link: ${link}`,
    "2. Log in with the Facebook account that runs your business. No website? When Meta asks, paste your Instagram or Facebook page link.",
    "3. Choose to connect your existing WhatsApp Business app, then scan the QR code with the app on your phone.",
    "",
    "Have ordinary WhatsApp on the same phone too? That one stays as it is. Your bot goes live as soon as you finish. Stuck on a step? Tell me and someone from the yarnOga team will help.",
  ].join("\n");
}

const CONNECT_LATER =
  "You connect your number at the end of sign-up, with Facebook, in about 5 minutes. If your business uses the WhatsApp Business app, you keep using it: your number and chats stay as they are.\n\n" +
  "Sign up free here first, then I'll send you the link.";
const TEAM_COMING = "The yarnOga team has your message and will reply here shortly.";

interface Visitor {
  /** The intro asked what they sell and the answer hasn't come yet. */
  askedSells: boolean;
  sells: string | null;
  /** Messages in a row the bot couldn't use. */
  unclear: number;
  nudgedOn: string | null;
  /** The day they were last sent the steps to connect their number. */
  connectHelpOn: string | null;
  /** The day they last said YES to a price list that can't be saved. */
  stuckOn: string | null;
  /** The day the yarnOga team was last told to message them (set it up, or help). */
  setUpAskedOn: string | null;
  /** Chatting with the Demo Shop as a customer, with support on. */
  demo: boolean;
  /** The day they last asked for a walkthrough. */
  walkthroughOn: string | null;
  /** Asked for a walkthrough and the day and time they'd like hasn't come yet. */
  awaitingTime: boolean;
  /** Support answers used today by a visitor who hasn't started signing up. */
  aiDay?: string;
  aiUsed?: number;
}

const WALKTHROUGH_ASK =
  "Happy to show you around. In a 20-minute walkthrough, someone from the yarnOga team takes you through yarnOga with your own products and answers your questions.\n\n" +
  "What day and time suit you (Lagos time), and what's your business called?";
const WALKTHROUGH_AGAIN = "The yarnOga team already has your walkthrough request. What day and time suit you (Lagos time)?";
const SUPPORT_UNCLEAR =
  "Sorry, I didn't catch that. Ask me anything about what yarnOga can do or what it costs, send *demo* to try the Demo Shop, or *book a walkthrough* for a 20-minute call with the yarnOga team.";
const BACK_FROM_DEMO = "You've left the Demo Shop and you're back with yarnOga support. Ask me anything about yarnOga, or sign up free when you're ready.";
const DEMO_EXIT = "Send *exit demo* any time to come back to yarnOga support.";

/** An answer to "what day and time suit you?", not a new question or command. */
function looksLikeTime(msg: IncomingMessage, text: string): boolean {
  return (msg.type === "text" || msg.type === "audio") && text.length > 0 && text.length <= 200 && !text.includes("?") && !SIGN_UP.test(text) && !AS_CUSTOMER.test(text) && !leavesDemo(text);
}

function who(msg: IncomingMessage, signup: Signup | null, v: Visitor): string {
  const name = msg.contactName?.trim();
  const business = signup?.businessName;
  const sells = signup?.description ?? v.sells;
  return `${name ? `${name}, ` : ""}+${msg.from}${business ? `, ${business}` : ""}${sells ? `, sells ${sells}` : ""}`;
}

function lastWords(msg: IncomingMessage): string {
  return (msg.text ?? "").trim().slice(0, 300);
}

const SEE_DEMO = "see it as a customer";
/** Wanting the customer's side: the button, or typed ("show me as a customer", "demo shop"). */
const AS_CUSTOMER = /\b(as an? (customer|buyer)|customer('s)? (view|side)|demo shop|(see|try|show me|open|start) (the |your |a )?demo|i('m| am) (just )?(a )?customer)\b|^demo$/i;
/** "Okay" to the intro, which offers to sign up. */
const GO_AHEAD = /^(ok+a*y*|okay|yes|yeah|yea|yep|sure|alright|go ahead|let'?s go|let'?s start|yes please|ok let'?s go)$/;
/** How long a repeated "sign up" counts as sent with the first. */
const REPEAT_MS = 2 * 60_000;
const DEMO_BUTTON = { id: SEE_DEMO, title: "See it as a customer" };
const GUEST_BUTTONS = [SIGN_UP_BUTTON, DEMO_BUTTON];
const WALKTHROUGH_BUTTON = { id: "book a walkthrough", title: "Book a walkthrough" };
/** The demo shop's own buttons and commands, which are never a business name or an answer at sign-up. */
const TALK_TO_SOMEONE = /^(talk|speak|chat) (to|with) (a |an |the |your )?(someone|somebody|person|human|agent|real person|team|yarnoga team|customer (care|service))$/;
const CHANGE_NAME = /^(change|edit|fix|wrong) (the |my )?(business )?name$/;
const MENU_CHOICE = "That's one of the Demo Shop's options. Right now we're setting up *your own* bot.";
const CHANGE_NAME_BUTTON = { id: "change name", title: "Change name" };

function isMenuChoice(text: string): boolean {
  const plain = plainWords(text);
  return plain === QUOTE_CHOICE || plain === "get quote" || TALK_TO_SOMEONE.test(plain) || welcomeAsk(text) !== null;
}

function nameIs(name: string): string {
  return `Thanks. Your business name is *${name}*. If that's not right, tap *Change name*.`;
}

function askAbout(name: string | null): string {
  return `In a few words, what does *${name ?? "your business"}* sell or do? For example: _haircuts_, _cakes and pastries_ or _printed T-shirts and mugs_.`;
}

function askAgain(signup: Signup): string {
  if (signup.step === "about") return askAbout(signup.businessName);
  if (signup.step === "referral") return ASK_REFERRAL;
  return "Please type the name of your business, for example _Mama Cakes_.";
}

function withChangeName(body: string): Reply {
  return { text: "", buttons: { body, buttons: [CHANGE_NAME_BUTTON] } };
}

const SET_UP_BUTTON = { id: "set it up for me", title: "Set it up for me" };
const SET_UP_FOR_ME = /^(set it up for me|set (it|me) up|do it for me|help me set (it )?up)[.!]*$/i;
/** Asking about the offer rather than the shop: "Can I get more info on this?" (WhatsApp's text for ad chats), "tell me more". */
const KNOW_MORE = /\b(more info(rmation)?|info on this|tell me more|more details|know more|i('m| am) interested|interested in (this|it|your))\b/i;

function wantsToKnowMore(text: string): boolean {
  return text.length <= 60 && !/\d/.test(text) && KNOW_MORE.test(text);
}
const WHAT_IT_DOES =
  "yarnOga gives your business a WhatsApp assistant that answers your customers, sends quotes and invoices, takes orders and payments, and keeps every order in one place.";
const ASK_SELLS_AGAIN = "Tell me in a few words what your business sells, for example _cakes_, _shoes_ or _printing_.";
const NUDGE = `It looks like you may be here for your own business. ${WHAT_IT_DOES}\n\nSign up free in about 5 minutes, right here in this chat, or see what your customers would see first.`;
const DEMO_NOTE = "You're now a customer of the yarnOga Demo Shop. Order something to see what your customers will see, and send *sign up* when you're ready for your own.";
const FILLER = /^(ok+a*y*|k+|yes|yeah|yea|no|nope|np|no problem|nothing|idk|i dont know|thanks?|thank you|tnx|hmm+|lol|alright|fine|sure|good|nice|cool|wow|moni|morning|noted|really|what|why|who)$/;

/** Lower case letters and spaces only, for matching filler words. */
function plainWords(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\s]/gu, "").replace(/\s+/g, " ").trim();
}

/** True when an answer to "what do you sell?" can be a trade: three letters or more and not "okay" or "np". */
function isTrade(text: string): boolean {
  const plain = plainWords(text);
  return (plain.match(/\p{L}/gu) ?? []).length >= 3 && !FILLER.test(plain);
}

/** "low cut 1500": the first item at a slightly higher price, to show how a change is typed. */
function changeExample(items: PriceListItem[]): string {
  const first = items[0]!;
  const kobo = first.tiers[0]?.unitPriceKobo ?? 0;
  const step = kobo >= 1_000_000 ? 500_000 : kobo >= 100_000 ? 30_000 : 1_000;
  return `${first.product.toLowerCase()} ${formatNaira(kobo + step).replace("₦", "")}`;
}

function intro(contactName: string | undefined, buttons = GUEST_BUTTONS, support = false): Reply {
  const first = contactName?.trim().split(/\s+/)[0];
  if (support) {
    return {
      text: "",
      buttons: {
        body: [
          `Hi${first ? ` ${first}` : ""}, welcome to yarnOga! ${WHAT_IT_DOES.replace("yarnOga gives", "We give")}`,
          "",
          "Here's how I can help:",
          "• *Sign up free* and set up your assistant right here in about 5 minutes",
          "• *Book a walkthrough*, a 20-minute call where our team shows you yarnOga with your own products",
          "• *Set it up for me*, and our team sets it up with you",
          "• *See it as a customer* in our Demo Shop",
          "• Ask me anything, like _what does it cost?_ or _can it take bookings?_",
          "",
          "More on yarnoga.com. To start, what does your business sell?",
        ].join("\n"),
        buttons,
      },
    };
  }
  return { text: "", buttons: { body: `Hi${first ? ` ${first}` : ""}! This is yarnOga. ${WHAT_IT_DOES.replace("yarnOga gives", "We give")}\n\nWhat do you sell?`, buttons } };
}

/** An owner's "hi" with support on: what they can do here, not the demo shop. */
function ownerWelcome(contactName: string | undefined, businessName: string | null): Reply {
  const first = contactName?.trim().split(/\s+/)[0];
  return {
    text: "",
    buttons: {
      body: [
        `Hi${first ? ` ${first}` : ""}, welcome back to yarnOga${businessName ? `. You're signed up as *${businessName}*` : ""}.`,
        "",
        "Here's what you can send me:",
        "• *try* to chat with your bot as a customer would",
        "• *prices* to change your price list, or just type new prices, for example _Shirts 20k_",
        "• *connect* to get your link for connecting your WhatsApp number",
        "• *plans* to see what each plan costs",
        "• *book a walkthrough* for a 20-minute call with our team",
        "",
        "Or ask me anything about yarnOga, like _how do I add my staff?_ More on yarnoga.com.",
      ].join("\n"),
      buttons: [{ id: "try", title: "Try my bot" }, WALKTHROUGH_BUTTON, { id: "talk to someone", title: "Talk to someone" }],
    },
  };
}

function pitch(sells: string, buttons = GUEST_BUTTONS): Reply {
  return {
    text: "",
    buttons: {
      body:
        `For *${sells}*, your assistant answers "how much?" with your own prices, sends the quote, takes the order and delivery address, sends the invoice with a pay link, and puts every order on your dashboard. ` +
        "Your customers do it all in WhatsApp, where they already chat with you.\n\nIt's free to start. Sign up here in about 5 minutes, or see it as your customer would first.",
      buttons,
    },
  };
}

/**
 * The answer to "what do you sell?": the trade in their words, null when it
 * can't be one ("okay", "40000"), undefined when it's a question for the shop.
 */
function whatTheySell(msg: IncomingMessage, text: string): string | null | undefined {
  if (msg.type !== "text" && msg.type !== "audio") return null;
  if (text.includes("?") || text.length > 60 || QUESTION_START.test(text)) return undefined;
  const sells = text
    .replace(/^(i|we)\s+(sell|make|do|deal in|bake|print)\s+/i, "")
    .replace(/^(selling|into)\s+/i, "")
    .replace(/[.!]+$/, "")
    .trim();
  return isTrade(sells) ? sells : null;
}

const QUESTION_START = /^(what|how|can|could|do|does|is|are|which|who|where|when|why|tell me|i want|i need|i'?d like|book|show me)\b/i;

/** Drops the order stage. "unclear" stays, for the limit on replies to messages with no clear request. */
function withoutStage({ stage, ...reply }: Reply): Reply {
  return stage === "unclear" ? { ...reply, stage } : reply;
}

const INVITE = "Want a WhatsApp bot like this for your own business? Send *sign up* and I'll set it up with you here.";

/** Adds a paragraph to the end (or start) of a reply, inside its buttons message if it has one. */
function addNote(reply: Reply, note: string, first = false): Reply {
  const join = (body: string) => (!body ? note : first ? `${note}\n\n${body}` : `${body}\n\n${note}`);
  if (reply.buttons && !(first && reply.text)) return { ...reply, buttons: { ...reply.buttons, body: join(reply.buttons.body) } };
  return { ...reply, text: join(reply.text) };
}

const AFTER = "Send *try* to chat with your bot as a customer would, or *prices* to change your price list.";
const OWNER_HELP =
  "Here's what you can send me:\n" +
  "• *try* to chat with your bot as a customer would\n" +
  "• *prices* to change your price list, or just type new prices, for example _Shirts 20k_\n" +
  "• *connect* to get your link for connecting your WhatsApp number\n" +
  "• *talk to someone* for the yarnOga team";

/** "Try", "Send *try* to chat with your bot as a customer would", "can I test it". */
function wantsToTry(text: string): boolean {
  return TRY.test(text) || (text.length <= 100 && /\btry\b|\btest (it|my bot|the bot)\b/i.test(text));
}

/** The answer to "WhatsApp Business or regular WhatsApp?". */
function whichWhatsApp(text: string): "regular" | "business" | null {
  if (text.length > 80) return null;
  const plain = plainWords(text).replace(/^(i('m| am)?|we('re| are)?|it'?s|its|my number is|am)\s+(using\s+|on\s+|use\s+)?(the\s+)?/, "");
  if (/^(regular|ordinary|normal|personal|plain|green|standard|just|the normal|only)\s+whats\s?app\b|^whats\s?app$|\bnot (on )?(the )?whats\s?app business\b/.test(plain)) return "regular";
  if (/^whats\s?app business( app)?$/.test(plain)) return "business";
  return null;
}

function regularWhatsApp(link: string): string {
  return [
    "Thanks. A number on regular WhatsApp needs one quick step before it can be connected, and you won't lose anything:",
    "",
    "1. Install the free *WhatsApp Business* app from the Play Store or App Store. It's made by WhatsApp.",
    "2. Open it and use the same phone number. It offers to move your chats across, so your chats and contacts stay.",
    `3. Open your link and log in with the Facebook account that runs your business: ${link}`,
    "4. Choose to connect your existing WhatsApp Business app, then scan the QR code with the app on your phone.",
    "",
    "No website? When Meta asks, paste your Instagram or Facebook page link. Your bot goes live as soon as you finish.",
  ].join("\n");
}

/** New prices typed after signing up: "Shirts 20k vintage 16k", "Agbada ₦65,000". */
function looksLikePrices(msg: IncomingMessage, text: string): boolean {
  if (msg.type !== "text" || text.length > MAX_DRAFT_TEXT || text.includes("?")) return false;
  if ((text.match(/\p{L}/gu) ?? []).length < 3) return false;
  return /₦\s*\d|\d\s*(k|naira|thousand)\b|\b\d{1,3}(,\d{3})+\b|(^|\s)\d{3,7}(\s|$|[.,])/i.test(text);
}

/** What they sell, from a sentence: "...what we do is that we sell turkey and bread." */
function tradeFrom(text: string): string | null {
  const said = text.match(/^[\s\S]*\b(?:we|i)\s+(?:also\s+|only\s+|just\s+|mainly\s+)?(?:sell|make|bake|print|offer|produce|deal in)\s+([^.!?\n]+)/i)?.[1];
  const trade = said?.trim().replace(/[,;:]+$/, "");
  return trade && trade.length <= 120 && isTrade(trade) ? trade : null;
}

/** A CSV file the owner sent, as text, or the reply explaining why it can't be read. */
async function csvFrom(file: { data: Blob; mimeType: string }): Promise<string | Reply> {
  const type = file.mimeType.toLowerCase();
  if (/spreadsheetml|opendocument|numbers/.test(type)) {
    return { text: "Please save the spreadsheet as CSV first (File > Download > CSV in Google Sheets, or Save As > CSV in Excel), then send that file." };
  }
  if (file.data.size > MAX_CSV_BYTES) return { text: "That file is too big. Price lists must be under 1 MB." };
  const bytes = new Uint8Array(await file.data.arrayBuffer());
  // Old Excel files can arrive with the same label as CSV; real CSV has no zero bytes.
  if (!/csv|text|excel/.test(type) || bytes.subarray(0, 2000).includes(0)) {
    return { text: "I can read price lists as a CSV file, a photo, or typed out. Please send it one of those ways." };
  }
  return new TextDecoder().decode(bytes);
}

/** The price list as a short WhatsApp message. */
export function preview(items: PriceListItem[]): string {
  const lines = items.slice(0, PREVIEW_ITEMS).map((i) => {
    const name = i.option === "Standard" ? i.product : `${i.product}, ${i.option}`;
    const prices = i.tiers.length
      ? i.tiers.map((t, n) => (n === 0 ? `${formatNaira(t.unitPriceKobo)} each` : `${formatNaira(t.unitPriceKobo)} from ${t.minQuantity}`)).join(", ")
      : "you price it by hand";
    return `• ${name}: ${prices}${i.minQuantity > 1 ? ` (minimum ${i.minQuantity})` : ""}`;
  });
  const more = items.length > PREVIEW_ITEMS ? [`...and ${items.length - PREVIEW_ITEMS} more`] : [];
  return [`Your price list (${items.length} item${items.length === 1 ? "" : "s"}):`, ...lines, ...more].join("\n");
}

/** Letters before order numbers: "Mama Cakes" gives MC (MC-1001). */
export function orderPrefix(name: string): string {
  const words = name.toUpperCase().replace(/['’]/g, "").split(/[^A-Z]+/).filter(Boolean);
  const initials = words.map((w) => w[0]).join("").slice(0, 3);
  if (initials.length >= 2) return initials;
  return (words[0] ?? "").slice(0, 3) || "Q";
}

type SignupRow = {
  wa_id: string;
  step: SignupStep;
  business_name: string | null;
  description: string | null;
  referral_code?: string | null;
  draft_csv: string | null;
  business_id: string | null;
  trying: boolean;
  ai_day: string | null;
  ai_used: number;
  sheet_url?: string | null;
};

export function createSupabaseSignups(db: SupabaseClient): SignupStore {
  return {
    async get(waId) {
      const { data, error } = await db.from("quote_signups").select("*").eq("wa_id", waId).maybeSingle();
      if (error) throw new Error(`quote sign-up lookup failed: ${error.message}`);
      if (!data) return null;
      const r = data as SignupRow;
      return {
        waId: r.wa_id,
        step: r.step,
        businessName: r.business_name,
        description: r.description,
        referralCode: r.referral_code ?? null,
        draftCsv: r.draft_csv,
        businessId: r.business_id,
        trying: r.trying,
        aiDay: r.ai_day,
        aiUsed: r.ai_used,
        sheetUrl: r.sheet_url ?? null,
      };
    },
    async save(waId, c) {
      const row = {
        wa_id: waId,
        updated_at: new Date().toISOString(),
        ...(c.step !== undefined ? { step: c.step } : {}),
        ...(c.businessName !== undefined ? { business_name: c.businessName } : {}),
        ...(c.description !== undefined ? { description: c.description } : {}),
        ...(c.referralCode !== undefined ? { referral_code: c.referralCode } : {}),
        ...(c.draftCsv !== undefined ? { draft_csv: c.draftCsv } : {}),
        ...(c.businessId !== undefined ? { business_id: c.businessId } : {}),
        ...(c.trying !== undefined ? { trying: c.trying } : {}),
        ...(c.aiDay !== undefined ? { ai_day: c.aiDay } : {}),
        ...(c.aiUsed !== undefined ? { ai_used: c.aiUsed } : {}),
        ...(c.sheetUrl !== undefined ? { sheet_url: c.sheetUrl } : {}),
        ...(c.signedUpAt !== undefined ? { signed_up_at: c.signedUpAt.toISOString() } : {}),
      };
      const { error } = await db.from("quote_signups").upsert(row, { onConflict: "wa_id" });
      if (error) throw new Error(`save quote sign-up failed: ${error.message}`);
    },
    async remove(waId) {
      const { error } = await db.from("quote_signups").delete().eq("wa_id", waId);
      if (error) throw new Error(`remove quote sign-up failed: ${error.message}`);
    },
    async signedUpSince(since) {
      const { count, error } = await db
        .from("quote_signups")
        .select("wa_id", { count: "exact", head: true })
        .gte("signed_up_at", since.toISOString());
      if (error) throw new Error(`count quote sign-ups failed: ${error.message}`);
      return count ?? 0;
    },
    async activeCodes() {
      // Every column, so the end date (migration 0089) is checked once it's there.
      const { data, error } = await db.from("promo_codes").select("*").eq("active", true).or("product.is.null,product.eq.quote");
      if (error) throw new Error(`promo code lookup failed: ${error.message}`);
      const today = lagosToday(new Date());
      return (data ?? [])
        .filter((r) => !r.ends_on || r.ends_on >= today)
        .map((r) => ({
          code: r.code as string,
          percentOff: Number(r.percent_off),
          maxUses: r.max_uses == null ? null : Number(r.max_uses),
          endsOn: (r.ends_on as string | null | undefined) ?? null,
          personal: r.referrer_business_id != null,
        }));
    },
    async saveBusinessCode(businessId, code) {
      const { error } = await db.from("quote_businesses").update({ referral_code: code }).eq("id", businessId).is("referral_code", null);
      if (error) throw new Error(`save sign-up code failed: ${error.message}`);
    },
    async createBusiness(b) {
      const { data, error } = await db
        .from("quote_businesses")
        .insert({
          name: b.name,
          description: b.description,
          order_prefix: b.orderPrefix,
          owner_wa_id: b.ownerWaId,
          plan_code: "free",
          active: false,
          ...(b.referralCode ? { referral_code: b.referralCode } : {}),
        })
        .select("id")
        .single();
      if (error) throw new Error(`create signed-up business failed: ${error.message}`);
      return (data as { id: string }).id;
    },
  };
}
