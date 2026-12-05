import type { SupabaseClient } from "@supabase/supabase-js";

// On/off switches for features, flipped on /dashboard/switches instead of in
// Railway's Variables (migration 0107). A switch saved on the dashboard wins
// over Railway's value; with none saved, Railway's value is used as before.
// The server reads them as it starts, so a change applies after a restart,
// which the dashboard can do. Only plain on/off settings are listed here:
// keys, numbers and template names stay on Railway.

export interface FeatureSwitch {
  name: string;
  label: string;
  about: string;
  group: SwitchGroup;
  /** On when Railway has no value (FLYER_OPEN_SIGNUP). */
  defaultOn?: boolean;
}

export type SwitchGroup = "Shops: selling" | "Shops: money" | "Shops: owner app" | "yarnOga sales and plans" | "Flyer bot" | "Other";

export const SWITCH_GROUPS: SwitchGroup[] = ["Shops: selling", "Shops: money", "Shops: owner app", "yarnOga sales and plans", "Flyer bot", "Other"];

const s = (group: SwitchGroup, name: string, label: string, about: string, defaultOn?: boolean): FeatureSwitch => ({ name, label, about, group, defaultOn });

export const FEATURE_SWITCHES: FeatureSwitch[] = [
  s("Shops: selling", "QUOTE_CATALOGUE", "Product photos and stock", "Photos and stock levels on price lists."),
  s("Shops: selling", "QUOTE_CAROUSEL", "Swipe cards", "The catalogue as one swipeable WhatsApp message."),
  s("Shops: selling", "QUOTE_SHOP", "Shop pages", "Each shop's public page at /shop/<name>."),
  s("Shops: selling", "QUOTE_DIRECTORY", "Shop directory", "yarnoga.com/shops, \"list me\" and \"List your business free\". Needs shop pages on."),
  s("Shops: selling", "QUOTE_DELIVERY", "Delivery and riders", "Delivery zones, riders and tracking pages."),
  s("Shops: selling", "QUOTE_COURIER_DELIVERY", "Courier delivery", "Courier prices and bookings for deliveries."),
  s("Shops: selling", "QUOTE_ORDER_BOARD", "Order board", "The private orders page the owner gets by sending \"orders\"."),
  s("Shops: selling", "QUOTE_WALK_IN", "Walk-in orders", "Kitchen and bar screens, pickup screens, table numbers."),
  s("Shops: selling", "QUOTE_EVENT_TICKETS", "Event tickets", "A QR ticket per person and a door screen."),
  s("Shops: selling", "QUOTE_GUEST_LISTS", "Wedding guest lists", "QR invites, RSVP and guest questions."),
  s("Shops: selling", "QUOTE_APPOINTMENTS", "Appointments", "Bookings for gyms, clinics and salons."),
  s("Shops: selling", "QUOTE_CUSTOMER_FILES", "Customer files", "Files customers send kept with their orders."),
  s("Shops: selling", "QUOTE_FOLLOW_UPS", "Quote reminders", "A nudge to customers who got a quote but didn't order."),
  s("Shops: selling", "QUOTE_RATINGS", "Ratings", "Customers asked to rate finished orders."),
  s("Shops: selling", "QUOTE_DISCOUNT_CODES", "Shop discount codes", "Codes shops give their own customers."),
  s("Shops: selling", "QUOTE_VOICE_REPLIES", "Voice note replies", "The bot can answer voice notes with voice notes."),
  s("Shops: selling", "BROADCASTS_ENABLED", "Broadcasts", "Shops send messages to their opted-in customers."),
  s("Shops: selling", "MARKETING_MESSAGES_API", "Marketing messages API", "Broadcasts and follow-ups go through Meta's marketing messages."),
  s("Shops: money", "QUOTE_PAY_LINKS", "Pay links", "Invoice pay links, money straight to the shop's bank."),
  s("Shops: money", "QUOTE_PAY_REMINDERS", "Payment reminders", "Reminders for confirmed orders not yet paid."),
  s("Shops: money", "QUOTE_MONTHLY_PAYMENTS", "Monthly customer payments", "Customers pay a shop every month (gyms, classes)."),
  s("Shops: money", "QUOTE_PAYOUTS", "Pay riders and staff", "Owners pay riders and staff from the owner app."),
  s("Shops: money", "AML_CONTROLS", "Payment safety limits", "Limits until a shop is verified, bank name checks, pauses."),
  s("Shops: owner app", "OWNER_APP_TOUR", "Owner app tour", "A first-time tour of the owner app's menu."),
  s("Shops: owner app", "QUOTE_COUNTER_SALES", "Counter sales", "Sales at the shop counter, cost prices and profit."),
  s("Shops: owner app", "QUOTE_BARCODES", "Barcode scanning", "Scan barcodes at the counter."),
  s("Shops: owner app", "OWNER_APP_OFFLINE", "Offline till", "The counter till keeps working without data."),
  s("Shops: owner app", "QUOTE_TAX_SUMMARY", "Tax summary", "Monthly sales totals for VAT and presumptive tax."),
  s("Shops: owner app", "QUOTE_BUSINESS_ADVISOR", "Business advisor", "Advice page and the owner's \"advice\" command."),
  s("Shops: owner app", "QUOTE_WEEKLY_REPORT", "Weekly manager's report", "Monday 9am report and the owner's \"report\" command."),
  s("Shops: owner app", "QUOTE_PRICE_SHEETS", "Google Sheet prices", "Shops keep their price list in a Google Sheet."),
  s("Shops: owner app", "QUOTE_SETUP_AI_DRAFT", "AI price list draft", "\"Let AI draft it\" on the price list page."),
  s("Shops: owner app", "QUOTE_BRANCHES", "Branches", "Extra numbers for a shop's other branches."),
  s("yarnOga sales and plans", "QUOTE_PLAN_FEATURES", "Plan limits", "Each plan's AI replies, products and features apply."),
  s("yarnOga sales and plans", "QUOTE_LIMIT_ALERTS", "Limit warnings", "Upgrade and top-up buttons when a shop nears its limit."),
  s("yarnOga sales and plans", "QUOTE_AI_TOPUPS", "AI reply top-ups", "Shops buy extra AI replies."),
  s("yarnOga sales and plans", "QUOTE_PLAN_RENEWALS", "Plan renewals", "Renewal reminders, grace days, then back to Free."),
  s("yarnOga sales and plans", "QUOTE_OFFERS", "Promo offers", "LIMITUP when a limit runs out, COMEBACK for quiet shops."),
  s("yarnOga sales and plans", "QUOTE_REFERRALS", "Referral codes", "Each shop gets its own code to share."),
  s("yarnOga sales and plans", "QUOTE_USAGE_DROP_ALERTS", "Usage drop alerts", "You hear when a paying shop goes quiet."),
  s("yarnOga sales and plans", "QUOTE_USAGE_DROP_CHECKIN", "Usage drop check-in", "That shop's owner also gets a check-in message."),
  s("yarnOga sales and plans", "QUOTE_DEMO_SIGNUP_GATE", "Demo sign-up step", "Demo Shop visitors sign up to finish their order."),
  s("yarnOga sales and plans", "QUOTE_DEMO_FOLLOW_UP", "Demo follow-up", "One follow-up for demo visitors who go quiet."),
  s("yarnOga sales and plans", "QUOTE_NUMBER_QUEUE", "Numbers to connect", "The queue of shops waiting for a new SIM number."),
  s("yarnOga sales and plans", "EMAILS_ENABLED", "Emails", "Welcome and guide emails to customers."),
  s("Flyer bot", "FLYER_OPEN_SIGNUP", "Anyone can sign up", "Anyone who messages the flyer number can start a group.", true),
  s("Flyer bot", "FLYER_GROUP_PAGE", "My group page", "Admins send \"manage\" for a link to their group's page."),
  s("Other", "SUPPORT_CHAT_ENABLED", "Website support chat", "The chat bubble on yarnoga.com."),
  s("Other", "REPLY_GENERATOR_ENABLED", "Reply generator", "The reply writing tool."),
  s("Other", "AD_LEADS", "Ad leads", "Leads from WhatsApp ads, on the dashboard and the Ads page."),
  s("Other", "SHOP_COSTS", "Shop costs", "What each shop costs us, on the dashboard."),
  s("Other", "PLAN_EDITOR", "Plan editor", "The Edit plans page on the dashboard."),
  s("Other", "SCREEN_SHIELD", "Screen shield", "Hides money and numbers behind an eye button on private pages."),
];

export function switchOn(sw: Pick<FeatureSwitch, "defaultOn">, value: string | undefined): boolean {
  if (!value?.trim()) return Boolean(sw.defaultOn);
  return sw.defaultOn ? !/^(false|no|off|0)$/i.test(value) : /^(true|yes|on|1)$/i.test(value);
}

/** Railway's settings with the dashboard's saved switches on top. */
export function withSwitches(env: NodeJS.ProcessEnv, saved: Map<string, boolean>): NodeJS.ProcessEnv {
  const merged = { ...env };
  for (const sw of FEATURE_SWITCHES) {
    const on = saved.get(sw.name);
    if (on !== undefined) merged[sw.name] = on ? "true" : "false";
  }
  return merged;
}

export function runningSwitches(env: NodeJS.ProcessEnv): Map<string, boolean> {
  return new Map(FEATURE_SWITCHES.map((sw) => [sw.name, switchOn(sw, env[sw.name])]));
}

export interface SwitchStore {
  saved(): Promise<Map<string, boolean>>;
  /** Null clears the dashboard's value, so Railway's is used again. */
  save(name: string, on: boolean | null): Promise<void>;
}

export function createSupabaseSwitchStore(db: SupabaseClient): SwitchStore {
  return {
    async saved() {
      const { data, error } = await db.from("feature_switches").select("name, is_on");
      if (error) throw new Error(`Reading feature switches failed: ${error.message}`);
      return new Map((data ?? []).map((r) => [r.name as string, Boolean(r.is_on)]));
    },
    async save(name, on) {
      const { error } =
        on === null
          ? await db.from("feature_switches").delete().eq("name", name)
          : await db.from("feature_switches").upsert({ name, is_on: on, changed_at: new Date().toISOString() });
      if (error) throw new Error(`Saving feature switch ${name} failed: ${error.message}`);
    },
  };
}

/**
 * Loads the settings with the saved switches on top. If those settings don't
 * load (a switch needs a Railway key that isn't there), the server starts on
 * Railway's settings alone and says why, so a switch can never stop it starting.
 */
export async function startWithSwitches<C>(
  env: NodeJS.ProcessEnv,
  store: SwitchStore | undefined,
  load: (env: NodeJS.ProcessEnv) => C,
  log: Pick<Console, "error">,
): Promise<{ config: C; env: NodeJS.ProcessEnv; problem: string | null }> {
  let saved = new Map<string, boolean>();
  try {
    if (store) saved = await store.saved();
  } catch (err) {
    log.error("Feature switches couldn't be read, so Railway's settings are used:", err);
    return { config: load(env), env, problem: "The saved switches couldn't be read when the server started, so Railway's settings are in use." };
  }
  if (!saved.size) return { config: load(env), env, problem: null };
  const merged = withSwitches(env, saved);
  try {
    return { config: load(merged), env: merged, problem: null };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    log.error("The saved feature switches stopped the settings loading, so Railway's settings are used:", err);
    return { config: load(env), env, problem: `The saved switches weren't applied when the server started: ${why}` };
  }
}
