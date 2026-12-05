import { readFile } from "node:fs/promises";
import type { Lang } from "./core/i18n.js";
import { formatNaira, isCurrency, type Currency } from "./core/money.js";
import { serve } from "@hono/node-server";
import { createClient } from "@supabase/supabase-js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createSupabaseSwitchStore, runningSwitches, startWithSwitches, withSwitches } from "./core/feature-switches.js";
import { createSupabaseShopStore } from "./dashboard/shops.js";
import { createSupabaseDirectoryAdmin } from "./dashboard/directory.js";
import { createSupabaseStore } from "./core/db/store.js";
import { createSupabaseInboxStore } from "./core/inbox/store.js";
import { createGroqTranscriber } from "./core/voice/transcribe.js";
import { createSupabaseUsageMeter, type AiUsage } from "./core/usage.js";
import { createSupabaseAdLeadReader, createSupabaseAdLeads } from "./core/ads.js";
import { createSupabaseAdsSource } from "./dashboard/ads.js";
import { createWhatsAppClient } from "./core/whatsapp/client.js";
import type { Product } from "./core/product.js";
import { withUnclearLimit } from "./core/unclear-limit.js";
import type { IncomingMessage } from "./core/whatsapp/types.js";
import { echoProduct } from "./products/echo/index.js";
import { createQuoteProduct, type QuoteProduct } from "./products/quote/index.js";
import { DEFAULT_FEE_CAP, feeCapFeature, orderPayLinks, payLinkLimit, PaymentsHeld, transactionFeeKobo, unverifiedLimits, withOrderPayments } from "./products/quote/paylinks.js";
import { createMonthly, createSupabaseMonthlyStore, type Monthly } from "./products/quote/monthly.js";
import {
  createSupabaseBranding,
  createSupabaseBusinesses,
  createSupabaseCatalog,
  createSupabaseOrders,
  createSupabaseSetup,
  DEFAULT_BUSINESS_ID,
  NumberTakenError,
  type QuoteBusiness,
  type SavedOrder,
} from "./products/quote/store.js";
import { createQuoteRouter } from "./products/quote/businesses.js";
import { createSupabaseBroadcasts } from "./products/quote/broadcast-store.js";
import { createMessagePackPaidHandler, createMessagePacks, createSupabaseMessagePackLedger, createSupabaseMessagePackStore } from "./products/quote/broadcast-packs.js";
import { createPictureBroadcasts, finishedText, monthlyBroadcasts, sendDueBroadcasts, withBroadcasts } from "./products/quote/broadcasts.js";
import { createSupabaseStockAlerts, sendDueStockAlerts, withStockAlerts } from "./products/quote/stock-alerts.js";
import type { OutgoingImage, OutgoingTemplate } from "./core/whatsapp/client.js";
import { createSupabaseDemoFollowUps, sendDemoFollowUps } from "./products/quote/demo-followup.js";
import { createSupabaseFollowUps, lagosHour, sendDueFollowUps, type FollowUpTarget } from "./products/quote/followups.js";
import { createSupabasePayReminders, sendPayReminders } from "./products/quote/payreminders.js";
import { createSupabaseRenewals, sendRenewalReminders } from "./products/quote/renewals.js";
import { checkUsageDrops, createSupabaseUsageDrops } from "./products/quote/usage-drop.js";
import { LIMIT_OFFER_CODE, WINBACK_CODE, createSupabaseWinBacks, readOffer, sendWinBacks } from "./products/quote/offers.js";
import { dailySummary, lagosDate } from "./owner/summary.js";
import { lastWeek, weeklyReport, withWeeklyReport } from "./owner/weekly.js";
import { askForRatings, createSupabaseRatings } from "./products/quote/ratings.js";
import { cachedAbout, createSupabaseAbout } from "./products/quote/about.js";
import { isPauseActive } from "./core/db/store.js";
import { createClaudeUnderstander } from "./products/quote/understand.js";
import { createDispatch, type Dispatch, type DispatchOptions } from "./products/quote/delivery/index.js";
import { createShipbubble } from "./products/quote/delivery/shipbubble.js";
import { createSupabaseDeliveryStore } from "./products/quote/delivery/store.js";
import { createTrackingLinks } from "./products/quote/delivery/tracking.js";
import {
  createPlanGate,
  readBusinessPlanCode,
  createPlanPaidHandler,
  createSupabasePlanPayments,
  createSupabasePlanStore,
  lagosMonthStart,
} from "./products/quote/plan.js";
import { createClaudeDrafter } from "./products/quote/drafter.js";
import { createSupabaseSignups, preview, withChatSignup } from "./products/quote/chat-signup.js";
import { createClaudeSupport } from "./products/quote/support.js";
import { createSupabaseLineGuests, withSharedLine } from "./products/quote/shared-line.js";
import { checkDueSheets, createSheetSync, createSupabaseSheets } from "./products/quote/sheet-sync.js";
import { fetchSheet } from "./core/sheets.js";
import { memoryOrderStore, readOnlyBranding } from "./bottest/sandbox.js";
import { createPlanFeatures, createSupabaseFeatureStore, type PlanFeature, type PlanFeatures } from "./products/quote/features.js";
import { createAiCredits, createSupabaseCreditStore, lagosMonthKey } from "./products/quote/credits.js";
import { createFlyerAllowance, createFlyerPackPaidHandler, createSupabaseFlyerCountStore, createSupabaseFlyerPackLedger } from "./products/quote/flyer-packs.js";
import { createSupabaseTopUpLedger, createSupabaseTopUpStore, createTopUpPaidHandler, createTopUps } from "./products/quote/topups.js";
import { createMessageAllowance, createSupabaseSentStore } from "./products/quote/messages.js";
import { createSupabaseBoardStore, ordersLink } from "./products/quote/board.js";
import { createSupabaseCustomerFiles, deleteOldCustomerFiles, keepQuietFile } from "./products/quote/customer-files.js";
import { createCatalogue, createSupabaseCatalogue } from "./products/quote/catalogue.js";
import {
  createShopLinks,
  createSupabaseShopAreas,
  createSupabaseShopLookStore,
  createSupabaseShopOrders,
  createSupabaseShopProducts,
  createSupabaseShopRatings,
  createSupabaseSlugs,
  supabaseShopLook,
  type ShopBusiness,
} from "./products/quote/shop.js";
import { categoryName, createDirectoryOwner, createSupabaseDirectory } from "./products/quote/directory.js";
import { createSupabaseListingSignups, sendListingNudges, withListingSignup } from "./products/quote/listing-signup.js";
import { createWalkIn } from "./products/quote/walkin/index.js";
import { createWalkInLinks } from "./products/quote/walkin/links.js";
import { createSupabaseWalkInStore } from "./products/quote/walkin/store.js";
import { createEventTickets, type EventTickets } from "./products/quote/tickets/index.js";
import { createTicketLinks } from "./products/quote/tickets/links.js";
import { createGuestLists, type GuestLists } from "./products/quote/guests/index.js";
import { createSupabaseGuestStore, guestEventsBetween } from "./products/quote/guests/store.js";
import { createClaudeGuestAnswers } from "./products/quote/guests/answers.js";
import { createSupabaseAddonAdmin, readPrintExtras } from "./products/quote/guests/print.js";
import { createSupabaseTicketStore } from "./products/quote/tickets/store.js";
import { createAppointments, type Appointments } from "./products/quote/appointments/index.js";
import { createSupabaseAppointmentStore } from "./products/quote/appointments/store.js";
import { createSiteReporter } from "./products/site/index.js";
import { createSupabaseSiteStore } from "./products/site/store.js";
import { createClaudeSummariser } from "./products/site/summarise.js";
import { createLeadQualifier } from "./products/leads/index.js";
import { createSupabaseLeadStore } from "./products/leads/store.js";
import { createClaudeLeadUnderstander } from "./products/leads/understand.js";
import { runEvery as runAlways } from "./core/schedule.js";
import { createServicePause, createSupabaseServicePauseStore } from "./core/service-pause.js";
import { createEmailAsker, withEmailReplies } from "./core/email/ask.js";
import { resendSender } from "./core/email/resend.js";
import { emailLinks } from "./core/email/routes.js";
import { sendDueEmails, type SeriesBook } from "./core/email/series.js";
import { createEmailSettings } from "./core/email/settings.js";
import { createSupabaseEmails } from "./core/email/store.js";
import { createSupabaseQuoteEmailFacts, localNumber, quoteEmails } from "./products/quote/emails.js";
import { createSupabaseFlyerEmailFacts, flyerEmails } from "./products/flyer/emails.js";
import { createSupabaseSiteEmailFacts, siteEmails } from "./products/site/emails.js";
import { leadsEmails } from "./products/leads/emails.js";
import { createTestBots } from "./bottest/bots.js";
import { loadBotTestConfig } from "./bottest/config.js";
import { createBotTest } from "./bottest/index.js";
import { createSupabaseMarkStore } from "./bottest/store.js";
import {
  canMessageFreely,
  sendAndRecord,
  sendButtonsAndRecord,
  sendImageAndRecord,
  asTemplateValue,
  sendNotice,
  sendTemplateAndRecord,
} from "./core/whatsapp/outbox.js";
import { createFlyerBot, forwardTip, type BirthdayDeliverer } from "./products/flyer/index.js";
import { createSupabaseFlyerStore } from "./products/flyer/store.js";
import { createSupabaseDesignStore, refreshDesigns } from "./products/flyer/designs-store.js";
import { createSupabaseGroupPageStore, groupLoginLink } from "./products/flyer/page.js";
import { createWishWriter } from "./products/flyer/wish.js";
import { TRIAL } from "./products/flyer/plans.js";
import { createSupabaseStats } from "./dashboard/stats.js";
import { createSocials } from "./dashboard/socials.js";
import { createAnalytics } from "./dashboard/analytics.js";
import { createConnectionAccounts, createConnectionDirectory, createConnectionTokens, createSupabaseConnectionStore } from "./signup/store.js";
import { createTemplateProvisioner } from "./core/whatsapp/templates.js";
import { signupLink } from "./signup/index.js";
import { connectSignedUpBusiness } from "./products/quote/connect.js";
import { phoneDetails, registerNumber } from "./signup/meta.js";
import { createNumberCollector, createSupabaseNumberQueue } from "./products/quote/numbers.js";
import { createSupabaseProcessedTotal } from "./core/payments/processed.js";
import { createSupabaseVisitStore, createSupabaseWebsiteStats } from "./dashboard/visits.js";
import { createSupabaseMoneyStore } from "./dashboard/profit.js";
import { createSupabaseBalanceStore } from "./dashboard/balance.js";
import { createSupabasePartnerPackageStore } from "./dashboard/partner-package.js";
import { createSupabaseReminderStore, sendDueReminders } from "./dashboard/partner-reminder.js";
import { createSupabaseReportSource, renderReport } from "./dashboard/partner-report.js";
import { createSupabasePartnerStore } from "./dashboard/partners.js";
import { createSupabaseTallyStore } from "./dashboard/tally.js";
import { createSupabaseShopCosts } from "./dashboard/costs.js";
import { createSupabasePlanEditor } from "./dashboard/plans.js";
import { birthdayResender, createSupabaseFlyerSupport } from "./dashboard/flyer-support.js";
import { createClaudeGeneratorWriter } from "./generator/index.js";
import { createPaystackClient } from "./core/payments/paystack.js";
import { createPayments, type PaidHandler, type PaymentRequest } from "./core/payments/payments.js";
import { createSupabasePaymentStore, type Payment } from "./core/payments/store.js";
import { createSupabasePromoAdmin } from "./core/payments/promos.js";
import { createPlanPrices, createSupabasePlanPriceLookup } from "./core/payments/plan-prices.js";
import { createSupabaseDiscounts } from "./products/quote/discounts.js";
import { createSupabaseReferrals, referralReply, rewardReferrer } from "./products/quote/referrals.js";
import { createAlerter, resendEmail, watchErrors } from "./core/alerts/alerter.js";
import { emailedAlert } from "./core/email/alert-card.js";
import { createSentry } from "./core/alerts/sentry.js";
import { createWatchdog, runChecks, type HealthDeps } from "./core/health.js";
import { createPaystackBanks, createPaystackTransfers } from "./core/payments/paystack.js";
import { createSubaccounts } from "./products/quote/subaccounts.js";
import { createPayouts, createSupabasePayoutLookup, createSupabasePayoutStore } from "./owner/payouts.js";
import { createFlutterwaveClient } from "./core/payments/flutterwave.js";
import { createAzureSpeaker, createGoogleSpeaker, withVoiceReplies } from "./core/voice/speak.js";
import type { OwnerAppDeps } from "./owner/index.js";
import {
  createSupabaseBusinessData,
  createSupabaseDeliverySetup,
  createSupabasePrices,
  createSupabaseCounter,
  createSupabaseTaxSales,
  createSupabaseAdOrders,
  createSupabaseUsers,
} from "./owner/store.js";
import { copyOwnerNotices, withAlertCopies, withAppLogin, type LoginBusiness } from "./owner/whatsapp.js";
import { withAdvisor } from "./owner/advisor/whatsapp.js";
import { createSupabaseAdvisorStore } from "./owner/advisor/store.js";
import { createClaudeAdviceWriter } from "./owner/advisor/writer.js";
import { newLoginToken } from "./owner/auth.js";
import { ORGANISER_LINK_HOURS } from "./dashboard/partner-organisers.js";
import { endLineKeywords, findPartnerEvent } from "./dashboard/partner-access.js";
import { createSupabaseVerifications } from "./compliance/store.js";
import { liftsLimits, unusualPayments } from "./compliance/aml.js";
import { createScreener, type ScreeningResult } from "./compliance/sanctions.js";
import { createSupabaseFarmStore } from "./farm/store.js";
import { createSatellite } from "./farm/satellite.js";
import { createFarmAssistant } from "./farm/assistant.js";
import { createDojahRegistry } from "./compliance/registry.js";
import type { ComplianceDeps } from "./compliance/index.js";
import type { Notice } from "./core/product.js";

// Feature switches saved on /dashboard/switches go on top of Railway's
// settings (migration 0107).
const railwayEnv = { ...process.env };
const switchStore =
  railwayEnv.SUPABASE_URL && railwayEnv.SUPABASE_SERVICE_ROLE_KEY
    ? createSupabaseSwitchStore(createClient(railwayEnv.SUPABASE_URL, railwayEnv.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }))
    : undefined;
const started = await startWithSwitches(railwayEnv, switchStore, loadConfig, console);
const config = started.config;

const supabase = createClient(config.supabase.url, config.supabase.serviceRoleKey, {
  auth: { persistSession: false },
});

// The master on/off switch on /dashboard. While yarnOga is paused, scheduled
// sends skip their turn and carry on once it's back on. Housekeeping that
// sends nobody anything uses runAlways.
const servicePause = createServicePause(createSupabaseServicePauseStore(supabase));
const runEvery = (intervalMs: number, task: () => Promise<void>) =>
  runAlways(intervalMs, async () => {
    if (!(await servicePause.isPaused())) await task();
  });

// What each number costs us in AI and voice notes, for the dashboard (SHOP_COSTS).
const usage = config.shopCosts
  ? createSupabaseUsageMeter(supabase, { voiceModel: config.groq?.model ?? "whisper-large-v3" })
  : undefined;
// Leads from WhatsApp ads, for the dashboard and the owner app (AD_LEADS).
const adLeadReader = config.adLeads ? createSupabaseAdLeadReader(supabase) : undefined;
const countAi = (numberId: string, model: string) => usage && ((u: AiUsage) => usage.ai(numberId, model, u));

// yarnOga's own welcome and setup-tip emails to our customers (EMAILS_ENABLED,
// docs/EMAILS.md): the bots ask for an email after a first success, and a
// timer further down sends the series.
const emailConfig = config.emails;
const emailStore = emailConfig ? createSupabaseEmails(supabase) : undefined;
const emailAsker = emailStore && createEmailAsker(emailStore);
const emailSettings = emailStore && createEmailSettings(emailStore);

// With QUOTE_MULTI_BUSINESS on, business #1 (the main number) only sees its
// own price list and orders. With it off, nothing looks at businesses at all.
const quoteBusinesses = config.quoteBusinesses;
const mainBusinessId = quoteBusinesses ? DEFAULT_BUSINESS_ID : undefined;

// With QUOTE_DELIVERY on, each business's quote bot asks where to deliver and
// the owner sends their own riders out (see docs/DELIVERY.md).
const delivery = config.activeProduct === "quote" ? config.delivery : undefined;
const trackingLinks = delivery && createTrackingLinks(config.whatsapp.appSecret, delivery.publicUrl);

// Plans paid in the payer's own currency outside Nigeria (PLAN_CURRENCIES):
// only the currencies whose provider is set up, US dollars through Paystack
// and the rest through Flutterwave.
const planCurrencies = config.planCurrencies.filter((c) => (c === "USD" ? config.paystack : config.flutterwave));
const planPrices = planCurrencies.length ? createPlanPrices({ enabled: planCurrencies, lookup: createSupabasePlanPriceLookup(supabase) }) : undefined;

// Paystack links for quote plan upgrades. `payments` is set up further down;
// the link is only asked for when an owner sends "upgrade ...".
const planCheckout = (businessId: string) =>
  config.paystack
    ? { businessId, links: { createLink: (req: PaymentRequest) => payments!.createLink(req) }, prices: planPrices }
    : undefined;
// Pay links on invoices (QUOTE_PAY_LINKS), for a business with a Paystack
// subaccount: the money goes to its own bank account.
// yarnOga's fee comes from the plan (transaction_fee, migration 0048); no plan or no row, no fee.
// Shipbubble couriers for addresses outside a business's zones (SHIPBUBBLE_API_KEY).
// Naira only, and only with online payments, so yarnOga always collects the
// courier fee before its wallet pays the courier.
const couriers = config.shipbubble ? createShipbubble(config.shipbubble) : undefined;
function courierFor(
  businessId: string,
  businessName: string,
  orderPrefix: string,
  b: { on: boolean; ownerWaId?: string | null; pickup?: string | null; currency?: Currency },
): DispatchOptions["courier"] {
  if (!couriers || !b.on || !config.paystack || (b.currency ?? "NGN") !== "NGN" || !b.ownerWaId || !b.pickup) return undefined;
  const ownerWaId = b.ownerWaId;
  return {
    service: couriers,
    from: { name: businessName, phone: ownerWaId, address: b.pickup.replace(/\s*\n\s*/g, ", ") },
    async payLink(order, feeKobo) {
      const link = await payments!.createLink({
        product: "quote",
        waId: ownerWaId,
        amountKobo: feeKobo,
        purpose: { kind: "courier", businessId, orderNumber: order.orderNumber },
        title: `Courier for ${businessName} order ${orderPrefix}-${order.orderNumber}`,
      });
      if (!link.url) throw new Error("No payment link was made");
      return link.url;
    },
  };
}

// Shops' Paystack subaccounts, made from their invoice bank account (needs Paystack and more quote businesses).
const paystackSubaccounts = config.quotePayLinks && config.paystack && quoteBusinesses ? createSubaccounts(supabase, createPaystackBanks(config.paystack)) : undefined;
// Business verification (migration 0050), sent from the owner app and decided on the compliance page.
const verifications = createSupabaseVerifications(supabase);
// Anti-money-laundering controls (AML_CONTROLS, migration 0087, docs/AML_POLICY.md).
// Sanctions screening downloads the UN and US lists, at most once a day.
const screener = config.amlControls ? createScreener() : undefined;
/** Screens the business, its owner or director and its bank account name, and saves the result. */
async function screenBusiness(businessId: string): Promise<ScreeningResult> {
  const [v, account] = await Promise.all([verifications.get(businessId), payeeAccountName(businessId)]);
  const result = await screener!.screen([v.registeredName, v.directorName, account]);
  await verifications.saveScreening(businessId, result, "automatic");
  return result;
}
// What a shop's pay links (or payout top-ups) have taken since a date.
async function paidSince(fn: "paylink_paid_since" | "payout_topups_since", businessId: string, since: Date): Promise<number> {
  const { data, error } = await supabase.rpc(fn, { p_business_id: businessId, p_since: since.toISOString() });
  if (error) throw new Error(`Couldn't add up ${businessId}'s payments (${fn}): ${error.message}`);
  return Number(data ?? 0);
}
/** The bank's name for the account a shop is paid into (its invoice account), or null if it has none on file. */
async function payeeAccountName(businessId: string): Promise<string | null> {
  const { data, error } = await supabase.from("quote_bank_accounts").select("account_name").eq("business_id", businessId).eq("is_primary", true).maybeSingle();
  if (error) throw new Error(`invoice bank lookup failed: ${error.message}`);
  return (data?.account_name as string | undefined) ?? null;
}
/** Whether yarnOga paused the shop, and whether it's verified with its money going to an account in the verified name. */
async function amlStanding(payeeId: string, verifiedAs: string): Promise<{ paused: boolean; verified: boolean }> {
  const [v, account] = await Promise.all([verifications.get(verifiedAs), payeeAccountName(payeeId)]);
  return { paused: v.paused, verified: liftsLimits(v, account) };
}
const amlFor = (businessId: string) => config.amlControls && businessId !== DEFAULT_BUSINESS_ID;
// Businesses outside naira are paid through Flutterwave, to their Flutterwave subaccount.
// `verifiedAs` is the business whose verification lifts the pay-link limits
// (a branch's main business); left out, there are no limits.
const payLinkFor = (
  businessId: string,
  businessName: string,
  orderPrefix: string,
  accounts: { paystack?: string | null; flutterwave?: string | null; currency?: Currency },
  features?: PlanFeatures,
  dispatch?: Dispatch,
  verifiedAs?: string,
  tickets?: Pick<EventTickets, "ticketsOnly">,
) => {
  const currency = accounts.currency ?? "NGN";
  const check =
    verifiedAs && amlFor(businessId)
      ? payLinkLimit({
          currency,
          standing: () => amlStanding(businessId, verifiedAs),
          paidThisMonthKobo: () => paidSince("paylink_paid_since", businessId, lagosMonthStart(new Date())),
          ticketsOnly: tickets ? (order) => tickets.ticketsOnly(order.lines) : undefined,
        })
      : undefined;
  const naira = currency === "NGN";
  const subaccount = naira ? accounts.paystack : accounts.flutterwave;
  const provider = naira ? config.paystack : config.flutterwave;
  const capFeature = feeCapFeature(currency);
  const links = (subaccount: string) =>
    orderPayLinks({
        links: { createLink: (req) => payments!.createLink(req) },
        businessId,
        businessName,
        orderPrefix,
        subaccount,
        currency,
        feeBasisPoints: features
          ? async () => ((await features.has("transaction_fee")) ? ((await features.limit("transaction_fee")) ?? 0) : 0)
          : undefined,
        // The cap is a plan feature too (migration 0052); without the row, the default cap applies.
        feeCap: features && capFeature ? () => features.limit(capFeature).catch(() => null) : undefined,
        // A Shipbubble courier's fee goes to yarnOga, which pays the courier from its wallet.
        courierKobo: dispatch
          ? async (order) => {
              const charge = await dispatch.charge(order.id);
              return charge?.courier ? charge.feeKobo : 0;
            }
          : undefined,
        check,
      });
  if (!config.quotePayLinks || !provider) return undefined;
  // Naira shops get their subaccount made from the owner app's invoice bank account; the one typed in setup is the fallback.
  if (naira && paystackSubaccounts) {
    const subaccounts = paystackSubaccounts;
    const link = async (order: SavedOrder, waId: string) => {
      const code = (await subaccounts.get(businessId)) ?? subaccount;
      if (!code) throw new Error("No Paystack subaccount yet: the owner hasn't put a bank account on invoices in the owner app");
      return links(code)(order, waId);
    };
    return async (order: SavedOrder, waId: string) => {
      try {
        return await link(order, waId);
      } catch (err) {
        // A code Paystack doesn't know (made in test mode, or deleted): make a fresh one from the bank account and try once more.
        if (!/invalid subaccount/i.test(String(err)) || !(await subaccounts.forget(businessId))) throw err;
        return link(order, waId);
      }
    };
  }
  return subaccount ? links(subaccount) : undefined;
};
// Each quote business's own referral code (QUOTE_REFERRALS), paid for through Paystack.
const referrals = config.quoteReferrals && quoteBusinesses && config.paystack ? createSupabaseReferrals(supabase) : undefined;

// Discount codes each business gives its own customers (QUOTE_DISCOUNT_CODES).
const discountsFor = (businessId: string) => (config.quoteDiscountCodes ? createSupabaseDiscounts(supabase, businessId) : undefined);

// Waits for sold-out options to come back (migration 0094), asked for on the shop page.
const stockAlerts = config.activeProduct === "quote" && config.quoteShop ? createSupabaseStockAlerts(supabase) : undefined;

// Broadcasts to opted-in customers (BROADCASTS_ENABLED). Off: the quote bot
// is exactly as before.
const broadcastConfig = config.broadcasts;
const broadcastStore = broadcastConfig ? createSupabaseBroadcasts(supabase) : undefined;
// Shops that connect their own number get the broadcast templates made in their own WhatsApp account,
// and the ones already connected are checked every hour.
const broadcastTemplates =
  broadcastConfig && config.signup
    ? createTemplateProvisioner({
        app: { appId: config.signup.appId, appSecret: config.whatsapp.appSecret, graphApiVersion: config.whatsapp.graphApiVersion },
        templates: { language: broadcastConfig.template.language, text: broadcastConfig.template.name, image: broadcastConfig.imageTemplateName },
        accounts: createConnectionDirectory(supabase),
        sample: async () => ({ data: await readFile(new URL("../assets/email/hero-flyers.jpg", import.meta.url)), mimeType: "image/jpeg" }),
      })
    : undefined;
// Messages a month: the business's own broadcast_addons row, else its plan's
// number. A branch has no plan of its own, so it gets a row or buys packs.
async function broadcastLimit(businessId: string, branch: boolean): Promise<number | null> {
  const { features } = branch ? {} : businessId === DEFAULT_BUSINESS_ID ? (config.quote?.plan ? planFeatures(businessId, config.quote.plan) : {}) : planFeatures(businessId);
  return monthlyBroadcasts(await broadcastStore!.monthlyLimit(businessId), features);
}
function addBroadcasts(bot: Product, businessId: string, businessName: string, ownerWaId: string | undefined, branch = false, lang: Lang = "en"): Product {
  // "Tell me when it's back" from the shop page's sold-out options.
  if (stockAlerts) bot = withStockAlerts(bot, { businessId, businessName, lang, store: stockAlerts });
  if (!broadcastConfig || !broadcastStore) return bot;
  return withBroadcasts(bot, {
    businessId,
    businessName,
    ownerWaId,
    store: broadcastStore,
    monthlyLimit: (id) => broadcastLimit(id, branch),
    pictures: !!broadcastConfig.imageTemplateName,
    costPerMessageKobo: broadcastConfig.costPerMessageKobo,
  });
}

// Quote follow-up reminders; with QUOTE_FOLLOW_UPS off nothing reads or writes them.
const ratings = config.activeProduct === "quote" && config.quoteRatings ? createSupabaseRatings(supabase) : undefined;
const followUpConfig = config.quoteFollowUps;
const followUps = followUpConfig ? createSupabaseFollowUps(supabase) : undefined;
const optOutFor = (businessId: string) =>
  followUps ? (contactId: string) => followUps.optOut(businessId, contactId) : undefined;

// The owner's orders page (QUOTE_ORDER_BOARD): the link each owner gets by sending "orders".
const orderBoard = config.activeProduct === "quote" ? config.quoteOrderBoard : undefined;
const ordersLinkFor = (businessId: string) =>
  orderBoard ? ordersLink(config.whatsapp.appSecret, orderBoard.publicUrl, businessId) : undefined;

// Usage drop check-ins (QUOTE_USAGE_DROP_CHECKIN): an owner's "Please call me" reaches yarnOga.
const usageDrops = config.activeProduct === "quote" ? config.quoteUsageDrops : undefined;
function callMeFor(businessName: string) {
  return usageDrops?.checkIn
    ? (ownerWaId: string) => alertYarnoga(`${businessName}'s owner (+${ownerWaId}) tapped "Please call me" on the check-in. Please call them.`)
    : undefined;
}

// Offers on promo codes (QUOTE_OFFERS): only with online plan payments.
const offersOn = config.activeProduct === "quote" && config.quoteOffers && Boolean(config.paystack);
const limitOffer = offersOn ? () => readOffer(supabase, LIMIT_OFFER_CODE) : undefined;

// Plan features (AI credits, voice notes, invoices), only with
// QUOTE_PLAN_FEATURES on. Business #1 always counts AI use under its fixed id.
// A branch passes its main business's id: same plan, one pool of AI replies.
// With QUOTE_AI_TOPUPS, the owner can buy more AI replies ("top up").
function planFeatures(businessId: string, code?: string) {
  if (!config.quotePlanFeatures) return {};
  const features = createPlanFeatures({ code, store: createSupabaseFeatureStore(supabase, businessId) });
  const topUps =
    config.quoteAiTopUps && config.paystack
      ? createTopUps({
          businessId,
          features,
          store: createSupabaseTopUpStore(supabase, businessId),
          links: { createLink: (req: PaymentRequest) => payments!.createLink(req) },
        })
      : undefined;
  return { features, topUps, credits: createAiCredits({ features, store: createSupabaseCreditStore(supabase, businessId), topUps }) };
}

// Whether a business's plan includes a feature (always yes with plan features
// off). Business #1 uses QUOTE_PLAN; a branch goes by its main business's plan.
async function onPlan(b: { id: string; branchOf?: string | null }, feature: PlanFeature): Promise<boolean> {
  const { features } = b.id === DEFAULT_BUSINESS_ID ? planFeatures(b.id, config.quote?.plan) : planFeatures(b.branchOf ?? b.id);
  return features ? features.has(feature) : true;
}

// Bot messages a number may send a month on its plan, with plan features on.
// The main number also counts messages saved without a number id ("").
const botMessagesFor = (numberIds: string[], features?: PlanFeatures) =>
  features ? createMessageAllowance({ features, store: createSupabaseSentStore(supabase, numberIds) }) : undefined;

// Product photos and stock (QUOTE_CATALOGUE), on the business's own price list.
const catalogueFor = (businessId: string, features?: PlanFeatures, currency?: Currency) =>
  config.quoteCatalogue ? createCatalogue({ store: createSupabaseCatalogue(supabase, businessId), features, currency, carousel: config.quoteCarousel }) : undefined;

// Each business's public shop page (QUOTE_SHOP): "shop" sends the owner its link.
const shopConfig = config.activeProduct === "quote" ? config.quoteShop : undefined;
const shopSlugs = shopConfig && createSupabaseSlugs(supabase);
const shopLinks = shopConfig && shopSlugs && createShopLinks({ linkBase: shopConfig.linkBase, slugs: shopSlugs });
async function shopNumber(businessId: string): Promise<string | null> {
  const { data, error } = await supabase.from("quote_businesses").select("whatsapp_number").eq("id", businessId).maybeSingle();
  if (error) throw new Error(`shop number failed: ${error.message}`);
  return (data?.whatsapp_number as string | null) ?? null;
}
const shopFor = (businessId: string, name: string, lang: Lang = "en") =>
  shopLinks && {
    ownerCommand: (msg: IncomingMessage) =>
      shopLinks.ownerCommand({ id: businessId, name, lang, hasNumber: async () => Boolean(await shopNumber(businessId)) }, msg),
  };
// The yarnOga shop directory (QUOTE_DIRECTORY): "list me" puts the shop on it, "unlist" takes it off.
const directoryConfig = shopLinks ? config.quoteDirectory : undefined;
const directory = directoryConfig && createSupabaseDirectory(supabase);
const directoryWaiting = new Map<string, Date>();
/** The yarnOga quotes line's number, digits only, for "List your business free" (read at start-up). */
let listLineDigits: string | null = null;
/** "List my business" chats on the quotes line (QUOTE_DIRECTORY), once the line is set up. */
let listingSignups: ReturnType<typeof createSupabaseListingSignups> | undefined;
const listMyBusinessLink = (source: string) => (listLineDigits ? `https://wa.me/${listLineDigits}?text=${encodeURIComponent(`List my business ${source}`)}` : null);
const directoryFor = (businessId: string, name: string) =>
  directory && directoryConfig
    ? createDirectoryOwner({
        businessId,
        businessName: name,
        store: directory,
        directoryLink: directoryConfig.link,
        hasNumber: async () => Boolean(await shopNumber(businessId)),
        onListed: async () => {
          const l = await directory.get(businessId);
          await alertYarnoga(`New directory listing: ${name}${l ? `, ${categoryName(l.category)}, ${[l.area, l.city].filter(Boolean).join(", ")}` : ""}. Hide it on /dashboard/directory if it looks wrong.`);
        },
        waiting: directoryWaiting,
      })
    : undefined;
async function shopBusiness(id: string): Promise<ShopBusiness | null> {
  const main = id === DEFAULT_BUSINESS_ID && config.quote;
  const business = main ? null : quoteBusinesses ? await createSupabaseBusinesses(supabase).get(id) : null;
  if (!main && !business) return null;
  const catalogue = createSupabaseCatalogue(supabase, id);
  const { ratingsOn, ...look } = await supabaseShopLook(supabase, id);
  return {
    id,
    name: main ? main.businessName : business!.name,
    ...look,
    ratings: ratingsOn ? createSupabaseShopRatings(supabase, id) : async () => null,
    deliveryAreas: delivery ? createSupabaseShopAreas(supabase, id) : async () => [],
    recentOrders: createSupabaseShopOrders(supabase, id),
    // Customers join the business's offers by sending JOIN, which the bot only understands with broadcasts on.
    updates: Boolean(broadcastStore),
    currency: (main ? main.currency : business!.currency) ?? "NGN",
    lang: (main ? main.language : business!.language) ?? "en",
    photos: async () => config.quoteCatalogue && (await onPlan({ id, branchOf: business?.branchOf }, "catalogue")),
    products: createSupabaseShopProducts(supabase, id),
    photo: (path) => catalogue.photo(path),
    logo: () => createSupabaseBranding(supabase, id).logo(),
  };
}

// Walk-in orders, pickup screens and receipt QR codes (QUOTE_WALK_IN).
const walkInConfig = config.activeProduct === "quote" ? config.quoteWalkIn : undefined;
const walkInLinks = walkInConfig && createWalkInLinks(config.whatsapp.appSecret, walkInConfig.publicUrl);
const walkInFor = (businessId: string, orderPrefix: string, features?: PlanFeatures) =>
  walkInLinks
    ? createWalkIn({ businessId, orderPrefix, store: createSupabaseWalkInStore(supabase, businessId), links: walkInLinks, features })
    : undefined;

// Event tickets, their QR codes and the door screen (QUOTE_EVENT_TICKETS).
const ticketsConfig = config.activeProduct === "quote" ? config.quoteEventTickets : undefined;
const ticketLinks = ticketsConfig && createTicketLinks(config.whatsapp.appSecret, ticketsConfig.publicUrl);
const ticketsFor = (businessId: string, businessName: string, orderPrefix: string, language: Lang, features?: PlanFeatures, currency?: Currency) =>
  ticketLinks
    ? createEventTickets({
        businessId,
        businessName,
        orderPrefix,
        language,
        currency,
        store: createSupabaseTicketStore(supabase, businessId),
        links: ticketLinks,
        features,
        // Ticket cards use the product's photo when it has one (the catalogue's photos).
        photo: createSupabaseCatalogue(supabase, businessId).photo,
      })
    : undefined;

// Guest lists for invited-guest events (QUOTE_GUEST_LISTS, with QUOTE_EVENT_TICKETS for the door screen).
// Each business's is kept here too, for the reminders.
const guestsConfig = ticketLinks && config.activeProduct === "quote" ? config.quoteGuestLists : undefined;
const guestLists = new Map<string, GuestLists>();
let quotesLineDigits: string | null = null;
/** The event's chat link for guests: its own number, or the yarnOga quotes line with its keyword typed in. */
async function guestChatLink(business: QuoteBusiness): Promise<string | null> {
  if (business.lineKeyword && !business.phoneNumberId && config.quoteChatSignup) {
    quotesLineDigits ??=
      (await phoneDetails(fetch, config.whatsapp, config.quoteChatSignup.phoneNumberId, config.whatsapp.accessToken)).displayNumber?.replace(/\D/g, "") || null;
    return quotesLineDigits ? `https://wa.me/${quotesLineDigits}?text=${encodeURIComponent(business.lineKeyword.toUpperCase())}` : null;
  }
  const digits = (await shopNumber(business.id))?.replace(/\D/g, "");
  return digits ? `https://wa.me/${digits}` : null;
}
const guestsFor = (business: QuoteBusiness, multi: NonNullable<typeof quoteBusinesses>) => {
  if (!guestsConfig || !ticketLinks) return undefined;
  const lists = createGuestLists({
    businessId: business.id,
    store: createSupabaseGuestStore(supabase, business.id),
    links: ticketLinks,
    ownerWaId: business.ownerWaId ?? undefined,
    answers: createClaudeGuestAnswers({
      apiKey: multi.anthropicApiKey,
      model: multi.model,
      onUsage: numberOf(business) ? countAi(numberOf(business)!, multi.model) : undefined,
    }),
    chatLink: () => guestChatLink(business),
    inboxLink: chatLinkFor(business.id),
    printExtras: () => readPrintExtras(supabase),
    addons: createSupabaseAddonAdmin(supabase, business.id),
    reminderTemplate: guestsConfig.template,
  });
  guestLists.set(business.id, lists);
  return lists;
};

// Appointment booking for gyms, clinics, salons and coaches (QUOTE_APPOINTMENTS).
// Each business's is kept here too, for the reminders and the morning summary.
const appointmentsConfig = config.activeProduct === "quote" ? config.quoteAppointments : undefined;
const bookings = new Map<string, Appointments>();
const appointmentsFor = (
  businessId: string,
  businessName: string,
  catalog: Parameters<typeof createAppointments>[0]["catalog"],
  ownerWaId: string | undefined,
  features?: PlanFeatures,
  currency?: Currency,
) => {
  if (!appointmentsConfig) return undefined;
  const booking = createAppointments({
    businessName,
    store: createSupabaseAppointmentStore(supabase, businessId),
    catalog,
    ownerWaId,
    features,
    currency,
    template: appointmentsConfig.template,
  });
  bookings.set(businessId, booking);
  return booking;
};

// How many numbers (business plus branches) a main business's plan allows; null = no cap.
async function numbersAllowed(mainId: string): Promise<number | null> {
  const { features } = mainId === DEFAULT_BUSINESS_ID ? planFeatures(mainId, config.quote?.plan) : planFeatures(mainId);
  if (!features) return null;
  return (await features.has("branches")) ? features.limit("branches") : 1;
}

// Price lists kept in step with owners' Google Sheets (QUOTE_PRICE_SHEETS).
const sheetStore = config.quotePriceSheets ? createSupabaseSheets(supabase) : undefined;
const sheetSync = sheetStore && createSheetSync({ store: sheetStore, setup: createSupabaseSetup(supabase), fetchSheet: (link) => fetchSheet(link), preview });
const sheetsFor = (businessId: string) => sheetSync && { ownerCommand: (msg: IncomingMessage) => sheetSync.ownerCommand(businessId, msg) };
// The owners' and staff app (OWNER_APP, migration 0049). Its extra alert
// numbers get a copy of every alert the bot sends the owner.
const ownerApp = config.activeProduct === "quote" ? config.ownerApp : undefined;
// A customer's chat in the owner app's inbox, for buttons on owner alerts ("talk to someone").
const chatLinkFor = (businessId: string) =>
  ownerApp ? (contactId: string) => `${ownerApp.publicUrl.replace(/\/+$/, "")}/home/inbox/${contactId}?b=${businessId}` : undefined;
// An order on the owner app's order board, for buttons on alerts about its files and details.
const orderLinkFor = (businessId: string) =>
  ownerApp ? (ref: string) => `${ownerApp.publicUrl.replace(/\/+$/, "")}/home/orders?q=${encodeURIComponent(ref)}&b=${businessId}` : undefined;
// Files customers send, kept with their orders (QUOTE_CUSTOMER_FILES, migration 0085), for 90 days.
const customerFilesFor = (businessId: string) => (config.quoteCustomerFiles ? createSupabaseCustomerFiles(supabase, businessId) : undefined);
if (config.quoteCustomerFiles) {
  runAlways(24 * 60 * 60 * 1000, async () => {
    const gone = await deleteOldCustomerFiles(supabase, new Date());
    if (gone) console.log(`Deleted ${gone} customer files older than 90 days`);
  });
}
async function alertNumbersFor(businessId: string): Promise<string[]> {
  if (!ownerApp) return [];
  const { data, error } = await supabase.from("quote_alert_numbers").select("wa_id").eq("business_id", businessId);
  if (error) throw new Error(`alert numbers failed: ${error.message}`);
  return (data ?? []).map((r) => r.wa_id as string);
}
const withAlerts = (bot: Product, businessId: string, ownerWaId: string | null | undefined): Product =>
  ownerApp ? withAlertCopies(bot, { ownerWaId: ownerWaId ?? undefined, numbers: () => alertNumbersFor(businessId) }) : bot;
async function copyAlerts(notes: Notice[], businessId: string, ownerWaId: string | null | undefined): Promise<Notice[]> {
  try {
    return copyOwnerNotices(notes, ownerWaId ?? undefined, await alertNumbersFor(businessId));
  } catch (err) {
    console.error("Could not copy alerts to the extra alert numbers:", err);
    return notes;
  }
}

// Voice notes answered with a voice note (Azure, or Google), for businesses that switch it on.
const speaker = !config.tts
  ? undefined
  : config.tts.provider === "azure"
    ? createAzureSpeaker({ apiKey: config.tts.apiKey, region: config.tts.region!, voices: config.tts.voices })
    : createGoogleSpeaker({ apiKey: config.tts.apiKey, voices: config.tts.voices });
const withVoice = (bot: Product, enabled: () => boolean, language?: Lang): Product =>
  speaker ? withVoiceReplies(bot, { speaker, enabled, language }) : bot;

let product: Product = echoProduct;
let mainQuoteBot: QuoteProduct | undefined;

/** The number a business's customers reach it on: its own, or the yarnOga quotes line for a shop with a keyword there (null = main number). */
function numberOf(business: QuoteBusiness): string | null {
  return business.phoneNumberId ?? (business.lineKeyword ? (config.quoteChatSignup?.phoneNumberId ?? null) : null);
}

/** A business's quote bot and the number it answers on (null = main number), for work that starts outside a chat. */
async function quoteBotFor(
  businessId: string,
): Promise<{ bot: QuoteProduct; fromNumberId: string | null; name: string; orderPrefix: string; ownerWaId: string | null; language: Lang } | null> {
  if (businessId === DEFAULT_BUSINESS_ID && mainQuoteBot && config.quote) {
    return {
      bot: mainQuoteBot,
      fromNumberId: null,
      name: config.quote.businessName,
      orderPrefix: config.quote.orderPrefix,
      ownerWaId: config.quote.ownerWaId ?? null,
      language: config.quote.language,
    };
  }
  if (!quoteBusinesses) return null;
  const business = await createSupabaseBusinesses(supabase).get(businessId);
  if (!business) return null;
  return {
    bot: businessBot(business, quoteBusinesses),
    fromNumberId: numberOf(business),
    name: business.name,
    orderPrefix: business.orderPrefix,
    ownerWaId: business.ownerWaId,
    language: business.language ?? "en",
  };
}
if (config.activeProduct === "quote" && config.quote) {
  const orders = createSupabaseOrders(supabase, mainBusinessId);
  const mainFeatures = config.quote.plan ? planFeatures(DEFAULT_BUSINESS_ID, config.quote.plan) : {};
  const mainDispatch =
    delivery && trackingLinks
      ? createDispatch({
          businessName: config.quote.businessName,
          orderPrefix: config.quote.orderPrefix,
          ownerWaId: config.quote.ownerWaId,
          pickup: config.quote.businessDetails,
          store: createSupabaseDeliveryStore(supabase, DEFAULT_BUSINESS_ID),
          orders,
          links: trackingLinks,
          template: delivery.template,
          language: config.quote.language,
          currency: config.quote.currency,
          courier: courierFor(DEFAULT_BUSINESS_ID, config.quote.businessName, config.quote.orderPrefix, {
            on: config.quote.courierDelivery,
            ownerWaId: config.quote.ownerWaId,
            pickup: config.quote.businessDetails,
            currency: config.quote.currency,
          }),
        })
      : undefined;
  const quoteBot = createQuoteProduct({
    businessName: config.quote.businessName,
    orderPrefix: config.quote.orderPrefix,
    ownerWaId: config.quote.ownerWaId,
    chatLink: chatLinkFor(DEFAULT_BUSINESS_ID),
    orderLink: orderLinkFor(DEFAULT_BUSINESS_ID),
    customerFiles: customerFilesFor(DEFAULT_BUSINESS_ID),
    businessDetails: config.quote.businessDetails,
    paymentDetails: config.quote.paymentDetails,
    branding: createSupabaseBranding(supabase, mainBusinessId, shopConfig?.linkBase),
    catalog: createSupabaseCatalog(supabase, mainBusinessId),
    orders,
    delivery: mainDispatch,
    language: config.quote.language,
    currency: config.quote.currency,
    about: cachedAbout(createSupabaseAbout(supabase, DEFAULT_BUSINESS_ID)),
    saveRating: ratings ? (orderNumber, waId, stars) => ratings.save(DEFAULT_BUSINESS_ID, orderNumber, waId, stars) : undefined,
    optOutOfFollowUps: optOutFor(DEFAULT_BUSINESS_ID),
    ordersLink: ordersLinkFor(DEFAULT_BUSINESS_ID),
    shop: shopFor(DEFAULT_BUSINESS_ID, config.quote.businessName, config.quote.language),
    directory: directoryFor(DEFAULT_BUSINESS_ID, config.quote.businessName),
    discounts: discountsFor(DEFAULT_BUSINESS_ID),
    payLink: payLinkFor(
      DEFAULT_BUSINESS_ID,
      config.quote.businessName,
      config.quote.orderPrefix,
      { paystack: config.quote.paystackSubaccount, flutterwave: config.quote.flutterwaveSubaccount, currency: config.quote.currency },
      mainFeatures.features,
      mainDispatch,
    ),
    payProvider: config.quote.currency === "NGN" ? "Paystack" : "Flutterwave",
    walkIn: walkInFor(DEFAULT_BUSINESS_ID, config.quote.orderPrefix, mainFeatures.features),
    tickets: ticketsFor(DEFAULT_BUSINESS_ID, config.quote.businessName, config.quote.orderPrefix, config.quote.language, mainFeatures.features, config.quote.currency),
    appointments: appointmentsFor(
      DEFAULT_BUSINESS_ID,
      config.quote.businessName,
      createSupabaseCatalog(supabase, mainBusinessId),
      config.quote.ownerWaId,
      mainFeatures.features,
      config.quote.currency,
    ),
    sheets: sheetsFor(DEFAULT_BUSINESS_ID),
    plan: config.quote.plan
      ? createPlanGate({
          code: config.quote.plan,
          // Business #1's row holds any plan it paid for in the chat.
          store: createSupabasePlanStore(supabase, DEFAULT_BUSINESS_ID),
          checkout: planCheckout(DEFAULT_BUSINESS_ID),
          alertAt80: config.quoteLimitAlerts,
        })
      : undefined,
    // Business #1 has no plan_code to fall back on: no QUOTE_PLAN, no plan features.
    ...mainFeatures,
    limitAlerts: config.quoteLimitAlerts,
    askYarnogaToCall: callMeFor(config.quote.businessName),
    limitOffer,
    botMessages: botMessagesFor([config.whatsapp.phoneNumberId, ""], mainFeatures.features),
    catalogue: catalogueFor(DEFAULT_BUSINESS_ID, mainFeatures.features, config.quote.currency),
    ai: createClaudeUnderstander({
      apiKey: config.quote.anthropicApiKey,
      model: config.quote.model,
      businessName: config.quote.businessName,
      description: config.quote.businessDescription,
      language: config.quote.language,
      currency: config.quote.currency,
      onUsage: countAi(config.whatsapp.phoneNumberId, config.quote.model),
    }),
  });
  mainQuoteBot = quoteBot;
  const mainLanguage = config.quote.language;
  const mainVoice = config.quote.voiceReplies;
  product = addBroadcasts(
    withAlerts(withVoice(quoteBot, () => mainVoice, mainLanguage), DEFAULT_BUSINESS_ID, config.quote.ownerWaId),
    DEFAULT_BUSINESS_ID,
    config.quote.businessName,
    config.quote.ownerWaId,
    false,
    config.quote.language,
  );
}

// Other businesses on the quote bot each answer their own WhatsApp number.
function businessBot(business: QuoteBusiness, multi: NonNullable<typeof quoteBusinesses>): QuoteProduct {
  const orders = createSupabaseOrders(supabase, business.id);
  // A branch is billed, and counts AI replies, under its main business.
  const planId = business.branchOf ?? business.id;
  const features = planFeatures(planId);
  const dispatch =
    delivery && trackingLinks
      ? createDispatch({
          businessName: business.name,
          orderPrefix: business.orderPrefix,
          ownerWaId: business.ownerWaId ?? undefined,
          pickup: business.businessDetails ?? undefined,
          fromNumberId: numberOf(business) ?? undefined,
          store: createSupabaseDeliveryStore(supabase, business.id),
          orders,
          links: trackingLinks,
          template: delivery.template,
          language: business.language,
          currency: business.currency,
          courier: courierFor(business.id, business.name, business.orderPrefix, {
            on: business.courierDelivery === true,
            ownerWaId: business.ownerWaId,
            pickup: business.businessDetails,
            currency: business.currency,
          }),
        })
      : undefined;
  return createQuoteProduct({
    businessName: business.name,
    orderPrefix: business.orderPrefix,
    ownerWaId: business.ownerWaId ?? undefined,
    chatLink: chatLinkFor(business.id),
    orderLink: orderLinkFor(business.id),
    customerFiles: customerFilesFor(business.id),
    businessDetails: business.businessDetails ?? undefined,
    paymentDetails: business.paymentDetails ?? undefined,
    branding: createSupabaseBranding(supabase, business.id, shopConfig?.linkBase),
    catalog: createSupabaseCatalog(supabase, business.id),
    orders,
    delivery: dispatch,
    language: business.language,
    currency: business.currency,
    about: cachedAbout(createSupabaseAbout(supabase, business.id)),
    saveRating: ratings ? (orderNumber, waId, stars) => ratings.save(business.id, orderNumber, waId, stars) : undefined,
    optOutOfFollowUps: optOutFor(business.id),
    ordersLink: ordersLinkFor(business.id),
    shop: shopFor(business.id, business.name, business.language),
    directory: directoryFor(business.id, business.name),
    discounts: discountsFor(business.id),
    sheets: sheetsFor(business.id),
    referral: referrals ? () => referralReply(referrals, planId, business.name) : undefined,
    payLink: payLinkFor(
      business.id,
      business.name,
      business.orderPrefix,
      { paystack: business.paystackSubaccount, flutterwave: business.flutterwaveSubaccount, currency: business.currency },
      features.features,
      dispatch,
      planId,
      ticketsFor(business.id, business.name, business.orderPrefix, business.language ?? "en", features.features),
    ),
    payProvider: business.currency && business.currency !== "NGN" ? "Flutterwave" : "Paystack",
    walkIn: walkInFor(business.id, business.orderPrefix, features.features),
    tickets: ticketsFor(business.id, business.name, business.orderPrefix, business.language ?? "en", features.features, business.currency),
    appointments: appointmentsFor(business.id, business.name, createSupabaseCatalog(supabase, business.id), business.ownerWaId ?? undefined, features.features, business.currency),
    guests: guestsFor(business, multi),
    plan: createPlanGate({ store: createSupabasePlanStore(supabase, business.id), checkout: planCheckout(planId), alertAt80: config.quoteLimitAlerts }),
    limitAlerts: config.quoteLimitAlerts,
    askYarnogaToCall: callMeFor(business.name),
    limitOffer,
    ...features,
    botMessages: business.phoneNumberId ? botMessagesFor([business.phoneNumberId], features.features) : undefined,
    catalogue: catalogueFor(business.id, features.features, business.currency),
    ai: createClaudeUnderstander({
      apiKey: multi.anthropicApiKey,
      model: multi.model,
      businessName: business.name,
      description: business.description ?? undefined,
      language: business.language,
      currency: business.currency,
      onUsage: numberOf(business) ? countAi(numberOf(business)!, multi.model) : undefined,
    }),
  });
}
/** A business's whole bot as its customers meet it: voice replies, owner alerts and broadcast replies included. */
function customerBot(business: QuoteBusiness, multi: NonNullable<typeof quoteBusinesses>): Product {
  return addBroadcasts(
    withAlerts(withVoice(businessBot(business, multi), () => business.voiceReplies === true, business.language), business.id, business.ownerWaId),
    business.id,
    business.name,
    business.ownerWaId ?? undefined,
    Boolean(business.branchOf),
    business.language,
  );
}
if (quoteBusinesses) {
  product = createQuoteRouter({
    businesses: createSupabaseBusinesses(supabase),
    fallback: product,
    fallbackNumberIds: [config.whatsapp.phoneNumberId],
    build: (business) => customerBot(business, quoteBusinesses),
  });
}

// Business owners sign up by chatting to the yarnOga quotes number (QUOTE_SIGNUP_PHONE_NUMBER_ID).
const chatSignup = config.quoteChatSignup;
// Their new SIM's number goes on the staff queue at /quote-setup/numbers (QUOTE_NUMBER_QUEUE).
const numberQueue = chatSignup?.numberQueue && quoteBusinesses ? createSupabaseNumberQueue(supabase) : undefined;
// With the sign-up page on, they can connect their number with Facebook from their own link instead.
const connectLink =
  chatSignup?.connectUrl && config.signup && quoteBusinesses
    ? (businessId: string) => signupLink(config.whatsapp.appSecret, chatSignup.connectUrl!, businessId)
    : undefined;
if (chatSignup && quoteBusinesses) {
  const businesses = createSupabaseBusinesses(supabase);
  product = withChatSignup(product, {
    numberId: chatSignup.phoneNumberId,
    store: createSupabaseSignups(supabase),
    setup: createSupabaseSetup(supabase),
    drafter: createClaudeDrafter({ apiKey: quoteBusinesses.anthropicApiKey, model: quoteBusinesses.model }),
    alertWaId: chatSignup.alertWaId,
    signUpToContinue: chatSignup.signUpToContinue,
    // yarnOga customer support: questions about features and plans, walkthroughs, and the Demo Shop on request.
    support: {
      writer: createClaudeSupport({
        apiKey: quoteBusinesses.anthropicApiKey,
        model: quoteBusinesses.model,
        onUsage: countAi(chatSignup.phoneNumberId, quoteBusinesses.model),
      }),
      plans: createSupabasePlanStore(supabase),
    },
    numbers: numberQueue
      ? createNumberCollector({ store: numberQueue, alertWaId: chatSignup.alertWaId, publicUrl: chatSignup.numberQueue?.publicUrl, connectLink })
      : undefined,
    connectLink,
    // The Demo Shop's inbox holds these chats.
    chatLink: ownerApp
      ? async (contactId) => {
          const demo = await businesses.findByPhoneNumberId(chatSignup.phoneNumberId);
          return demo ? chatLinkFor(demo.id)?.(contactId) : undefined;
        }
      : undefined,
    sheets: sheetSync,
    askEmail: emailAsker
      ? ({ waId, businessId }) =>
          emailAsker.ask({
            product: "quote",
            accountId: businessId,
            waId,
            question: "Want a short email each week showing how to get more orders from your bot?",
            source: "quote chat sign-up",
          })
      : undefined,
    // The owner's own bot with test orders kept in memory; its order alerts go to the owner.
    tryBot: async (businessId, ownerWaId) => {
      const business = await businesses.get(businessId);
      if (!business) return null;
      return createQuoteProduct({
        businessName: business.name,
        orderPrefix: business.orderPrefix,
        ownerWaId,
        businessDetails: business.businessDetails ?? undefined,
        paymentDetails: business.paymentDetails ?? undefined,
        catalog: createSupabaseCatalog(supabase, business.id),
        branding: readOnlyBranding(createSupabaseBranding(supabase, business.id, shopConfig?.linkBase)),
        orders: memoryOrderStore(),
        language: business.language,
        currency: business.currency,
        ai: createClaudeUnderstander({
          apiKey: quoteBusinesses.anthropicApiKey,
          model: quoteBusinesses.model,
          businessName: business.name,
          description: business.description ?? undefined,
          language: business.language,
          currency: business.currency,
          // A trial chat costs us on the sign-up number.
          onUsage: countAi(chatSignup.phoneNumberId, quoteBusinesses.model),
        }),
      });
    },
  });

  // Partners without a number of their own: visitors send the shop's keyword
  // (set on the dashboard's Partnerships page) and chat with its bot here.
  const signups = createSupabaseSignups(supabase);
  product = withSharedLine(product, {
    numberId: chatSignup.phoneNumberId,
    store: createSupabaseLineGuests(supabase),
    businesses,
    build: (business) => customerBot(business, quoteBusinesses),
    busy: async (waId) => {
      const signup = await signups.get(waId);
      return Boolean(signup && signup.step !== "done");
    },
  });

  // "List your business free" (QUOTE_DIRECTORY): businesses put themselves on the directory from this line.
  if (directory && directoryConfig && shopLinks) {
    const look = createSupabaseShopLookStore(supabase);
    listingSignups = createSupabaseListingSignups(supabase);
    product = withListingSignup(product, {
      numberId: chatSignup.phoneNumberId,
      store: listingSignups,
      directory,
      signups,
      shopLink: (id, name) => shopLinks.link(id, name),
      saveCover: (id, data, mimeType) => look.saveCover(id, data, mimeType),
      directoryLink: directoryConfig.link,
      alertWaId: chatSignup.alertWaId,
    });
    phoneDetails(fetch, config.whatsapp, chatSignup.phoneNumberId, config.whatsapp.accessToken)
      .then((d) => (listLineDigits = d.displayNumber?.replace(/\D/g, "") || null))
      .catch((err) => console.error("Directory: the quotes line's number couldn't be read, so the page has no List your business button:", err));
  }
}

// Owners and staff send "app" to their business's number for a login link.
const appUsers = ownerApp ? createSupabaseUsers(supabase) : undefined;
if (ownerApp && appUsers) {
  const businesses = createSupabaseBusinesses(supabase);
  const businessFor = async (numberId: string | undefined, from: string): Promise<LoginBusiness | null> => {
    if (!numberId || numberId === config.whatsapp.phoneNumberId) {
      return config.quote ? { id: DEFAULT_BUSINESS_ID, ownerWaId: config.quote.ownerWaId ?? null } : null;
    }
    if (!quoteBusinesses) return null;
    // On the quotes line, a partner's owner or organiser gets their own shop's app.
    if (numberId === chatSignup?.phoneNumberId) {
      const teams = new Set((await appUsers.byWaId(from)).map((u) => u.businessId));
      const shop = (await businesses.list()).find((b) => b.lineKeyword && !b.phoneNumberId && (b.ownerWaId === from || teams.has(b.id)));
      if (shop) return { id: shop.id, ownerWaId: shop.ownerWaId };
    }
    const b = await businesses.findByPhoneNumberId(numberId);
    // A switched-off business can still log in, to set up before going live.
    return b ? { id: b.id, ownerWaId: b.ownerWaId } : null;
  };
  product = withAppLogin(product, { users: appUsers, publicUrl: ownerApp.publicUrl, businessFor });
  // The owner's "advice" command: the business advisor's questions on WhatsApp.
  if (config.quoteBusinessAdvisor) {
    product = withAdvisor(product, { businessFor, business: async (id) => (ownerAppDeps ? ownerAppDeps.business(id) : null) });
  }
  // The owner's "report" command: the weekly report for the last 7 days.
  if (config.quoteWeeklyReport) {
    product = withWeeklyReport(product, {
      businessFor,
      business: async (id) => (ownerAppDeps ? ownerAppDeps.business(id) : null),
      onPlan: async (id) => {
        const b = id === DEFAULT_BUSINESS_ID ? { id } : await businesses.get(id);
        return b ? onPlan(b, "daily_summary") : false;
      },
      publicUrl: ownerApp.publicUrl,
    });
  }
}

// The site reporter answers its own WhatsApp number (SITE_PHONE_NUMBER_ID).
const siteConfig = config.site;
const siteReporter = siteConfig
  ? createSiteReporter({
      store: createSupabaseSiteStore(supabase),
      ai: createClaudeSummariser({ apiKey: siteConfig.anthropicApiKey, model: siteConfig.model }),
      reportHour: siteConfig.reportHour,
    })
  : undefined;

// The lead qualifier answers its own WhatsApp number (LEADS_PHONE_NUMBER_ID).
const leadsConfig = config.leads;
const leadQualifier = leadsConfig
  ? createLeadQualifier({
      store: createSupabaseLeadStore(supabase),
      ai: createClaudeLeadUnderstander({
        apiKey: leadsConfig.anthropicApiKey,
        model: leadsConfig.model,
        businessName: leadsConfig.businessName,
      }),
      businessName: leadsConfig.businessName,
      agentWaIds: leadsConfig.agentWaIds,
    })
  : undefined;

const store = createSupabaseStore(supabase);
// MARKETING_MESSAGES_API: each number's WhatsApp Business Account, from Meta's
// webhooks or, for numbers connected on /signup, the database.
const numberAccounts = new Map<string, string>();
const connectionAccounts = config.marketingMessagesApi ? createConnectionAccounts(supabase) : undefined;
// Numbers connected on /signup send with their own business's key.
const whatsapp = createWhatsAppClient({
  ...config.whatsapp,
  tokenFor: createConnectionTokens(supabase),
  marketingAccountFor: connectionAccounts && (async (id) => numberAccounts.get(id) ?? (await connectionAccounts(id))),
});
// Alerts to yarnOga's own numbers (new sign-ups, numbers to connect) are
// emailed too (SIGNUP_ALERT_EMAIL): WhatsApp holds them back when that number
// hasn't messaged the bot in a day.
const emailCopy = config.signupAlertEmail
  ? {
      waIds: [config.quoteChatSignup?.alertWaId, config.quote?.ownerWaId].filter((id): id is string => Boolean(id)),
      send: emailedAlert(resendEmail(config.signupAlertEmail), { imageBase: config.signupAlertEmail.imageBase }),
    }
  : undefined;
// What notices (owner alerts and the like) are sent with.
const outbox = {
  store,
  whatsapp,
  noticeTemplate: config.ownerAlertTemplate,
  defaultNumberId: config.whatsapp.phoneNumberId,
  emailCopy,
};

// Problems reach Jay: every logged error goes to Sentry and (at most every
// 30 minutes) to ALERT_WA_ID on WhatsApp and ALERT_EMAIL by email.
const alertConfig = config.alerts;
const alerter = createAlerter({
  whatsapp: alertConfig.waId
    ? (text) =>
        sendNotice(
          { store, whatsapp },
          {
            to: alertConfig.waId!,
            text,
            template: alertConfig.template && { ...alertConfig.template, bodyParams: [asTemplateValue(text)] },
          },
        )
    : undefined,
  email: alertConfig.email ? resendEmail(alertConfig.email) : undefined,
});
const sentry = alertConfig.sentry
  ? createSentry({ ...alertConfig.sentry, release: process.env.RAILWAY_GIT_COMMIT_SHA })
  : null;
watchErrors({ sentry, alerter, onProcess: true });

// What /health/full and /status check, and the watchdog runs every 5 minutes.
const health: HealthDeps = {
  version: process.env.RAILWAY_GIT_COMMIT_SHA ?? null,
  startedAt: Date.now(),
  labels: { database: "Database (Supabase)", whatsapp: "WhatsApp Cloud API", ai: "AI replies (Anthropic)", messages: "Customer messages" },
  checks: {
    async database() {
      const { error } = await supabase.from("contacts").select("id", { head: true, count: "estimated" }).limit(1);
      if (error) throw new Error(error.message);
    },
    async whatsapp() {
      const res = await fetch(`https://graph.facebook.com/${config.whatsapp.graphApiVersion}/${config.whatsapp.phoneNumberId}?fields=id`, {
        headers: { Authorization: `Bearer ${config.whatsapp.accessToken}` },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`WhatsApp answered ${res.status}${res.status === 401 ? " (the access token has expired or been changed)" : ""}`);
    },
    ...(process.env.ANTHROPIC_API_KEY
      ? {
          async ai() {
            // Listing models is free: it only checks the key and that Anthropic answers.
            const res = await fetch("https://api.anthropic.com/v1/models?limit=1", {
              headers: { "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
              signal: AbortSignal.timeout(7000),
            });
            if (!res.ok) throw new Error(`Anthropic answered ${res.status}`);
          },
        }
      : {}),
    // Never fails: says when the last customer message came in.
    async messages() {
      const { data } = await supabase
        .from("messages")
        .select("created_at")
        .eq("direction", "inbound")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data) return "none yet";
      const minutes = Math.round((Date.now() - new Date(data.created_at as string).getTime()) / 60_000);
      return `last one ${minutes < 60 ? `${minutes} minutes` : minutes < 2880 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`} ago`;
    },
  },
};
const watchdog = createWatchdog({ ...health, alerter });
runAlways(5 * 60 * 1000, async () => {
  await watchdog();
});

// Paystack checkout links, when PAYSTACK_SECRET_KEY is set. Each product that
// sells something adds what happens once it's paid, and the WhatsApp number
// its messages about the payment come from.
const paidHandlers: Record<string, PaidHandler> = {};
const productNumbers: Record<string, string> = {};
const paystackConfig = config.paystack;
const flutterwaveConfig = config.flutterwave;
const paymentSite = paystackConfig ?? flutterwaveConfig;
const payments = paymentSite
  ? createPayments({
      paystack: paystackConfig ? createPaystackClient(paystackConfig) : undefined,
      flutterwave: flutterwaveConfig ? createFlutterwaveClient(flutterwaveConfig) : undefined,
      store: createSupabasePaymentStore(supabase),
      callbackUrl: `${paymentSite.publicUrl}/payments/done`,
      customerEmail: paymentSite.customerEmail,
      receiptEmailFor: emailStore
        ? async (waId) => (await emailStore.byWaId(waId)).find((c) => c.email && c.receiptsAt && !c.unsubscribedAt)?.email ?? undefined
        : undefined,
      onPaid: paidHandlers,
      send: (product, note) => sendNotice(outbox, note, note.fromNumberId ?? productNumbers[product]),
    })
  : undefined;

// The flyer bot answers its own WhatsApp number (FLYER_PHONE_NUMBER_ID).
const flyerConfig = config.flyer;
const flyerStore = createSupabaseFlyerStore(supabase);
const groupPageStore = flyerConfig?.groupPage ? createSupabaseGroupPageStore(supabase) : undefined;
const flyerBot = flyerConfig
  ? createFlyerBot({
      store: flyerStore,
      wishes: createWishWriter({ apiKey: flyerConfig.anthropicApiKey, model: flyerConfig.model }),
      owners: flyerConfig.ownerWaIds,
      openSignup: flyerConfig.openSignup,
      brandName: flyerConfig.brandName,
      credit: flyerConfig.credit,
      sendHour: flyerConfig.sendHour,
      trial: TRIAL,
      payments,
      planPrices,
      promos: payments ? createSupabasePromoAdmin(supabase) : undefined,
      askEmail: emailAsker
        ? ({ waId, groupId }) =>
            emailAsker.ask({
              product: "flyer",
              accountId: groupId,
              waId,
              question: "Want tips by email on getting the whole group in quickly?",
              source: "flyer chat, third member",
            })
        : undefined,
      groupPage:
        groupPageStore && flyerConfig.groupPage
          ? { loginLink: (waId) => groupLoginLink(groupPageStore, flyerConfig.groupPage!.publicUrl, waId) }
          : undefined,
    })
  : undefined;
// Designs made in the design console join the flyer bot's list.
const flyerDesigns = flyerBot ? createSupabaseDesignStore(supabase) : undefined;
if (flyerDesigns) void refreshDesigns(flyerDesigns).catch((err) => console.error("Couldn't load console-made flyer designs:", err));
if (flyerBot && flyerConfig) {
  paidHandlers.flyer = flyerBot.planPaid;
  productNumbers.flyer = flyerConfig.phoneNumberId;
}

// Birthday flyers to group admins, from the flyer number. An admin who
// messaged the bot in the last day gets the flyer with its message and a
// forwarding tip. Anyone else gets the approved template (if set up), or the
// flyer waits until they next message the bot that day.
const flyerDelivery: BirthdayDeliverer | undefined = flyerConfig && {
  canReach: async (to) => flyerConfig.template !== undefined || (await canMessageFreely(store, to, flyerConfig.phoneNumberId)),
  send: async (d) => {
    const deps = { store, whatsapp };
    const from = flyerConfig.phoneNumberId;
    const image = { data: d.flyer, mimeType: "image/jpeg" };
    if (await canMessageFreely(store, d.to, from)) {
      await sendImageAndRecord(deps, d.to, { ...image, caption: d.wish }, from);
      await sendAndRecord(deps, d.to, forwardTip([d.memberName], d.groupName, d.lang), from);
    } else if (flyerConfig.template) {
      await sendTemplateAndRecord(deps, d.to, { ...flyerConfig.template, headerImage: image, bodyParams: [d.memberName, d.groupName, d.wish] }, from);
    } else {
      throw new Error("admin hasn't messaged the bot in the last day and no template is set");
    }
  },
};

// Flyer bot tech support on the dashboard (/dashboard/flyers).
const flyerSupport = flyerBot ? createSupabaseFlyerSupport(supabase) : undefined;

// Quote bot plan upgrades paid in the chat.
if (config.quote || quoteBusinesses) {
  const planPayments = createSupabasePlanPayments(supabase);
  const planPaid = createPlanPaidHandler({
    store: planPayments,
    mainBusinessId: DEFAULT_BUSINESS_ID,
    rewardReferral: referrals
      ? (code) => rewardReferrer({ code, store: referrals, plans: planPayments, mainBusinessId: DEFAULT_BUSINESS_ID })
      : undefined,
  });
  const flyerPackPaid = createFlyerPackPaidHandler(createSupabaseFlyerPackLedger(supabase));
  const messagePackPaid = createMessagePackPaidHandler(createSupabaseMessagePackLedger(supabase));
  const topUpPaid = createTopUpPaidHandler({
    ledger: createSupabaseTopUpLedger(supabase),
    async planLimit(businessId) {
      const { features } = businessId === DEFAULT_BUSINESS_ID ? planFeatures(businessId, config.quote?.plan) : planFeatures(businessId);
      return features && (await features.has("ai_credits")) ? ((await features.limit("ai_credits")) ?? 0) : 0;
    },
  });
  // An order paid by pay link: that business's bot marks it paid, and its messages come from the business's number.
  paidHandlers.quote = withOrderPayments(
    planPaid,
    async (businessId, orderNumber, feeKobo, courierKobo) => {
      const found = await quoteBotFor(businessId);
      if (!found) throw new Error(`Order paid for business ${businessId}, which isn't set up`);
      const notes = await copyAlerts(await found.bot.orderPaid(orderNumber, { how: "online", feeKobo, courierKobo }), businessId, found.ownerWaId);
      return notes.map((n) => ({ ...n, fromNumberId: found.fromNumberId ?? undefined }));
    },
    // The owner paid a courier fee by link ("courier KP-1001"): book the courier.
    async (businessId, orderNumber) => {
      const found = await quoteBotFor(businessId);
      if (!found) throw new Error(`Courier fee paid for business ${businessId}, which isn't set up`);
      const notes = await copyAlerts(await found.bot.courierPaid(orderNumber), businessId, found.ownerWaId);
      return notes.map((n) => ({ ...n, fromNumberId: found.fromNumberId ?? undefined }));
    },
    // A pack of AI replies ("top up"). Counted even if QUOTE_AI_TOPUPS was switched off after the link went out.
    async (payment) => {
      const text = await topUpPaid(payment);
      if (!text) return [];
      const found = await quoteBotFor(payment.purpose.businessId as string);
      return [{ to: payment.waId, text, fromNumberId: found?.fromNumberId ?? undefined }];
    },
    // A pack of business flyers, bought on the owner app's Flyers page.
    async (payment) => {
      const text = await flyerPackPaid(payment);
      if (!text) return [];
      const found = await quoteBotFor(payment.purpose.businessId as string);
      return [{ to: payment.waId, text, fromNumberId: found?.fromNumberId ?? undefined }];
    },
    // A pack of broadcast messages, bought under a flyer in the owner app.
    async (payment) => {
      const text = await messagePackPaid(payment);
      if (!text) return [];
      const found = await quoteBotFor(payment.purpose.businessId as string);
      return [{ to: payment.waId, text, fromNumberId: found?.fromNumberId ?? undefined }];
    },
  );
  productNumbers.quote = config.whatsapp.phoneNumberId;
}

// Paying riders and staff from the owner app (QUOTE_PAYOUTS, migration 0066).
// A shop adds money to its payout balance by Paystack link; Paystack's charge
// comes off what it adds. Each payment out is a Paystack Transfer.
const payoutTransfers = config.quotePayouts && paystackConfig && payments ? createPaystackTransfers(paystackConfig) : undefined;
function payoutsFor(businessId: string, businessName: string) {
  return createPayouts({
    store: createSupabasePayoutStore(supabase, businessId),
    transfers: payoutTransfers!,
    businessName,
    async tellPayee(waId, text) {
      const found = await quoteBotFor(businessId);
      await sendNotice(outbox, { to: waId, text }, found?.fromNumberId ?? undefined);
    },
  });
}
if (payoutTransfers) {
  paidHandlers.payouts = async (payment, paid) => {
    const businessId = payment.purpose.businessId;
    if (typeof businessId !== "string") throw new Error(`Payout top-up ${payment.reference} has no business`);
    const fees = paid?.feesKobo ?? 0;
    const added = payment.amountKobo - fees;
    const balance = createSupabasePayoutStore(supabase, businessId);
    if (!(await balance.credit(payment.reference, added))) return [];
    const found = await quoteBotFor(businessId);
    const text = `${formatNaira(added)} added to your payout balance${fees ? ` (Paystack kept ${formatNaira(fees)})` : ""}. Balance now: ${formatNaira(await balance.balance())}.`;
    return [{ to: payment.waId, text, fromNumberId: found?.fromNumberId ?? undefined }];
  };
  productNumbers.payouts = config.whatsapp.phoneNumberId;
}
// Monthly payments from a business's regular customers (QUOTE_MONTHLY_PAYMENTS,
// migration 0069): naira businesses with a Paystack subaccount, as the money
// goes to the business's own bank. yarnOga's fee is the plan's transaction
// fee, as on invoice pay links.
async function monthlyFor(businessId: string): Promise<Monthly | undefined> {
  if (!config.quoteMonthly || !payments || !config.paystack) return undefined;
  const main = businessId === DEFAULT_BUSINESS_ID;
  const row = main ? null : quoteBusinesses ? await createSupabaseBusinesses(supabase).get(businessId) : null;
  if (main ? !config.quote : !row) return undefined;
  const currency = main ? config.quote!.currency : (row!.currency ?? "NGN");
  const subaccount = main ? config.quote!.paystackSubaccount : row!.paystackSubaccount;
  const found = await quoteBotFor(businessId);
  if (currency !== "NGN" || !subaccount || !found) return undefined;
  const { features } = main ? (config.quote!.plan ? planFeatures(businessId, config.quote!.plan) : {}) : planFeatures(row!.branchOf ?? businessId);
  return createMonthly({
    store: createSupabaseMonthlyStore(supabase, businessId),
    payments,
    businessId,
    businessName: found.name,
    subaccount,
    async feeKobo(amountKobo) {
      if (!features || !(await features.has("transaction_fee"))) return 0;
      const cap = (await features.limit("transaction_fee_cap_ngn").catch(() => null)) ?? DEFAULT_FEE_CAP.NGN;
      return transactionFeeKobo(amountKobo, (await features.limit("transaction_fee")) ?? 0, cap);
    },
    check: amlFor(businessId)
      ? payLinkLimit({
          currency: "NGN",
          standing: () => amlStanding(businessId, main ? businessId : (row!.branchOf ?? businessId)),
          paidThisMonthKobo: () => paidSince("paylink_paid_since", businessId, lagosMonthStart(new Date())),
        })
      : undefined,
    canMessageFreely: (waId) => canMessageFreely(store, waId, found.fromNumberId ?? config.whatsapp.phoneNumberId),
    template: config.quoteMonthly.template,
    send: (note) => sendNotice(outbox, note, found.fromNumberId ?? undefined),
    ownerWaId: found.ownerWaId,
  });
}
if (config.quoteMonthly && payments) {
  paidHandlers.monthly = async (payment, paid) => {
    const businessId = payment.purpose.businessId;
    const monthly = typeof businessId === "string" ? await monthlyFor(businessId) : undefined;
    if (!monthly) throw new Error(`Monthly payment ${payment.reference} is for a business without monthly payments set up`);
    const found = await quoteBotFor(businessId as string);
    return (await monthly.paid(payment, paid?.card)).map((n) => ({ ...n, fromNumberId: found?.fromNumberId ?? undefined }));
  };
  productNumbers.monthly = config.whatsapp.phoneNumberId;
}

// AML_CONTROLS: after each order or monthly payment, the shop's last five
// weeks of pay-link payments are checked for unusual patterns (compliance/aml.ts).
// Each kind of flag alerts Jay at most once a day and goes in the shop's history.
async function watchPayments(payment: Payment): Promise<void> {
  const businessId = payment.purpose.businessId;
  if (typeof businessId !== "string" || !amlFor(businessId)) return;
  const now = new Date();
  const { data, error } = await supabase
    .from("payments")
    .select("product, purpose, amount_kobo, paid_at, wa_id")
    .eq("status", "paid")
    .eq("purpose->>businessId", businessId)
    .gte("paid_at", new Date(now.getTime() - 35 * 86_400_000).toISOString())
    .limit(5000);
  if (error) throw new Error(`payment history failed: ${error.message}`);
  const paid = (data ?? [])
    .filter((p) => p.product === "monthly" || (p.product === "quote" && (p.purpose as { kind?: unknown } | null)?.kind === "order"))
    .map((p) => ({ amountKobo: Number(p.amount_kobo), paidAt: new Date(p.paid_at as string), waId: p.wa_id as string }));
  const currency = payment.currency && isCurrency(payment.currency) ? payment.currency : "NGN";
  const row = quoteBusinesses ? await createSupabaseBusinesses(supabase).get(businessId) : null;
  const { verified } = await amlStanding(businessId, row?.branchOf ?? businessId);
  const flags = unusualPayments(paid, now, { currency, verified });
  if (!flags.length) return;
  const recent = await verifications.events(businessId);
  for (const flag of flags) {
    const action = `alert_${flag.code}`;
    if (recent.some((e) => e.action === action && now.getTime() - e.at.getTime() < 86_400_000)) continue;
    await verifications.logEvent(businessId, action, flag.text, "automatic");
    const review = ownerApp && config.compliance ? `\n\nReview it: ${ownerApp.publicUrl}/compliance/b/${businessId}` : "";
    await alerter.alert(
      `aml:${businessId}:${flag.code}`,
      "unusual payments",
      `${row?.name ?? "A shop"}: ${flag.text}\n\nCheck it fits the business. If it doesn't, pause its payments on the compliance page and report it to Paystack or Flutterwave within 24 hours (docs/AML_POLICY.md).${review}`,
      { urgent: true },
    );
  }
}
if (config.amlControls) {
  for (const product of ["quote", "monthly"]) {
    const handler = paidHandlers[product];
    if (!handler) continue;
    paidHandlers[product] = async (payment, paid) => {
      const notes = await handler(payment, paid);
      void watchPayments(payment).catch((err) => console.error(`Payment check for ${payment.reference} failed:`, err));
      return notes;
    };
  }
}

const payoutWebhook = payoutTransfers
  ? {
      async confirm(reference: string) {
        const found = await createSupabasePayoutLookup(supabase).byReference(reference);
        if (!found) return "unknown";
        const name = (await quoteBotFor(found.businessId))?.name ?? "Your employer";
        return (await payoutsFor(found.businessId, name).check(found.id)) ?? "unknown";
      },
    }
  : undefined;

// Our WhatsApp numbers as the staff inbox labels them, main number first.
const numbers = [
  { id: config.whatsapp.phoneNumberId, label: config.activeProduct === "quote" ? "Sales" : "Main" },
  ...(siteConfig ? [{ id: siteConfig.phoneNumberId, label: "Site reports" }] : []),
  ...(leadsConfig ? [{ id: leadsConfig.phoneNumberId, label: "Property leads" }] : []),
  ...(flyerConfig ? [{ id: flyerConfig.phoneNumberId, label: "Flyers" }] : []),
];

// The owners' and staff app: each logged-in person's business, put together
// from the same stores the bot uses.
const complianceDeps: ComplianceDeps | undefined = config.compliance
  ? {
      password: config.compliance.password,
      store: verifications,
      bankAccountName: payeeAccountName,
      screen: screener ? screenBusiness : undefined,
      registry: config.compliance.dojah ? createDojahRegistry(config.compliance.dojah) : undefined,
      // The decision goes to the owner from their business's own number.
      async notifyOwner(businessId, text) {
        const found = await quoteBotFor(businessId);
        if (!found?.ownerWaId) return;
        await sendNotice(outbox, { to: found.ownerWaId, text }, found.fromNumberId ?? undefined);
      },
    }
  : undefined;

const ownerAppDeps: OwnerAppDeps | undefined =
  ownerApp && appUsers
    ? {
        secret: config.whatsapp.appSecret,
        publicUrl: ownerApp.publicUrl,
        users: appUsers,
        support: { email: ownerApp.supportEmail, waNumber: ownerApp.supportWaId },
        tour: ownerApp.tour,
        offline: ownerApp.offline && config.quoteCounterSales,
        inbox: { store: createSupabaseInboxStore(supabase), messages: store, whatsapp },
        events: {
          find: (businessId) => findPartnerEvent(supabase, businessId),
          async reportPage(businessId) {
            const found = await findPartnerEvent(supabase, businessId);
            const partner = found && (await createSupabasePartnerStore(supabase).list()).find((p) => p.id === found.leadId);
            if (!partner) return null;
            const pkg = await createSupabasePartnerPackageStore(supabase).load(partner);
            const report = await createSupabaseReportSource(supabase, config.whatsapp.phoneNumberId).report(partner, pkg.code);
            return renderReport(partner, report, lagosDate(new Date()), { href: "/home", label: "Back to the app" });
          },
        },
        health: () => runChecks(health),
        healthLabels: health.labels,
        emails: emailSettings,
        shop: shopLinks
          ? { ...shopLinks, look: createSupabaseShopLookStore(supabase), directory: directory && directoryConfig ? { store: directory, link: directoryConfig.link } : undefined }
          : undefined,
        verification: {
          store: verifications,
          // Jay hears about each business that sends its details.
          // Jay hears about each business that sends its details, with its sanctions screening.
          async onSubmitted(id, name) {
            const screening = screener ? await screenBusiness(id).catch((err) => (console.error(`Sanctions screening for ${name} failed:`, err), null)) : null;
            const found = screening?.hits.length ? `\n\n⚠️ ${screening.hits.length} possible sanctions list match(es). Check them before approving.` : "";
            await alerter.alert(`kyb:${id}`, "a business sent its verification", `${name} sent its details and documents for review.${found}\n\n${config.compliance ? `Review it: ${ownerApp.publicUrl}/compliance/b/${id}` : "Switch on the compliance page (COMPLIANCE_PASSWORD) to review it."}`, { urgent: true });
          },
          payLinkLimits: (id) => config.quotePayLinks && amlFor(id),
        },
        banks: paystackConfig ? createPaystackBanks(paystackConfig) : undefined,
        async business(id) {
          const businesses = createSupabaseBusinesses(supabase);
          const main = id === DEFAULT_BUSINESS_ID;
          if (main && !config.quote) return null;
          const row = main ? null : quoteBusinesses ? await businesses.get(id) : null;
          // A shop with no number of its own works from the yarnOga quotes line once it has a keyword there.
          const ownNumber = main ? null : row ? numberOf(row) : null;
          if (!main && !ownNumber) return null;
          const lineGuestsOf = !main && !row!.phoneNumberId ? id : undefined;
          // A main business's numbers include its branches'.
          const branches = config.quoteBranches ? (await businesses.list()).filter((b) => b.branchOf === id) : [];
          const ids = [id, ...branches.map((b) => b.id)];
          const name = main ? config.quote!.businessName : row!.name;
          const orderPrefix = main ? config.quote!.orderPrefix : row!.orderPrefix;
          const numberId = main ? config.whatsapp.phoneNumberId : ownNumber!;
          const planParts = main ? (config.quote!.plan ? planFeatures(id, config.quote!.plan) : {}) : planFeatures(row!.branchOf ?? id);
          const features = planParts.features;
          const branding = createSupabaseBranding(supabase, id, shopConfig?.linkBase);
          const sentNumbers = main ? [numberId, ""] : [numberId];
          const allNumberIds = [...sentNumbers, ...branches.map((b) => b.phoneNumberId).filter((n): n is string => Boolean(n))];
          const language = main ? config.quote!.language : (row!.language ?? "en");
          const currency = main ? config.quote!.currency : (row!.currency ?? "NGN");
          return {
            id,
            name,
            orderPrefix,
            language,
            currency,
            voiceReplies: main ? config.quote!.voiceReplies : row!.voiceReplies === true,
            courier: {
              available: Boolean(config.shipbubble && config.paystack && delivery && currency === "NGN"),
              on: main ? config.quote!.courierDelivery : row!.courierDelivery === true,
              set: main
                ? undefined
                : async (on: boolean) => {
                    // updated_at makes the bot pick the change up straight away.
                    const { error } = await supabase.from("quote_businesses").update({ courier_delivery: on, updated_at: new Date().toISOString() }).eq("id", id);
                    if (error) throw new Error(`courier setting failed: ${error.message}`);
                  },
            },
            fromEnv: main,
            numberId,
            includeUnnumbered: main,
            lineGuestsOf,
            features,
            board: createSupabaseBoardStore(supabase, ids, { withDelivery: Boolean(delivery), withDetails: config.quoteCustomerFiles }),
            prices: createSupabasePrices(supabase, id, { costs: config.quoteCounterSales, barcodes: config.quoteBarcodes, askFor: config.quoteCustomerFiles }),
            customerFiles: config.quoteCustomerFiles ? createSupabaseCustomerFiles(supabase, id, ids) : undefined,
            photos: config.quoteCatalogue ? createSupabaseCatalogue(supabase, id) : undefined,
            counter: config.quoteCounterSales ? createSupabaseCounter(supabase, id, ids, { offline: Boolean(ownerApp?.offline) }) : undefined,
            tax: config.quoteTaxSummary ? createSupabaseTaxSales(supabase, ids, { counter: config.quoteCounterSales }) : undefined,
            advisor: config.quoteBusinessAdvisor
              ? {
                  store: createSupabaseAdvisorStore(supabase, id, ids),
                  writer: (() => {
                    const model = main ? config.quote!.model : quoteBusinesses!.model;
                    return createClaudeAdviceWriter({
                      apiKey: main ? config.quote!.anthropicApiKey : quoteBusinesses!.anthropicApiKey,
                      model,
                      onUsage: countAi(numberId, model) || undefined,
                    });
                  })(),
                }
              : undefined,
            // The quotes line's ad leads are yarnOga's, not a line shop's.
            ads: adLeadReader && !lineGuestsOf ? { leads: (now) => adLeadReader.leads(allNumberIds, now), orders: createSupabaseAdOrders(supabase, ids) } : undefined,
            barcodes: config.quoteBarcodes,
            delivery: delivery
              ? createSupabaseDeliverySetup(supabase, id, trackingLinks ? (deliveryId) => trackingLinks.customer({ id: deliveryId }) : undefined)
              : undefined,
            data: createSupabaseBusinessData(supabase, {
              businessId: id,
              businessIds: ids,
              numberIds: allNumberIds,
              orderPrefix,
              lineGuestsOf,
            }),
            logo: () => branding.logo(),
            saveLogo: (data, mimeType) => branding.saveLogo(data, mimeType),
            async markPaid(orderNumber) {
              const found = await quoteBotFor(id);
              if (!found) return false;
              let notes: Notice[];
              try {
                notes = await found.bot.orderPaid(orderNumber, { how: "app" });
              } catch (err) {
                console.error(`Owner app: couldn't mark ${orderPrefix}-${orderNumber} paid:`, err);
                return false;
              }
              for (const note of await copyAlerts(notes, id, found.ownerWaId)) {
                try {
                  await sendNotice(outbox, note, found.fromNumberId ?? undefined);
                } catch (err) {
                  console.error(`Owner app: receipt or alert for ${orderPrefix}-${orderNumber} not sent:`, err);
                }
              }
              return notes.length > 0;
            },
            testBot: () =>
              createQuoteProduct({
                businessName: name,
                orderPrefix,
                ownerWaId: "test-owner",
                businessDetails: (main ? config.quote!.businessDetails : row!.businessDetails) ?? undefined,
                paymentDetails: (main ? config.quote!.paymentDetails : row!.paymentDetails) ?? undefined,
                catalog: createSupabaseCatalog(supabase, main ? mainBusinessId : id),
                branding: readOnlyBranding(branding),
                orders: memoryOrderStore(),
                language,
                currency,
                about: createSupabaseAbout(supabase, id),
                ai: createClaudeUnderstander({
                  apiKey: main ? config.quote!.anthropicApiKey : quoteBusinesses!.anthropicApiKey,
                  model: main ? config.quote!.model : quoteBusinesses!.model,
                  businessName: name,
                  description: (main ? config.quote!.businessDescription : row!.description) ?? undefined,
                  language,
                  currency,
                }),
              }),
            // The plan the bot's order limit goes by (plan.ts): business #1 only has one with QUOTE_PLAN.
            async plan() {
              if (main && !config.quote!.plan) return null;
              const plans = createSupabasePlanStore(supabase, id);
              const code = (await readBusinessPlanCode(supabase, id)) ?? (main ? config.quote!.plan! : null);
              const plan = code ? await plans.plan(code) : null;
              return plan && { name: plan.name, orderLimit: plan.monthlyOrderLimit };
            },
            topUps: planParts.topUps,
            // "Send to my customers" on a flyer: needs broadcasts with the picture template (BROADCAST_IMAGE_TEMPLATE_NAME),
            // approved in the number's own WhatsApp account when the shop connected its own.
            sendFlyer:
              broadcastConfig?.imageTemplateName && broadcastStore && (main || !broadcastTemplates || (await broadcastTemplates.ready(numberId)))
                ? (() => {
                    const pictures = createPictureBroadcasts({ businessId: id, businessName: name, fromNumberId: main ? null : numberId, store: broadcastStore, monthlyLimit: (b) => broadcastLimit(b, Boolean(row?.branchOf)) });
                    return {
                      reach: () => pictures.reach(),
                      packs: createMessagePacks({
                        businessId: id,
                        store: createSupabaseMessagePackStore(supabase),
                        ownAccount: () => createSupabaseSentStore(supabase, sentNumbers).ownAccount(),
                        links: payments && currency === "NGN" ? { createLink: (req: PaymentRequest) => payments!.createLink(req) } : undefined,
                      }),
                      send: async (body: string, jpeg: Uint8Array, waId: string) =>
                        pictures.send(body, await whatsapp.uploadImage({ data: jpeg, mimeType: "image/jpeg" }, numberId), waId),
                    };
                  })()
                : undefined,
            flyers: features
              ? createFlyerAllowance({
                  businessId: id,
                  features,
                  store: createSupabaseFlyerCountStore(supabase, id),
                  links: payments && currency === "NGN" ? { createLink: (req: PaymentRequest) => payments!.createLink(req) } : undefined,
                })
              : undefined,
            async botMessages() {
              if (!features) return null;
              const limit = await features.limit("bot_messages");
              const sent = await createSupabaseSentStore(supabase, sentNumbers).sent(lagosMonthKey(new Date()));
              return { sent, limit };
            },
            payouts:
              payoutTransfers && currency === "NGN"
                ? {
                    service: payoutsFor(id, name),
                    async topUpLink(waId: string, amountKobo: number) {
                      if (amlFor(id)) {
                        // Until verified, ₦200,000 a month can go into the payout balance; nothing while paused.
                        const { paused, verified } = await amlStanding(id, row?.branchOf ?? id);
                        if (paused) throw new PaymentsHeld("paused");
                        if (!verified && (await paidSince("payout_topups_since", id, lagosMonthStart(new Date()))) + amountKobo > unverifiedLimits("NGN").perPaymentKobo) {
                          throw new PaymentsHeld("limit");
                        }
                      }
                      const link = await payments!.createLink({ product: "payouts", waId, amountKobo, purpose: { businessId: id }, title: `${name} payout balance` });
                      if (!link.url) throw new Error("No payout top-up link");
                      return link.url;
                    },
                    recipient: (accountName: string, accountNumber: string, bankCode: string) => payoutTransfers.recipient({ name: accountName, accountNumber, bankCode }),
                  }
                : undefined,
            monthly: await monthlyFor(id),
            payLinks: {
              on: Boolean(
                config.quotePayLinks &&
                  (currency === "NGN"
                    ? config.paystack && (main ? config.quote!.paystackSubaccount : row!.paystackSubaccount)
                    : config.flutterwave && (main ? config.quote!.flutterwaveSubaccount : row!.flutterwaveSubaccount)),
              ),
              feeBasisPoints: async () =>
                features && (await features.has("transaction_fee")) ? ((await features.limit("transaction_fee")) ?? 0) : 0,
              feeCap: async () => {
                const capFeature = feeCapFeature(currency);
                return features && capFeature ? features.limit(capFeature) : null;
              },
            },
          };
        },
      }
    : undefined;

// "stop emails", and answers to the email question, work on every number.
const answering = (p: Product): Product => (emailStore ? withEmailReplies(p, { store: emailStore }) : p);
const routes = {
  site: siteReporter && answering(siteReporter),
  leads: leadQualifier && answering(leadQualifier),
  flyer: flyerBot && answering(flyerBot),
  // Two replies at most to messages with no clear request, then quiet in that chat for 6 hours.
  main: answering(withUnclearLimit(product)),
};

const dashboardNumbers = [
  ...numbers,
  ...(chatSignup ? [{ id: chatSignup.phoneNumberId, label: "Quotes demo and sign-up" }] : []),
];

const app = createApp({
  verifyToken: config.whatsapp.verifyToken,
  appSecret: config.whatsapp.appSecret,
  store,
  whatsapp,
  transcriber: config.groq ? createGroqTranscriber(config.groq) : undefined,
  usage,
  adLeads: config.adLeads ? createSupabaseAdLeads(supabase) : undefined,
  ownerReplyPauseMinutes: config.ownerReplyPauseMinutes,
  servicePaused: () => servicePause.isPaused(),
  // A file sent while the owner handles the chat is still kept for the inbox (QUOTE_CUSTOMER_FILES).
  whilePaused: config.quoteCustomerFiles && config.activeProduct === "quote"
    ? async (msg, contactId, downloadMedia) => {
        if (msg.type !== "image" && msg.type !== "document") return;
        const number = msg.businessNumberId;
        const businessId =
          !number || number === config.whatsapp.phoneNumberId
            ? DEFAULT_BUSINESS_ID
            : quoteBusinesses
              ? (await createSupabaseBusinesses(supabase).findByPhoneNumberId(number))?.id
              : undefined;
        if (businessId) await keepQuietFile(createSupabaseCustomerFiles(supabase, businessId), msg, contactId, downloadMedia);
      }
    : undefined,
  seenAccount: config.marketingMessagesApi ? (number, account) => numberAccounts.set(number, account) : undefined,
  noticeTemplate: config.ownerAlertTemplate,
  emailCopy,
  route: (msg) => {
    if (routes.site && msg.businessNumberId === siteConfig?.phoneNumberId) return routes.site;
    if (routes.leads && msg.businessNumberId === leadsConfig?.phoneNumberId) return routes.leads;
    if (routes.flyer && msg.businessNumberId === flyerConfig?.phoneNumberId) return routes.flyer;
    return routes.main;
  },
}, config.dashboard
  ? {
      password: config.dashboard.password,
      servicePause,
      stats: createSupabaseStats(supabase, dashboardNumbers),
      costs: config.shopCosts
        ? createSupabaseShopCosts(supabase, {
            numbers: dashboardNumbers,
            mainBusiness: config.quote ? { id: DEFAULT_BUSINESS_ID, plan: config.quote.plan ?? null } : undefined,
          })
        : undefined,
      ads: adLeadReader ? createSupabaseAdsSource(supabase, adLeadReader, dashboardNumbers) : undefined,
      website: createSupabaseWebsiteStats(supabase),
      analytics: createAnalytics(config.dashboard.googleAnalytics),
      money: createSupabaseMoneyStore(supabase),
      balance: createSupabaseBalanceStore(supabase),
      tally: createSupabaseTallyStore(supabase),
      partners: createSupabasePartnerStore(supabase),
      partnerPackages: createSupabasePartnerPackageStore(supabase, {
        door: ticketLinks ? (id) => ticketLinks.door(id) : undefined,
        guestLists: Boolean(guestsConfig),
        shop: shopLinks ? (id, name) => shopLinks.link(id, name) : undefined,
        login:
          ownerApp && appUsers
            ? async (shop, who) => {
                const owner = who.waId === shop.ownerWaId;
                const user = owner ? await appUsers.ensureOwner(shop.id, who.waId) : await appUsers.addStaff(shop.id, who.waId, who.name, "organiser");
                const { token, hash } = newLoginToken();
                await appUsers.saveToken(user.id, hash, new Date(Date.now() + ORGANISER_LINK_HOURS * 3_600_000));
                return { url: `${ownerApp.publicUrl.replace(/\/+$/, "")}/home/l/${token}`, owner };
              }
            : undefined,
        lineNumber: config.quoteChatSignup
          ? async () => (await phoneDetails(fetch, config.whatsapp, config.quoteChatSignup!.phoneNumberId, config.whatsapp.accessToken)).displayNumber?.replace(/\D/g, "") || null
          : undefined,
      }),
      partnerReports: createSupabaseReportSource(supabase, config.whatsapp.phoneNumberId),
      plans: config.planEditor ? createSupabasePlanEditor(supabase) : undefined,
      designs: flyerDesigns,
      flyers: flyerSupport
        ? {
            store: flyerSupport,
            preview: flyerBot && ((groupId, memberId) => flyerBot.previewBirthday(groupId, memberId)),
            resend: flyerBot && flyerDelivery && birthdayResender(flyerSupport, flyerBot, flyerDelivery),
            refund: paystackConfig
              ? (reference) => createPaystackClient(paystackConfig).refund!(reference, "Refunded from the yarnOga dashboard")
              : undefined,
          }
        : undefined,
      numberQueue: Boolean(numberQueue && config.quoteSetup),
      shops: createSupabaseShopStore(supabase),
      directory: directory && directoryConfig ? { admin: createSupabaseDirectoryAdmin(supabase), link: directoryConfig.link } : undefined,
      switches: switchStore && {
        store: switchStore,
        running: runningSwitches(started.env),
        railway: (name) => railwayEnv[name],
        startProblem: started.problem,
        check: (saved) => {
          try {
            loadConfig(withSwitches(railwayEnv, saved));
            return null;
          } catch (err) {
            return err instanceof Error ? err.message : String(err);
          }
        },
      },
      socials: createSocials({
        meta: config.dashboard.meta && { ...config.dashboard.meta, graphApiVersion: config.whatsapp.graphApiVersion },
        youtube: config.dashboard.youtube,
        tiktok: config.dashboard.tiktok,
      }),
      tiktokApp: config.dashboard.tiktok,
    }
  : undefined, {
  store: createSupabaseVisitStore(supabase),
  // Reuses an existing server secret to scramble the daily visitor code.
  secret: config.whatsapp.appSecret,
}, config.generator
  ? {
      writer: createClaudeGeneratorWriter({
        apiKey: config.generator.anthropicApiKey,
        model: config.generator.model,
      }),
      origins: config.generator.origins,
      perVisitorDailyLimit: config.generator.perVisitorDailyLimit,
      dailyLimit: config.generator.dailyLimit,
    }
  : undefined, config.signup
  ? {
      app: {
        appId: config.signup.appId,
        appSecret: config.whatsapp.appSecret,
        graphApiVersion: config.whatsapp.graphApiVersion,
      },
      configId: config.signup.configId,
      store: createSupabaseConnectionStore(supabase),
      afterConnect: broadcastTemplates
        ? (c) => broadcastTemplates.ensure({ phoneNumberId: c.phoneNumberId, wabaId: c.wabaId, token: c.businessToken })
        : undefined,
      // A newly connected number becomes a switched-off quote business, so it
      // shows on /quote-setup and the bot stays quiet on it until it's set up.
      onConnected: quoteBusinesses
        ? async (c) => {
            try {
              await createSupabaseSetup(supabase).createBusiness({
                name: c.verifiedName ?? c.displayNumber ?? "New business",
                description: null,
                orderPrefix: "ORD",
                phoneNumberId: c.phoneNumberId,
                ownerWaId: null,
                businessDetails: null,
                paymentDetails: null,
                active: false,
              });
              return true;
            } catch (err) {
              if (err instanceof NumberTakenError) return false;
              throw err;
            }
          }
        : undefined,
      // Businesses that signed up by chat connect from their own link and go live.
      forBusiness: connectLink
        ? {
            name: async (id) => (await createSupabaseBusinesses(supabase).get(id))?.name ?? null,
            connected: async (id, c) => {
              const result = await connectSignedUpBusiness(
                { businesses: createSupabaseBusinesses(supabase), setup: createSupabaseSetup(supabase), queue: numberQueue },
                id,
                c,
                config.quoteChatSignup?.alertWaId,
              );
              if (result.kind !== "live") return false;
              for (const note of result.notify) {
                await sendNotice(outbox, note, config.quoteChatSignup!.phoneNumberId).catch((err) => console.error(`Couldn't send the connected message to ...${note.to.slice(-4)}:`, err));
              }
              return true;
            },
          }
        : undefined,
      saveEmail:
        emailSettings && quoteBusinesses
          ? async ({ phoneNumberId, email, tips }) => {
              const business = await createSupabaseBusinesses(supabase).findByPhoneNumberId(phoneNumberId);
              if (!business) throw new Error(`No business for the number ${phoneNumberId} just connected`);
              return emailSettings.save({ product: "quote", accountId: business.id, waId: "", email, tips, source: "signup page" });
            }
          : undefined,
    }
  : undefined, config.inbox
  ? {
      password: config.inbox.password,
      appSecret: config.whatsapp.appSecret,
      inbox: createSupabaseInboxStore(supabase),
      messages: store,
      whatsapp,
      numbers,
    }
  : undefined, payments ? { payments, secretKey: paystackConfig?.secretKey, flutterwaveHash: flutterwaveConfig?.secretHash, transfers: payoutWebhook } : undefined, config.quoteSetup
  ? {
      password: config.quoteSetup.password,
      businesses: createSupabaseBusinesses(supabase),
      setup: createSupabaseSetup(supabase),
      // Numbers that already answer for something else can't be given to a business.
      reservedNumberIds: [
        config.whatsapp.phoneNumberId,
        config.site?.phoneNumberId,
        config.leads?.phoneNumberId,
        config.flyer?.phoneNumberId,
      ].filter((id): id is string => Boolean(id)),
      multiBusinessOn: Boolean(quoteBusinesses),
      drafter: config.quoteSetup.aiDraft
        ? createClaudeDrafter({ apiKey: config.quoteSetup.aiDraft.anthropicApiKey, model: config.quoteSetup.aiDraft.model })
        : undefined,
      draftsPerDay: config.quoteSetup.aiDraft?.perDay,
      branches: config.quoteBranches ? { limit: numbersAllowed } : undefined,
      sheets: sheetSync && sheetStore ? { url: async (id) => (await sheetStore.sheet(id)).url, remember: sheetSync.remember } : undefined,
      payLinks: config.quotePayLinks && Boolean(config.paystack),
      numbers: numberQueue
        ? {
            store: numberQueue,
            publicUrl: config.quoteChatSignup?.numberQueue?.publicUrl,
            staffPassword: config.quoteChatSignup?.numberQueue?.staffPassword,
            // With our own system-user token, so staff never handle it.
            meta: {
              displayNumber: async (id) => (await phoneDetails(fetch, config.whatsapp, id, config.whatsapp.accessToken)).displayNumber ?? null,
              register: (id, pin) => registerNumber(fetch, config.whatsapp, id, config.whatsapp.accessToken, pin),
            },
            send: (to, text, link) => sendNotice(outbox, { to, text, link }, config.quoteChatSignup!.phoneNumberId),
          }
        : undefined,
    }
  : undefined, delivery
  ? {
      secret: config.whatsapp.appSecret,
      publicUrl: delivery.publicUrl,
      // Any business's delivery, looked up by the id in the signed link.
      store: createSupabaseDeliveryStore(supabase),
      template: delivery.template,
      shipbubbleKey: config.shipbubble?.apiKey,
      // Rider updates from the tracking page go out in the business's language.
      async language(d) {
        if (!d.fromNumberId) return config.quote?.language ?? "en";
        return (await createSupabaseBusinesses(supabase).findByPhoneNumberId(d.fromNumberId))?.language ?? "en";
      },
      send: async (notices, fromNumberId) => {
        for (const note of notices) {
          try {
            await sendNotice(outbox, note, fromNumberId ?? undefined);
          } catch (err) {
            console.error(`Failed to send a delivery update to ...${note.to.slice(-4)}:`, err);
          }
        }
      },
    }
  : undefined, orderBoard
  ? {
      secret: config.whatsapp.appSecret,
      async business(id) {
        const withDelivery = Boolean(delivery);
        const businesses = createSupabaseBusinesses(supabase);
        // A main business's board shows its branches' orders too.
        const ids = config.quoteBranches ? [id, ...(await businesses.list()).filter((b) => b.branchOf === id).map((b) => b.id)] : [id];
        if (id === DEFAULT_BUSINESS_ID && config.quote) {
          return {
            name: config.quote.businessName,
            orderPrefix: config.quote.orderPrefix,
            store: createSupabaseBoardStore(supabase, ids, { withDelivery }),
            features: config.quote.plan ? planFeatures(id, config.quote.plan).features : undefined,
          };
        }
        const business = quoteBusinesses ? await businesses.get(id) : null;
        if (!business) return null;
        return {
          name: business.name,
          orderPrefix: business.orderPrefix,
          store: createSupabaseBoardStore(supabase, ids, { withDelivery }),
          features: planFeatures(id).features,
        };
      },
    }
  : undefined, walkInConfig
  ? {
      secret: config.whatsapp.appSecret,
      async business(id) {
        const found = await quoteBotFor(id);
        if (!found) return null;
        return {
          name: found.name,
          orderPrefix: found.orderPrefix,
          store: createSupabaseWalkInStore(supabase, id),
          fromNumberId: found.fromNumberId,
          language: found.language,
          paidAtCounter: (orderNumber) => found.bot.orderPaid(orderNumber, { how: "counter" }),
        };
      },
      send: async (notices, fromNumberId) => {
        for (const note of notices) {
          try {
            await sendNotice(outbox, note, fromNumberId ?? undefined);
          } catch (err) {
            console.error(`Failed to send a walk-in update to ...${note.to.slice(-4)}:`, err);
          }
        }
      },
    }
  : undefined, {
  health,
  ownerApp: ownerAppDeps,
  compliance: complianceDeps,
  emails: emailStore ? { secret: config.whatsapp.appSecret, store: emailStore } : undefined,
  door: ticketsConfig
    ? {
        secret: config.whatsapp.appSecret,
        async business(id) {
          const found = await quoteBotFor(id);
          return found
            ? { name: found.name, orderPrefix: found.orderPrefix, store: createSupabaseTicketStore(supabase, id), guests: guestsConfig ? createSupabaseGuestStore(supabase, id) : undefined }
            : null;
        },
      }
    : undefined,
  shop:
    shopConfig && shopSlugs
      ? {
          slugs: shopSlugs,
          business: shopBusiness,
          publicUrl: shopConfig.publicUrl,
          linkBase: shopConfig.linkBase,
          freeShopLink: directory ? () => listMyBusinessLink("shop page") : undefined,
        }
      : undefined,
  directory: directory && directoryConfig ? { entries: () => directory.entries(), link: directoryConfig.link, canonical: `${shopConfig!.publicUrl}/shops`, listLink: listMyBusinessLink } : undefined,
  screenShield: config.screenShield,
  processed: config.processedCounterMinKobo
    ? { totalKobo: createSupabaseProcessedTotal(supabase), minKobo: config.processedCounterMinKobo }
    : undefined,
  supportChat: config.supportChat
    ? {
        writer: createClaudeSupport({
          apiKey: config.supportChat.anthropicApiKey,
          model: config.supportChat.model,
        }),
        plans: createSupabasePlanStore(supabase),
        alert: alertYarnoga,
        origins: config.supportChat.origins,
        perVisitorDailyLimit: config.supportChat.perVisitorDailyLimit,
        dailyLimit: config.supportChat.dailyLimit,
        paused: () => servicePause.isPaused(),
      }
    : undefined,
  flyerGroupPage:
    flyerBot && groupPageStore && flyerConfig?.groupPage
      ? {
          flyers: flyerStore,
          store: groupPageStore,
          web: flyerBot.web,
          secret: config.whatsapp.appSecret,
          publicUrl: flyerConfig.groupPage.publicUrl,
          supportEmail: flyerConfig.groupPage.supportEmail,
        }
      : undefined,
  farm: config.farm
    ? {
        password: config.farm.password,
        store: createSupabaseFarmStore(supabase),
        satellite: config.farm.copernicus ? createSatellite(config.farm.copernicus) : undefined,
        assistant: config.farm.assistant
          ? createFarmAssistant({ apiKey: config.farm.assistant.anthropicApiKey, model: config.farm.assistant.model })
          : undefined,
        assistantDailyLimit: config.farm.assistant?.dailyLimit,
      }
    : undefined,
});

// The welcome and setup-tip emails: every 15 minutes, whatever is due.
if (emailConfig && emailStore) {
  // The number customers see, from WhatsApp, kept for the day.
  const shown = new Map<string, { at: number; number: string | null }>();
  const displayNumber = async (phoneNumberId: string): Promise<string | null> => {
    const hit = shown.get(phoneNumberId);
    if (hit && Date.now() - hit.at < 86_400_000) return hit.number;
    const res = await fetch(`https://graph.facebook.com/${config.whatsapp.graphApiVersion}/${phoneNumberId}?fields=display_phone_number`, {
      headers: { Authorization: `Bearer ${config.whatsapp.accessToken}` },
      signal: AbortSignal.timeout(7000),
    }).catch(() => null);
    const body = res?.ok ? ((await res.json().catch(() => ({}))) as { display_phone_number?: string }) : {};
    const digits = (body.display_phone_number ?? "").replace(/\D/g, "");
    const number = digits ? localNumber(digits) : null;
    shown.set(phoneNumberId, { at: Date.now(), number });
    return number;
  };
  const businesses = createSupabaseBusinesses(supabase);
  const series: SeriesBook = {};
  if (config.quote || quoteBusinesses) {
    series.quote = quoteEmails(
      emailConfig.publicUrl,
      createSupabaseQuoteEmailFacts(supabase, {
        main: config.quote && { id: DEFAULT_BUSINESS_ID, name: config.quote.businessName, plan: config.quote.plan, phoneNumberId: config.whatsapp.phoneNumberId },
        onPlan: async (id, feature) =>
          onPlan({ id, branchOf: id === DEFAULT_BUSINESS_ID ? null : ((await businesses.get(id))?.branchOf ?? null) }, feature),
        shopUrl: shopConfig?.linkBase,
      }),
      { shop: Boolean(shopConfig), counterSales: config.quoteCounterSales, discountCodes: config.quoteDiscountCodes, broadcasts: Boolean(broadcastConfig) },
    );
  }
  if (flyerConfig) series.flyer = flyerEmails(createSupabaseFlyerEmailFacts(supabase));
  if (siteConfig) series.site = siteEmails(createSupabaseSiteEmailFacts(supabase, () => displayNumber(siteConfig.phoneNumberId)));
  if (leadsConfig) {
    series.leads = leadsEmails(async () => ({ live: true, business: leadsConfig.businessName, botNumber: await displayNumber(leadsConfig.phoneNumberId) }));
  }
  const send = resendSender({ apiKey: emailConfig.apiKey, from: emailConfig.from, replyTo: emailConfig.replyTo });
  const links = emailLinks(config.whatsapp.appSecret, emailConfig.publicUrl);
  runEvery(15 * 60 * 1000, async () => {
    await sendDueEmails({ store: emailStore, series, send, links, dailyLimit: emailConfig.perDay });
  });
}

// Every hour, read the Google Sheets not read in the last day and tell owners about changes.
if (sheetSync && sheetStore) {
  runEvery(60 * 60 * 1000, () =>
    checkDueSheets({
      sync: sheetSync,
      store: sheetStore,
      now: new Date(),
      fallbackNumberId: chatSignup?.phoneNumberId,
      notify: (to, text, from) => sendNotice(outbox, { to, text }, from),
    }),
  );
}

// Every 5 minutes, send any daily site reports that are due.
if (siteReporter && siteConfig) {
  runEvery(5 * 60 * 1000, async () => {
    for (const report of await siteReporter.dueReports(new Date())) {
      try {
        await sendAndRecord({ store, whatsapp }, report.to, report.text, siteConfig.phoneNumberId);
      } catch (err) {
        console.error(`Failed to send daily site report to ...${report.to.slice(-4)}:`, err);
      }
    }
  });
}

// The owner test screen at /bot-test (BOT_TEST_PASSWORD): try a bot on common
// customer questions before it goes live. It never sends WhatsApp messages.
const botTest = loadBotTestConfig();
if (botTest.status === "weak") console.warn("Bot test screen is OFF: BOT_TEST_PASSWORD must be at least 12 characters");
if (botTest.status === "on") {
  // Typed with a slash at the end, the address still opens the screen.
  app.get("/bot-test/", (c) => c.redirect("/bot-test"));
  app.route(
    "/bot-test",
    createBotTest({
      password: botTest.password,
      dailyLimit: botTest.dailyLimit,
      bots: createTestBots(supabase, config),
      marks: createSupabaseMarkStore(supabase),
    }),
  );
  console.log("Bot test screen: on at /bot-test");
}

// Every 5 minutes, send any birthday flyers that are due to group admins.
if (flyerBot && flyerDelivery) runEvery(5 * 60 * 1000, () => flyerBot.sendDueBirthdays(new Date(), flyerDelivery));

if (broadcastTemplates) runAlways(60 * 60 * 1000, () => broadcastTemplates.sweep());

// Every 5 minutes, tell customers waiting on a sold-out option that it's back.
if (stockAlerts) {
  const deps = { store, whatsapp };
  const template = config.backInStockTemplate;
  runEvery(5 * 60 * 1000, async () => {
    try {
      await sendDueStockAlerts({
        store: stockAlerts,
        send: async (alert, text) => {
          const from = alert.fromNumberId ?? undefined;
          if (await canMessageFreely(store, alert.waId, from)) {
            await sendAndRecord(deps, alert.waId, text, from);
            return true;
          }
          if (!template) return false;
          await sendTemplateAndRecord(deps, alert.waId, { ...template, bodyParams: [alert.businessName, alert.option] }, from);
          return true;
        },
      });
    } catch (err) {
      // Most likely migration 0094 hasn't been run yet.
      console.error("Stock alerts failed:", err);
    }
  });
}

// Every minute, send the next few messages of any confirmed broadcasts.
if (broadcastConfig && broadcastStore) {
  const pictures = new Map<number, OutgoingImage>();
  runEvery(60 * 1000, () =>
    sendDueBroadcasts({
      store: broadcastStore,
      perRun: broadcastConfig.perMinute,
      send: async (to, b) => {
        let template: OutgoingTemplate = { ...broadcastConfig.template, marketing: true, bodyParams: [b.businessName, b.body] };
        if (b.imageMediaId && broadcastConfig.imageTemplateName) {
          let image = pictures.get(b.id);
          if (!image) {
            // The owner's photo: downloaded once per broadcast.
            const file = await whatsapp.downloadMedia(b.imageMediaId);
            image = { data: new Uint8Array(await file.data.arrayBuffer()), mimeType: file.mimeType === "image/png" ? "image/png" : "image/jpeg" };
            pictures.set(b.id, image);
          }
          template = { ...template, name: broadcastConfig.imageTemplateName, headerImage: image };
        }
        const from = b.fromNumberId ?? undefined;
        const sent = await whatsapp.sendTemplate(to, template, from);
        try {
          const contactId = await store.upsertContact(to);
          await store.recordOutbound(contactId, {
            waMessageId: sent.waMessageId,
            type: "template",
            body: `[${template.name}] ${b.body}`,
            raw: sent.raw,
            businessNumberId: from,
          });
        } catch (err) {
          console.error("Broadcast sent but not saved to the chat history:", err);
        }
        return sent.waMessageId;
      },
      notifyOwner: async (b, tally) => {
        pictures.delete(b.id);
        try {
          await sendAndRecord({ store, whatsapp }, b.ownerWaId, finishedText(b, tally), b.fromNumberId ?? undefined);
        } catch (err) {
          // Most likely the owner hasn't messaged in the last day.
          console.error(`Broadcast ${b.id} finished but the owner couldn't be told:`, err);
        }
      },
    }),
  );
}

// Ratings (QUOTE_RATINGS): one "How did we do?" per paid order, with Great /
// OK / Not good buttons, a few hours after payment or soon after delivery,
// inside WhatsApp's free window only. Each business can switch it off.
if (ratings) {
  const deps = { store, whatsapp };
  runEvery(15 * 60 * 1000, async () => {
    for (const b of await createSupabaseBusinesses(supabase).list()) {
      if (b.ratingsOn === false || (b.id !== DEFAULT_BUSINESS_ID && (!quoteBusinesses || !b.active || !b.phoneNumberId))) continue;
      try {
        if (!(await onPlan(b, "ratings"))) continue;
        const found = await quoteBotFor(b.id);
        if (!found) continue;
        const numberId = found.fromNumberId ?? config.whatsapp.phoneNumberId;
        await askForRatings(b.id, {
          store: ratings,
          canMessageFreely: (waId) => canMessageFreely(store, waId, numberId),
          isPaused: async (contactId) => isPauseActive(await store.botPause(contactId, numberId), new Date()),
          optedOut: followUps ? (contactId) => followUps.optedOut(b.id, contactId) : undefined,
          send: (to, orderNumber) => sendNotice(deps, { to, ...found.bot.ratingAsk(orderNumber) }, found.fromNumberId ?? undefined),
        });
      } catch (err) {
        console.error(`Asking for ratings failed for ${b.name}:`, err);
      }
    }
  });
}

// Payment reminders (QUOTE_PAY_REMINDERS): at most two per confirmed, unpaid
// order, inside WhatsApp's free 24-hour window, daytime only. A business can
// switch them off in the app (Settings > Customers who haven't paid).
const payReminders = config.activeProduct === "quote" && config.quotePayReminders ? createSupabasePayReminders(supabase) : undefined;
if (payReminders) {
  const deps = { store, whatsapp };
  runEvery(15 * 60 * 1000, async () => {
    // Business #1's orders carry its fixed id (migration 0020), with or without more businesses.
    const rows = await createSupabaseBusinesses(supabase).list();
    const main = rows.find((b) => b.id === DEFAULT_BUSINESS_ID);
    const due = main?.payRemindersOn !== false ? [main ?? { id: DEFAULT_BUSINESS_ID }] : [];
    if (quoteBusinesses) {
      for (const b of rows) {
        if (b.id !== DEFAULT_BUSINESS_ID && b.active && b.phoneNumberId && b.payRemindersOn !== false) due.push(b);
      }
    }
    for (const b of due) {
      const businessId = b.id;
      try {
        if (!(await onPlan(b, "pay_reminders"))) continue;
        const found = await quoteBotFor(businessId);
        if (!found) continue;
        const numberId = found.fromNumberId ?? config.whatsapp.phoneNumberId;
        await sendPayReminders(businessId, {
          store: payReminders,
          canMessageFreely: (waId) => canMessageFreely(store, waId, numberId),
          isPaused: async (contactId) => isPauseActive(await store.botPause(contactId, numberId), new Date()),
          optedOut: followUps ? (contactId) => followUps.optedOut(businessId, contactId) : undefined,
          remind: (orderNumber, n) => found.bot.paymentReminder(orderNumber, n),
          sendText: (to, text) => sendAndRecord(deps, to, text, found.fromNumberId ?? undefined),
        });
      } catch (err) {
        console.error(`Payment reminders failed for business ${businessId}:`, err);
      }
    }
  });
}

// Appointment booking (QUOTE_APPOINTMENTS): every 15 minutes, reminders that
// are due (the day before in the daytime, and 2 hours before; as a template
// outside WhatsApp's 24-hour window when one is set), unpaid holds let go,
// and at 7am Lagos time the owner's list of the day's bookings.
if (appointmentsConfig) {
  runEvery(15 * 60 * 1000, async () => {
    const at = new Date();
    for (const b of await createSupabaseBusinesses(supabase).list()) {
      if (b.id !== DEFAULT_BUSINESS_ID && (!quoteBusinesses || !b.active || !numberOf(b))) continue;
      try {
        if (!(await onPlan(b, "appointments"))) continue;
        const found = await quoteBotFor(b.id);
        const booking = found && bookings.get(b.id);
        if (!found || !booking) continue;
        const numberId = found.fromNumberId ?? config.whatsapp.phoneNumberId;
        for (const note of await booking.due(at)) {
          if (!note.template && !(await canMessageFreely(store, note.to, numberId))) continue;
          await sendNotice(outbox, note, found.fromNumberId ?? undefined).catch((err) => console.error(`Booking reminder to ...${note.to.slice(-4)} failed:`, err));
        }
        if (lagosHour(at) === 7 && found.ownerWaId) {
          const summary = await booking.summary(at);
          if (summary && (await booking.claimSummary(at))) await sendNotice(outbox, { to: found.ownerWaId, text: summary }, found.fromNumberId ?? undefined);
        }
      } catch (err) {
        console.error(`Appointment booking run failed for ${b.name}:`, err);
      }
    }
  });
}

// Guest lists (QUOTE_GUEST_LISTS): every 15 minutes, the reminders that are
// due for events in the next week (a week before and the day before, 10am
// to 8pm Lagos time), from the event's own chat number. Outside WhatsApp's
// 24-hour window they go as GUEST_REMINDER_TEMPLATE_NAME, or not at all.
if (guestsConfig) {
  runEvery(15 * 60 * 1000, async () => {
    const at = new Date();
    const today = lagosDate(at);
    const weekOut = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    let events: string[];
    try {
      events = await guestEventsBetween(supabase, today, weekOut);
    } catch (err) {
      // Most likely migration 0100 hasn't been run yet.
      console.error("Guest list reminders failed:", err);
      return;
    }
    for (const id of events) {
      try {
        const found = await quoteBotFor(id);
        const lists = found && guestLists.get(id);
        if (!found || !lists) continue;
        const numberId = found.fromNumberId ?? config.whatsapp.phoneNumberId;
        for (const note of await lists.due(at)) {
          if (!note.template && !(await canMessageFreely(store, note.to, numberId))) continue;
          await sendNotice(outbox, note, found.fromNumberId ?? undefined).catch((err) => console.error(`Guest reminder to ...${note.to.slice(-4)} failed:`, err));
        }
      } catch (err) {
        console.error(`Guest list reminders failed for ${id}:`, err);
      }
    }
  });
}

// Monthly payments (QUOTE_MONTHLY_PAYMENTS): every 15 minutes, months that
// have come due are charged to the saved card or sent as a link, and unpaid
// ones are reminded, in the daytime only.
if (config.quoteMonthly && payments) {
  runEvery(15 * 60 * 1000, async () => {
    for (const b of await createSupabaseBusinesses(supabase).list()) {
      if (b.id !== DEFAULT_BUSINESS_ID && (!quoteBusinesses || !b.active || !b.phoneNumberId)) continue;
      try {
        await (await monthlyFor(b.id))?.run();
      } catch (err) {
        console.error(`Monthly payments failed for ${b.name}:`, err);
      }
    }
  });
}

// A WhatsApp alert for yarnOga itself: to the sign-up alert number from the
// sign-up line, else to QUOTE_OWNER_WA_ID from the main number.
async function alertYarnoga(text: string): Promise<void> {
  const signupAlert = config.quoteChatSignup?.alertWaId;
  const to = signupAlert ?? config.quote?.ownerWaId;
  if (!to) return;
  try {
    await sendNotice(outbox, { to, text }, signupAlert ? config.quoteChatSignup!.phoneNumberId : undefined);
  } catch (err) {
    // Most likely that number hasn't messaged the bot in the last day.
    console.error(`Couldn't send yarnOga the alert "${text}":`, err);
  }
}

// The owner of a quote business, for a nudge from their own bot's number.
async function ownerContact(businessId: string) {
  const found = await quoteBotFor(businessId);
  return found?.ownerWaId ? { waId: found.ownerWaId, fromNumberId: found.fromNumberId ?? undefined, language: found.language } : null;
}

// Usage drop warnings (QUOTE_USAGE_DROP_ALERTS, migration 0064): once a day,
// yarnOga hears about paying businesses whose orders or chats fell by 40%+.
if (usageDrops) {
  const drops = createSupabaseUsageDrops(supabase, { mainBusinessId: DEFAULT_BUSINESS_ID, mainNumberId: config.whatsapp.phoneNumberId });
  runEvery(60 * 60 * 1000, () =>
    checkUsageDrops({
      store: drops,
      alertYarnoga,
      checkIn: usageDrops.checkIn
        ? {
            owner: ownerContact,
            canMessageFreely: (waId) => canMessageFreely(store, waId),
            send: (note, from) => sendNotice(outbox, note, from),
          }
        : undefined,
    }),
  );
}

// Win-back offers (QUOTE_OFFERS, migration 0064): once a day, businesses with
// no customers for 30 days get the COMEBACK code, or yarnOga is told.
if (offersOn && quoteBusinesses) {
  const winBacks = createSupabaseWinBacks(supabase, { mainBusinessId: DEFAULT_BUSINESS_ID });
  runEvery(60 * 60 * 1000, () =>
    sendWinBacks({
      store: winBacks,
      offer: () => readOffer(supabase, WINBACK_CODE),
      entryPlan: async () => (await createSupabasePlanStore(supabase).paidPlans())[0]?.name ?? null,
      owner: ownerContact,
      canMessageFreely: (waId) => canMessageFreely(store, waId),
      send: (note, from) => sendNotice(outbox, note, from),
      alertYarnoga,
    }),
  );
}

// Plan renewals (QUOTE_PLAN_RENEWALS, migration 0064): reminders before and
// after a paid plan ends, and a grace period before it drops to Free.
const planRenewals = config.activeProduct === "quote" ? config.quotePlanRenewals : undefined;
if (planRenewals) {
  const renewals = createSupabaseRenewals(supabase);
  runEvery(15 * 60 * 1000, () =>
    sendRenewalReminders({
      store: renewals,
      graceDays: planRenewals.graceDays,
      owner: ownerContact,
      canMessageFreely: (waId) => canMessageFreely(store, waId),
      send: (note, from) => sendNotice(outbox, note, from),
      alertYarnoga,
    }),
  );
}

// The owner's morning summary (OWNER_APP, migration 0054): yesterday's orders,
// money in, unpaid orders, best seller and low stock, at 8am Lagos time. It
// only goes while WhatsApp's free window with the owner is open; its "Got it"
// button keeps that window open for the next day. Owners can switch it off.
if (ownerAppDeps) {
  const deps = { store, whatsapp };
  runEvery(15 * 60 * 1000, async () => {
    const now = new Date();
    if (lagosHour(now) !== 8) return;
    const today = lagosDate(now);
    for (const b of await createSupabaseBusinesses(supabase).list()) {
      if (b.dailySummaryOn === false || (b.id !== DEFAULT_BUSINESS_ID && (!b.active || !b.phoneNumberId))) continue;
      try {
        const found = await quoteBotFor(b.id);
        if (!found?.ownerWaId || !(await canMessageFreely(store, found.ownerWaId, found.fromNumberId ?? config.whatsapp.phoneNumberId))) continue;
        if (!(await onPlan(b, "daily_summary"))) continue;
        const biz = await ownerAppDeps.business(b.id);
        const summary = biz ? await dailySummary(biz, now, ownerAppDeps.publicUrl) : null;
        if (!summary) continue;
        // Claimed for today first, so a restart or a second server never sends it twice.
        const { data, error } = await supabase
          .from("quote_businesses")
          .update({ summary_sent_on: today })
          .eq("id", b.id)
          .or(`summary_sent_on.is.null,summary_sent_on.lt.${today}`)
          .select("id");
        if (error) throw new Error(`summary claim failed: ${error.message}`);
        if (!data?.length) continue;
        await sendNotice(deps, { to: found.ownerWaId, text: summary.text, buttons: summary.buttons }, found.fromNumberId ?? undefined);
      } catch (err) {
        console.error(`Daily summary for ${b.name} failed:`, err);
      }
    }
  });
}

// The manager's weekly report (QUOTE_WEEKLY_REPORT, migration 0106): last
// week's enquiries, reply time, quotes that became paid orders, money in and
// who still owes, at 9am Lagos time on Mondays, an hour after the morning
// summary. Same plans, same off switch and same free-window rule.
if (ownerAppDeps && config.quoteWeeklyReport) {
  const deps = { store, whatsapp };
  runEvery(15 * 60 * 1000, async () => {
    const now = new Date();
    if (lagosHour(now) !== 9 || new Date(now.getTime() + 60 * 60_000).getUTCDay() !== 1) return;
    const today = lagosDate(now);
    const week = lastWeek(now);
    for (const b of await createSupabaseBusinesses(supabase).list()) {
      if (b.dailySummaryOn === false || (b.id !== DEFAULT_BUSINESS_ID && (!b.active || !b.phoneNumberId))) continue;
      try {
        const found = await quoteBotFor(b.id);
        if (!found?.ownerWaId || !(await canMessageFreely(store, found.ownerWaId, found.fromNumberId ?? config.whatsapp.phoneNumberId))) continue;
        if (!(await onPlan(b, "daily_summary"))) continue;
        const biz = await ownerAppDeps.business(b.id);
        const report = biz ? await weeklyReport(biz, week.from, week.to, ownerAppDeps.publicUrl) : null;
        if (!report) continue;
        const { data, error } = await supabase
          .from("quote_businesses")
          .update({ weekly_report_sent_on: today })
          .eq("id", b.id)
          .or(`weekly_report_sent_on.is.null,weekly_report_sent_on.lt.${today}`)
          .select("id");
        if (error) throw new Error(`weekly report claim failed: ${error.message}`);
        if (!data?.length) continue;
        await sendNotice(deps, { to: found.ownerWaId, text: report }, found.fromNumberId ?? undefined);
      } catch (err) {
        console.error(`Weekly report for ${b.name} failed:`, err);
      }
    }
  });
}

// Every 15 minutes, send quote reminders that are due (one per unanswered
// quote, daytime only). Business #1 uses QUOTE_FOLLOW_UP_HOURS; other
// businesses can set their own hours in quote_businesses.follow_up_hours.
// Every 15 minutes, the day-before reminder to agreed partners' ticket holders
// (switched on per partnership on the dashboard's Partnerships page).
if (config.dashboard && config.activeProduct === "quote") {
  const deps = { store, whatsapp };
  const template = config.eventReminderTemplate;
  const reminders = createSupabaseReminderStore(supabase, config.whatsapp.phoneNumberId, config.quoteChatSignup?.phoneNumberId);
  runEvery(15 * 60 * 1000, async () => {
    try {
      await sendDueReminders({
        store: reminders,
        canMessageFreely: (waId, from) => canMessageFreely(store, waId, from),
        sendText: (to, text, from) => sendAndRecord(deps, to, text, from),
        sendTemplate: template ? (to, params, from) => sendTemplateAndRecord(deps, to, { ...template, bodyParams: params }, from) : undefined,
      });
    } catch (err) {
      console.error("Event reminders failed:", err);
    }
    // Partners whose event has ended come off the quotes line.
    try {
      const ended = await endLineKeywords(supabase, lagosDate(new Date()));
      if (ended) console.info(`Switched off ${ended} ended partner keyword(s) on the quotes line.`);
    } catch (err) {
      // Most likely migration 0092 hasn't been run yet.
      console.error("Ending partner keywords failed:", err);
    }
  });
}

if (followUps && followUpConfig) {
  const deps = { store, whatsapp };
  const template = followUpConfig.template;
  runEvery(15 * 60 * 1000, async () => {
    const targets: FollowUpTarget[] = [];
    if (config.activeProduct === "quote" && config.quote) {
      targets.push({
        businessId: mainBusinessId,
        businessName: config.quote.businessName,
        orderPrefix: config.quote.orderPrefix,
        hours: followUpConfig.hours,
        phoneNumberId: config.whatsapp.phoneNumberId,
        language: config.quote.language,
        currency: config.quote.currency,
      });
    }
    if (quoteBusinesses) {
      const hours = await followUps.businessHours();
      for (const b of await createSupabaseBusinesses(supabase).list()) {
        if (b.id === DEFAULT_BUSINESS_ID || !b.active || !b.phoneNumberId) continue;
        targets.push({
          businessId: b.id,
          businessName: b.name,
          orderPrefix: b.orderPrefix,
          hours: hours.get(b.id) ?? followUpConfig.hours,
          phoneNumberId: b.phoneNumberId,
          language: b.language,
          currency: b.currency,
        });
      }
    }
    for (const target of targets) {
      try {
        await sendDueFollowUps(target, {
          store: followUps,
          lastInboundAt: (waId) => store.lastInboundAt(waId),
          canMessageFreely: (waId) => canMessageFreely(store, waId),
          isPaused: async (contactId, numberId) =>
            isPauseActive(await store.botPause(contactId, numberId ?? config.whatsapp.phoneNumberId), new Date()),
          // When plan tiers land, check the business's plan here, e.g.
          // allowed: (id) => createPlanFeatures({ store: createSupabaseFeatureStore(supabase, id) }).has("follow_ups"),
          sendText: (to, text, from) => sendAndRecord(deps, to, text, from),
          sendTemplate: template
            ? (to, params, from) => sendTemplateAndRecord(deps, to, { ...template, marketing: true, bodyParams: params }, from)
            : undefined,
        });
      } catch (err) {
        console.error(`Quote reminders failed for ${target.businessName}:`, err);
      }
    }
  });
}

// Every 15 minutes, one follow-up to people who chatted to the quotes number
// and went quiet without signing up (QUOTE_DEMO_FOLLOW_UP).
if (chatSignup?.followUp && quoteBusinesses) {
  const deps = { store, whatsapp };
  const numberId = chatSignup.phoneNumberId;
  const demoFollowUps = createSupabaseDemoFollowUps(supabase);
  const signups = createSupabaseSignups(supabase);
  runEvery(15 * 60 * 1000, async () => {
    await sendDemoFollowUps({
      numberId,
      store: demoFollowUps,
      signup: (waId) => signups.get(waId),
      isPaused: async (contactId) => isPauseActive(await store.botPause(contactId, numberId), new Date()),
      skip: listingSignups ? async (waId) => Boolean(await listingSignups.get(waId)) : undefined,
      sendText: (to, text) => sendAndRecord(deps, to, text, numberId),
      sendButtons: (to, message) => sendButtonsAndRecord(deps, to, message, numberId),
      alertWaId: chatSignup.alertWaId,
    });
  });
}

// Every 15 minutes, one reminder to people who started "List my business" and stopped part way (QUOTE_DIRECTORY).
if (chatSignup && listingSignups) {
  const deps = { store, whatsapp };
  const numberId = chatSignup.phoneNumberId;
  runEvery(15 * 60 * 1000, async () => {
    await sendListingNudges({ store: listingSignups, sendText: (to, text) => sendAndRecord(deps, to, text, numberId), alertWaId: chatSignup.alertWaId });
  });
}

serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (info) => {
  console.log(
    `Server listening on port ${info.port} (product: ${product.name}, more quote businesses: ${quoteBusinesses ? "on" : "off"}, quote reminders: ${followUps ? "on" : "off"}, broadcasts: ${broadcastConfig ? "on" : "off"}, site reporter: ${siteReporter ? "on" : "off"}, lead qualifier: ${leadQualifier ? "on" : "off"}, flyers: ${flyerBot ? (groupPageStore ? "on, with My group page" : "on") : "off"}, voice notes: ${config.groq ? "on" : "off"}, dashboard: ${config.dashboard ? "on" : "off"}, farm app: ${config.farm ? "on" : "off"}, reply generator: ${config.generator ? "on" : "off"}, website support chat: ${config.supportChat ? "on" : "off"}, sign-up page: ${config.signup ? "on" : "off"}, owner-reply pause: ${config.ownerReplyPauseMinutes} min, inbox: ${config.inbox ? "on" : "off"}, payments: ${paystackConfig ? (paystackConfig.secretKey.startsWith("sk_live_") ? "Paystack live" : "Paystack test") : "Paystack off"}, ${flutterwaveConfig ? (flutterwaveConfig.secretKey.startsWith("FLWSECK_TEST") ? "Flutterwave test" : "Flutterwave live") : "Flutterwave off"}, quote setup screen: ${config.quoteSetup ? "on" : "off"}, delivery: ${delivery ? "on" : "off"}, order board: ${orderBoard ? "on" : "off"}, walk-in orders: ${walkInConfig ? "on" : "off"}, event tickets: ${ticketsConfig ? "on" : "off"}, appointments: ${appointmentsConfig ? "on" : "off"}, shop pages: ${shopConfig ? "on" : "off"}, photos and stock: ${config.quoteCatalogue ? "on" : "off"}, branches: ${config.quoteBranches ? "on" : "off"}, chat sign-up: ${chatSignup && quoteBusinesses ? (chatSignup.followUp ? "on, with follow-ups" : "on") : "off"}, Google Sheet prices: ${sheetSync ? "on" : "off"}, emails: ${emailConfig ? "on" : "off"})`,
  );
});
