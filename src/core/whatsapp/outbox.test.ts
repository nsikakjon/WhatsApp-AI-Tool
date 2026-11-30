import { describe, expect, it } from "vitest";
import type { MessageStore } from "../db/store.js";
import type { OutgoingLink, OutgoingLocation, OutgoingTemplate, WhatsAppClient } from "./client.js";
import { sendNotice } from "./outbox.js";

const HOUR = 60 * 60 * 1000;

// The owner last wrote to the flyer line an hour ago and to the quotes line two days ago.
function setup() {
  const lastWrote: Record<string, Date> = { flyer: new Date(Date.now() - HOUR), quotes: new Date(Date.now() - 48 * HOUR) };
  const sent: Array<{ kind: "text" | "template" | "link" | "location"; to: string; from?: string; text?: string; template?: OutgoingTemplate; link?: OutgoingLink; pin?: OutgoingLocation }> = [];
  const store = {
    upsertContact: async () => "contact-1",
    recordOutbound: async () => {},
    lastInboundAt: async (_waId: string, numberId?: string) =>
      numberId ? (lastWrote[numberId] ?? null) : new Date(Math.max(...Object.values(lastWrote).map(Number))),
  } as unknown as MessageStore;
  const whatsapp = {
    sendText: async (to: string, text: string, from?: string) => {
      sent.push({ kind: "text", to, from, text });
      return { waMessageId: "m", raw: {} };
    },
    sendLink: async (to: string, text: string, link: OutgoingLink, from?: string) => {
      sent.push({ kind: "link", to, from, text, link });
      return { waMessageId: "m", raw: {} };
    },
    sendLocation: async (to: string, pin: OutgoingLocation, from?: string) => {
      sent.push({ kind: "location", to, from, pin });
      return { waMessageId: "m", raw: {} };
    },
    sendTemplate: async (to: string, template: OutgoingTemplate, from?: string) => {
      sent.push({ kind: "template", to, from, template });
      return { waMessageId: "m", raw: {} };
    },
  } as unknown as WhatsAppClient;
  return { store, whatsapp, sent };
}

const alert = { to: "2348000000001", text: "New quote bot sign-up: Ada's Shop\nReply *on* to switch it on." };
const ownerAlert = { name: "owner_alert", language: "en" };

describe("sendNotice", () => {
  it("sends the alert template when the owner hasn't written to that number in a day", async () => {
    const { store, whatsapp, sent } = setup();
    await sendNotice({ store, whatsapp, noticeTemplate: ownerAlert }, alert, "quotes");
    expect(sent).toEqual([
      {
        kind: "template",
        to: alert.to,
        from: "quotes",
        template: { ...ownerAlert, bodyParams: ["New quote bot sign-up: Ada's Shop · Reply *on* to switch it on."] },
      },
    ]);
  });

  it("sends plain text inside the owner's 24 hours on that number", async () => {
    const { store, whatsapp, sent } = setup();
    await sendNotice({ store, whatsapp, noticeTemplate: ownerAlert }, alert, "flyer");
    expect(sent).toEqual([{ kind: "text", to: alert.to, from: "flyer", text: alert.text }]);
  });

  it("sends map pins after the text inside the 24 hours, and only the template outside them", async () => {
    const pin = { latitude: 4.9757, longitude: 8.3417, name: "Ceremony: St Mary's Cathedral" };
    const inside = setup();
    await sendNotice({ store: inside.store, whatsapp: inside.whatsapp, noticeTemplate: ownerAlert }, { ...alert, locations: [pin] }, "flyer");
    expect(inside.sent.map((s) => s.kind)).toEqual(["text", "location"]);
    expect(inside.sent[1]!.pin).toEqual(pin);
    const outside = setup();
    await sendNotice({ store: outside.store, whatsapp: outside.whatsapp, noticeTemplate: ownerAlert }, { ...alert, locations: [pin] }, "quotes");
    expect(outside.sent.map((s) => s.kind)).toEqual(["template"]);
  });

  it("checks the default number's 24 hours when no number is named", async () => {
    const { store, whatsapp, sent } = setup();
    await sendNotice({ store, whatsapp, noticeTemplate: ownerAlert, defaultNumberId: "quotes" }, alert);
    expect(sent[0].kind).toBe("template");
  });

  it("emails a copy of notices to the alert numbers, even when WhatsApp fails", async () => {
    const { store, whatsapp } = setup();
    const emailed: string[] = [];
    whatsapp.sendTemplate = async () => {
      throw new Error("WhatsApp down");
    };
    const deps = { store, whatsapp, noticeTemplate: ownerAlert, emailCopy: { waIds: [alert.to], send: async (t: string) => void emailed.push(t) } };
    await expect(sendNotice(deps, alert, "quotes")).rejects.toThrow("WhatsApp down");
    await sendNotice(deps, { ...alert, to: "2348000000009" }, "flyer").catch(() => {});
    expect(emailed).toEqual([alert.text]);
  });

  it("puts a link under the text as a button, and spells it out in the template and the email", async () => {
    const { store, whatsapp, sent } = setup();
    const emailed: unknown[] = [];
    const link = { label: "Open chat", url: "https://app.yarnoga.com/home/inbox/c1?b=biz-1" };
    const note = { to: alert.to, text: "Lukuman (+2348000000002) would like to talk to someone.", link };
    const deps = { store, whatsapp, noticeTemplate: ownerAlert, emailCopy: { waIds: [alert.to], send: async (...args: unknown[]) => void emailed.push(args) } };
    await sendNotice(deps, note, "flyer");
    await sendNotice(deps, note, "quotes");
    expect(sent).toEqual([
      { kind: "link", to: alert.to, from: "flyer", text: note.text, link },
      {
        kind: "template",
        to: alert.to,
        from: "quotes",
        template: { ...ownerAlert, bodyParams: [`${note.text} · Open chat: ${link.url}`] },
      },
    ]);
    expect(emailed[0]).toEqual([note.text, link]);
  });

  it("prefers the notice's own template", async () => {
    const { store, whatsapp, sent } = setup();
    const own = { name: "order_update", language: "en", bodyParams: ["a", "b"] };
    await sendNotice({ store, whatsapp, noticeTemplate: ownerAlert }, { ...alert, template: own }, "quotes");
    expect(sent[0].template).toEqual(own);
  });
});
