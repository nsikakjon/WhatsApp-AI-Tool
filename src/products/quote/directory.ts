import type { SupabaseClient } from "@supabase/supabase-js";
import type { Reply } from "../../core/product.js";
import type { IncomingMessage } from "../../core/whatsapp/types.js";
import { cleanHours, type OpeningHours } from "./about.js";

// The yarnOga shop directory (QUOTE_DIRECTORY, migration 0108): a public page
// at yarnoga.com/shops listing businesses that use yarnOga, each card opening
// the business's own shop page.
//
// Nobody is listed without saying yes. An owner sends "list me", picks what
// they sell from a list and types their area and city, and the shop shows
// straight away. "unlist" takes it off. The owner app has the same switch on
// the posters page. yarnOga can hide a listing from the dashboard; the owner's
// own choice is kept, so hiding never lists anyone.
//
// The directory shows only what the owner gave us: the name, what they sell,
// where they are, the logo or cover photo and opening hours. Customers reach
// the business through its shop page, never a number on the directory.

export const CATEGORIES = [
  { id: "printing", name: "Printing and signs" },
  { id: "food", name: "Food and drinks" },
  { id: "fashion", name: "Fashion and tailoring" },
  { id: "beauty", name: "Beauty, hair and spa" },
  { id: "health", name: "Pharmacy and health" },
  { id: "gadgets", name: "Phones and gadgets" },
  { id: "events", name: "Events and parties" },
  { id: "home", name: "Home and building" },
  { id: "services", name: "Services" },
  { id: "other", name: "Other" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const categoryName = (id: string | null) => CATEGORIES.find((c) => c.id === id)?.name ?? null;
export const isCategory = (id: unknown): id is CategoryId => CATEGORIES.some((c) => c.id === id);

export interface Listing {
  listed: boolean;
  category: CategoryId | null;
  area: string | null;
  city: string | null;
  /** Hidden by yarnOga from the dashboard. */
  hidden: boolean;
}

export interface DirectoryStore {
  /** Null until migration 0108 is run. */
  get(businessId: string): Promise<Listing | null>;
  save(businessId: string, change: Partial<Pick<Listing, "listed" | "category" | "area" | "city">>): Promise<void>;
  /** Every business on the directory now, newest first. */
  entries(): Promise<DirectoryEntry[]>;
  /** True once only: for an unlisted business that hasn't been offered a listing yet, marking it offered. */
  claimOffer(businessId: string): Promise<boolean>;
}

/** One card on the directory. */
export interface DirectoryEntry {
  id: string;
  name: string;
  /** The shop page's name, as in /shop/<slug>. */
  slug: string;
  /** What the business does, from Settings. */
  tagline: string | null;
  category: CategoryId;
  area: string | null;
  city: string;
  hasCover: boolean;
  hours: OpeningHours | null;
  accent: string | null;
  listedAt: Date | null;
  /** Business of the week until this time (picked on the dashboard), or null. */
  featuredUntil: Date | null;
}

/**
 * Whether a business row may show on the directory and its shop page: listed,
 * not hidden, with a shop name, a number customers message, a category and a
 * city. A business switched off by yarnOga stays off, except one that has
 * never had its own WhatsApp number connected (it answers on the owner's phone).
 */
export function showable(r: Record<string, unknown>): boolean {
  return Boolean(
    r.directory_listed &&
      !r.directory_hidden &&
      r.shop_slug &&
      r.whatsapp_number &&
      isCategory(r.directory_category) &&
      typeof r.directory_city === "string" &&
      r.directory_city.trim() &&
      (r.active || !r.phone_number_id),
  );
}

/** A listing is ready once it has a category and at least a city. */
export const complete = (l: Listing) => Boolean(l.category && l.city);

const PLACE_PART = /^[\p{L}][\p{L}\p{M}\d .'-]{0,39}$/u;
const COUNTRY = /^(nigeria|ng|naija)$/i;

/** "lekki phase 1, lagos" -> { area: "Lekki Phase 1", city: "Lagos" }; "Uyo" -> city only. Null when it doesn't look like a place. */
export function parsePlace(text: string): { area: string | null; city: string } | null {
  const parts = text
    .split(/[,\n]/)
    .map((p) => p.trim().replace(/\s+/g, " ").replace(/\.+$/, "").replace(/\s+state$/i, ""))
    .filter((p) => p && !COUNTRY.test(p));
  if (parts.length < 1 || parts.length > 2 || !parts.every((p) => PLACE_PART.test(p) && !/\.\S/.test(p))) return null;
  const tidy = (p: string) => p.replace(/(^|[\s-])(\p{L})/gu, (_, gap: string, ch: string) => gap + ch.toUpperCase());
  const city = tidy(parts[parts.length - 1]!);
  const area = parts.length > 1 ? tidy(parts[0]!) : null;
  return { area: area && area.toLowerCase() !== city.toLowerCase() ? area : null, city };
}

/** The tappable list of categories; each row's id comes back as the owner's message. */
export function categoryList(body: string): NonNullable<Reply["list"]> {
  return { body, button: "Choose", rows: CATEGORIES.map((c) => ({ id: `list as ${c.id}`, title: c.name })) };
}

/** "list as printing": what a tap on the category list sends. */
export function pickedCategory(text: string): CategoryId | null {
  const m = text.trim().toLowerCase().match(/^list as ([a-z]+)$/);
  return m && isCategory(m[1]) ? m[1] : null;
}

/** Cities an owner may send on their own, without an area. */
const CITIES = new Set([
  "lagos", "abuja", "uyo", "calabar", "port harcourt", "ibadan", "kano", "kaduna", "enugu", "owerri", "benin city", "warri", "asaba",
  "onitsha", "aba", "akure", "abeokuta", "ilorin", "jos", "eket", "ikot ekpene", "yenagoa", "umuahia", "awka", "osogbo", "ado ekiti",
  "makurdi", "lokoja", "minna", "sokoto", "maiduguri", "bauchi", "gombe", "yola", "jalingo", "lafia", "dutse", "katsina", "damaturu",
]);

/** An area and city ("Lekki, Lagos") or a known city on its own, rather than another command. */
export const looksLikePlace = (text: string) => text.length <= 80 && (text.includes(",") || CITIES.has(text.trim().toLowerCase().replace(/[.!]+$/, "")));

export const LIST_ME = /^(please )?(list me|list my (shop|business|store)|add me to the directory|directory( listing)?)[.!]*$/i;
export const UNLIST = /^(please )?(unlist( me| my (shop|business|store))?|remove (me|my (shop|business|store)) from the directory)[.!]*$/i;

const STEP_MINUTES = 30;

/**
 * "list me", "unlist" and the two questions in between, for the owner of one
 * business on its own number. Which question is waiting is kept in memory: after
 * a restart the owner just sends "list me" again. Pass the same `waiting` map
 * to every build of the business's bot, since a bot is built again whenever
 * its settings change.
 */
export function createDirectoryOwner(opts: {
  businessId: string;
  businessName: string;
  store: DirectoryStore;
  /** The directory's public address, e.g. https://yarnoga.com/shops. */
  directoryLink: string;
  /** Whether customers have a number to message: without one the shop page stays closed. */
  hasNumber(): Promise<boolean>;
  /** Called when the business goes on the directory (the new-listing alert). */
  onListed?(businessId: string): Promise<void>;
  /** Business id -> when it was asked for its area and city. */
  waiting?: Map<string, Date>;
  now?: () => Date;
}) {
  const now = opts.now ?? (() => new Date());
  const waiting = opts.waiting ?? new Map<string, Date>();

  const listedText = async (l: Listing) => {
    const where = [l.area, l.city].filter(Boolean).join(", ");
    const lines = [
      `Done. ${opts.businessName} is in the yarnOga directory under ${categoryName(l.category)}, ${where}:`,
      opts.directoryLink,
      "",
      "Customers see your name, what you sell, where you are and your shop page, where they order from you on WhatsApp. Send *unlist* any time to take it off.",
    ];
    if (l.hidden) lines.push("", "Note: the yarnOga team has paused your listing. Reply here if you think that's a mistake.");
    else if (!(await opts.hasNumber())) lines.push("", "⚠️ Add the WhatsApp number your customers message in the owner app's Settings (send *app*). Until then your card doesn't show.");
    return lines.join("\n");
  };

  return {
    /** The directory's address, for the "Get a free shop page" line on Free plan quotes. */
    link: opts.directoryLink,
    /**
     * One line inviting an owner who isn't listed onto the directory, added to
     * the first reply the owner gets from their bot. Once per business, ever.
     */
    async offerOnce(): Promise<string | null> {
      const claimed = await opts.store.claimOffer(opts.businessId).catch(() => false);
      return claimed ? `New and free: put ${opts.businessName} on the yarnOga directory, so people near you find your shop page. Send *list me* to start.` : null;
    },
    async ownerCommand(msg: IncomingMessage): Promise<Reply | null> {
      const text = (msg.text ?? "").trim();
      if (!text) return null;

      if (UNLIST.test(text)) {
        const l = await opts.store.get(opts.businessId);
        if (!l) return { text: "The directory isn't ready yet. Please try again later." };
        waiting.delete(opts.businessId);
        if (!l.listed) return { text: "Your shop isn't in the yarnOga directory. Send *list me* if you'd like it there." };
        await opts.store.save(opts.businessId, { listed: false });
        return { text: "Done. Your shop is off the yarnOga directory. Your shop page and link still work as before.\n\nSend *list me* to come back any time." };
      }

      if (LIST_ME.test(text)) {
        const l = await opts.store.get(opts.businessId);
        if (!l) return { text: "The directory isn't ready yet. Please try again later." };
        if (l.listed && complete(l)) {
          return {
            text: `${await listedText(l)}\n\nTo change what you sell or where you are, pick from the list below.`,
            list: categoryList("What do you sell?"),
          };
        }
        return {
          text: [
            `Get ${opts.businessName} into the yarnOga directory at ${opts.directoryLink}, free.`,
            "",
            "People looking for a business near them find your card, open your shop page and order from you on WhatsApp. We only show your name, what you sell, your area and city, your logo or cover photo and your opening hours, never your phone number.",
          ].join("\n"),
          list: categoryList("First, what do you sell?"),
        };
      }

      const category = pickedCategory(text);
      if (category) {
        const l = await opts.store.get(opts.businessId);
        if (!l) return { text: "The directory isn't ready yet. Please try again later." };
        await opts.store.save(opts.businessId, { category });
        waiting.set(opts.businessId, now());
        return { text: `${categoryName(category)}, got it. Which area and city are you in? For example: *Lekki, Lagos* or *Ewet Housing, Uyo*` };
      }

      const askedAt = waiting.get(opts.businessId);
      if (askedAt && now().getTime() - askedAt.getTime() < STEP_MINUTES * 60_000 && looksLikePlace(text)) {
        const place = parsePlace(text);
        if (!place) return { text: "Please send your area and city with a comma between them, for example *Lekki, Lagos*." };
        waiting.delete(opts.businessId);
        const before = await opts.store.get(opts.businessId);
        if (!before) return { text: "The directory isn't ready yet. Please try again later." };
        await opts.store.save(opts.businessId, { area: place.area, city: place.city, ...(before.listed ? {} : { listed: true }) });
        if (!before.listed && opts.onListed) await opts.onListed(opts.businessId).catch(() => undefined);
        return { text: await listedText({ ...before, ...place, listed: true }) };
      }
      // Anything else is another command: the question stays open for its 30 minutes.
      return null;
    },
  };
}

type ListingRow = {
  directory_listed?: boolean;
  directory_category?: string | null;
  directory_area?: string | null;
  directory_city?: string | null;
  directory_hidden?: boolean;
};

export function createSupabaseDirectory(db: SupabaseClient): DirectoryStore {
  return {
    async get(businessId) {
      // Every column, so it reads null instead of failing before migration 0108.
      const { data, error } = await db.from("quote_businesses").select("*").eq("id", businessId).maybeSingle();
      if (error) throw new Error(`directory listing lookup failed: ${error.message}`);
      const r = data as ListingRow | null;
      if (!r || !("directory_listed" in r)) return null;
      return {
        listed: Boolean(r.directory_listed),
        category: isCategory(r.directory_category) ? r.directory_category : null,
        area: r.directory_area ?? null,
        city: r.directory_city ?? null,
        hidden: Boolean(r.directory_hidden),
      };
    },
    async save(businessId, c) {
      const row: Record<string, unknown> = {};
      if (c.category !== undefined) row.directory_category = c.category;
      if (c.area !== undefined) row.directory_area = c.area;
      if (c.city !== undefined) row.directory_city = c.city;
      if (c.listed !== undefined) {
        row.directory_listed = c.listed;
        if (c.listed) row.directory_listed_at = new Date().toISOString();
      }
      const { error } = await db.from("quote_businesses").update(row).eq("id", businessId);
      if (error) throw new Error(`saving the directory listing failed: ${error.message}`);
    },
    async claimOffer(businessId) {
      const { data, error } = await db
        .from("quote_businesses")
        .update({ directory_offer_sent_at: new Date().toISOString() })
        .eq("id", businessId)
        .eq("directory_listed", false)
        .is("directory_offer_sent_at", null)
        .select("id");
      if (error) throw new Error(`marking the directory offer failed: ${error.message}`);
      return (data ?? []).length > 0;
    },
    async entries() {
      const { data, error } = await db
        .from("quote_businesses")
        .select("*")
        .eq("directory_listed", true)
        .eq("directory_hidden", false)
        .order("directory_listed_at", { ascending: false })
        .limit(2000);
      if (error) throw new Error(`reading the directory failed: ${error.message}`);
      return ((data ?? []) as Array<Record<string, unknown>>).filter(showable).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        slug: String(r.shop_slug),
        tagline: typeof r.description === "string" && r.description.trim() ? r.description.trim() : null,
        category: r.directory_category as CategoryId,
        area: typeof r.directory_area === "string" && r.directory_area.trim() ? r.directory_area.trim() : null,
        city: String(r.directory_city).trim(),
        hasCover: Boolean(r.shop_cover_path),
        hours: cleanHours(r.opening_hours),
        accent: typeof r.shop_accent === "string" ? r.shop_accent : null,
        listedAt: r.directory_listed_at ? new Date(String(r.directory_listed_at)) : null,
        featuredUntil: r.directory_featured_until ? new Date(String(r.directory_featured_until)) : null,
      }));
    },
  };
}
