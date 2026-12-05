import type { Lang } from "../core/i18n.js";
import type { Currency } from "../core/money.js";
import type { Context } from "hono";
import type { InboxStore } from "../core/inbox/store.js";
import type { MessageStore } from "../core/db/store.js";
import type { HealthReport } from "../core/health.js";
import type { Product } from "../core/product.js";
import type { WhatsAppClient } from "../core/whatsapp/client.js";
import type { BoardStore } from "../products/quote/board.js";
import type { PlanFeatures } from "../products/quote/features.js";
import type { ShopLookStore } from "../products/quote/shop.js";
import type { AiPack } from "../products/quote/topups.js";
import type { AdLead } from "../core/ads.js";
import type { AdOrder, AppUser, BusinessData, CounterStore, DeliverySetupStore, PriceStore, TaxSalesStore } from "./store.js";
import type { VerificationStore } from "../compliance/store.js";

/** One quote business as the app sees it. Built by the server for whoever is logged in. */
export interface AppBusiness {
  id: string;
  name: string;
  orderPrefix: string;
  /** Its language and the currency its prices are in (migration 0051). */
  language: Lang;
  currency: Currency;
  /** Voice notes are answered with a voice note. */
  voiceReplies: boolean;
  /** Business #1 on the main number: its name and details come from Railway variables, not the app. */
  fromEnv: boolean;
  /** The WhatsApp Phone number ID its chats are on. */
  numberId: string;
  /** The main number also has old messages saved without a number. */
  includeUnnumbered: boolean;
  /**
   * Set for a shop on the yarnOga quotes line (its id): that number carries
   * everyone's chats, so the inbox shows only people who sent its keyword.
   */
  lineGuestsOf?: string;
  /** Set when the business is an event partner (dashboard Partnerships): the event's last day, if set. */
  event?: { endsOn: string | null };
  features?: PlanFeatures;
  board: BoardStore;
  prices: PriceStore;
  /** Files customers sent in the chat (QUOTE_CUSTOMER_FILES); without it the inbox and board don't show them. */
  customerFiles?: import("../products/quote/customer-files.js").CustomerFileStore;
  /** Product photos (QUOTE_CATALOGUE); without it the photo box is hidden. */
  photos?: {
    savePhoto(productId: string, data: Uint8Array, mimeType: string): Promise<void>;
    saveMorePhotos?(productId: string, photos: Array<{ data: Uint8Array; mimeType: string }>): Promise<void>;
    photo(path: string): Promise<{ data: Uint8Array; mimeType: string } | null>;
  };
  /** Counter sales and cost prices (QUOTE_COUNTER_SALES); without it both are hidden. */
  counter?: CounterStore;
  /** Barcodes on the price list and scanning on the counter sale screen (QUOTE_BARCODES, needs counter). */
  barcodes?: boolean;
  /** Riders and zones (QUOTE_DELIVERY); without it the page explains how to switch delivery on. */
  delivery?: DeliverySetupStore;
  /**
   * Shipbubble couriers for addresses outside the zones. `available` is false
   * when yarnOga hasn't set them up or the business isn't in naira; `set` is
   * missing for business #1, where QUOTE_COURIER_DELIVERY decides.
   */
  courier?: { available: boolean; on: boolean; set?(on: boolean): Promise<void> };
  data: BusinessData;
  logo(): Promise<Uint8Array | null>;
  saveLogo(data: Uint8Array, mimeType: string): Promise<void>;
  /** Marks an order paid and sends the customer's receipt, like "paid KP-1001" on WhatsApp. */
  markPaid?(orderNumber: number): Promise<boolean>;
  /** The business's own bot with test orders kept in memory, for "Test your bot". */
  testBot?(): Product;
  /** The business's plan and its monthly order limit (null = no limit), or null when it isn't on a plan. */
  plan?(): Promise<{ name: string; orderLimit: number | null } | null>;
  /** AI reply packs (QUOTE_AI_TOPUPS): replies bought this month, packs on sale, and a payment link for one. */
  topUps?: {
    extra(month: string): Promise<number>;
    packs(): Promise<AiPack[]>;
    link(packCode: string, waId: string): Promise<{ url: string } | null>;
  };
  /** Sending a flyer to the customers who opted in to offers (broadcasts with a picture template); without it the button is hidden. */
  sendFlyer?: {
    /** Who opted in, the messages left (this month's and the pack's) and the messages the plan gives a month (0: none). */
    reach(): Promise<{ optedIn: number; left: number; monthly: number }>;
    /** Message packs on sale (migration 0083). */
    packs: import("../products/quote/broadcast-packs.js").MessagePacks;
    send(body: string, jpeg: Uint8Array, waId: string): Promise<{ outcome: "queued"; id: number; recipients: number } | { outcome: "not_on_plan" | "nobody" | "limit_reached" }>;
  };
  /** How many business flyers the plan makes a month, and flyer packs (migration 0082); without it flyers have no limit. */
  flyers?: import("../products/quote/flyer-packs.js").FlyerAllowance;
  /** Bot messages sent this month and the plan's allowance (null = no cap). */
  botMessages?(): Promise<{ sent: number; limit: number | null } | null>;
  /**
   * Paying its riders and staff (QUOTE_PAYOUTS, naira only): the payout
   * balance, Paystack Transfers, and a Paystack link to add money.
   */
  payouts?: {
    service: import("./payouts.js").Payouts;
    topUpLink(waId: string, amountKobo: number): Promise<string>;
    /** Paystack's recipient code for a bank account (it checks the account first). */
    recipient(accountName: string, accountNumber: string, bankCode: string): Promise<string>;
  };
  /** Leads from WhatsApp ads on its numbers (AD_LEADS); without it the Ads page is hidden. */
  ads?: {
    leads(now: Date): Promise<AdLead[]>;
    orders(contactIds: string[], since: Date): Promise<AdOrder[]>;
  };
  /** Monthly sales for VAT and the presumptive tax (QUOTE_TAX_SUMMARY); without it the page is hidden. */
  tax?: TaxSalesStore;
  /** The business advisor (QUOTE_BUSINESS_ADVISOR, Pro and above): questions answered from the shop's own figures. */
  advisor?: import("./advisor/index.js").Advisor;
  /** Monthly payments from regular customers (QUOTE_MONTHLY_PAYMENTS, naira, needs a Paystack subaccount). */
  monthly?: import("../products/quote/monthly.js").Monthly;
  /** Whether the owner can add staff and change their roles; false when the plan doesn't include it (plan-locks.ts). */
  staffLogins?: boolean;
  /** Pay links (Paystack) on its invoices, and yarnOga's fee on them in hundredths of a percent. */
  payLinks?: { on: boolean; feeBasisPoints(): Promise<number>; feeCap?(): Promise<number | null> };
}

/** Banks from Paystack, to pick from and check account names. Optional. */
export interface BankDirectory {
  banks(): Promise<Array<{ name: string; code: string }>>;
  /** The account's name as the bank has it, or null when the number isn't found. */
  resolve(accountNumber: string, bankCode: string): Promise<string | null>;
}

export interface OwnerAppDeps {
  /** Signs login cookies. The WhatsApp app secret is used, like the other signed links. */
  secret: string;
  /** e.g. https://app.yarnoga.com, used in links. */
  publicUrl: string;
  users: import("./store.js").UserStore;
  /**
   * Event partners (src/dashboard/partner-access.ts). After the event's last
   * day, organisers see only its report, for a month, and then can't log in.
   */
  events?: {
    /** The event this business is the shop for, or null. */
    find(businessId: string): Promise<{ endsOn: string | null } | null>;
    /** The event report as a whole page, or null. */
    reportPage(businessId: string): Promise<string | null>;
  };
  business(id: string): Promise<AppBusiness | null>;
  inbox?: { store: InboxStore; messages: MessageStore; whatsapp: WhatsAppClient };
  health?: () => Promise<HealthReport>;
  healthLabels?: Record<string, string>;
  banks?: BankDirectory;
  support: { email: string; waNumber?: string };
  /** Business verification (migration 0050): owners send details and documents for yarnOga to check. */
  verification?: {
    store: VerificationStore;
    /** Tells yarnOga a business has sent its details for review. */
    onSubmitted?(businessId: string, businessName: string): Promise<void>;
    /** Whether this business's pay links are limited until it's verified (AML_CONTROLS). */
    payLinkLimits?(businessId: string): boolean;
  };
  /** The owner's email for receipts and, if they tick the box, setup tips (EMAILS_ENABLED, migration 0057). */
  emails?: import("../core/email/settings.js").EmailSettings;
  /** The business's public shop page (QUOTE_SHOP, products/quote/shop.ts), shown on the posters page. */
  shop?: {
    link(businessId: string, name: string): Promise<string>;
    rename(businessId: string, wanted: string): Promise<{ ok: true; link: string } | { ok: false; reason: "format" | "taken" }>;
    /** The shop's colour and cover photo (migration 0061). */
    look?: ShopLookStore;
    /** The yarnOga shop directory (QUOTE_DIRECTORY, migration 0108), and its public address. */
    directory?: { store: import("../products/quote/directory.js").DirectoryStore; link: string };
  };
  /** Test questions each business may ask a day (each is a small AI cost). Default 60. */
  botTestsPerDay?: number;
  /** A first-time tour of the menu on the dashboard (OWNER_APP_TOUR). */
  tour?: boolean;
  /** The offline till at /home/till (OWNER_APP_OFFLINE); each business also needs counter sales. */
  offline?: boolean;
  now?: () => Date;
  log?: Pick<Console, "info" | "warn" | "error">;
}

export type Env = { Variables: { user: AppUser; biz: AppBusiness; others: Array<{ userId: string; name: string }> } };
export type AppContext = Context<Env>;
