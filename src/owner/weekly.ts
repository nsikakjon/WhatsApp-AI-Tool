import { formatMoney } from "../core/money.js";
import type { Product } from "../core/product.js";
import { lagosDayStart } from "./summary.js";
import type { AppBusiness } from "./types.js";
import type { ChatMessage } from "./store.js";
import type { LoginBusiness } from "./whatsapp.js";

// The manager's weekly report on WhatsApp: enquiries, how fast customers got
// an answer, quotes that became paid orders, money in and who still owes.
// Sent on Monday mornings, and on request when the owner sends "report".
// Every figure is counted from the business's own records; no AI.

export const REPORT_COMMAND = /^\s*(weekly\s+)?report\s*[.!]?\s*$/i;

/** A customer still waiting after this long counts as not answered. */
const NO_REPLY_SECONDS = 24 * 60 * 60;

export interface ReplyTimes {
  /** Seconds from a customer's message to the first answer, one per answered message run. */
  seconds: number[];
  /** Customers whose last message got no answer within a day. */
  unanswered: number;
}

/**
 * How long customers waited. A run of customer messages starts the clock and
 * the first message back stops it. A run still waiting at the end counts as
 * unanswered only once a day has passed, so a message sent five minutes before
 * the report isn't held against the business.
 */
export function replyTimes(messages: ChatMessage[], end: Date): ReplyTimes {
  const waiting = new Map<string, Date>();
  const seconds: number[] = [];
  let unanswered = 0;
  for (const m of [...messages].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const since = waiting.get(m.contactId);
    if (m.direction === "inbound") {
      if (!since) waiting.set(m.contactId, m.at);
    } else if (since) {
      const wait = (m.at.getTime() - since.getTime()) / 1000;
      if (wait > NO_REPLY_SECONDS) unanswered++;
      else seconds.push(wait);
      waiting.delete(m.contactId);
    }
  }
  for (const since of waiting.values()) if ((end.getTime() - since.getTime()) / 1000 > NO_REPLY_SECONDS) unanswered++;
  return { seconds, unanswered };
}

/** The middle value: half of customers got an answer this fast or faster. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** "8 seconds", "3 minutes", "2 hours". */
export function duration(seconds: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (seconds < 60) return plural(Math.max(1, Math.round(seconds)), "second");
  if (seconds < 3600) return plural(Math.round(seconds / 60), "minute");
  return plural(Math.round(seconds / 3600), "hour");
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });

/** The report for [from, to), or null when the week had no chats and no orders. */
export async function weeklyReport(biz: AppBusiness, from: Date, to: Date, appUrl?: string): Promise<string | null> {
  const money = (minor: number) => formatMoney(minor, biz.currency);
  const weekMs = to.getTime() - from.getTime();
  const [chats, messages, rows, sales, lastWeek, open] = await Promise.all([
    biz.data.chatCounts(from).catch(() => null),
    biz.data.messagesBetween ? biz.data.messagesBetween(from, to).catch(() => null) : Promise.resolve(null),
    biz.data.exportRows(from, to),
    biz.board.sales(from, to),
    biz.board.sales(new Date(from.getTime() - weekMs), from),
    biz.board.orders(new Date(to.getTime() - 30 * 86_400_000)),
  ]);

  const enquiries = messages ? new Set(messages.filter((m) => m.direction === "inbound").map((m) => m.contactId)).size : (chats?.customers ?? 0);
  const quotes = rows.length;
  const ordered = rows.filter((r) => r.confirmedAt).length;
  const paid = rows.filter((r) => r.status === "paid").length;
  const owing = open.filter((o) => o.status === "confirmed").sort((a, b) => b.totalKobo - a.totalKobo);
  if (!enquiries && !quotes && !sales.paidInKobo && !owing.length) return null;

  const lines = [`📊 *${biz.name}*: your week, ${DAY.format(from)} to ${DAY.format(new Date(to.getTime() - 1))}`, ""];
  lines.push(`👥 Enquiries: ${enquiries} customer${enquiries === 1 ? "" : "s"} messaged`);
  if (messages) {
    const times = replyTimes(messages, to);
    const typical = median(times.seconds);
    if (typical !== null) lines.push(`⏱️ Reply time: half got an answer within ${duration(typical)}`);
    if (times.unanswered) lines.push(`⚠️ Not answered within a day: ${times.unanswered}`);
  }
  lines.push(
    `🧾 Quotes: ${quotes} sent, ${ordered} became orders, ${paid} paid${quotes ? ` (${Math.round((paid / quotes) * 100)}%)` : ""}`,
    `💵 Money in: ${money(sales.paidInKobo)}${lastWeek.paidInKobo || sales.paidInKobo ? ` (week before: ${money(lastWeek.paidInKobo)})` : ""}`,
  );
  if (owing.length) {
    const total = owing.reduce((sum, o) => sum + o.totalKobo, 0);
    lines.push("", `💰 Still owed: ${owing.length} order${owing.length === 1 ? "" : "s"}, ${money(total)}`);
    for (const o of owing.slice(0, 5)) {
      const days = Math.floor((to.getTime() - o.confirmedAt.getTime()) / 86_400_000);
      lines.push(`• ${biz.orderPrefix}-${o.orderNumber} ${o.customerName ?? `+${o.customerWaId}`}: ${money(o.totalKobo)}, ${days ? `${days} day${days === 1 ? "" : "s"}` : "today"}`);
    }
    if (owing.length > 5) lines.push(`• and ${owing.length - 5} more`);
  }
  if (appUrl) lines.push("", `More in your app: ${appUrl}/home`);
  return lines.join("\n");
}

/** Last Monday to this Monday (Lagos), for the report sent on Monday morning. */
export function lastWeek(now: Date): { from: Date; to: Date } {
  return { from: lagosDayStart(now, 7), to: lagosDayStart(now, 0) };
}

/** The owner sends "report" and gets the last 7 days, today included. Other messages go to the bot. */
export function withWeeklyReport(
  bot: Product,
  opts: {
    businessFor(numberId: string | undefined, from: string): Promise<LoginBusiness | null>;
    business(id: string): Promise<AppBusiness | null>;
    /** Whether the business's plan has the report (the morning summary's plans). */
    onPlan(id: string): Promise<boolean>;
    publicUrl?: string;
    now?: () => Date;
    log?: Pick<Console, "error">;
  },
): Product {
  const log = opts.log ?? console;
  return {
    name: bot.name,
    async handle(msg, ctx) {
      if (msg.type !== "text" || !REPORT_COMMAND.test(msg.text ?? "")) return bot.handle(msg, ctx);
      try {
        const found = await opts.businessFor(msg.businessNumberId, msg.from);
        if (found?.ownerWaId && found.ownerWaId === msg.from) {
          if (!(await opts.onPlan(found.id))) return { text: "The weekly report comes with Pro and above. Send *plan* to upgrade." };
          const biz = await opts.business(found.id);
          if (biz) {
            const now = opts.now?.() ?? new Date();
            const report = await weeklyReport(biz, lagosDayStart(now, 6), now, opts.publicUrl);
            return { text: report ?? "Nothing to report yet: no chats or orders in the last 7 days." };
          }
        }
      } catch (err) {
        log.error("Weekly report failed:", err);
        return { text: "Sorry, the report couldn't be made just now. Please try again in a few minutes." };
      }
      return bot.handle(msg, ctx);
    },
  };
}
