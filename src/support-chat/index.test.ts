import { describe, expect, it } from "vitest";
import { loadConfig } from "../config.js";
import type { SupportReply, SupportRequest } from "../products/quote/support.js";
import { buildSupportPrompt } from "../products/quote/support.js";
import type { QuotePlan } from "../products/quote/plan.js";
import { contactFrom, createSupportChat, type SupportChatDeps } from "./index.js";

const SITE = "https://yarnoga.com";

const plan = (code: string, name: string, monthlyPriceKobo: number): QuotePlan =>
  ({ code, name, monthlyPriceKobo, monthlyPricePaidYearlyKobo: null, setupFeeKobo: 0, description: null }) as unknown as QuotePlan;

function chat(reply: SupportReply | null, over: Partial<SupportChatDeps> = {}) {
  const asked: SupportRequest[] = [];
  const alerts: string[] = [];
  const app = createSupportChat({
    writer: {
      answer: async (req) => {
        asked.push(req);
        return reply;
      },
    },
    plans: { plan: async () => plan("free", "Free", 0), paidPlans: async () => [plan("starter", "Starter", 1_500_000)], addons: async () => [] },
    alert: async (text) => {
      alerts.push(text);
    },
    origins: [SITE],
    perVisitorDailyLimit: 2,
    dailyLimit: 10,
    now: () => new Date("2026-12-02T20:00:00Z"),
    log: { warn: () => {}, error: () => {} },
    ...over,
  });
  return { app, asked, alerts };
}

function post(app: ReturnType<typeof createSupportChat>, path: string, body: unknown, origin = SITE) {
  return app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, "X-Forwarded-For": "1.2.3.4" },
    body: JSON.stringify(body),
  });
}

describe("website support chat", () => {
  it("says yarnOga is on a short break, without asking the AI, while it's paused", async () => {
    const { app, asked } = chat({ kind: "answer", text: "unused" }, { paused: async () => true });
    const res = await post(app, "/", { message: "Hello?" });
    expect((await res.json()).text).toMatch(/short break/);
    expect(asked).toEqual([]);
  });

  it("answers with the yarnOga support AI, told it's on the website, with the chat so far", async () => {
    const { app, asked } = chat({ kind: "answer", text: "yarnOga answers your customers on WhatsApp." });
    const res = await post(app, "/", {
      message: "What does yarnOga do?",
      history: [
        { from: "me", text: "hi" },
        { from: "us", text: "Hello! How can I help?" },
        { from: "someone", text: "ignored" },
      ],
    });
    expect(res.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(await res.json()).toEqual({ text: "yarnOga answers your customers on WhatsApp." });
    expect(asked[0]).toMatchObject({ question: "What does yarnOga do?", website: true, plans: "- Free\n- Starter" });
    expect(asked[0]!.history).toEqual([
      { direction: "inbound", text: "hi" },
      { direction: "outbound", text: "Hello! How can I help?" },
    ]);
  });

  it("gives plan prices from the database, with sign up on WhatsApp", async () => {
    const { app } = chat({ kind: "plans" });
    const body = await (await post(app, "/", { message: "how much is it?" })).json();
    expect(body.text).toContain("Starter: ₦15,000/month");
    expect(body.text).not.toContain("book a walkthrough");
    expect(body.whatsapp).toBe("sign up");
  });

  it("sends would-be shop customers to the Demo Shop, and problems to the team", async () => {
    expect(await (await post(chat({ kind: "demo" }).app, "/", { message: "I want 20 mugs" })).json()).toMatchObject({ whatsapp: "demo" });
    expect(await (await post(chat({ kind: "team" }).app, "/", { message: "my bot stopped replying" })).json()).toMatchObject({ team: true });
    expect(await (await post(chat(null).app, "/", { message: "hello?" })).json()).toMatchObject({ team: true });
  });

  it("only works from the website, and not for bots filling the hidden field", async () => {
    const { app, asked } = chat({ kind: "answer", text: "hi" });
    expect((await post(app, "/", { message: "hi" }, "https://evil.example")).status).toBe(403);
    expect((await post(app, "/", { message: "hi", website: "spam" })).status).toBe(400);
    expect((await post(app, "/", { message: "  " })).status).toBe(400);
    expect(asked).toHaveLength(0);
  });

  it("stops asking the AI after the visitor's daily limit and points to WhatsApp", async () => {
    const { app, asked } = chat({ kind: "answer", text: "ok" });
    await post(app, "/", { message: "one" });
    await post(app, "/", { message: "two" });
    const third = await (await post(app, "/", { message: "three" })).json();
    expect(asked).toHaveLength(2);
    expect(third.whatsapp).toBeTruthy();
  });

  it("passes a request for a person to the team with a number they can tap", async () => {
    const { app, alerts } = chat(null);
    const res = await post(app, "/handoff", {
      name: "Ada Obi",
      contact: "0803 123 4567",
      message: "My payments page shows an error",
      history: [{ from: "me", text: "payments not working" }],
    });
    expect(await res.json()).toEqual({ text: "Thanks, Ada. The yarnOga team has your message and will reply on WhatsApp as soon as they can." });
    expect(alerts[0]).toContain("Website support chat: Ada Obi needs help.");
    expect(alerts[0]).toContain("wa.me/2348031234567");
    expect(alerts[0]).toContain("Them: payments not working");
  });

  it("asks again for a hand-off without a way to reply", async () => {
    const { app, alerts } = chat(null);
    expect((await post(app, "/handoff", { name: "Ada", contact: "call me", message: "help" })).status).toBe(400);
    expect(alerts).toHaveLength(0);
  });
});

describe("contactFrom", () => {
  it("reads emails and phone numbers", () => {
    expect(contactFrom("ada@shop.ng")).toEqual({ kind: "email", label: "ada@shop.ng" });
    expect(contactFrom("+254 712 345 678")?.label).toBe("+254712345678 (wa.me/254712345678)");
    expect(contactFrom("12345")).toBeNull();
  });
});

describe("support prompt on the website", () => {
  it("tells the AI to send sign-ups to WhatsApp and problems to the team", () => {
    const prompt = buildSupportPrompt({ question: "", history: [], plans: "- Free", website: true });
    expect(prompt).toContain("Continue on WhatsApp");
    expect(prompt).toContain("TEAM");
    expect(buildSupportPrompt({ question: "", history: [], plans: "- Free" })).not.toContain("TEAM");
  });
});

describe("config", () => {
  it("is off unless switched on", () => {
    const base = {
      WHATSAPP_VERIFY_TOKEN: "v",
      WHATSAPP_APP_SECRET: "s",
      WHATSAPP_ACCESS_TOKEN: "t",
      WHATSAPP_PHONE_NUMBER_ID: "1",
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "k",
      ANTHROPIC_API_KEY: "a",
    };
    expect(loadConfig(base).supportChat).toBeUndefined();
    expect(loadConfig({ ...base, SUPPORT_CHAT_ENABLED: "true" }).supportChat).toMatchObject({ origins: ["https://yarnoga.com", "https://www.yarnoga.com"], perVisitorDailyLimit: 30 });
  });
});
