import type { SupabaseClient } from "@supabase/supabase-js";
import type { Product, Reply } from "../../core/product.js";
import type { IncomingMessage } from "../../core/whatsapp/types.js";
import type { SignupStore } from "./chat-signup.js";
import { orderPrefix } from "./chat-signup.js";
import { codeKept, type SignupCode } from "./signup-codes.js";
import { UNLIST, categoryList, categoryName, isCategory, looksLikePlace, parsePlace, pickedCategory, type CategoryId, type DirectoryStore } from "./directory.js";

// "List your business free" (QUOTE_DIRECTORY, migration 0108): the button on
// the directory page, QR posters and ads opens WhatsApp on the yarnOga quotes
// line with "List my business" typed. Because the owner writes first, it's an
// ordinary chat WhatsApp allows, and it costs nothing.
//
// Four short questions: the business's name, what it sells (a list), its area
// and city, and the WhatsApp number customers should message (the one they're
// writing from, or another). Then an optional photo for the card. Only at the
// end is anything made: a Free plan business, switched off like every chat
// sign-up until its own number is connected, with its shop page and its card
// on the directory. Customers message the owner's own WhatsApp from the shop
// page until then. The owner is now signed up, so "prices" on this line sets
// up their price list, and the yarnOga team gets an alert.
//
// An owner who already has a business here goes straight to what they sell
// and where they are, and their existing business is listed.
//
// A business's referral code after "List my business" (an owner's invite
// link, "List my business KAHNP4821") is kept on the new business, so its
// first upgrade gets the discount and the owner who shared it a free month.
//
// Each step is saved, so someone who stops part way gets one reminder
// (sendListingNudges, every 15 minutes) and picks up where they left off.

export type ListingStep = "name" | "category" | "place" | "number" | "photo" | "done";

export interface ListingSignup {
  waId: string;
  step: ListingStep;
  businessId: string | null;
  businessName: string | null;
  category: CategoryId | null;
  area: string | null;
  city: string | null;
  whatsappNumber: string | null;
  source: string | null;
  updatedAt: Date;
}

export interface ListingSignupStore {
  get(waId: string): Promise<ListingSignup | null>;
  save(waId: string, change: Partial<Omit<ListingSignup, "waId" | "updatedAt">> & { finished?: boolean }): Promise<void>;
  /** The business this number already owns here, if any. */
  businessOf(waId: string): Promise<{ id: string; name: string; whatsappNumber: string | null } | null>;
  setNumber(businessId: string, digits: string): Promise<void>;
  /** Unfinished chats last answered between these times that haven't been reminded. */
  quiet(from: Date, to: Date): Promise<ListingSignup[]>;
  /** Marks the reminder as sent. False when it already was (another run got there first). */
  claimNudge(waId: string): Promise<boolean>;
}

export interface ListingSignupOptions {
  /** The yarnOga quotes line's phone number ID; other numbers pass straight through. */
  numberId: string;
  store: ListingSignupStore;
  directory: DirectoryStore;
  /** Chat sign-ups: the new business is made through them, so the owner counts as signed up. */
  signups: Pick<SignupStore, "get" | "save" | "createBusiness">;
  /** The shop page's link, made on first use. */
  shopLink(businessId: string, name: string): Promise<string>;
  /** Saves the card's photo as the shop's cover. Off when not given. */
  saveCover?(businessId: string, data: Uint8Array, mimeType: string): Promise<void>;
  directoryLink: string;
  /** Promo and referral codes that can be used now; a code typed after "List my business" is kept for the first upgrade. */
  codes?: () => Promise<SignupCode[]>;
  /** The yarnOga team's WhatsApp, for an alert on each new listing. */
  alertWaId?: string;
  now?: () => Date;
  log?: Pick<Console, "error">;
}

export const LIST_MY_BUSINESS = /^\s*(?:list my (?:business|shop)|list your business(?: free)?|list me)\b[\s:,.-]*(.*)$/i;

/** How long an unfinished listing chat keeps its place: after that, messages go to the rest of the line again. */
const OPEN_HOURS = 48;
const MAX_PHOTO = 5 * 1024 * 1024;

/** "0803 123 4567", "+234 803 123 4567" -> "2348031234567". Null when it isn't a phone number. */
export function phoneDigits(text: string): string | null {
  const raw = text.replace(/[\s().-]/g, "");
  if (!/^\+?\d{10,15}$/.test(raw)) return null;
  const d = raw.replace(/^\+/, "");
  if (/^0[789]\d{9}$/.test(d)) return `234${d.slice(1)}`;
  return /^[1-9]\d{9,14}$/.test(d) ? d : null;
}

const showNumber = (digits: string) => (digits.startsWith("234") && digits.length === 13 ? `+234 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}` : `+${digits}`);

export function withListingSignup(next: Product, opts: ListingSignupOptions): Product {
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? console;

  const ask = {
    name: (): Reply => ({
      text: [
        "Let's put your business on the yarnOga directory, free. People looking for a business near them find your card, open your shop page and message you on WhatsApp.",
        "",
        "4 quick questions. First: *what's your business called?*",
      ].join("\n"),
    }),
    category: (name: string): Reply => ({ text: `*${name}*, nice.`, list: categoryList("What do you sell?") }),
    place: (category: CategoryId): Reply => ({ text: `${categoryName(category)}, got it. *Which area and city are you in?* For example: Lekki, Lagos or Ewet Housing, Uyo` }),
    number: (waId: string): Reply => ({
      text: "",
      buttons: {
        body: `Customers tap your card and message you on WhatsApp. Should they use this number, ${showNumber(waId)}? If not, send the number they should use.`,
        buttons: [{ id: "use this number", title: "Use this number" }],
      },
    }),
    photo: (): Reply => ({
      text: "",
      buttons: {
        body: "Last one, optional: send a photo of your shop or your best work for your card. A wide photo looks best. Or tap Skip.",
        buttons: [{ id: "skip photo", title: "Skip" }],
      },
    }),
  };

  /** A code typed exactly after "List my business". Only exact words, so "poster" or "shops lekki" never match one. */
  async function codeIn(source: string | null): Promise<SignupCode | null> {
    if (!source || !opts.codes) return null;
    const words: string[] = source.toUpperCase().match(/[A-Z0-9]{4,20}/g) ?? [];
    if (!words.length) return null;
    try {
      const codes = await opts.codes();
      return codes.find((c) => words.includes(c.code)) ?? null;
    } catch (err) {
      log.error("Listing sign-up: reading codes failed:", err);
      return null;
    }
  }

  async function finish(s: ListingSignup, msg: IncomingMessage, ctx: Parameters<Product["handle"]>[1]): Promise<Reply> {
    let businessId = s.businessId;
    const name = s.businessName!;
    let isNew = false;
    let code: SignupCode | null = null;
    if (!businessId) {
      code = await codeIn(s.source);
      businessId = await opts.signups.createBusiness({ name, description: null, orderPrefix: orderPrefix(name), ownerWaId: s.waId, referralCode: code?.code ?? null });
      isNew = true;
      await opts.store.save(s.waId, { businessId });
      await opts.signups.save(s.waId, { step: "done", businessName: name, description: categoryName(s.category), businessId, signedUpAt: now() });
    }
    if (s.whatsappNumber) await opts.store.setNumber(businessId, s.whatsappNumber);

    let photoNote = "";
    if ((msg.type === "image" || msg.type === "document") && msg.mediaId && opts.saveCover) {
      try {
        const file = await ctx.downloadMedia(msg.mediaId);
        const data = new Uint8Array(await file.data.arrayBuffer());
        if (/^image\/(jpeg|png)$/.test(file.mimeType) && data.byteLength <= MAX_PHOTO) await opts.saveCover(businessId, data, file.mimeType);
        else photoNote = "Your photo needs to be a JPEG or PNG under 5 MB, so your card shows your initials for now.";
      } catch (err) {
        log.error("Listing sign-up: saving the photo failed:", err);
        photoNote = "Your photo didn't save, so your card shows your initials for now.";
      }
    }

    const before = await opts.directory.get(businessId);
    await opts.directory.save(businessId, { category: s.category, area: s.area, city: s.city, ...(before?.listed ? {} : { listed: true }) });
    const shop = await opts.shopLink(businessId, name);
    await opts.store.save(s.waId, { step: "done", finished: true });

    const where = [s.area, s.city].filter(Boolean).join(", ");
    return {
      text: [
        `Done! *${name}* is on the yarnOga directory under ${categoryName(s.category)}, ${where}.`,
        "",
        `Your shop page: ${shop}`,
        `The directory: ${opts.directoryLink}`,
        "",
        "Share your shop page on your WhatsApp status and Instagram bio. Send *unlist* here any time to come off the directory.",
        ...(photoNote ? ["", photoNote] : []),
        ...(code ? ["", codeKept(code)] : []),
        ...(isNew
          ? [
              "",
              "Next, if you'd like: put your prices on your shop page and let yarnOga answer customers and take orders for you, day and night. Send *prices* to add your price list. It's free to start.",
            ]
          : []),
      ].join("\n"),
      ...(opts.alertWaId
        ? {
            notify: [
              {
                to: opts.alertWaId,
                text: `New directory listing${isNew ? " (new business)" : ""}: ${name}, ${categoryName(s.category)}, ${where}. ${shop}${s.source ? ` From: ${s.source}.` : ""}${code ? ` Code ${code.code}.` : ""} Hide it on /dashboard/directory if it looks wrong.`,
              },
            ],
          }
        : {}),
    };
  }

  async function step(s: ListingSignup, msg: IncomingMessage, ctx: Parameters<Product["handle"]>[1]): Promise<Reply | null> {
    const text = (msg.text ?? "").trim();
    const waId = msg.from;
    switch (s.step) {
      case "name": {
        if (!text) return ask.name();
        if (text.length < 2 || text.length > 60) return { text: "Please send just your business's name, like *Ada's Prints*." };
        await opts.store.save(waId, { step: "category", businessName: text });
        return ask.category(text);
      }
      case "category": {
        const category = pickedCategory(text);
        if (!category) return ask.category(s.businessName!);
        await opts.store.save(waId, { step: "place", category });
        return ask.place(category);
      }
      case "place": {
        const place = looksLikePlace(text) ? parsePlace(text) : null;
        if (!place) return { text: "Please send your area and city with a comma between them, for example *Lekki, Lagos*." };
        const updated = { ...s, area: place.area, city: place.city };
        if (s.businessId) {
          const owned = await opts.store.businessOf(waId);
          if (owned?.whatsappNumber) {
            await opts.store.save(waId, { area: place.area, city: place.city });
            return finish(updated, msg, ctx);
          }
        }
        await opts.store.save(waId, { step: "number", area: place.area, city: place.city });
        return ask.number(waId);
      }
      case "number": {
        const digits = /^use this number$/i.test(text) || /^(yes|ok|okay|this one|same)\b/i.test(text) ? (phoneDigits(waId) ?? waId) : phoneDigits(text);
        if (!digits) return { ...ask.number(waId), text: "That doesn't look like a phone number." };
        await opts.store.save(waId, { step: s.businessId ? "done" : "photo", whatsappNumber: digits });
        const withNumber = { ...s, whatsappNumber: digits };
        return s.businessId ? finish(withNumber, msg, ctx) : ask.photo();
      }
      case "photo": {
        const photo = (msg.type === "image" || msg.type === "document") && msg.mediaId;
        if (!photo && !/^(skip|skip photo|no|later|none)$/i.test(text)) return ask.photo();
        return finish(s, msg, ctx);
      }
      default:
        return null;
    }
  }

  return {
    name: next.name,
    async handle(msg, ctx) {
      if (msg.businessNumberId !== opts.numberId) return next.handle(msg, ctx);
      const waId = msg.from;
      const text = (msg.text ?? "").trim();
      const start = text.match(LIST_MY_BUSINESS);
      try {
        if (start) {
          const signup = await opts.signups.get(waId);
          if (signup && signup.step !== "done") {
            return { text: "Let's finish your sign-up first: answer the last question above. Then send *list my business* to go on the directory." };
          }
          const source = start[1]!.replace(/[^\w -]/g, "").trim().slice(0, 40) || null;
          const owned = await opts.store.businessOf(waId);
          if (owned) {
            await opts.store.save(waId, { step: "category", businessId: owned.id, businessName: owned.name, category: null, area: null, city: null, whatsappNumber: null, source });
            return { text: `Let's put *${owned.name}* on the yarnOga directory, free.`, list: categoryList("What do you sell?") };
          }
          await opts.store.save(waId, { step: "name", businessId: null, businessName: null, category: null, area: null, city: null, whatsappNumber: null, source });
          return ask.name();
        }
        if (UNLIST.test(text)) {
          const owned = await opts.store.businessOf(waId);
          const listing = owned && (await opts.directory.get(owned.id));
          if (owned && listing?.listed) {
            await opts.directory.save(owned.id, { listed: false });
            return { text: `Done. *${owned.name}* is off the yarnOga directory. Your shop page still works.\n\nSend *list my business* to come back any time.` };
          }
          if (owned) return { text: `*${owned.name}* isn't on the yarnOga directory. Send *list my business* if you'd like it there.` };
        }
        const s = await opts.store.get(waId);
        if (s && s.step !== "done" && now().getTime() - s.updatedAt.getTime() < OPEN_HOURS * 3_600_000) {
          if (/^(stop|cancel|exit|quit)$/i.test(text)) {
            await opts.store.save(waId, { step: "done" });
            return { text: "No problem, nothing was listed. Send *list my business* any time to start again." };
          }
          const reply = await step(s, msg, ctx);
          if (reply) return reply;
        }
      } catch (err) {
        log.error("Listing sign-up failed:", err);
        return { text: "Sorry, something went wrong on our side. Please send that again in a minute." };
      }
      return next.handle(msg, ctx);
    },
  };
}

const QUIET_MS = 3 * 3_600_000;
/** Older than this, WhatsApp's 24-hour window is too close to closing for an ordinary message. */
const MAX_QUIET_MS = 22 * 3_600_000;

/** The reminder for someone who stopped part way: what they've done and the question they stopped at. */
export function listingNudge(s: ListingSignup): string {
  const business = s.businessName ? `*${s.businessName}*` : "your business";
  const next: Record<Exclude<ListingStep, "done">, string> = {
    name: "Just send your business's name to carry on.",
    category: "Next: what do you sell? Reply here and I'll send the list of choices again.",
    place: "Next: which area and city are you in? For example *Lekki, Lagos*.",
    number: "Next: reply *use this number*, or send the number customers should message.",
    photo: "Last step: send a photo for your card, or reply *skip*.",
  };
  return [
    `Hi, it's yarnOga. You're nearly done putting ${business} on the yarnOga directory, free.`,
    "",
    next[s.step as Exclude<ListingStep, "done">] ?? "",
    "",
    "Changed your mind? Reply *cancel* and we won't message about it again.",
  ].join("\n");
}

/** One reminder per unfinished "List my business" chat, in Lagos daytime, inside WhatsApp's 24-hour window. */
export async function sendListingNudges(deps: {
  store: Pick<ListingSignupStore, "quiet" | "claimNudge">;
  sendText(to: string, text: string): Promise<void>;
  alertWaId?: string;
  now?: Date;
  log?: Pick<Console, "error">;
}): Promise<number> {
  const now = deps.now ?? new Date();
  const hour = (now.getUTCHours() + 1) % 24;
  if (hour < 8 || hour >= 20) return 0;
  const log = deps.log ?? console;
  let sent = 0;
  for (const s of await deps.store.quiet(new Date(now.getTime() - MAX_QUIET_MS), new Date(now.getTime() - QUIET_MS))) {
    if (s.waId === deps.alertWaId || s.step === "done") continue;
    try {
      if (!(await deps.store.claimNudge(s.waId))) continue;
      await deps.sendText(s.waId, listingNudge(s));
      sent++;
    } catch (err) {
      log.error(`Listing reminder to ${s.waId} failed:`, err);
    }
  }
  return sent;
}

type Row = {
  wa_id: string;
  step: ListingStep;
  business_id: string | null;
  business_name: string | null;
  category: string | null;
  area: string | null;
  city: string | null;
  whatsapp_number: string | null;
  source: string | null;
  updated_at: string;
};

export function createSupabaseListingSignups(db: SupabaseClient): ListingSignupStore {
  const read = (r: Row): ListingSignup => ({
    waId: r.wa_id,
    step: r.step,
    businessId: r.business_id,
    businessName: r.business_name,
    category: isCategory(r.category) ? r.category : null,
    area: r.area,
    city: r.city,
    whatsappNumber: r.whatsapp_number,
    source: r.source,
    updatedAt: new Date(r.updated_at),
  });
  return {
    async quiet(from, to) {
      const { data, error } = await db
        .from("directory_signups")
        .select("*")
        .neq("step", "done")
        .is("finished_at", null)
        .is("nudged_at", null)
        .gte("updated_at", from.toISOString())
        .lte("updated_at", to.toISOString())
        .limit(200);
      if (error) throw new Error(`reading unfinished listing sign-ups failed: ${error.message}`);
      return ((data ?? []) as Row[]).map(read);
    },
    async claimNudge(waId) {
      const { data, error } = await db.from("directory_signups").update({ nudged_at: new Date().toISOString() }).eq("wa_id", waId).is("nudged_at", null).select("wa_id");
      if (error) throw new Error(`marking the listing reminder failed: ${error.message}`);
      return (data ?? []).length > 0;
    },
    async get(waId) {
      const { data, error } = await db.from("directory_signups").select("*").eq("wa_id", waId).maybeSingle();
      if (error) throw new Error(`listing sign-up lookup failed: ${error.message}`);
      return data ? read(data as Row) : null;
    },
    async save(waId, c) {
      const at = new Date().toISOString();
      const row: Record<string, unknown> = { wa_id: waId, updated_at: at };
      if (c.step !== undefined) row.step = c.step;
      if (c.businessId !== undefined) row.business_id = c.businessId;
      if (c.businessName !== undefined) row.business_name = c.businessName;
      if (c.category !== undefined) row.category = c.category;
      if (c.area !== undefined) row.area = c.area;
      if (c.city !== undefined) row.city = c.city;
      if (c.whatsappNumber !== undefined) row.whatsapp_number = c.whatsappNumber;
      if (c.source !== undefined) {
        row.source = c.source;
        // Starting again: a fresh start, and a fresh chance of a reminder.
        row.started_at = at;
        row.finished_at = null;
        row.nudged_at = null;
      }
      if (c.finished) row.finished_at = at;
      const { error } = await db.from("directory_signups").upsert(row, { onConflict: "wa_id" });
      if (error) throw new Error(`saving the listing sign-up failed: ${error.message}`);
    },
    async businessOf(waId) {
      const { data: signup, error: e1 } = await db.from("quote_signups").select("business_id, step").eq("wa_id", waId).maybeSingle();
      if (e1) throw new Error(`listing sign-up business lookup failed: ${e1.message}`);
      let q = db.from("quote_businesses").select("id, name, whatsapp_number");
      q = signup?.business_id ? q.eq("id", signup.business_id) : q.eq("owner_wa_id", waId);
      const { data, error } = await q.order("created_at").limit(1);
      if (error) throw new Error(`listing sign-up business lookup failed: ${error.message}`);
      const b = data?.[0];
      return b ? { id: String(b.id), name: String(b.name), whatsappNumber: (b.whatsapp_number as string | null) ?? null } : null;
    },
    async setNumber(businessId, digits) {
      const { error } = await db.from("quote_businesses").update({ whatsapp_number: digits }).eq("id", businessId).is("whatsapp_number", null);
      if (error) throw new Error(`saving the shop's number failed: ${error.message}`);
    },
  };
}
