import { describe, expect, it } from "vitest";
import type { Product } from "../core/product.js";
import type { ChatMessage } from "./store.js";
import type { AppBusiness } from "./types.js";
import { duration, lastWeek, median, replyTimes, weeklyReport, withWeeklyReport } from "./weekly.js";

const MONDAY = new Date("2026-12-07T08:05:00Z"); // 09:05 Monday in Lagos
const { from, to } = lastWeek(MONDAY);
const at = (iso: string) => new Date(iso);
const msg = (contactId: string, direction: "inbound" | "outbound", iso: string): ChatMessage => ({ contactId, direction, at: at(iso) });

const MESSAGES = [
  msg("a", "inbound", "2026-12-01T10:00:00Z"),
  msg("a", "inbound", "2026-12-01T10:00:03Z"),
  msg("a", "outbound", "2026-12-01T10:00:06Z"),
  msg("b", "inbound", "2026-12-02T21:00:00Z"),
  msg("b", "outbound", "2026-12-02T21:00:10Z"),
  msg("c", "inbound", "2026-12-03T09:00:00Z"),
  msg("c", "outbound", "2026-12-03T09:20:00Z"),
  msg("d", "inbound", "2026-12-04T12:00:00Z"),
];

function biz(over: { messages?: ChatMessage[]; owing?: number[] } = {}): AppBusiness {
  const row = (status: string, confirmed: boolean) => ({ status, confirmedAt: confirmed ? at("2026-12-02T10:00:00Z") : null });
  return {
    name: "KahnPrints",
    orderPrefix: "KP",
    currency: "NGN",
    board: {
      sales: async (f: Date) => ({ quotes: 0, orders: 0, paidInKobo: f.getTime() === from.getTime() ? 34_000_000 : 21_000_000 }),
      orders: async () =>
        (over.owing ?? [4_000_000, 1_500_000]).map((totalKobo, i) => ({
          orderNumber: 1031 + i,
          status: "confirmed",
          totalKobo,
          customerName: i ? null : "Tunde",
          customerWaId: "2348000000000",
          confirmedAt: at("2026-12-02T10:00:00Z"),
        })),
    },
    data: {
      chatCounts: async () => ({ customers: 4, inbound: 5, outbound: 3 }),
      messagesBetween: async () => over.messages ?? MESSAGES,
      exportRows: async () => [row("paid", true), row("paid", true), row("confirmed", true), row("quoted", false)],
    },
  } as unknown as AppBusiness;
}

describe("reply times", () => {
  it("times each run of customer messages to the first answer", () => {
    const t = replyTimes(MESSAGES, to);
    expect(t.seconds).toEqual([6, 10, 1200]);
    expect(median(t.seconds)).toBe(10);
  });

  it("counts a customer as unanswered only after a day", () => {
    expect(replyTimes(MESSAGES, at("2026-12-04T13:00:00Z")).unanswered).toBe(0);
    expect(replyTimes(MESSAGES, to).unanswered).toBe(1);
    expect(replyTimes([msg("e", "inbound", "2026-12-01T10:00:00Z"), msg("e", "outbound", "2026-12-03T10:00:00Z")], to)).toEqual({ seconds: [], unanswered: 1 });
  });

  it("reads like a person would say it", () => {
    expect([duration(0.4), duration(8), duration(90), duration(7200)]).toEqual(["1 second", "8 seconds", "2 minutes", "2 hours"]);
    expect(median([])).toBeNull();
    expect(median([1, 3, 10, 20])).toBe(6.5);
  });
});

describe("weekly report", () => {
  it("covers last Monday to Sunday in Lagos", () => {
    expect(from.toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect(to.toISOString()).toBe("2026-12-06T23:00:00.000Z");
  });

  it("gives enquiries, reply time, quotes to paid orders, money in and who owes", async () => {
    const text = (await weeklyReport(biz(), from, to, "https://app.yarnoga.com"))!;
    expect(text).toContain("*KahnPrints*: your week, 30 Nov to 6 Dec");
    expect(text).toContain("Enquiries: 4 customers messaged");
    expect(text).toContain("Reply time: half got an answer within 10 seconds");
    expect(text).toContain("Not answered within a day: 1");
    expect(text).toContain("Quotes: 4 sent, 3 became orders, 2 paid (50%)");
    expect(text).toContain("Money in: ₦340,000 (week before: ₦210,000)");
    expect(text).toContain("Still owed: 2 orders, ₦55,000");
    expect(text).toContain("• KP-1031 Tunde: ₦40,000, 4 days");
    expect(text).toContain("• KP-1032 +2348000000000: ₦15,000, 4 days");
    expect(text).toContain("https://app.yarnoga.com/home");
  });

  it("says nothing for a week with no chats, orders or money", async () => {
    const empty = biz({ messages: [], owing: [] });
    empty.data.exportRows = async () => [];
    empty.board.sales = async () => ({ quotes: 0, orders: 0, paidInKobo: 0 });
    expect(await weeklyReport(empty, from, to)).toBeNull();
  });
});

describe("report command", () => {
  const bot: Product = { name: "quote", handle: async () => ({ text: "from the bot" }) };
  const wrap = (planned = true) =>
    withWeeklyReport(bot, {
      businessFor: async () => ({ id: "b1", ownerWaId: "2348011111111" }),
      business: async () => biz(),
      onPlan: async () => planned,
      now: () => MONDAY,
    });
  const send = (product: Product, text: string, from = "2348011111111") =>
    product.handle({ type: "text", text, from, id: "m1" } as never, {} as never);

  it("answers the owner's report with the last 7 days", async () => {
    expect((await send(wrap(), "Weekly report"))?.text).toContain("Enquiries: 4 customers messaged");
  });

  it("leaves customers and other messages to the bot", async () => {
    expect((await send(wrap(), "report", "2348099999999"))?.text).toBe("from the bot");
    expect((await send(wrap(), "how much for flyers"))?.text).toBe("from the bot");
  });

  it("points owners on smaller plans to Pro", async () => {
    expect((await send(wrap(false), "report"))?.text).toContain("Pro and above");
  });
});
