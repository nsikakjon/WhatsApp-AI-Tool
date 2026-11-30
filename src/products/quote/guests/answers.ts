import Anthropic from "@anthropic-ai/sdk";
import type { HistoryEntry } from "../../../core/product.js";

// Answers an invited guest's questions on WhatsApp ("where is the
// reception?", "can I bring my wife?", "what colour should I wear?") from the
// event's details only, which the hosts gave. When the details don't say, the
// AI says UNKNOWN and the bot passes the question to the hosts instead of
// guessing. An answer with a number the details don't have (a time, a
// table, an amount) is thrown away for the same reason.

export type GuestAnswer =
  | { kind: "answer"; text: string }
  /** The details don't answer it: ask the hosts. */
  | { kind: "unknown" }
  /** The guest is saying they'll come, or won't. */
  | { kind: "rsvp"; answer: "yes" | "no" };

export interface GuestQuestion {
  question: string;
  history: HistoryEntry[];
  /** The event's details and this guest's own (name, table, how many it admits), from eventFacts. */
  facts: string;
  hosts: string;
}

export interface GuestAnswerer {
  /** Null when the AI failed or wrote a number the details don't have. */
  answer(q: GuestQuestion): Promise<GuestAnswer | null>;
}

export function buildGuestPrompt(q: Pick<GuestQuestion, "facts" | "hosts">): string {
  return `You answer invited guests' questions on WhatsApp for ${q.hosts}, who are hosting the event below. You are talking to one guest.

Answer only from these details:

${q.facts}

Rules:
- Answer in 1 to 3 short, warm sentences, in the language the guest writes in (English or Pidgin). WhatsApp formatting only (*bold*), no headings.
- Use only what the details say. Never guess or add a time, place, name, phone number, price, table or anything else they don't say.
- If the details don't answer the question, or the guest asks for something only the hosts can decide (bringing more people than their invite admits, a change of table, a special request), reply with exactly: UNKNOWN
- If the guest is saying they will come, reply with exactly: RSVP_YES
- If the guest is saying they can't come, reply with exactly: RSVP_NO
- A thank-you, a greeting or good wishes for the hosts gets one warm sentence back.
- Never name other companies, apps or tools, and never say which AI or technology is behind this chat.`;
}

/** Numbers in a text, as plain digits: "2:30pm" -> "2", "30". List markers ("1. ") don't count. */
function numbersIn(text: string): string[] {
  return (text.replace(/^\s*\d{1,2}[.)]\s/gm, "").match(/\d+/g) ?? []).map((n) => String(Number(n)));
}

export function createClaudeGuestAnswers(opts: {
  apiKey: string;
  model: string;
  onUsage?: (usage: Anthropic.Usage) => void;
  client?: Anthropic;
  log?: Pick<Console, "warn" | "error">;
}): GuestAnswerer {
  const client = opts.client ?? new Anthropic({ apiKey: opts.apiKey });
  const log = opts.log ?? console;
  return {
    async answer(q) {
      const system = buildGuestPrompt(q);
      const earlier = q.history.slice(-6).filter((h) => h.text.trim());
      const chat = earlier.length ? `Earlier in this chat:\n${earlier.map((h) => `${h.direction === "inbound" ? "Guest" : "Us"}: ${h.text.slice(0, 400)}`).join("\n")}\n\n` : "";
      try {
        const response = await client.messages.create({
          model: opts.model,
          max_tokens: 300,
          system,
          messages: [{ role: "user", content: `${chat}The guest's message: ${q.question.slice(0, 1000)}` }],
        });
        opts.onUsage?.(response.usage);
        const text = response.content
          .map((b) => (b.type === "text" ? b.text : ""))
          .join("")
          .trim();
        if (!text) return null;
        const marker = text.replace(/[^A-Z_]/g, "");
        if (text.length <= 12 && marker === "UNKNOWN") return { kind: "unknown" };
        if (text.length <= 12 && marker === "RSVP_YES") return { kind: "rsvp", answer: "yes" };
        if (text.length <= 12 && marker === "RSVP_NO") return { kind: "rsvp", answer: "no" };
        const allowed = new Set(numbersIn(system));
        if (!numbersIn(text).every((n) => allowed.has(n))) {
          log.warn("Guest answers: dropped an answer with a number the event details don't have.");
          return null;
        }
        return { kind: "answer", text };
      } catch (err) {
        log.error("Guest answers: the AI failed:", err);
        return null;
      }
    },
  };
}
