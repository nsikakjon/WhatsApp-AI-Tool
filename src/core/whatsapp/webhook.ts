import type { AdLeadStore } from "../ads.js";
import { guessLanguage } from "../i18n.js";
import { Hono } from "hono";
import { isPauseActive, type MessageStore } from "../db/store.js";
import type { Transcriber } from "../voice/transcribe.js";
import type { UsageMeter } from "../usage.js";
import type { Product, Reply } from "../product.js";
import type { OutgoingButtons, OutgoingCarousel, WhatsAppClient } from "./client.js";
import { canMessageFreely, sendImageAndRecord, sendLocationAndRecord, sendNotice, type NoticeDeps } from "./outbox.js";
import { extractFailedDeliveries, extractMessages, extractNumberAccounts, extractOwnerReplies } from "./parse.js";
import { isPhoneNumber } from "./ids.js";
import { isValidSignature } from "./signature.js";
import { PAUSED_TEXT, PAUSED_TEXT_FR } from "../service-pause.js";
import type { IncomingMessage, OwnerReply } from "./types.js";

export interface WebhookDeps {
  verifyToken: string;
  appSecret: string;
  store: MessageStore;
  whatsapp: WhatsAppClient;
  /** Turns voice notes into text. Optional: without it, voice notes reach products with no text. */
  transcriber?: Transcriber;
  /** Counts what each voice note costs us (SHOP_COSTS). */
  usage?: UsageMeter;
  /** Saves the ad behind a chat started from a Click-to-WhatsApp ad (AD_LEADS). */
  adLeads?: AdLeadStore;
  /** Told which WhatsApp Business Account each number belongs to, as webhooks arrive. */
  seenAccount?: (phoneNumberId: string, accountId: string) => void;
  /** Template for notices (e.g. owner alerts) to someone outside WhatsApp's 24-hour window. See sendNotice. */
  noticeTemplate?: { name: string; language: string };
  /** Notices to these numbers are emailed too. See sendNotice. */
  emailCopy?: NoticeDeps["emailCopy"];
  /** Picks which product handles a message. */
  route: (msg: IncomingMessage) => Product;
  /**
   * WhatsApp coexistence: when the owner replies to a customer from the
   * WhatsApp Business app, the bot stays quiet in that chat for this many
   * minutes (counted from the owner's latest reply). 0 or unset: off.
   */
  ownerReplyPauseMinutes?: number;
  /**
   * Called for a message that arrives while a person is handling the chat
   * (the bot stays quiet), so a file in it can still be kept. Errors are logged.
   */
  whilePaused?: (msg: IncomingMessage, contactId: string, downloadMedia: (mediaId: string) => Promise<{ data: Blob; mimeType: string }>) => Promise<void>;
  /**
   * True while all of yarnOga is paused from the dashboard (core/service-pause.ts).
   * Messages are still saved, but each person only gets a "back soon" reply,
   * at most once every few hours.
   */
  servicePaused?: () => Promise<boolean>;
  /**
   * What a customer is sent when their message can't be answered (the bot
   * crashed or its reply couldn't be sent). Default: FALLBACK_TEXT.
   */
  fallbackText?: string;
  /** Waits between tries of a WhatsApp call or a reply that failed for a passing reason. Default 1s then 3s. */
  retryDelaysMs?: number[];
  /** The current time. Tests replace it; the server uses the real clock. */
  now?: () => Date;
  log?: Pick<Console, "info" | "warn" | "error">;
}

export const FALLBACK_TEXT =
  "Sorry, something went wrong on our side and I couldn't finish answering. Please send your message again in a minute. If it keeps happening, the team has been alerted and will get back to you.";
export const FALLBACK_TEXT_FR =
  "Désolé, un problème est survenu de notre côté et je n'ai pas pu terminer ma réponse. Merci de renvoyer votre message dans une minute. Si cela continue, l'équipe a été prévenue et vous recontactera.";

export function createWhatsAppWebhook(webhookDeps: WebhookDeps) {
  const log = webhookDeps.log ?? console;
  const delays = webhookDeps.retryDelaysMs ?? [1000, 3000];
  // Every WhatsApp call is tried again when it fails for a passing reason
  // (WhatsApp busy, a dropped connection), so a hiccup doesn't lose a reply.
  const deps: WebhookDeps = { ...webhookDeps, whatsapp: retryingClient(webhookDeps.whatsapp, delays, log) };
  const pausedNotices = new Map<string, number>();
  const app = new Hono();

  // GET: Meta calls this once when you save the webhook URL in the dashboard,
  // to check you own it. We must echo back hub.challenge if the token matches.
  app.get("/", (c) => {
    const mode = c.req.query("hub.mode");
    const token = c.req.query("hub.verify_token");
    const challenge = c.req.query("hub.challenge");

    if (mode === "subscribe" && token === deps.verifyToken && challenge) {
      log.info("WhatsApp webhook verified");
      return c.text(challenge, 200);
    }
    log.warn("WhatsApp webhook verification failed");
    return c.text("Forbidden", 403);
  });

  // POST: Meta calls this for every incoming message and delivery receipt.
  app.post("/", async (c) => {
    // Read the raw text first: the signature is computed over the exact bytes.
    const rawBody = await c.req.text();
    if (!isValidSignature(rawBody, c.req.header("x-hub-signature-256"), deps.appSecret)) {
      log.warn("Rejected WhatsApp webhook with invalid signature");
      return c.text("Invalid signature", 401);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return c.text("Invalid JSON", 400);
    }

    if (deps.seenAccount) {
      for (const { phoneNumberId, accountId } of extractNumberAccounts(payload)) deps.seenAccount(phoneNumberId, accountId);
    }

    // Owner replies first, so a customer message in the same batch already
    // sees the chat as paused.
    for (const reply of extractOwnerReplies(payload)) {
      try {
        await handleOwnerReply(deps, reply, log);
      } catch (err) {
        log.error(`Failed to handle owner reply ${reply.waMessageId}:`, err);
      }
    }

    for (const msg of extractMessages(payload)) {
      try {
        await handleMessage(deps, msg, log, pausedNotices);
      } catch (err) {
        // Log and carry on. We still answer 200 so Meta doesn't keep retrying
        // a message that will fail the same way every time.
        log.error(`Failed to handle message ${msg.waMessageId}:`, err);
      }
    }

    // WhatsApp accepts a message first and only reports later, in a receipt
    // like this, that it couldn't deliver it (131047: the person hasn't
    // written in 24 hours and it wasn't a template).
    for (const failed of extractFailedDeliveries(payload)) {
      log.warn(
        `WhatsApp couldn't deliver message ${failed.waMessageId} to ${mask(failed.to)} from number ${failed.businessNumberId ?? "?"}: ${failed.code ?? ""} ${failed.reason}`,
      );
    }

    return c.text("OK", 200);
  });

  return app;
}

async function handleMessage(
  deps: WebhookDeps,
  msg: IncomingMessage,
  log: Pick<Console, "info" | "warn" | "error">,
  pausedNotices: Map<string, number>,
) {
  // Someone we know by phone number who now hides it behind a username:
  // carry on under the number we have, so their orders and settings follow them.
  if (msg.userId && msg.from === msg.userId) {
    const known = await deps.store.waIdForUser(msg.userId);
    if (known) msg = { ...msg, from: known };
  }
  const contactId = await deps.store.upsertContact(msg.from, msg.contactName, msg.userId);

  // Saving the message doubles as the duplicate check: WhatsApp message IDs are
  // unique in the database, so a retried webhook is spotted here.
  if ((await deps.store.recordInbound(contactId, msg)) === "duplicate") {
    log.info(`Skipping duplicate message ${msg.waMessageId}`);
    return;
  }

  if (msg.referral && deps.adLeads) {
    try {
      await deps.adLeads.record(contactId, { ...msg, referral: msg.referral });
    } catch (err) {
      // The person still gets their answer; only the ad count misses them.
      log.error(`Couldn't save the ad behind message ${msg.waMessageId}:`, err);
    }
  }

  const sharedPhone = isPhoneNumber(msg.from) ? undefined : await phoneBehindUsername(deps, contactId, msg, log);

  // The owner is chatting with this customer from the WhatsApp Business app:
  // the message is saved (above) but the bot stays out of it.
  if (await isPaused(deps, contactId, msg, log)) {
    log.info(`Message ${msg.waMessageId} from ${mask(msg.from)}: owner is handling this chat, bot stays quiet`);
    if (deps.whilePaused) {
      await deps.whilePaused(msg, contactId, (mediaId) => deps.whatsapp.downloadMedia(mediaId, msg.businessNumberId)).catch((err) =>
        log.error(`Couldn't keep message ${msg.waMessageId} from a chat the owner is handling:`, err),
      );
    }
    return;
  }

  if (await deps.servicePaused?.()) {
    const key = `${contactId}:${msg.businessNumberId ?? ""}`;
    const at = now(deps).getTime();
    const last = pausedNotices.get(key);
    if (last !== undefined && at - last < PAUSED_NOTICE_GAP_MS) {
      log.info(`Message ${msg.waMessageId} from ${mask(msg.from)}: yarnOga is paused, already told them`);
      return;
    }
    pausedNotices.set(key, at);
    log.info(`Message ${msg.waMessageId} from ${mask(msg.from)}: yarnOga is paused, sending the back-soon reply`);
    const text = guessLanguage(msg.text) === "fr" ? PAUSED_TEXT_FR : PAUSED_TEXT;
    await sendReply(deps, msg.from, contactId, { text }, msg.businessNumberId, log);
    return;
  }

  if (msg.type === "audio" && msg.mediaId && deps.transcriber) {
    msg = await transcribeVoiceNote(deps, msg, log);
  }

  const history = await deps.store.recentHistory(contactId, HISTORY_LIMIT, msg.waMessageId);
  const product = deps.route(msg);
  log.info(`Message ${msg.waMessageId} (${msg.type}) from ${mask(msg.from)} -> ${product.name}`);
  // Answer from the same number the person messaged.
  const fromNumber = msg.businessNumberId;
  const ctx = {
    contactId,
    history,
    downloadMedia: (mediaId: string) => deps.whatsapp.downloadMedia(mediaId, fromNumber),
    sendLater: async (later: Reply) => {
      try {
        await sendReply(deps, msg.from, contactId, later, fromNumber, log);
      } catch (err) {
        log.error(`Failed to send a follow-up to ${mask(msg.from)}:`, err);
      }
    },
    ...(sharedPhone ? { sharedPhone } : {}),
    canMessageFreely: (waId: string) => canMessageFreely(deps.store, waId, fromNumber, now(deps)),
  };

  // The bot itself failed (e.g. the AI didn't answer in time): try once more
  // when the reason looks passing, otherwise tell the customer instead of
  // leaving them waiting. The error is logged, which alerts Jay.
  let reply: Reply | null;
  try {
    reply = await product.handle(msg, ctx);
  } catch (err) {
    const delay = deps.retryDelaysMs?.[0] ?? 1000;
    if (!isTransient(err)) {
      log.error(`The ${product.name} bot failed on message ${msg.waMessageId}:`, err);
      await sendFallback(deps, msg.from, contactId, fromNumber, log, msg.text);
      return;
    }
    log.warn(`The ${product.name} bot failed on message ${msg.waMessageId}, trying again: ${String(err)}`);
    await sleep(delay);
    try {
      reply = await product.handle(msg, ctx);
    } catch (again) {
      log.error(`The ${product.name} bot failed twice on message ${msg.waMessageId}:`, again);
      await sendFallback(deps, msg.from, contactId, fromNumber, log, msg.text);
      return;
    }
  }
  if (!reply) return;
  if (reply.handOver) {
    try {
      await deps.store.pauseBot(contactId, fromNumber ?? "", new Date(now(deps).getTime() + reply.handOver.hours * 3_600_000), "limit");
    } catch (err) {
      log.error(`Couldn't hand the chat with ${mask(msg.from)} to the owner:`, err);
    }
  }
  try {
    await sendReply(deps, msg.from, contactId, reply, fromNumber, log);
  } catch (err) {
    // Part of the reply may have gone out; the customer still needs to know
    // the rest didn't. (Each WhatsApp call was already tried again.)
    log.error(`Failed to send the reply to message ${msg.waMessageId}:`, err);
    await sendFallback(deps, msg.from, contactId, fromNumber, log, msg.text);
  }
}

async function sendFallback(
  deps: WebhookDeps,
  to: string,
  contactId: string,
  fromNumber: string | undefined,
  log: Pick<Console, "info" | "warn" | "error">,
  said?: string,
) {
  // In French when the customer wrote in French.
  const text = deps.fallbackText ?? (guessLanguage(said) === "fr" ? FALLBACK_TEXT_FR : FALLBACK_TEXT);
  try {
    await sendReply(deps, to, contactId, { text }, fromNumber, log);
  } catch (err) {
    log.error(`Could not send the fallback reply to ${mask(to)} either:`, err);
  }
}

/**
 * True for failures that may well work a moment later: WhatsApp or the AI
 * busy or down for a moment (429, 5xx, "overloaded"), a timeout, or a
 * dropped connection. Not for mistakes that would fail the same way again.
 */
export function isTransient(err: unknown): boolean {
  const e = err as { status?: number; code?: string; name?: string; message?: string; cause?: unknown } | null;
  if (!e) return false;
  if (typeof e.status === "number") return e.status === 408 || e.status === 429 || e.status >= 500;
  const text = `${e.name ?? ""} ${e.code ?? ""} ${e.message ?? ""}`;
  if (/\((408|429|5\d\d)\)/.test(text)) return true;
  if (/overloaded|timeout|timed out|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed|network/i.test(text)) return true;
  return e.cause ? isTransient(e.cause) : false;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** The same WhatsApp client, with each call tried again (after `delays`) when it fails for a passing reason. */
export function retryingClient(client: WhatsAppClient, delays: number[], log: Pick<Console, "warn">): WhatsAppClient {
  const wrapped = {} as Record<string, unknown>;
  for (const key of Object.keys(client) as Array<keyof WhatsAppClient>) {
    const fn = client[key] as unknown as (...args: unknown[]) => Promise<unknown>;
    if (typeof fn !== "function") {
      wrapped[key] = fn;
      continue;
    }
    wrapped[key] = async (...args: unknown[]) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await fn.apply(client, args);
        } catch (err) {
          if (attempt >= delays.length || !isTransient(err)) throw err;
          log.warn(`WhatsApp ${String(key)} failed (${String(err)}), trying again`);
          await sleep(delays[attempt]!);
        }
      }
    };
  }
  return wrapped as unknown as WhatsAppClient;
}

/**
 * The owner sent a message from the WhatsApp Business app on the bot's number.
 * Save it (so the bot has the full conversation later) and pause the bot in
 * that chat. Each owner message pushes the pause further out.
 */
async function handleOwnerReply(
  deps: WebhookDeps,
  reply: OwnerReply,
  log: Pick<Console, "info" | "warn" | "error">,
) {
  const minutes = deps.ownerReplyPauseMinutes ?? 0;
  if (minutes <= 0) return;

  const contactId = await deps.store.upsertContact(reply.to);
  if ((await deps.store.recordOwnerReply(contactId, reply)) === "duplicate") {
    log.info(`Skipping duplicate owner reply ${reply.waMessageId}`);
    return;
  }
  const numberId = reply.businessNumberId ?? "";
  // A chat someone took over with no end time (e.g. from the inbox) stays that way.
  const current = await deps.store.botPause(contactId, numberId);
  if (current && current.until === null) return;
  const until = new Date(now(deps).getTime() + minutes * 60_000);
  await deps.store.pauseBot(contactId, numberId, until, "phone");
  log.info(`Owner replied to ${mask(reply.to)}: bot paused in that chat for ${minutes} minutes`);
}

async function isPaused(
  deps: WebhookDeps,
  contactId: string,
  msg: IncomingMessage,
  log: Pick<Console, "info" | "warn" | "error">,
): Promise<boolean> {
  try {
    return isPauseActive(await deps.store.botPause(contactId, msg.businessNumberId ?? ""), now(deps));
  } catch (err) {
    // E.g. the bot_pauses table hasn't been created yet. Better to answer
    // than to leave every customer without a reply.
    log.error("Could not check whether the owner is handling this chat:", err);
    return false;
  }
}

/**
 * For a customer whose number is hidden behind a WhatsApp username: the number
 * they shared with us. A contact card they send (a tap on "Share your number"
 * arrives as one) is saved as their number.
 */
async function phoneBehindUsername(
  deps: WebhookDeps,
  contactId: string,
  msg: IncomingMessage,
  log: Pick<Console, "info" | "warn" | "error">,
): Promise<string | undefined> {
  try {
    const shared = msg.sharedContacts?.map((c) => (c.phone ?? "").replace(/\D/g, "")).find((p) => p.length >= 7 && p.length <= 15);
    if (shared && deps.store.saveSharedPhone) {
      await deps.store.saveSharedPhone(contactId, shared);
      log.info(`Saved the number ${mask(shared)} shared by ${mask(msg.from)}`);
      return shared;
    }
    return (await deps.store.sharedPhone?.(contactId)) ?? undefined;
  } catch (err) {
    // E.g. migration 0080 hasn't been run: the customer still gets their answer.
    log.error(`Couldn't save or read the number shared by ${mask(msg.from)}:`, err);
    return undefined;
  }
}

function now(deps: WebhookDeps): Date {
  return deps.now ? deps.now() : new Date();
}

/** Sends a product's reply: its text, its pictures, any cards, any list or buttons, any location request, then any alerts to other people. */
async function sendReply(
  deps: WebhookDeps,
  to: string,
  contactId: string,
  reply: Reply,
  fromNumber: string | undefined,
  log: Pick<Console, "info" | "warn" | "error">,
) {
  if (reply.text) {
    const sent = await deps.whatsapp.sendText(to, reply.text, fromNumber);
    log.info(`Replied to ${mask(to)}`);
    await deps.store.recordOutbound(contactId, {
      waMessageId: sent.waMessageId,
      type: "text",
      body: reply.text,
      raw: sent.raw,
      businessNumberId: fromNumber,
    });
  }
  if (reply.audio && deps.whatsapp.sendAudio) {
    // A voice note is extra: if it can't go, the text has already been sent.
    try {
      const sent = await deps.whatsapp.sendAudio(to, reply.audio, fromNumber);
      await deps.store.recordOutbound(contactId, { waMessageId: sent.waMessageId, type: "audio", body: "[voice note]", raw: sent.raw, businessNumberId: fromNumber });
      log.info(`Sent a voice note to ${mask(to)}`);
    } catch (err) {
      log.error(`Couldn't send the voice note to ${mask(to)}:`, err);
    }
  }
  for (const image of reply.images ?? []) {
    await sendImageAndRecord(deps, to, image, fromNumber);
    log.info(`Sent a picture to ${mask(to)}`);
  }
  for (const pin of reply.locations ?? []) await sendLocationAndRecord(deps, to, pin, fromNumber);
  const sendButtons = async (buttons: OutgoingButtons) => {
    const sent = await deps.whatsapp.sendButtons(to, buttons, fromNumber);
    await deps.store.recordOutbound(contactId, {
      waMessageId: sent.waMessageId,
      type: "interactive",
      body: buttons.body,
      raw: sent.raw,
      businessNumberId: fromNumber,
    });
  };
  const swiped = !!reply.carousel && (await sendCarousel(deps, to, contactId, reply.carousel, fromNumber, log));
  if (reply.carousel && !swiped && !reply.text) {
    // The swipe message carried the words above the cards; they go first on their own instead.
    const sent = await deps.whatsapp.sendText(to, reply.carousel.body, fromNumber);
    await deps.store.recordOutbound(contactId, { waMessageId: sent.waMessageId, type: "text", body: reply.carousel.body, raw: sent.raw, businessNumberId: fromNumber });
  }
  if (!swiped) for (const card of reply.cards ?? []) await sendButtons(card);
  if (reply.list) {
    const sent = await deps.whatsapp.sendList(to, reply.list, fromNumber);
    await deps.store.recordOutbound(contactId, {
      waMessageId: sent.waMessageId,
      type: "interactive",
      body: reply.list.body,
      raw: sent.raw,
      businessNumberId: fromNumber,
    });
  }
  if (reply.buttons) await sendButtons(reply.buttons);
  if (reply.contactRequest && deps.whatsapp.sendContactRequest) {
    // Extra, like the voice note: the rest of the reply still goes out without it.
    try {
      const sent = await deps.whatsapp.sendContactRequest(to, reply.contactRequest, fromNumber);
      await deps.store.recordOutbound(contactId, { waMessageId: sent.waMessageId, type: "interactive", body: reply.contactRequest, raw: sent.raw, businessNumberId: fromNumber });
    } catch (err) {
      log.error(`Couldn't ask ${mask(to)} to share their number:`, err);
    }
  }
  if (reply.locationRequest) {
    const sent = await deps.whatsapp.sendLocationRequest(to, reply.locationRequest, fromNumber);
    await deps.store.recordOutbound(contactId, {
      waMessageId: sent.waMessageId,
      type: "interactive",
      body: reply.locationRequest,
      raw: sent.raw,
      businessNumberId: fromNumber,
    });
  }

  // Alerts to other people (e.g. the business owner). A failed alert is logged
  // but doesn't undo the customer's reply, which has already gone out.
  for (const note of reply.notify ?? []) {
    try {
      await sendNotice(deps, note, fromNumber);
    } catch (err) {
      log.error(`Failed to send notification to ${note.to}:`, err);
    }
  }
}

/** Sends swipe cards as one message. False when it couldn't go, so the cards are sent one by one instead. */
async function sendCarousel(
  deps: WebhookDeps,
  to: string,
  contactId: string,
  carousel: OutgoingCarousel,
  fromNumber: string | undefined,
  log: Pick<Console, "info" | "warn" | "error">,
): Promise<boolean> {
  if (!deps.whatsapp.sendCarousel) return false;
  let sent;
  try {
    sent = await deps.whatsapp.sendCarousel(to, carousel, fromNumber);
  } catch (err) {
    log.error(`WhatsApp turned down the swipe cards for ${mask(to)}; sending them one by one:`, err);
    return false;
  }
  await deps.store.recordOutbound(contactId, { waMessageId: sent.waMessageId, type: "interactive", body: carousel.body, raw: sent.raw, businessNumberId: fromNumber });
  log.info(`Sent ${carousel.cards.length} swipe cards to ${mask(to)}`);
  return true;
}

/**
 * Downloads a voice note and fills in `text` with what was said. If anything
 * fails, the message is passed on without text and the product asks the
 * customer to type instead.
 */
async function transcribeVoiceNote(
  deps: WebhookDeps,
  msg: IncomingMessage,
  log: Pick<Console, "info" | "warn" | "error">,
): Promise<IncomingMessage> {
  try {
    const audio = await deps.whatsapp.downloadMedia(msg.mediaId!, msg.businessNumberId);
    const { text, seconds } = await deps.transcriber!.transcribe(audio.data, audio.mimeType);
    if (seconds !== null) deps.usage?.voice(msg.businessNumberId, seconds);
    if (!text) return msg;
    await deps.store.setInboundText(msg.waMessageId, text);
    log.info(`Transcribed voice note ${msg.waMessageId} (${text.length} characters)`);
    return { ...msg, text, transcribed: true };
  } catch (err) {
    log.error(`Failed to transcribe voice note ${msg.waMessageId}:`, err);
    return msg;
  }
}

/** Hides most of a phone number in logs, e.g. 2348012345678 -> ...5678. */
function mask(waId: string): string {
  return `...${waId.slice(-4)}`;
}

// While yarnOga is paused, someone who keeps writing is told again after this long.
const PAUSED_NOTICE_GAP_MS = 6 * 3_600_000;

// How many earlier messages a product sees, so it can follow the conversation.
const HISTORY_LIMIT = 10;
