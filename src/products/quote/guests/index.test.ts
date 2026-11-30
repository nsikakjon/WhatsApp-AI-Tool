import { describe, expect, it } from "vitest";
import type { IncomingMessage } from "../../../core/whatsapp/types.js";
import { links } from "../tickets/testing.js";
import type { GuestAnswer, GuestQuestion } from "./answers.js";
import type { InviteInput } from "./card.js";
import { createGuestLists, eventFacts, parseGuestLines } from "./index.js";
import { EVENT, memoryGuests } from "./testing.js";

const HOST = "2348000000001";
const GUEST = "2348031234567";
const free = { canMessageFreely: async () => true };

function text(body: string, from = GUEST, contactName = "Okon"): IncomingMessage {
  return { waMessageId: `wamid.${body}`, from, contactName, type: "text", text: body, timestamp: 1, raw: {} };
}

function setup(opts: { answer?: GuestAnswer | null; now?: string; limit?: number | null } = {}) {
  const mem = memoryGuests({ ...EVENT, guestLimit: opts.limit ?? null });
  const drawn: InviteInput[] = [];
  const asked: GuestQuestion[] = [];
  const lists = createGuestLists({
    businessId: EVENT.businessId,
    store: mem.store,
    links,
    ownerWaId: HOST,
    answers: { answer: async (q) => (asked.push(q), opts.answer === undefined ? { kind: "answer", text: "The reception is at Metropolitan Hall." } : opts.answer) },
    chatLink: async () => "https://wa.me/2347048971600?text=EKABASS",
    inboxLink: (id) => `https://app.example.com/home/inbox/${id}`,
    printExtras: async () => ({ shopName: "KahnPrints", chat: "https://wa.me/2348114330749?text=Hello", items: ["Invite cards: ₦500 each (min. 50)"] }),
    now: () => new Date(opts.now ?? "2026-12-01T12:00:00Z"),
    draw: (input) => (drawn.push(input), Buffer.from([0xff, 0xd8])),
    drawPoster: () => Buffer.from([0xff, 0xd8]),
    log: { error: () => {} },
  });
  const ctx = { contactId: "c1", history: [], ...free };
  return { mem, lists, drawn, asked, ctx };
}

describe("parseGuestLines", () => {
  it("reads name, number, table and plus-ones in any order, skipping the header", () => {
    const { guests, skipped } = parseGuestLines(
      "Name, WhatsApp number, Table, Plus-ones\nOkon Etim, 0803 123 4567, Table 4, 1\nAdaeze\t+234 812 345 6789\t2\tBride's friends\nNo number here, Table 2",
    );
    expect(guests).toEqual([
      { name: "Okon Etim", waId: "2348031234567", group: "Table 4", plusOnes: 1 },
      { name: "Adaeze", waId: "2348123456789", group: "Bride's friends", plusOnes: 2 },
    ]);
    expect(skipped).toEqual(["No number here, Table 2"]);
  });
});

describe("guest lists", () => {
  it("leaves a shop with no guest list event alone", async () => {
    const mem = memoryGuests(null);
    const lists = createGuestLists({ businessId: EVENT.businessId, store: mem.store, links });
    expect(await lists.customerMessage(text("hi"), { contactId: "c1", history: [], ...free })).toBeNull();
    expect(await lists.ownerCommand(text("guests", HOST), free)).toBeNull();
  });

  it("sends a listed guest their personal invite once they message, with RSVP buttons", async () => {
    const { mem, lists, drawn, ctx } = setup();
    await mem.store.add([{ name: "Mr & Mrs Okon Etim", waId: GUEST, group: "Table 4", plusOnes: 1 }]);
    const reply = await lists.customerMessage(text("hi"), ctx);
    expect(reply?.text).toContain("Hello Mr & Mrs Okon Etim! You're invited to *Traditional and White Wedding* by Ekaette & Bassey on Wednesday 23 December 2026.");
    expect(reply?.text).toContain("It admits 2: you and up to 1 more.");
    expect(reply?.images).toHaveLength(1);
    expect(reply?.buttons?.buttons.map((b) => b.id)).toEqual(["RSVP: yes", "RSVP: no"]);
    expect(reply?.text).toContain("Tap the map pin below for directions.");
    expect(reply?.locations).toEqual([{ latitude: 4.9757, longitude: 8.3417, name: "Ceremony: St Mary's Cathedral", address: "Calabar Road, Calabar" }]);
    expect(drawn[0]).toMatchObject({ guestName: "Mr & Mrs Okon Etim", group: "Table 4", admits: 2, code: "G1 · 1001", venues: ["Ceremony · 10am · St Mary's Cathedral", "Reception · 2pm · Metropolitan Hall"] });
    expect(drawn[0]!.qrText).toMatch(/^https:\/\/bot\.example\.com\/invite\//);
    expect(mem.guests[0]!.invitedAt).not.toBeNull();
  });

  it("asks how many are coming when the invite has plus-ones, and saves the answer", async () => {
    const { mem, lists, ctx } = setup();
    await mem.store.add([{ name: "Okon", waId: GUEST, group: null, plusOnes: 2 }]);
    await lists.customerMessage(text("hi"), ctx);
    const ask = await lists.customerMessage(text("RSVP: yes"), ctx);
    expect(ask?.buttons?.buttons.map((b) => b.title)).toEqual(["Just me", "Me + 1", "Me + 2"]);
    const done = await lists.customerMessage(text("Coming: +2"), ctx);
    expect(done?.text).toContain("you and 2 more");
    expect(mem.guests[0]).toMatchObject({ rsvp: "yes", coming: 2 });
    // More than the invite admits counts as the most it admits.
    await lists.customerMessage(text("Coming: +9"), ctx);
    expect(mem.guests[0]!.coming).toBe(2);
  });

  it("records a no", async () => {
    const { mem, lists, ctx } = setup();
    await mem.store.add([{ name: "Okon", waId: GUEST, group: null, plusOnes: 0 }]);
    await lists.customerMessage(text("hi"), ctx);
    const reply = await lists.customerMessage(text("RSVP: no"), ctx);
    expect(reply?.text).toContain("We'll tell Ekaette & Bassey");
    expect(mem.guests[0]!.rsvp).toBe("no");
  });

  it("answers questions from the event's details only, and passes unknown ones to the hosts", async () => {
    const known = setup();
    await known.mem.store.add([{ name: "Okon", waId: GUEST, group: "Table 4", plusOnes: 1 }]);
    await known.lists.customerMessage(text("hi"), known.ctx);
    const where = await known.lists.customerMessage(text("where is the reception?"), known.ctx);
    expect(where?.text).toBe("The reception is at Metropolitan Hall.");
    expect(where?.locations).toHaveLength(1);
    const map = await known.lists.customerMessage(text("Directions"), known.ctx);
    expect(map?.text).toBe("Here's where to go on Wednesday 23 December 2026. Tap a pin for directions.");
    expect(map?.locations?.[0]).toMatchObject({ latitude: 4.9757, longitude: 8.3417 });
    expect(known.asked).toHaveLength(1);
    expect(known.asked[0]!.facts).toContain("Reception: Metropolitan Hall, Marian Road, Calabar, at 2pm.");
    expect(known.asked[0]!.facts).toContain("Their invite admits 2 people (them and up to 1 more).");

    const unknown = setup({ answer: { kind: "unknown" } });
    await unknown.mem.store.add([{ name: "Okon", waId: GUEST, group: null, plusOnes: 0 }]);
    await unknown.lists.customerMessage(text("hi"), unknown.ctx);
    const reply = await unknown.lists.customerMessage(text("can I bring my 3 children?"), unknown.ctx);
    expect(reply?.text).toBe("I don't have that detail, so I've asked Ekaette & Bassey. They'll get back to you here.");
    expect(reply?.notify?.[0]).toMatchObject({ to: HOST, link: { url: "https://app.example.com/home/inbox/c1" } });
    expect(reply?.notify?.[0]!.text).toContain('"can I bring my 3 children?"');

    // A failed AI is treated the same way: never a guess.
    const failed = setup({ answer: null });
    await failed.mem.store.add([{ name: "Okon", waId: GUEST, group: null, plusOnes: 0 }]);
    await failed.lists.customerMessage(text("hi"), failed.ctx);
    expect((await failed.lists.customerMessage(text("what time is the after-party?"), failed.ctx))?.notify?.[0]!.to).toBe(HOST);
  });

  it("takes an RSVP the AI spots in a typed message", async () => {
    const { mem, lists, ctx } = setup({ answer: { kind: "rsvp", answer: "no" } });
    await mem.store.add([{ name: "Okon", waId: GUEST, group: null, plusOnes: 0 }]);
    await lists.customerMessage(text("hi"), ctx);
    await lists.customerMessage(text("I'm so sorry, I'll be travelling"), ctx);
    expect(mem.guests[0]!.rsvp).toBe("no");
  });

  it("asks the hosts about someone not on the list, who gets their invite once approved", async () => {
    const { mem, lists, ctx } = setup();
    const reply = await lists.customerMessage(text("hi", "2348099999999", "Emem"), ctx);
    expect(reply?.text).toContain("isn't on the guest list");
    expect(reply?.notify?.[0]!.buttons?.buttons.map((b) => b.id)).toEqual(["approve guest 1", "decline guest 1"]);
    expect((await lists.customerMessage(text("hello?", "2348099999999"), ctx))?.text).toContain("haven't confirmed you yet");

    const approved = await lists.ownerCommand(text("approve guest 1", HOST), free);
    expect(approved?.text).toContain("their invite is on its way");
    expect(approved?.notify?.[0]).toMatchObject({ to: "2348099999999" });
    expect(approved?.notify?.[0]!.images).toHaveLength(1);
    expect(mem.guests[0]).toMatchObject({ status: "listed" });
    expect(mem.guests[0]!.invitedAt).not.toBeNull();
  });

  it("doesn't message an approved guest outside WhatsApp's free window", async () => {
    const { lists, ctx } = setup();
    await lists.customerMessage(text("hi", "2348099999999", "Emem"), ctx);
    const approved = await lists.ownerCommand(text("approve G1", HOST), { canMessageFreely: async () => false });
    expect(approved?.text).toContain("next time they message");
    expect(approved?.notify).toBeUndefined();
  });

  it("stops sending invites at the package's allowance and tells the hosts", async () => {
    const { mem, lists, ctx } = setup({ limit: 1 });
    await mem.store.add([
      { name: "Okon", waId: GUEST, group: null, plusOnes: 0 },
      { name: "Emem", waId: "2348099999999", group: null, plusOnes: 0 },
    ]);
    expect((await lists.customerMessage(text("hi"), ctx))?.images).toHaveLength(1);
    const second = await lists.customerMessage(text("hi", "2348099999999"), ctx);
    expect(second?.images).toBeUndefined();
    expect(second?.notify?.[0]!.text).toContain("all 1 invites in your package have gone out");
  });

  it("gives the hosts a report by table", async () => {
    const { mem, lists, ctx } = setup();
    await lists.ownerCommand(text("add guests\nOkon, 0803 123 4567, Table 4, 1\nEmem, 0809 999 9999, Table 4\nIme, 0812 000 0000, Table 2", HOST), free);
    await lists.customerMessage(text("hi"), ctx);
    await lists.customerMessage(text("RSVP: yes"), ctx);
    await lists.customerMessage(text("Coming: +1"), ctx);
    await mem.store.checkIn(mem.guests[0]!.id);
    const report = (await lists.ownerCommand(text("guests", HOST), free))!.text;
    expect(report).toContain("On the list: 3");
    expect(report).toContain("Have their invite: 1 of 100 free invites");
    expect(report).toContain("Coming: 1 said yes, 2 people with plus-ones");
    expect(report).toContain("Checked in at the door: 1 invites, 2 people");
    expect(report).toContain("• Table 2: 1 invited, 0 yes (0 people), 0 in");
    expect(report).toContain("• Table 4: 2 invited, 1 yes (2 people), 1 in");
  });

  it("gives the hosts the chat link with a QR picture, the print extras and the door screen", async () => {
    const { lists } = setup();
    const link = await lists.ownerCommand(text("invite link", HOST), free);
    expect(link?.text).toContain("https://wa.me/2347048971600?text=EKABASS");
    expect(link?.images).toHaveLength(1);
    expect((await lists.ownerCommand(text("print", HOST), free))?.text).toContain("• Invite cards: ₦500 each (min. 50)");
    expect((await lists.ownerCommand(text("door", HOST), free))?.text).toMatch(/https:\/\/bot\.example\.com\/door\//);
  });

  it("reminds guests a week before and the day before, once each, skipping those who said no", async () => {
    const { mem, lists, ctx } = setup();
    await mem.store.add([
      { name: "Okon", waId: GUEST, group: null, plusOnes: 0 },
      { name: "Emem", waId: "2348099999999", group: null, plusOnes: 0 },
      { name: "Ime", waId: "2348120000000", group: null, plusOnes: 0 },
    ]);
    await lists.customerMessage(text("hi"), ctx);
    await lists.customerMessage(text("RSVP: yes"), ctx);
    await lists.customerMessage(text("hi", "2348099999999"), ctx);
    await lists.customerMessage(text("RSVP: no", "2348099999999"), ctx);

    expect(await lists.due(new Date("2026-12-16T06:00:00Z"))).toEqual([]); // 7am Lagos: too early
    const week = await lists.due(new Date("2026-12-16T11:00:00Z"));
    expect(week.map((n) => n.to)).toEqual([GUEST]);
    expect(week[0]!.text).toContain("Reminder: Traditional and White Wedding is next week, Wednesday 23 December 2026 at 10am.");
    expect(week[0]!.text).toContain("Reception: Metropolitan Hall, 2pm\nDirections: https://www.google.com/maps/search/");
    expect(week[0]!.locations).toHaveLength(1);
    expect(await lists.due(new Date("2026-12-17T11:00:00Z"))).toEqual([]);
    const day = await lists.due(new Date("2026-12-22T11:00:00Z"));
    expect(day[0]!.text).toContain("is tomorrow");
    expect(await lists.due(new Date("2026-12-22T15:00:00Z"))).toEqual([]);
  });

  it("puts the event and the guest's own details in what the AI may use", () => {
    const facts = eventFacts(EVENT, null);
    expect(facts).toContain("Ceremony: St Mary's Cathedral, Calabar Road, Calabar, at 10am. Map: https://www.google.com/maps/search/?api=1&query=4.9757,8.3417");
    expect(facts).toContain("Parking: Free parking behind the hall.");
    expect(facts).toContain("Contact person for questions on the day: Ime, 0803 000 1111.");
  });
});
