import { createSupabaseAbout, type BusinessAbout, type OpeningHours } from "../products/quote/about.js";
import type { Lang } from "../core/i18n.js";
import type { Currency } from "../core/money.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertKobo } from "../core/money.js";
import { productSlug } from "../products/quote/pricelist.js";
import type { PriceTier, QuoteLine } from "../products/quote/pricing.js";
import { toRole, type Role, type StaffRole } from "./roles.js";

// What the owner app reads and writes (migration 0049, plus the quote bot's
// own tables). Kept behind interfaces so tests use in-memory versions.

export type { Role } from "./roles.js";

export interface AppUser {
  id: string;
  businessId: string;
  waId: string;
  name: string | null;
  role: Role;
  passwordHash: string | null;
  sessionEpoch: number;
  active: boolean;
  lastLoginAt: Date | null;
}

export interface UserStore {
  get(id: string): Promise<AppUser | null>;
  /** Every active row for this WhatsApp number (one per business they work for). */
  byWaId(waId: string): Promise<AppUser[]>;
  /** The owner's row, made the first time (or switched back on, as owner). */
  ensureOwner(businessId: string, waId: string): Promise<AppUser>;
  team(businessId: string): Promise<AppUser[]>;
  /** Adds or updates a team member; "organiser" only comes from the yarnOga dashboard (an event partner's team). */
  addStaff(businessId: string, waId: string, name: string, role: StaffRole | "organiser"): Promise<AppUser>;
  /** Gives a staff member another role (never the owner's row). It counts from their next page. */
  setRole(businessId: string, userId: string, role: StaffRole): Promise<void>;
  /** Switches a staff member off; their logins stop working at once. */
  removeStaff(businessId: string, userId: string): Promise<void>;
  /** Sets the password on every row for this number and logs out their other logins. */
  setPassword(waId: string, hash: string): Promise<void>;
  /** "Log out everywhere": logins made before now stop working. */
  bumpEpoch(waId: string): Promise<void>;
  touchLogin(userId: string): Promise<void>;
  saveToken(userId: string, hash: string, expires: Date): Promise<void>;
  /** Uses up a login link: the user's id, or null when it's wrong, used or expired. Works once. */
  useToken(hash: string, now: Date): Promise<string | null>;
}

export interface ProductOption {
  id?: string;
  /** e.g. "A5, both sides". */
  name: string;
  minQuantity: number;
  /** Null when stock isn't counted (made to order). */
  stock: number | null;
  /** What one piece costs the business, for profit (QUOTE_COUNTER_SALES). Null: not entered; missing: not read. */
  costKobo?: number | null;
  /** The number under its barcode, for scanning at the counter (QUOTE_BARCODES). Null: none; missing: not read. */
  barcode?: string | null;
  /** Price per piece from each quantity up. Empty: priced by the team. */
  tiers: PriceTier[];
}

export interface ProductInput {
  name: string;
  description: string | null;
  category: string | null;
  unit: string | null;
  leadTimeDays: number | null;
  active: boolean;
  options: ProductOption[];
  /** What the bot asks the customer for before confirming an order of it (migration 0085). Left out, the saved one stays. */
  askFor?: string | null;
  /** A sale on every option (migration 0094): null for none. Left out, the saved one stays (and before 0094, it's never read). */
  sale?: { percent: number; endsAt: Date } | null;
}

export interface ProductRecord extends ProductInput {
  id: string;
  photoPath: string | null;
  /** Extra photos for the shop page's full-screen view (migration 0061). */
  morePhotos: string[];
}

/** Thrown when another product already has that name. */
export class DuplicateProductError extends Error {}

export interface PriceStore {
  products(): Promise<ProductRecord[]>;
  product(id: string): Promise<ProductRecord | null>;
  /** Saves a product and its options; returns its id. Options left out are switched off (old orders keep them). */
  save(id: string | null, input: ProductInput): Promise<string>;
  /** Takes a product off the price list (switched off, so old orders still show it). */
  remove(id: string): Promise<void>;
}

export const PAID_BY = ["cash", "transfer", "pos"] as const;
export type PaidBy = (typeof PAID_BY)[number];

/** A line of a sale, for profit. unitCostKobo is the cost price when it was sold (null: none entered then). */
export interface SoldLine {
  name: string;
  quantity: number;
  totalKobo: number;
  unitCostKobo: number | null;
}

export interface CounterSale {
  id: string;
  at: Date;
  /** Who rang it up. */
  soldBy: string | null;
  paidBy: PaidBy;
  totalKobo: number;
  voided: boolean;
  lines: SoldLine[];
  /** Rung up on the offline till: when it arrived, and what to check (OWNER_APP_OFFLINE). */
  offline?: {
    syncedAt: Date;
    /** Sold more than the stock showed (another till sold some too). */
    short: Array<{ name: string; by: number }>;
    /** The price list changed while the till was offline: what was charged, and the list price now. */
    repriced: Array<{ name: string; chargedKobo: number; listKobo: number }>;
  };
}

/** A sale from the offline till, priced there from its copy of the price list. */
export interface OfflineSale {
  key: string;
  userId: string;
  paidBy: PaidBy;
  /** When the till sold it. */
  soldAt: Date;
  lines: Array<QuoteLine & { listPriceKobo: number | null }>;
}

export type SaleResult =
  | { ok: true; saleId: string; duplicate: boolean }
  | { ok: false; reason: "short"; item: string; left: number }
  | { ok: false; reason: "unknown" };

/** Counter sales (QUOTE_COUNTER_SALES, migration 0060). */
export interface CounterStore {
  /** Records a sale and takes it off the stock in one step. The same key twice records it once. */
  sell(sale: { key: string; userId: string; paidBy: PaidBy; lines: QuoteLine[] }): Promise<SaleResult>;
  /** Cancels a sale and puts its stock back. False when already cancelled. */
  void(saleId: string, userId: string): Promise<boolean>;
  /** Sales made in [from, to), newest first, cancelled ones included. */
  sales(from: Date, to: Date): Promise<CounterSale[]>;
  /**
   * Records a sale from the offline till (migration 0070). Never refused for
   * stock: the goods have already gone. "unknown": an item isn't this business's.
   */
  sellOffline?(sale: OfflineSale): Promise<{ ok: true; saleId: string; duplicate: boolean } | { ok: false; reason: "unknown" }>;
  /** WhatsApp orders paid in [from, to): their lines and any discount. */
  paidOrders(from: Date, to: Date): Promise<Array<{ discountKobo: number; lines: SoldLine[] }>>;
}

export interface ZoneRecord {
  id: string;
  name: string;
  areas: string[];
  feeKobo: number;
}

export interface RiderRecord {
  id: string;
  name: string;
  waId: string;
}

/** A delivery with a rider on it right now, and where the rider last was. */
export interface LiveDelivery {
  id: string;
  orderRef: string;
  status: "assigned" | "picked_up";
  riderName: string | null;
  riderWaId: string | null;
  customerName: string | null;
  customerWaId: string;
  address: string | null;
  /** The drop-off pin, when the customer shared one. */
  drop: { lat: number; lng: number } | null;
  /** Where the rider's page last reported them; null until they start sharing. */
  rider: { lat: number; lng: number; seenAt: Date } | null;
  assignedAt: Date | null;
  /** The customer's tracking page, so the owner sees what the customer sees. */
  trackLink?: string;
}

export interface DeliverySetupStore {
  /** Deliveries with a rider assigned or on the way, oldest first. */
  onTheRoad?(): Promise<LiveDelivery[]>;
  zones(): Promise<ZoneRecord[]>;
  saveZone(id: string | null, zone: Omit<ZoneRecord, "id">): Promise<void>;
  removeZone(id: string): Promise<void>;
  riders(): Promise<RiderRecord[]>;
  addRider(name: string, waId: string): Promise<void>;
  removeRider(id: string): Promise<void>;
}

export interface BankAccount {
  id: string;
  bankName: string;
  bankCode: string | null;
  accountNumber: string;
  accountName: string;
  isPrimary: boolean;
}

export interface AlertNumber {
  id: string;
  waId: string;
  name: string | null;
}

export interface ExportRow {
  ref: string;
  status: string;
  createdAt: Date;
  confirmedAt: Date | null;
  paidAt: Date | null;
  customerName: string | null;
  customerWaId: string;
  items: string;
  totalKobo: number;
}

export interface ChatMessage {
  contactId: string;
  direction: "inbound" | "outbound";
  at: Date;
}

export interface BusinessInfo {
  name: string;
  description: string | null;
  orderPrefix: string;
  ownerWaId: string | null;
  businessDetails: string | null;
  paymentDetails: string | null;
  whatsappNumber: string | null;
  sheetKey: string | null;
}

/** The messages the bot sends on the business's behalf. */
export interface CareSettings {
  payReminders: boolean;
  ratings: boolean;
  dailySummary: boolean;
}

/** One customer as the Customers page shows them. */
export interface CustomerSummary {
  contactId: string;
  name: string | null;
  waId: string;
  /** Confirmed or paid orders. */
  orders: number;
  /** Money from paid orders, in hundredths. */
  spentKobo: number;
  lastOrderAt: Date;
  /** Their average rating out of 5, when they've given any. */
  rating: number | null;
}

/** Everything else for one business (and, for counts, its branches). */
export interface BusinessData {
  /** Everyone who has confirmed an order in the last year, biggest spenders first. */
  customers?(): Promise<CustomerSummary[]>;
  info(): Promise<BusinessInfo | null>;
  saveInfo(info: Omit<BusinessInfo, "sheetKey" | "orderPrefix" | "paymentDetails">): Promise<void>;
  /** Customers' ratings given since then (migration 0054): how many, the average out of 5, and how many said "not good". */
  ratings?(since: Date): Promise<{ count: number; average: number | null; bad: number }>;
  /** Which messages the bot sends for the business (migration 0054); all on unless switched off. */
  care?(): Promise<CareSettings>;
  saveCare?(settings: CareSettings): Promise<void>;
  /** What the owner wrote about the business and its opening hours (migration 0054). */
  about?(): Promise<BusinessAbout | null>;
  saveAbout?(text: string | null, hours: OpeningHours | null): Promise<void>;
  /** The bot's language, the currency prices are in, and voice replies (migration 0051). */
  saveLanguage(settings: { language: Lang; currency: Currency; voiceReplies: boolean }): Promise<void>;
  /** A new key for the Google Sheets link; the old link stops working. */
  newSheetKey(): Promise<string>;
  banks(): Promise<BankAccount[]>;
  addBank(account: Omit<BankAccount, "id" | "isPrimary">): Promise<void>;
  removeBank(id: string): Promise<void>;
  /** Prints this account on invoices. */
  setPrimaryBank(id: string): Promise<void>;
  alertNumbers(): Promise<AlertNumber[]>;
  addAlertNumber(waId: string, name: string | null): Promise<void>;
  removeAlertNumber(id: string): Promise<void>;
  /** When each order was confirmed, since then. */
  confirmedSince(since: Date): Promise<Date[]>;
  /** Best sellers since then: name, pieces and money, most money first. */
  topItems(since: Date, limit: number): Promise<Array<{ name: string; quantity: number; totalKobo: number }>>;
  /** Customers who messaged, and messages in and out, since then. */
  chatCounts(since: Date): Promise<{ customers: number; inbound: number; outbound: number }>;
  /** Every message in and out in [from, to), oldest first, for reply times (at most 10,000). */
  messagesBetween?(from: Date, to: Date): Promise<ChatMessage[]>;
  /** Orders created in [from, to), oldest first, for exports. */
  exportRows(from: Date, to: Date): Promise<ExportRow[]>;
}

const one = <T>(data: T | null, error: { message: string; code?: string } | null, what: string): T | null => {
  if (error) throw new Error(`${what} failed: ${error.message}`);
  return data;
};

type UserRow = {
  id: string;
  business_id: string;
  wa_id: string;
  name: string | null;
  role: string;
  password_hash: string | null;
  session_epoch: number;
  active: boolean;
  last_login_at: string | null;
};
const USER_COLUMNS = "id, business_id, wa_id, name, role, password_hash, session_epoch, active, last_login_at";
const toUser = (r: UserRow): AppUser => ({
  id: r.id,
  businessId: r.business_id,
  waId: r.wa_id,
  name: r.name,
  role: toRole(r.role),
  passwordHash: r.password_hash,
  sessionEpoch: r.session_epoch,
  active: r.active,
  lastLoginAt: r.last_login_at ? new Date(r.last_login_at) : null,
});

export function createSupabaseUsers(db: SupabaseClient): UserStore {
  const bump = async (column: "wa_id" | "id", value: string, extra: Record<string, unknown> = {}) => {
    // No SQL "epoch + 1" through the client: read, then write each row.
    const { data, error } = await db.from("app_users").select("id, session_epoch").eq(column, value);
    if (error) throw new Error(`app_users read failed: ${error.message}`);
    for (const r of data ?? []) {
      const { error: e } = await db
        .from("app_users")
        .update({ session_epoch: Number(r.session_epoch) + 1, ...extra })
        .eq("id", r.id as string);
      if (e) throw new Error(`app_users update failed: ${e.message}`);
    }
  };
  return {
    async get(id) {
      const { data, error } = await db.from("app_users").select(USER_COLUMNS).eq("id", id).maybeSingle();
      const row = one(data, error, "app user lookup");
      return row ? toUser(row as UserRow) : null;
    },
    async byWaId(waId) {
      const { data, error } = await db.from("app_users").select(USER_COLUMNS).eq("wa_id", waId).eq("active", true).order("created_at");
      return (one(data, error, "app users by number") ?? []).map((r) => toUser(r as UserRow));
    },
    async ensureOwner(businessId, waId) {
      const { data, error } = await db
        .from("app_users")
        .upsert({ business_id: businessId, wa_id: waId, role: "owner", active: true }, { onConflict: "business_id,wa_id" })
        .select(USER_COLUMNS)
        .single();
      return toUser(one(data, error, "ensureOwner") as UserRow);
    },
    async team(businessId) {
      const { data, error } = await db.from("app_users").select(USER_COLUMNS).eq("business_id", businessId).eq("active", true).order("created_at");
      return (one(data, error, "team") ?? []).map((r) => toUser(r as UserRow));
    },
    async addStaff(businessId, waId, name, role) {
      const { data, error } = await db
        .from("app_users")
        .upsert({ business_id: businessId, wa_id: waId, name, role, active: true }, { onConflict: "business_id,wa_id" })
        .select(USER_COLUMNS)
        .single();
      return toUser(one(data, error, "addStaff") as UserRow);
    },
    async setRole(businessId, userId, role) {
      const { error } = await db.from("app_users").update({ role }).eq("id", userId).eq("business_id", businessId).neq("role", "owner");
      if (error) throw new Error(`setRole failed: ${error.message}`);
    },
    async removeStaff(businessId, userId) {
      const { data, error } = await db
        .from("app_users")
        .select("id")
        .eq("id", userId)
        .eq("business_id", businessId)
        .neq("role", "owner")
        .maybeSingle();
      if (!one(data, error, "removeStaff")) return;
      await bump("id", userId, { active: false });
    },
    async setPassword(waId, hash) {
      await bump("wa_id", waId, { password_hash: hash });
    },
    async bumpEpoch(waId) {
      await bump("wa_id", waId);
    },
    async touchLogin(userId) {
      const { error } = await db.from("app_users").update({ last_login_at: new Date().toISOString() }).eq("id", userId);
      if (error) throw new Error(`touchLogin failed: ${error.message}`);
    },
    async saveToken(userId, hash, expires) {
      const { error } = await db.from("app_login_tokens").insert({ token_hash: hash, user_id: userId, expires_at: expires.toISOString() });
      if (error) throw new Error(`saveToken failed: ${error.message}`);
    },
    async useToken(hash, now) {
      // One update that only matches an unused, unexpired link, so two clicks can't both log in.
      const { data, error } = await db
        .from("app_login_tokens")
        .update({ used_at: now.toISOString() })
        .eq("token_hash", hash)
        .is("used_at", null)
        .gt("expires_at", now.toISOString())
        .select("user_id");
      const rows = one(data, error, "useToken") ?? [];
      return rows.length ? (rows[0]!.user_id as string) : null;
    },
  };
}

type ProductRow = {
  id: string;
  name: string;
  description: string | null;
  category?: string | null;
  unit?: string | null;
  lead_time_days?: number | null;
  ask_for?: string | null;
  sale_percent?: number | null;
  sale_ends_at?: string | null;
  photo_path?: string | null;
  more_photos?: string[] | null;
  active: boolean;
  created_at: string;
  quote_variants: Array<{
    id: string;
    name: string;
    min_quantity: number;
    stock?: number | null;
    cost_kobo?: number | string | null;
    barcode?: string | null;
    active: boolean;
    created_at: string;
    quote_price_tiers: Array<{ min_quantity: number; unit_price_kobo: number | string }>;
  }>;
};

function toProduct(p: ProductRow): ProductRecord {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    category: p.category ?? null,
    unit: p.unit ?? null,
    leadTimeDays: p.lead_time_days ?? null,
    ...(p.ask_for !== undefined ? { askFor: p.ask_for } : {}),
    ...(p.sale_percent !== undefined ? { sale: p.sale_percent && p.sale_ends_at ? { percent: p.sale_percent, endsAt: new Date(p.sale_ends_at) } : null } : {}),
    photoPath: p.photo_path ?? null,
    morePhotos: p.more_photos ?? [],
    active: p.active,
    options: p.quote_variants
      .filter((v) => v.active)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((v) => ({
        id: v.id,
        name: v.name,
        minQuantity: v.min_quantity,
        stock: v.stock ?? null,
        ...(v.cost_kobo !== undefined ? { costKobo: v.cost_kobo === null ? null : Number(v.cost_kobo) } : {}),
        ...(v.barcode !== undefined ? { barcode: v.barcode } : {}),
        tiers: v.quote_price_tiers
          .map((t) => ({ minQuantity: t.min_quantity, unitPriceKobo: Number(t.unit_price_kobo) }))
          .sort((a, b) => a.minQuantity - b.minQuantity),
      })),
  };
}

// Every product column, so more_photos is read once migration 0061 is run.
const productSelect = (opts: { costs?: boolean; barcodes?: boolean }) =>
  `*, quote_variants(id, name, min_quantity, stock,${opts.costs ? " cost_kobo," : ""}${opts.barcodes ? " barcode," : ""} active, created_at, quote_price_tiers(min_quantity, unit_price_kobo))`;

/**
 * `costs`: read and save cost prices too (migration 0060 adds the column).
 * `barcodes`: the same for barcodes (migration 0067).
 */
export function createSupabasePrices(db: SupabaseClient, businessId: string, opts: { costs?: boolean; barcodes?: boolean; askFor?: boolean } = {}): PriceStore {
  const PRODUCT_SELECT = productSelect(opts);
  async function product(id: string): Promise<ProductRecord | null> {
    const { data, error } = await db.from("quote_products").select(PRODUCT_SELECT).eq("business_id", businessId).eq("id", id).maybeSingle();
    const row = one(data, error, "product");
    return row ? toProduct(row as unknown as ProductRow) : null;
  }

  return {
    async products() {
      const { data, error } = await db
        .from("quote_products")
        .select(PRODUCT_SELECT)
        .eq("business_id", businessId)
        .eq("active", true)
        .order("name");
      return ((one(data, error, "products") ?? []) as unknown as ProductRow[]).map(toProduct);
    },

    product,

    async save(id, input) {
      for (const o of input.options) {
        for (const t of o.tiers) assertKobo(t.unitPriceKobo, "price");
        if (o.costKobo != null) assertKobo(o.costKobo, "cost price");
      }
      const now = new Date().toISOString();
      const fields = {
        name: input.name,
        slug: productSlug(input.name),
        description: input.description,
        category: input.category,
        unit: input.unit,
        lead_time_days: input.leadTimeDays,
        ...(opts.askFor && input.askFor !== undefined ? { ask_for: input.askFor } : {}),
        ...(input.sale !== undefined ? { sale_percent: input.sale?.percent ?? null, sale_ends_at: input.sale?.endsAt.toISOString() ?? null } : {}),
        active: input.active,
        updated_at: now,
      };
      let productId = id;
      if (productId) {
        const { data, error } = await db.from("quote_products").update(fields).eq("id", productId).eq("business_id", businessId).select("id");
        if (error?.code === "23505") throw new DuplicateProductError(input.name);
        if (!(one(data, error, "save product") ?? []).length) throw new Error("save product: not this business's product");
      } else {
        // A product with this name that was taken off earlier comes back instead.
        const { data: old } = await db.from("quote_products").select("id").eq("business_id", businessId).eq("slug", fields.slug).maybeSingle();
        if (old) {
          productId = old.id as string;
          const { error } = await db.from("quote_products").update(fields).eq("id", productId);
          if (error) throw new Error(`revive product failed: ${error.message}`);
        } else {
          const { data, error } = await db.from("quote_products").insert({ ...fields, business_id: businessId }).select("id").single();
          if (error?.code === "23505") throw new DuplicateProductError(input.name);
          productId = (one(data, error, "add product") as { id: string }).id;
        }
      }

      // Options: match by id, else by name (a removed option comes back), else new.
      const { data: existing, error: vErr } = await db.from("quote_variants").select("id, name").eq("product_id", productId);
      const variants = (one(existing, vErr, "options") ?? []) as Array<{ id: string; name: string }>;
      const kept = new Set<string>();
      for (const o of input.options) {
        const match =
          variants.find((v) => o.id && v.id === o.id) ?? variants.find((v) => v.name.toLowerCase() === o.name.toLowerCase() && !kept.has(v.id));
        const row = {
          name: o.name,
          min_quantity: o.minQuantity,
          stock: o.stock,
          ...(opts.costs && o.costKobo !== undefined ? { cost_kobo: o.costKobo } : {}),
          ...(opts.barcodes && o.barcode !== undefined ? { barcode: o.barcode } : {}),
          active: true,
          updated_at: now,
        };
        let variantId: string;
        if (match) {
          const { error } = await db.from("quote_variants").update(row).eq("id", match.id);
          if (error) throw new Error(`save option failed: ${error.message}`);
          variantId = match.id;
        } else {
          const { data, error } = await db.from("quote_variants").insert({ ...row, product_id: productId }).select("id").single();
          variantId = (one(data, error, "add option") as { id: string }).id;
        }
        kept.add(variantId);
        const { error: delErr } = await db.from("quote_price_tiers").delete().eq("variant_id", variantId);
        if (delErr) throw new Error(`clear prices failed: ${delErr.message}`);
        if (o.tiers.length) {
          const { error } = await db
            .from("quote_price_tiers")
            .insert(o.tiers.map((t) => ({ variant_id: variantId, min_quantity: t.minQuantity, unit_price_kobo: t.unitPriceKobo })));
          if (error) throw new Error(`save prices failed: ${error.message}`);
        }
      }
      const dropped = variants.filter((v) => !kept.has(v.id)).map((v) => v.id);
      if (dropped.length) {
        const { error } = await db.from("quote_variants").update({ active: false, updated_at: now }).in("id", dropped);
        if (error) throw new Error(`switch off options failed: ${error.message}`);
      }
      return productId!;
    },

    async remove(id) {
      const { error } = await db
        .from("quote_products")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("business_id", businessId);
      if (error) throw new Error(`remove product failed: ${error.message}`);
    },
  };
}

/** `businessIds` are the business and its branches, for the figures; sales are rung up on `businessId`. */
export function createSupabaseCounter(db: SupabaseClient, businessId: string, businessIds: string[], opts: { offline?: boolean } = {}): CounterStore {
  const soldLine = (r: { name: string; quantity: number; total_kobo: number | string; unit_cost_kobo: number | string | null }): SoldLine => ({
    name: r.name,
    quantity: Number(r.quantity),
    totalKobo: Number(r.total_kobo),
    unitCostKobo: r.unit_cost_kobo === null ? null : Number(r.unit_cost_kobo),
  });
  return {
    async sell({ key, userId, paidBy, lines }) {
      for (const l of lines) assertKobo(l.totalKobo, "line total");
      const { data, error } = await db.rpc("quote_counter_sale", {
        p_business_id: businessId,
        p_sale_key: key,
        p_sold_by: userId,
        p_paid_by: paidBy,
        p_lines: lines.map((l) => ({ variant_id: l.variantId, name: l.name, quantity: l.quantity, unit_price_kobo: l.unitPriceKobo, total_kobo: l.totalKobo })),
      });
      const row = (one(data, error, "counter sale") ?? [])[0] as { result: string; sale_id: string | null; item: string | null; left_in_stock: number | null } | undefined;
      if (row?.result === "ok" || row?.result === "duplicate") return { ok: true, saleId: row.sale_id!, duplicate: row.result === "duplicate" };
      if (row?.result === "short") return { ok: false, reason: "short", item: row.item ?? "", left: row.left_in_stock ?? 0 };
      return { ok: false, reason: "unknown" };
    },
    sellOffline: opts.offline
      ? async ({ key, userId, paidBy, soldAt, lines }) => {
          for (const l of lines) assertKobo(l.totalKobo, "line total");
          const { data, error } = await db.rpc("quote_counter_sale_offline", {
            p_business_id: businessId,
            p_sale_key: key,
            p_sold_by: userId,
            p_paid_by: paidBy,
            p_sold_at: soldAt.toISOString(),
            p_lines: lines.map((l) => ({
              variant_id: l.variantId,
              name: l.name,
              quantity: l.quantity,
              unit_price_kobo: l.unitPriceKobo,
              total_kobo: l.totalKobo,
              list_price_kobo: l.listPriceKobo,
            })),
          });
          const row = (one(data, error, "offline counter sale") ?? [])[0] as { result: string; sale_id: string | null } | undefined;
          if (row?.result === "ok" || row?.result === "duplicate") return { ok: true, saleId: row.sale_id!, duplicate: row.result === "duplicate" };
          return { ok: false, reason: "unknown" };
        }
      : undefined,
    async void(saleId, userId) {
      const { data, error } = await db.rpc("quote_counter_void", { p_business_id: businessId, p_sale_id: saleId, p_voided_by: userId });
      return one(data, error, "cancel counter sale") === true;
    },
    async sales(from, to) {
      const { data, error } = await db
        .from("quote_counter_sales")
        .select(
          opts.offline
            ? "id, created_at, synced_at, paid_by, total_kobo, voided_at, app_users!quote_counter_sales_sold_by_fkey(name, role), quote_counter_sale_items(name, quantity, total_kobo, unit_cost_kobo, unit_price_kobo, short_by, list_price_kobo)"
            : "id, created_at, paid_by, total_kobo, voided_at, app_users!quote_counter_sales_sold_by_fkey(name, role), quote_counter_sale_items(name, quantity, total_kobo, unit_cost_kobo)",
        )
        .in("business_id", businessIds)
        .gte("created_at", from.toISOString())
        .lt("created_at", to.toISOString())
        .order("created_at", { ascending: false })
        .limit(5000);
      type Row = {
        id: string;
        created_at: string;
        paid_by: PaidBy;
        total_kobo: number | string;
        voided_at: string | null;
        synced_at?: string | null;
        app_users: { name: string | null; role: string } | null;
        quote_counter_sale_items: Array<
          Parameters<typeof soldLine>[0] & { unit_price_kobo?: number | string; short_by?: number | null; list_price_kobo?: number | string | null }
        >;
      };
      return ((one(data, error, "counter sales") ?? []) as unknown as Row[]).map((r) => ({
        id: r.id,
        at: new Date(r.created_at),
        soldBy: r.app_users ? (r.app_users.name ?? (toRole(r.app_users.role) === "owner" ? "Owner" : null)) : null,
        paidBy: r.paid_by,
        totalKobo: Number(r.total_kobo),
        voided: r.voided_at !== null,
        lines: r.quote_counter_sale_items.map(soldLine),
        offline: r.synced_at
          ? {
              syncedAt: new Date(r.synced_at),
              short: r.quote_counter_sale_items.filter((i) => i.short_by).map((i) => ({ name: i.name, by: Number(i.short_by) })),
              repriced: r.quote_counter_sale_items
                .filter((i) => i.list_price_kobo != null)
                .map((i) => ({ name: i.name, chargedKobo: Number(i.unit_price_kobo), listKobo: Number(i.list_price_kobo) })),
            }
          : undefined,
      }));
    },
    async paidOrders(from, to) {
      const { data, error } = await db
        .from("quote_orders")
        .select("discount_kobo, quote_order_items(name, quantity, total_kobo, unit_cost_kobo)")
        .in("business_id", businessIds)
        .eq("status", "paid")
        .gte("paid_at", from.toISOString())
        .lt("paid_at", to.toISOString())
        .limit(10_000);
      type Row = { discount_kobo: number | string | null; quote_order_items: Array<Parameters<typeof soldLine>[0]> };
      return ((one(data, error, "paid orders") ?? []) as unknown as Row[]).map((r) => ({
        discountKobo: Number(r.discount_kobo ?? 0),
        lines: r.quote_order_items.map(soldLine),
      }));
    },
  };
}

/** Money a business took in, for its tax summary (QUOTE_TAX_SUMMARY). */
export interface Takings {
  at: Date;
  totalKobo: number;
  kind: "order" | "counter";
}

export interface TaxSalesStore {
  /** Orders paid in [from, to) by when they were paid, and counter sales by when they were rung up (cancelled ones left out). */
  takings(from: Date, to: Date): Promise<Takings[]>;
}

export function createSupabaseTaxSales(db: SupabaseClient, businessIds: string[], opts: { counter: boolean }): TaxSalesStore {
  // A year of a busy shop's sales runs past the 1,000 rows Supabase sends at once, so read page by page.
  const PAGE = 1000;
  async function all<R>(what: string, read: (first: number, last: number) => PromiseLike<{ data: R[] | null; error: { message: string } | null }>): Promise<R[]> {
    const rows: R[] = [];
    for (let first = 0; ; first += PAGE) {
      const { data, error } = await read(first, first + PAGE - 1);
      if (error) throw new Error(`${what} failed: ${error.message}`);
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) return rows;
    }
  }
  return {
    async takings(from, to) {
      const [orders, counter] = await Promise.all([
        all<{ id: string; paid_at: string; total_kobo: number | string }>("tax summary orders", (first, last) =>
          db
            .from("quote_orders")
            .select("id, paid_at, total_kobo")
            .in("business_id", businessIds)
            .eq("status", "paid")
            .gte("paid_at", from.toISOString())
            .lt("paid_at", to.toISOString())
            .order("id")
            .range(first, last),
        ),
        opts.counter
          ? all<{ id: string; created_at: string; total_kobo: number | string }>("tax summary counter sales", (first, last) =>
              db
                .from("quote_counter_sales")
                .select("id, created_at, total_kobo")
                .in("business_id", businessIds)
                .is("voided_at", null)
                .gte("created_at", from.toISOString())
                .lt("created_at", to.toISOString())
                .order("id")
                .range(first, last),
            )
          : Promise.resolve([]),
      ]);
      return [
        ...orders.map((r) => ({ at: new Date(r.paid_at), totalKobo: Number(r.total_kobo), kind: "order" as const })),
        ...counter.map((r) => ({ at: new Date(r.created_at), totalKobo: Number(r.total_kobo), kind: "counter" as const })),
      ];
    },
  };
}

/** A quote or order from someone who came from an ad, for the Ads page (AD_LEADS). */
export interface AdOrder {
  contactId: string;
  status: string;
  createdAt: Date;
}

/** Quotes and orders these people got from the business since `since`. */
export function createSupabaseAdOrders(db: SupabaseClient, businessIds: string[]) {
  return async (contactIds: string[], since: Date): Promise<AdOrder[]> => {
    const out: AdOrder[] = [];
    // Kept to a few hundred ids a request so the address Supabase is sent stays short.
    for (let i = 0; i < contactIds.length; i += 200) {
      const { data, error } = await db
        .from("quote_orders")
        .select("contact_id, status, created_at")
        .in("business_id", businessIds)
        .in("contact_id", contactIds.slice(i, i + 200))
        .gte("created_at", since.toISOString());
      if (error) throw new Error(`ad orders failed: ${error.message}`);
      for (const r of data ?? []) out.push({ contactId: r.contact_id as string, status: r.status as string, createdAt: new Date(r.created_at as string) });
    }
    return out;
  };
}

export function createSupabaseDeliverySetup(db: SupabaseClient, businessId: string, trackLink?: (deliveryId: string) => string): DeliverySetupStore {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    async onTheRoad() {
      const { data, error } = await db
        .from("quote_deliveries")
        .select("id, order_ref, status, rider_name, rider_wa_id, customer_name, customer_wa_id, address, lat, lng, rider_lat, rider_lng, rider_seen_at, assigned_at")
        .eq("business_id", businessId)
        .in("status", ["assigned", "picked_up"])
        .order("assigned_at", { ascending: true })
        .limit(50);
      return (one(data, error, "deliveries on the road") ?? []).map((d) => {
        const lat = num(d.lat), lng = num(d.lng), rLat = num(d.rider_lat), rLng = num(d.rider_lng);
        return {
          id: d.id as string,
          orderRef: d.order_ref as string,
          status: d.status as LiveDelivery["status"],
          riderName: (d.rider_name as string | null) ?? null,
          riderWaId: (d.rider_wa_id as string | null) ?? null,
          customerName: (d.customer_name as string | null) ?? null,
          customerWaId: d.customer_wa_id as string,
          address: (d.address as string | null) ?? null,
          drop: lat !== null && lng !== null ? { lat, lng } : null,
          rider: rLat !== null && rLng !== null && d.rider_seen_at ? { lat: rLat, lng: rLng, seenAt: new Date(d.rider_seen_at as string) } : null,
          assignedAt: d.assigned_at ? new Date(d.assigned_at as string) : null,
          ...(trackLink ? { trackLink: trackLink(d.id as string) } : {}),
        };
      });
    },
    async zones() {
      const { data, error } = await db
        .from("quote_delivery_zones")
        .select("id, name, areas, fee_kobo")
        .eq("business_id", businessId)
        .eq("active", true)
        .order("fee_kobo");
      return (one(data, error, "zones") ?? []).map((z) => ({
        id: z.id as string,
        name: z.name as string,
        areas: (z.areas as string[]) ?? [],
        feeKobo: Number(z.fee_kobo),
      }));
    },
    async saveZone(id, zone) {
      const row = { name: zone.name, areas: zone.areas.map((a) => a.toLowerCase()), fee_kobo: assertKobo(zone.feeKobo, "fee") };
      const { error } = id
        ? await db.from("quote_delivery_zones").update(row).eq("id", id).eq("business_id", businessId)
        : await db.from("quote_delivery_zones").insert({ ...row, business_id: businessId });
      if (error) throw new Error(`save zone failed: ${error.message}`);
    },
    async removeZone(id) {
      const { error } = await db.from("quote_delivery_zones").update({ active: false }).eq("id", id).eq("business_id", businessId);
      if (error) throw new Error(`remove zone failed: ${error.message}`);
    },
    async riders() {
      const { data, error } = await db.from("quote_riders").select("id, name, wa_id").eq("business_id", businessId).eq("active", true).order("name");
      return (one(data, error, "riders") ?? []).map((r) => ({ id: r.id as string, name: r.name as string, waId: r.wa_id as string }));
    },
    async addRider(name, waId) {
      const { error } = await db
        .from("quote_riders")
        .upsert({ business_id: businessId, name, wa_id: waId, active: true }, { onConflict: "business_id,wa_id" });
      if (error) throw new Error(`add rider failed: ${error.message}`);
    },
    async removeRider(id) {
      const { error } = await db.from("quote_riders").update({ active: false }).eq("id", id).eq("business_id", businessId);
      if (error) throw new Error(`remove rider failed: ${error.message}`);
    },
  };
}

/** The bank details printed on invoices, from the account the owner picked. */
export function paymentDetailsText(a: Pick<BankAccount, "bankName" | "accountNumber" | "accountName">): string {
  return `Bank: ${a.bankName}\nAccount number: ${a.accountNumber}\nAccount name: ${a.accountName}`;
}

/**
 * `businessIds` are the business and its branches (for counts and exports);
 * `numberIds` the WhatsApp numbers its chats are on ("" for messages saved
 * without one, on the main number).
 */
export function createSupabaseBusinessData(
  db: SupabaseClient,
  opts: { businessId: string; businessIds: string[]; numberIds: string[]; orderPrefix: string; lineGuestsOf?: string },
): BusinessData {
  const id = opts.businessId;
  const numbers = (q: any) => {
    const real = opts.numberIds.filter(Boolean);
    const filters = [real.length ? `business_number_id.in.(${real.join(",")})` : "", opts.numberIds.includes("") ? "business_number_id.is.null" : ""].filter(Boolean);
    return q.or(filters.join(","));
  };

  /** A shop on the yarnOga quotes line counts only the people who sent its keyword: their contact ids (undefined = everyone). */
  const lineGuests = async (): Promise<string[] | undefined> => {
    if (!opts.lineGuestsOf) return undefined;
    const { data, error } = await db.from("quote_line_guests").select("wa_id").eq("business_id", opts.lineGuestsOf).limit(5000);
    if (error) throw new Error(`line guests failed: ${error.message}`);
    if (!(data ?? []).length) return [];
    const { data: contacts, error: contactError } = await db.from("contacts").select("id").in("wa_id", (data ?? []).map((r) => r.wa_id as string));
    if (contactError) throw new Error(`line guest contacts failed: ${contactError.message}`);
    return (contacts ?? []).map((r) => r.id as string);
  };

  return {
    async info() {
      const { data, error } = await db.from("quote_businesses").select("*").eq("id", id).maybeSingle();
      const r = one(data, error, "business info") as Record<string, unknown> | null;
      if (!r) return null;
      return {
        name: r.name as string,
        description: (r.description as string | null) ?? null,
        orderPrefix: r.order_prefix as string,
        ownerWaId: (r.owner_wa_id as string | null) ?? null,
        businessDetails: (r.business_details as string | null) ?? null,
        paymentDetails: (r.payment_details as string | null) ?? null,
        whatsappNumber: (r.whatsapp_number as string | null) ?? null,
        sheetKey: (r.sheet_key as string | null) ?? null,
      };
    },
    async saveInfo(info) {
      const { error } = await db
        .from("quote_businesses")
        .update({
          name: info.name,
          description: info.description,
          owner_wa_id: info.ownerWaId,
          business_details: info.businessDetails,
          whatsapp_number: info.whatsappNumber,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (error) throw new Error(`save business info failed: ${error.message}`);
    },
    async care() {
      const { data, error } = await db.from("quote_businesses").select("*").eq("id", id).maybeSingle();
      const r = one(data, error, "care settings") as Record<string, unknown> | null;
      return { payReminders: r?.pay_reminders_on !== false, ratings: r?.ratings_on !== false, dailySummary: r?.daily_summary_on !== false };
    },
    async saveCare(c) {
      const { error } = await db
        .from("quote_businesses")
        .update({ pay_reminders_on: c.payReminders, ratings_on: c.ratings, daily_summary_on: c.dailySummary })
        .eq("id", id);
      if (error) throw new Error(`save care settings failed: ${error.message}`);
    },
    about: createSupabaseAbout(db, id),
    async saveAbout(text, hours) {
      const { error } = await db.from("quote_businesses").update({ about: text, opening_hours: hours, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw new Error(`save about failed: ${error.message}`);
    },
    async saveLanguage(settings) {
      const { error } = await db
        .from("quote_businesses")
        // updated_at makes the bot pick the change up straight away.
        .update({ language: settings.language, currency: settings.currency, voice_replies: settings.voiceReplies, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw new Error(`save language failed: ${error.message}`);
    },
    async newSheetKey() {
      const key = crypto.randomUUID().replace(/-/g, "");
      const { error } = await db.from("quote_businesses").update({ sheet_key: key }).eq("id", id);
      if (error) throw new Error(`newSheetKey failed: ${error.message}`);
      return key;
    },
    async banks() {
      const { data, error } = await db.from("quote_bank_accounts").select("*").eq("business_id", id).order("created_at");
      return (one(data, error, "banks") ?? []).map((b) => ({
        id: b.id as string,
        bankName: b.bank_name as string,
        bankCode: (b.bank_code as string | null) ?? null,
        accountNumber: b.account_number as string,
        accountName: b.account_name as string,
        isPrimary: b.is_primary as boolean,
      }));
    },
    async addBank(a) {
      const { count } = await db.from("quote_bank_accounts").select("id", { count: "exact", head: true }).eq("business_id", id);
      const first = !count;
      const { error } = await db.from("quote_bank_accounts").insert({
        business_id: id,
        bank_name: a.bankName,
        bank_code: a.bankCode,
        account_number: a.accountNumber,
        account_name: a.accountName,
        is_primary: first,
      });
      if (error) throw new Error(error.code === "23505" ? "That account is already saved." : `add bank failed: ${error.message}`);
      if (first) await setInvoiceDetails(a);
    },
    async removeBank(bankId) {
      const { error } = await db.from("quote_bank_accounts").delete().eq("id", bankId).eq("business_id", id);
      if (error) throw new Error(`remove bank failed: ${error.message}`);
    },
    async setPrimaryBank(bankId) {
      const { data, error } = await db.from("quote_bank_accounts").select("*").eq("id", bankId).eq("business_id", id).maybeSingle();
      const b = one(data, error, "bank lookup");
      if (!b) return;
      // Clear first: only one primary account is allowed at a time.
      const clear = await db.from("quote_bank_accounts").update({ is_primary: false }).eq("business_id", id);
      if (clear.error) throw new Error(`setPrimaryBank failed: ${clear.error.message}`);
      const set = await db.from("quote_bank_accounts").update({ is_primary: true }).eq("id", bankId);
      if (set.error) throw new Error(`setPrimaryBank failed: ${set.error.message}`);
      await setInvoiceDetails({ bankName: b.bank_name, accountNumber: b.account_number, accountName: b.account_name });
    },
    async alertNumbers() {
      const { data, error } = await db.from("quote_alert_numbers").select("id, wa_id, name").eq("business_id", id).order("created_at");
      return (one(data, error, "alert numbers") ?? []).map((a) => ({ id: a.id as string, waId: a.wa_id as string, name: (a.name as string | null) ?? null }));
    },
    async addAlertNumber(waId, name) {
      const { error } = await db.from("quote_alert_numbers").upsert({ business_id: id, wa_id: waId, name }, { onConflict: "business_id,wa_id" });
      if (error) throw new Error(`add alert number failed: ${error.message}`);
    },
    async removeAlertNumber(alertId) {
      const { error } = await db.from("quote_alert_numbers").delete().eq("id", alertId).eq("business_id", id);
      if (error) throw new Error(`remove alert number failed: ${error.message}`);
    },
    async confirmedSince(since) {
      const { data, error } = await db
        .from("quote_orders")
        .select("confirmed_at")
        .in("business_id", opts.businessIds)
        .gte("confirmed_at", since.toISOString())
        .neq("status", "cancelled")
        .limit(10_000);
      return (one(data, error, "confirmedSince") ?? []).map((r) => new Date(r.confirmed_at as string));
    },
    async topItems(since, limit) {
      const { data, error } = await db
        .from("quote_order_items")
        .select("name, quantity, total_kobo, quote_orders!inner(business_id, status, confirmed_at)")
        .in("quote_orders.business_id", opts.businessIds)
        .in("quote_orders.status", ["confirmed", "paid"])
        .gte("quote_orders.confirmed_at", since.toISOString())
        .limit(10_000);
      const totals = new Map<string, { name: string; quantity: number; totalKobo: number }>();
      for (const r of one(data, error, "topItems") ?? []) {
        const t = totals.get(r.name as string) ?? { name: r.name as string, quantity: 0, totalKobo: 0 };
        t.quantity += Number(r.quantity);
        t.totalKobo += Number(r.total_kobo);
        totals.set(t.name, t);
      }
      return [...totals.values()].sort((a, b) => b.totalKobo - a.totalKobo).slice(0, limit);
    },
    async customers() {
      const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
      const { data, error } = await db
        .from("quote_orders")
        .select("contact_id, status, total_kobo, confirmed_at, rating, contacts(wa_id, name)")
        .in("business_id", opts.businessIds)
        .in("status", ["confirmed", "paid"])
        .gte("confirmed_at", since)
        .order("confirmed_at", { ascending: false })
        .limit(10_000);
      const byContact = new Map<string, CustomerSummary & { stars: number[] }>();
      for (const r of one(data, error, "customers") ?? []) {
        const contact = (Array.isArray(r.contacts) ? r.contacts[0] : r.contacts) as { wa_id?: string; name?: string | null } | null;
        if (!contact?.wa_id || !r.confirmed_at) continue;
        const id = r.contact_id as string;
        const c = byContact.get(id) ?? { contactId: id, name: contact.name ?? null, waId: contact.wa_id, orders: 0, spentKobo: 0, lastOrderAt: new Date(r.confirmed_at as string), rating: null, stars: [] };
        c.orders++;
        if (r.status === "paid") c.spentKobo += Number(r.total_kobo);
        if (r.rating != null) c.stars.push(Number(r.rating));
        byContact.set(id, c);
      }
      return [...byContact.values()]
        .map(({ stars, ...c }) => ({ ...c, rating: stars.length ? Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 10) / 10 : null }))
        .sort((a, b) => b.spentKobo - a.spentKobo || b.orders - a.orders);
    },
    async ratings(since) {
      const { data, error } = await db
        .from("quote_orders")
        .select("rating")
        .in("business_id", opts.businessIds)
        .not("rating", "is", null)
        .gte("rated_at", since.toISOString())
        .limit(10_000);
      const stars = (one(data, error, "ratings") ?? []).map((r) => Number(r.rating));
      const total = stars.reduce((a, b) => a + b, 0);
      return { count: stars.length, average: stars.length ? Math.round((total / stars.length) * 10) / 10 : null, bad: stars.filter((x) => x <= 1).length };
    },
    async chatCounts(since) {
      const people = await lineGuests();
      if (people?.length === 0) return { customers: 0, inbound: 0, outbound: 0 };
      const base = () => {
        const q = numbers(db.from("messages").select("contact_id", { count: "exact" }).gte("created_at", since.toISOString()));
        return people ? q.in("contact_id", people) : q;
      };
      const [inbound, outbound] = await Promise.all([base().eq("direction", "inbound").limit(5000), base().eq("direction", "outbound").limit(1)]);
      if (inbound.error) throw new Error(`chatCounts failed: ${inbound.error.message}`);
      if (outbound.error) throw new Error(`chatCounts failed: ${outbound.error.message}`);
      const customers = new Set(((inbound.data ?? []) as Array<{ contact_id: string }>).map((r) => r.contact_id)).size;
      return { customers, inbound: inbound.count ?? 0, outbound: outbound.count ?? 0 };
    },
    async messagesBetween(from, to) {
      const people = await lineGuests();
      if (people?.length === 0) return [];
      let q = numbers(db.from("messages").select("contact_id, direction, created_at").gte("created_at", from.toISOString()).lt("created_at", to.toISOString()));
      if (people) q = q.in("contact_id", people);
      const { data, error } = await q.order("created_at").limit(10_000);
      if (error) throw new Error(`messagesBetween failed: ${error.message}`);
      return ((data ?? []) as Array<{ contact_id: string; direction: "inbound" | "outbound"; created_at: string }>).map((r) => ({
        contactId: r.contact_id,
        direction: r.direction,
        at: new Date(r.created_at),
      }));
    },
    async exportRows(from, to) {
      const { data, error } = await db
        .from("quote_orders")
        .select("order_number, status, created_at, confirmed_at, paid_at, total_kobo, contacts(wa_id, name), quote_order_items(name, quantity)")
        .in("business_id", opts.businessIds)
        .gte("created_at", from.toISOString())
        .lt("created_at", to.toISOString())
        .order("created_at")
        .limit(20_000);
      type Row = {
        order_number: number | string;
        status: string;
        created_at: string;
        confirmed_at: string | null;
        paid_at: string | null;
        total_kobo: number | string;
        contacts: { wa_id: string; name: string | null };
        quote_order_items: Array<{ name: string; quantity: number }>;
      };
      return ((one(data, error, "exportRows") ?? []) as unknown as Row[]).map((r) => ({
        ref: `${opts.orderPrefix}-${r.order_number}`,
        status: r.status,
        createdAt: new Date(r.created_at),
        confirmedAt: r.confirmed_at ? new Date(r.confirmed_at) : null,
        paidAt: r.paid_at ? new Date(r.paid_at) : null,
        customerName: r.contacts?.name ?? null,
        customerWaId: r.contacts?.wa_id ?? "",
        items: r.quote_order_items.map((i) => `${i.quantity} x ${i.name}`).join(", "),
        totalKobo: Number(r.total_kobo),
      }));
    },
  };

  async function setInvoiceDetails(a: Pick<BankAccount, "bankName" | "accountNumber" | "accountName">) {
    const { error } = await db
      .from("quote_businesses")
      // A new invoice account needs a new Paystack subaccount: the next pay link makes it (subaccounts.ts).
      .update({ payment_details: paymentDetailsText(a), paystack_subaccount: null, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw new Error(`invoice bank details failed: ${error.message}`);
  }
}
