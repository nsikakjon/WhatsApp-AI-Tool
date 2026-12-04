import { Hono } from "hono";
import { cors } from "hono/cors";
import type { HistoryEntry } from "../core/product.js";
import { createDailyLimiter } from "../generator/index.js";
import { planFacts, planList, readPlans, type SupportWriter } from "../products/quote/support.js";
import type { PlanStore } from "../products/quote/plan.js";

// The support chat on yarnoga.com (site/js/support-chat.js), open day and
// night. It uses the same yarnOga support AI and facts as the WhatsApp quotes
// line (products/quote/support.ts), so both give the same answers, and plan
// prices come from the quote_plans table, never from the AI.
//
// When the AI can't help, or the visitor asks for a person, the page asks for
// their name, WhatsApp number or email and what they need, and the yarnOga
// team gets it as an alert. The server never sends phone numbers to the page:
// the page holds the public support line for its "Continue on WhatsApp" button.
//
// Switched off unless SUPPORT_CHAT_ENABLED is set. Only the listed website
// addresses may call it, with daily limits per visitor and in total.

export interface SupportChatDeps {
  writer: SupportWriter;
  plans: Pick<PlanStore, "plan" | "paidPlans" | "addons">;
  /** Tells the yarnOga team (the same WhatsApp alert as new sign-ups). */
  alert(text: string): Promise<void>;
  /** Website addresses allowed to use the chat, e.g. https://yarnoga.com */
  origins: string[];
  /** Questions per visitor per day. */
  perVisitorDailyLimit: number;
  /** Questions for everyone together per day. */
  dailyLimit: number;
  /** True while all of yarnOga is paused from the dashboard: the chat says it's on a short break. */
  paused?: () => Promise<boolean>;
  now?: () => Date;
  log?: Pick<Console, "warn" | "error">;
}

/**
 * What the page shows. "whatsapp" is a message to start a WhatsApp chat with
 * (the page adds the number), "team" asks the visitor for their details.
 */
export type ChatAnswer = { text: string; whatsapp?: string; team?: boolean };

export const MAX_MESSAGE = 1000;
const MAX_TURNS = 8;
const HANDOFFS_PER_VISITOR = 3;
const HANDOFFS_PER_DAY = 60;

const UNCLEAR =
  "Sorry, I didn't catch that. Ask me what yarnOga does, what it costs, or how to fix something with your assistant. You can also tap *Talk to a person*.";
const FAILED = "I couldn't answer that just now. Tap *Talk to a person* and the yarnOga team will get back to you, or continue on WhatsApp.";
const DEMO = "To see what your customers would see, try the yarnOga Demo Shop on WhatsApp. Tap the button below and send *demo*.";
const PAUSED = "yarnOga is taking a short break and will be back soon. Please check back a little later, or tap *Talk to a person* and the team will get back to you.";
const TEAM = "The yarnOga team can help with that. Leave your name, your WhatsApp number or email, and what you need, and they'll get back to you.";

export function createSupportChat(deps: SupportChatDeps) {
  const app = new Hono();
  const log = deps.log ?? console;
  const now = () => deps.now?.() ?? new Date();
  const questions = createDailyLimiter(deps.perVisitorDailyLimit, deps.dailyLimit);
  const handoffs = createDailyLimiter(HANDOFFS_PER_VISITOR, HANDOFFS_PER_DAY);
  const allowed = new Set(deps.origins);

  app.use(
    "*",
    cors({
      origin: (origin) => (allowed.has(origin) ? origin : null),
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type"],
      maxAge: 86400,
    }),
  );

  // Lets the page (and the owner in a browser) check the chat is switched on.
  app.get("/", (c) => c.json({ ok: true }));

  app.post("/", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!allowed.has(c.req.header("origin") ?? "")) return c.json({ error: "This chat only works on the yarnOga website." }, 403);
    const body = await readBody(c.req.raw);
    if (!body || body.website) return c.json({ error: "Please try again." }, 400);

    const message = text(body.message, MAX_MESSAGE);
    if (!message) return c.json({ error: "Type your question first." }, 400);
    if (await deps.paused?.()) return c.json({ text: PAUSED } satisfies ChatAnswer);

    const verdict = questions.take(visitorId(c.req.header("x-forwarded-for")), now());
    if (verdict !== "ok") {
      return c.json({ text: "That's all the answers I can give today. Continue on WhatsApp and the yarnOga team will help you there.", whatsapp: "Hi yarnOga, I need help" } satisfies ChatAnswer);
    }

    const plans = await readPlans(deps.plans, log);
    const reply = await deps.writer.answer({
      question: message,
      history: history(body.history),
      plans: plans ? planFacts(plans.free, plans.paid) : "Free, Starter, Pro, Growth and Enterprise",
      website: true,
    });
    return c.json(answerFor(reply, plans));
  });

  app.post("/handoff", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!allowed.has(c.req.header("origin") ?? "")) return c.json({ error: "This chat only works on the yarnOga website." }, 403);
    const body = await readBody(c.req.raw);
    if (!body || body.website) return c.json({ error: "Please try again." }, 400);

    const name = text(body.name, 80);
    const contact = contactFrom(text(body.contact, 120));
    const need = text(body.message, MAX_MESSAGE);
    if (!name) return c.json({ error: "Please add your name." }, 400);
    if (!contact) return c.json({ error: "Please add a WhatsApp number (with country code if you're outside Nigeria) or an email address." }, 400);
    if (!need) return c.json({ error: "Please tell us what you need help with." }, 400);

    if (handoffs.take(visitorId(c.req.header("x-forwarded-for")), now()) !== "ok") {
      return c.json({ error: "The team already has your messages for today. Continue on WhatsApp to add more." }, 429);
    }

    const earlier = history(body.history)
      .slice(-4)
      .map((h) => `${h.direction === "inbound" ? "Them" : "Chat"}: ${h.text.slice(0, 200)}`);
    try {
      await deps.alert(
        [
          `Website support chat: ${name} needs help.`,
          `Reply to: ${contact.label}`,
          `They said: "${need}"`,
          ...(earlier.length ? ["", "Earlier in the chat:", ...earlier] : []),
        ].join("\n"),
      );
    } catch (err) {
      log.error("Website support chat: could not alert the team:", err);
      return c.json({ error: "We couldn't send that just now. Please continue on WhatsApp instead." }, 502);
    }
    const how = contact.kind === "email" ? "by email" : "on WhatsApp";
    return c.json({ text: `Thanks, ${name.split(" ")[0]}. The yarnOga team has your message and will reply ${how} as soon as they can.` } satisfies ChatAnswer);
  });

  return app;
}

/** What the page shows for the AI's reply. */
function answerFor(reply: Awaited<ReturnType<SupportWriter["answer"]>>, plans: Awaited<ReturnType<typeof readPlans>>): ChatAnswer {
  switch (reply?.kind) {
    case "answer":
      return { text: reply.text };
    case "plans": {
      if (!plans || (!plans.free && !plans.paid.length)) return { text: FAILED, team: true };
      // The WhatsApp version ends with commands; on the website they're a button.
      const list = planList(plans.free, plans.paid, plans.addons).split("\n\nEvery business starts free")[0]!;
      return { text: `${list}\n\nEvery business starts free, with no card. Tap the button below and send *sign up* to start.`, whatsapp: "sign up" };
    }
    case "demo":
      return { text: DEMO, whatsapp: "demo" };
    case "team":
      return { text: TEAM, team: true };
    case "unclear":
      return { text: UNCLEAR };
    default:
      return { text: FAILED, team: true };
  }
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** The chat so far as the page sent it: [{ from: "me" | "us", text }]. */
function history(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-MAX_TURNS)
    .flatMap((turn): HistoryEntry[] => {
      const t = turn as { from?: unknown; text?: unknown } | null;
      const said = text(t?.text, 600);
      return said && (t?.from === "me" || t?.from === "us") ? [{ direction: t.from === "me" ? "inbound" : "outbound", text: said }] : [];
    });
}

/** An email, or a phone number as a wa.me link the team can tap ("0803..." is taken as Nigerian). */
export function contactFrom(raw: string): { kind: "email" | "whatsapp"; label: string } | null {
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return { kind: "email", label: raw };
  if (!/^[+\d\s().-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, "");
  if (/^0[789]\d{9}$/.test(digits)) digits = `234${digits.slice(1)}`;
  if (digits.length < 10 || digits.length > 15) return null;
  return { kind: "whatsapp", label: `+${digits} (wa.me/${digits})` };
}

/** The visitor's address. Railway puts the real one first in X-Forwarded-For. */
function visitorId(forwardedFor: string | undefined): string {
  return forwardedFor?.split(",")[0]?.trim() || "unknown";
}
