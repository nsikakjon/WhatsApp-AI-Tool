import { normaliseWaId } from "../../../owner/auth.js";
import type { HistoryEntry, Notice, Reply } from "../../../core/product.js";
import type { OutgoingButtons, OutgoingImage, OutgoingList, OutgoingLocation, OutgoingTemplate } from "../../../core/whatsapp/client.js";
import { showWaId } from "../../../core/whatsapp/ids.js";
import type { IncomingMessage } from "../../../core/whatsapp/types.js";
import { mapLink } from "../about.js";
import type { TicketLinks } from "../tickets/links.js";
import type { GuestAnswerer } from "./answers.js";
import { renderInvite, renderLinkPoster } from "./card.js";
import type { AddonAdmin, PrintExtras } from "./print.js";
import type { Guest, GuestEvent, GuestInput, GuestStore, Venue } from "./store.js";

// Guest lists for invited-guest events: weddings, launches, corporate
// dinners (QUOTE_GUEST_LISTS, migration 0100). The event runs as a shop,
// usually on the 0704 line by keyword, and its whole chat is for guests.
//
// 1. yarnOga (dashboard) or the hosts ("add guests" on WhatsApp) put in the
//    guest list: name, WhatsApp number, table or group, plus-ones allowed.
// 2. The hosts post the chat link (or its QR picture, "invite link") in
//    their groups. Guests haven't agreed to hear from us, so nobody gets a
//    message they didn't ask for: a guest who taps the link gets their
//    personal invite (their name, table, how many it admits and their own
//    QR code) inside WhatsApp's free 24-hour window.
// 3. Someone not on the list is told the hosts will confirm them, and the
//    hosts get Add to the list / Not invited buttons.
// 4. Guests say yes or no and how many they bring, ask questions (answered
//    by the AI from the event's details only; anything else goes to the
//    hosts), and get a reminder a week before and the day before.
// 5. The door screen checks each QR code in once, showing name, table and
//    how many are with them. "guests" gives the hosts the report.
//
// The free first try (first 100 guest invites free) and paid packages are
// rows in guest_list_packages; an event's own allowance is set on its
// dashboard panel.

export interface GuestLists {
  /** A guest's message, when this shop runs a guest list event. Null otherwise, so the shop works as usual. */
  customerMessage(msg: IncomingMessage, ctx: GuestContext): Promise<Reply | null>;
  /** The hosts' commands, and the print shop's "addons". Null for anything else. */
  ownerCommand(msg: IncomingMessage, ctx: Pick<GuestContext, "canMessageFreely">): Promise<Reply | null>;
  /** Whether this shop runs a guest list event, so the owner's other messages get the hosts' help. */
  running(): Promise<boolean>;
  /** The reminders due now (a week before and the day before, in the daytime). Each is claimed, so it goes once. */
  due(now: Date): Promise<Notice[]>;
}

export interface GuestContext {
  contactId: string;
  history: HistoryEntry[];
  canMessageFreely(waId: string): Promise<boolean>;
}

export interface GuestListOptions {
  businessId: string;
  store: GuestStore;
  links: Pick<TicketLinks, "invite" | "door">;
  ownerWaId?: string;
  answers?: GuestAnswerer;
  /** The event's chat link for guests (wa.me, with its keyword on the 0704 line). */
  chatLink?(): Promise<string | null>;
  /** The guest's chat in the owner app's inbox, for the button on questions passed to the hosts. */
  inboxLink?(contactId: string): string;
  /** The print shop's event extras, for "print". */
  printExtras?(): Promise<PrintExtras | null>;
  /** For a print shop marking its event extras ("addons", "addon 3 on"). */
  addons?: AddonAdmin;
  /** Reminders outside the 24-hour window: {{1}} event, {{2}} when, {{3}} where. */
  reminderTemplate?: { name: string; language: string };
  now?: () => Date;
  draw?: typeof renderInvite;
  drawPoster?: typeof renderLinkPoster;
  log?: Pick<Console, "error">;
}

const RSVP = /^RSVP: (yes|no)$/i;
const COMING = /^Coming: \+?(\d{1,2})$/i;
const MY_INVITE = /^(?:(?:send|resend|show)\s+(?:me\s+)?)?(?:my|our)\s+(?:invite|invitation|qr(?: code)?|card)[.!?]*$/i;
const CHANGE_RSVP = /^(?:change|update)\s+(?:my\s+)?(?:rsvp|answer|reply)[.!?]*$/i;
const APPROVE = /^(?:approve|add|invite)\s+(?:guest\s+)?g?(\d{1,9})$/i;
const DECLINE = /^(?:decline|not invited|refuse)\s+(?:guest\s+)?g?(\d{1,9})$/i;
const ADD_GUESTS = /^add\s+guests?\b[:\s]*([\s\S]*)$/i;
const REPORT = /^(?:guests?|guest\s*list|rsvps?|report|event report)[.!?]*$/i;
const INVITE_LINK = /^(?:invite\s*link|invite\s*qr|share\s*link|chat\s*link)[.!?]*$/i;
const TEST_INVITE = /^(?:test|sample|preview)\s+invite[.!?]*$/i;
const WAITING = /^(?:waiting|pending|requests?)[.!?]*$/i;
const PRINT = /^(?:print|prints|print\s*(?:extras|add-?ons)|printing)[.!?]*$/i;
const DOOR = /^(door|check[\s-]?in|door screen)$/i;
const HELP = /^(hi|hello|hey|help|menu|start)[.!?]*$/i;
const MAP = /^(?:(?:send|show)\s+(?:me\s+)?(?:the\s+)?)?(?:map|maps|location|locations|directions?|pins?|venue|venues|address)[.!?]*$/i;
/** A question about getting there, answered with the map pins as well. */
const WHERE = /\b(where|location|located|direction|directions|map|address|venue|get there|how do i get)\b/i;
const ADDONS = /^(?:event\s+)?add-?ons[.!?]*$/i;
const ADDON = /^add-?on\s+(\d{1,3})\s+(on|off)$/i;
/** Reminders go out between these Lagos hours. */
const FIRST_HOUR = 10;
const LAST_HOUR = 20;
const DAY = 86_400_000;

/** Lagos date and hour (UTC+1 all year). */
function lagos(now: Date): { date: string; hour: number } {
  const t = new Date(now.getTime() + 3_600_000);
  return { date: t.toISOString().slice(0, 10), hour: t.getUTCHours() };
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** "Saturday 23 December 2026" */
export function dayText(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
  return `${part({ weekday: "long" })} ${part({ day: "numeric", month: "long", year: "numeric" })}`;
}

/** "10:00" -> "10am", "14:30" -> "2:30pm". */
export function clockText(time: string): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

/** "Church · 10am · St Mary's Cathedral" for the invite card. */
function venueLine(label: string, v: Venue): string {
  return [label, v.time ? clockText(v.time) : null, v.place].filter(Boolean).join(" · ");
}

/** The event's venues with their labels: "Ceremony" and "Reception" when there are both, else "Venue". */
function venues(e: GuestEvent): Array<[string, Venue]> {
  const both = Boolean(e.ceremony && e.reception);
  return [
    ...(e.ceremony ? [[both ? "Ceremony" : "Venue", e.ceremony] as [string, Venue]] : []),
    ...(e.reception ? [[both ? "Reception" : "Venue", e.reception] as [string, Venue]] : []),
  ];
}

const venueLines = (e: GuestEvent) => venues(e).map(([name, v]) => venueLine(name === "Venue" ? "" : name, v));

/** The first word of a name, for "Hello Okon". "Mr & Mrs Etim" stays whole. */
function greetName(name: string): string {
  return /^(mr|mrs|ms|miss|dr|chief|prof|pastor|rev|engr|barr|hon)\b/i.test(name) ? name : name.split(/\s+/)[0]!;
}

const directions = (v: Venue) => (v.pin ? `https://www.google.com/maps/search/?api=1&query=${v.pin.lat},${v.pin.lng}` : mapLink(v.address ? `${v.place}, ${v.address}` : v.place));

/** The venues with a map pin, as WhatsApp locations: a tap opens directions in the guest's maps app. */
function pins(e: GuestEvent): OutgoingLocation[] {
  return venues(e).flatMap(([name, v]) =>
    v.pin ? [{ latitude: v.pin.lat, longitude: v.pin.lng, name: name === "Venue" ? v.place : `${name}: ${v.place}`, ...(v.address ? { address: v.address } : {}) }] : [],
  );
}
const admits = (g: Guest) => 1 + g.plusOnes;
const people = (g: Guest) => 1 + (g.coming ?? 0);

/** Everything the AI may answer this guest from: the event's details and the guest's own. */
export function eventFacts(e: GuestEvent, g: Guest | null): string {
  const lines = [
    `Event: ${e.title}, hosted by ${e.hosts}.`,
    `Day: ${dayText(e.eventDate)}.`,
    ...venues(e).map(([name, v]) => `${name}: ${v.place}${v.address ? `, ${v.address}` : ""}${v.time ? `, at ${clockText(v.time)}` : ""}. Map: ${directions(v)}`),
    e.dressCode ? `Dress code and colours: ${e.dressCode}.` : null,
    e.parking ? `Parking: ${e.parking}` : null,
    e.gifts ? `Gifts: ${e.gifts}` : null,
    e.contactName || e.contactPhone ? `Contact person for questions on the day: ${[e.contactName, e.contactPhone].filter(Boolean).join(", ")}.` : null,
    e.notes ? `Other details from the hosts:\n${e.notes}` : null,
    "Getting in: guests show the QR code on their personal invite at the door. Sending *my invite* in this chat sends it again.",
  ];
  if (g) {
    const rsvp = g.rsvp === "yes" ? `yes, ${people(g)} coming in all` : g.rsvp === "no" ? "no, they can't come" : "not answered yet";
    lines.push(
      "",
      `This guest: ${g.name}.${g.group ? ` Table or group: ${g.group}.` : ""} Their invite admits ${admits(g)} ${admits(g) === 1 ? "person (just them)" : `people (them and up to ${g.plusOnes} more)`}. Their RSVP: ${rsvp}. Sending *change RSVP* lets them change it.`,
    );
  }
  return lines.filter((l): l is string => l !== null).join("\n");
}

/**
 * A pasted guest list: one guest a line, "Name, WhatsApp number, table or
 * group, plus-ones" (commas, tabs or semicolons; the order of the last three
 * doesn't matter, and only the name and number are needed). A header line is
 * skipped. Lines without a usable number come back in `skipped`.
 */
export function parseGuestLines(text: string): { guests: GuestInput[]; skipped: string[] } {
  const guests = new Map<string, GuestInput>();
  const skipped: string[] = [];
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim().replace(/^\d{1,4}[.)]\s+/, "");
    if (!line) continue;
    const cells = line.split(/\s*[,;\t|]\s*/).map((c) => c.trim()).filter(Boolean);
    if (/\bname\b/i.test(cells[0] ?? "") && cells.some((c) => /phone|number|whatsapp/i.test(c))) continue;
    let waId: string | null = null;
    let plusOnes = 0;
    const rest: string[] = [];
    for (const cell of cells) {
      const digits = cell.replace(/[\s()+-]/g, "");
      if (!waId && /^\d{10,15}$/.test(digits)) {
        waId = normaliseWaId(digits);
        continue;
      }
      const plus = cell.match(/^\+?\s*(\d{1,2})(?:\s*(?:plus[- ]?ones?|guests?|extra))?$/i);
      if (plus && rest.length > 0) {
        plusOnes = Math.min(Number(plus[1]), 20);
        continue;
      }
      rest.push(cell);
    }
    const name = rest[0]?.slice(0, 80);
    if (!waId || !name) {
      skipped.push(raw.trim());
      continue;
    }
    guests.set(waId, { name, waId, group: rest.slice(1).join(", ").slice(0, 60) || null, plusOnes });
  }
  return { guests: [...guests.values()], skipped };
}

export function createGuestLists(opts: GuestListOptions): GuestLists {
  const now = () => (opts.now ? opts.now() : new Date());
  const draw = opts.draw ?? renderInvite;
  const drawPoster = opts.drawPoster ?? renderLinkPoster;
  const log = opts.log ?? console;
  const label = (g: Guest) => `G${g.number}`;

  /** How many invites this event can send: its own allowance, else the free first try's. */
  async function allowance(e: GuestEvent): Promise<{ limit: number; free: boolean }> {
    if (e.guestLimit !== null) return { limit: e.guestLimit, free: false };
    const free = (await opts.store.packages()).find((p) => p.priceKobo === 0);
    return { limit: free?.guests ?? 0, free: true };
  }

  function inviteImage(e: GuestEvent, g: Guest): OutgoingImage {
    return {
      data: draw({
        hosts: e.hosts,
        title: e.title,
        day: dayText(e.eventDate),
        venues: venueLines(e),
        dressCode: e.dressCode,
        colourMain: e.colourMain,
        colourAccent: e.colourAccent,
        guestName: g.name,
        group: g.group,
        admits: admits(g),
        qrText: opts.links.invite(opts.businessId, g.id),
        code: `${label(g)} · ${g.code}`,
      }),
      mimeType: "image/jpeg",
      caption: `Your invite: ${e.title}`,
    };
  }

  const rsvpButtons = (e: GuestEvent): OutgoingButtons => ({
    body: `Will you be there on ${dayText(e.eventDate)}?`,
    buttons: [
      { id: "RSVP: yes", title: "Yes, I'll be there" },
      { id: "RSVP: no", title: "Sorry, I can't come" },
    ],
  });

  /** The invite, a line about it and the RSVP buttons. */
  function invite(e: GuestEvent, g: Guest): { text: string; images: OutgoingImage[]; locations: OutgoingLocation[]; buttons: OutgoingButtons } {
    const lets = admits(g) === 1 ? "It admits one person." : `It admits ${admits(g)}: you and up to ${g.plusOnes} more.`;
    const map = pins(e);
    return {
      text: `Hello ${greetName(g.name)}! You're invited to *${e.title}* by ${e.hosts} on ${dayText(e.eventDate)}.\n\nHere's your personal invite. ${lets} Show its QR code at the door.${map.length ? ` Tap the map ${map.length === 1 ? "pin" : "pins"} below for directions.` : ""}\n\nAsk me anything about the day: where, what time, what to wear.`,
      images: [inviteImage(e, g)],
      locations: map,
      buttons: rsvpButtons(e),
    };
  }

  /** How many are coming with them: buttons for up to two, a list for more. */
  function comingChoice(g: Guest): Pick<Reply, "buttons" | "list"> {
    const options = Array.from({ length: Math.min(g.plusOnes, 9) + 1 }, (_, n) => ({ id: `Coming: +${n}`, title: n === 0 ? "Just me" : `Me + ${n}` }));
    const body = `Lovely! Your invite admits you and up to ${g.plusOnes} more. How many are coming with you?`;
    if (options.length <= 3) return { buttons: { body, buttons: options } };
    const list: OutgoingList = { body, button: "Choose", rows: options };
    return { list };
  }

  async function sendInvite(e: GuestEvent, g: Guest): Promise<Reply> {
    const { limit } = await allowance(e);
    if (!g.invitedAt) {
      const sent = (await opts.store.all()).filter((x) => x.invitedAt).length;
      if (sent >= limit) {
        return {
          text: `Thank you, ${greetName(g.name)}! Your invite is being prepared and will come to this chat soon.`,
          notify: toHosts(
            `${g.name} (${showWaId(g.waId ?? "")}) asked for their invite, but all ${limit} invites in your package have gone out. To invite more guests, ask the yarnOga team for a bigger guest package.`,
          ),
        };
      }
      await opts.store.markInvited(g.id);
    }
    const card = invite(e, g);
    return card;
  }

  function toHosts(text: string, extra: Partial<Notice> = {}): Notice[] {
    return opts.ownerWaId ? [{ to: opts.ownerWaId, text, ...extra }] : [];
  }

  async function answerQuestion(e: GuestEvent, g: Guest, text: string, ctx: GuestContext): Promise<Reply> {
    const answer = opts.answers ? await opts.answers.answer({ question: text, history: ctx.history, facts: eventFacts(e, g), hosts: e.hosts }) : null;
    if (answer?.kind === "answer") return { text: answer.text, ...(WHERE.test(text) ? { locations: pins(e) } : {}) };
    if (answer?.kind === "rsvp") return rsvp(e, g, answer.answer);
    const link = opts.inboxLink ? { link: { label: "Reply in the app", url: opts.inboxLink(ctx.contactId) } } : {};
    return {
      text: `I don't have that detail, so I've asked ${e.hosts}. They'll get back to you here.`,
      notify: toHosts(`${g.name} (${label(g)}, ${showWaId(g.waId ?? "")}) asked about ${e.title}:\n\n"${text.slice(0, 500)}"\n\nThe bot didn't have the answer. Reply to them on WhatsApp, or add it to the event's details so the bot can answer next time.`, link),
    };
  }

  async function rsvp(e: GuestEvent, g: Guest, answer: "yes" | "no"): Promise<Reply> {
    if (answer === "no") {
      await opts.store.rsvp(g.id, "no", 0);
      return { text: `Thank you for letting us know, ${greetName(g.name)}. We'll tell ${e.hosts}. If your plans change, send *change RSVP*.` };
    }
    if (g.plusOnes > 0) return { text: "", ...comingChoice(g) };
    await opts.store.rsvp(g.id, "yes", 0);
    return { text: `Wonderful, see you on ${dayText(e.eventDate)}! Send *my invite* any time for your QR code.` };
  }

  async function guestMessage(e: GuestEvent, g: Guest, msg: IncomingMessage, ctx: GuestContext): Promise<Reply> {
    const text = (msg.text ?? "").trim();
    if (!g.invitedAt) return sendInvite(e, g);
    const tap = text.match(RSVP);
    if (tap) return rsvp(e, g, tap[1]!.toLowerCase() as "yes" | "no");
    const coming = text.match(COMING);
    if (coming) {
      const n = Math.min(Number(coming[1]), g.plusOnes);
      await opts.store.rsvp(g.id, "yes", n);
      return { text: `Wonderful, we've noted ${n === 0 ? "just you" : `you and ${n} more`}. See you on ${dayText(e.eventDate)}! Send *my invite* any time for your QR code.` };
    }
    if (MY_INVITE.test(text) || HELP.test(text)) {
      const card = invite(e, g);
      const answered = g.rsvp === "yes" ? `You said you're coming (${people(g)} in all). ` : g.rsvp === "no" ? "You said you can't come. " : "";
      return g.rsvp
        ? { text: `Here's your invite again. ${answered}Send *change RSVP* to change your answer.`, images: card.images }
        : card;
    }
    if (CHANGE_RSVP.test(text)) return { text: "", buttons: rsvpButtons(e) };
    if (MAP.test(text) && pins(e).length) return { text: `Here's where to go on ${dayText(e.eventDate)}. Tap a pin for directions.`, locations: pins(e) };
    if (!text) return { text: `Thank you! Send *my invite* for your invite, or ask me anything about the day.` };
    return answerQuestion(e, g, text, ctx);
  }

  async function report(e: GuestEvent): Promise<string> {
    const all = await opts.store.all();
    const listed = all.filter((g) => g.status === "listed");
    const invited = listed.filter((g) => g.invitedAt);
    const yes = listed.filter((g) => g.rsvp === "yes");
    const no = listed.filter((g) => g.rsvp === "no");
    const asked = all.filter((g) => g.status === "asked");
    const inside = listed.filter((g) => g.checkedInAt);
    const { limit, free } = await allowance(e);
    const groups = new Map<string, Guest[]>();
    for (const g of listed) groups.set(g.group ?? "No table set", [...(groups.get(g.group ?? "No table set") ?? []), g]);
    const sum = (gs: Guest[]) => gs.reduce((n, g) => n + people(g), 0);
    const byGroup = [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .slice(0, 30)
      .map(([name, gs]) => `• ${name}: ${gs.length} invited, ${gs.filter((g) => g.rsvp === "yes").length} yes (${sum(gs.filter((g) => g.rsvp === "yes"))} people), ${gs.filter((g) => g.checkedInAt).length} in`);
    return [
      `*${e.title}: guest list*`,
      `On the list: ${listed.length}`,
      `Have their invite: ${invited.length} of ${limit} ${free ? "free invites" : "in your package"}`,
      `Coming: ${yes.length} said yes, ${sum(yes)} people with plus-ones`,
      `Can't come: ${no.length}`,
      `No answer yet: ${invited.length - yes.length - no.length}`,
      `Haven't opened the chat link yet: ${listed.length - invited.length}`,
      ...(asked.length ? [`Waiting for you to confirm: ${asked.length} (send *waiting*)`] : []),
      `Checked in at the door: ${inside.length} invites, ${sum(inside)} people`,
      ...(byGroup.length ? ["", "By table or group:", ...byGroup] : []),
      "",
      "Send *invite link* for the link to post in your groups, *add guests* to add more, *print* for printed invites and table cards, and *door* for the check-in screen.",
    ].join("\n");
  }

  async function hostsHelp(e: GuestEvent): Promise<string> {
    return [
      `This chat runs ${e.title} for ${e.hosts}. Guests get their invite here when they tap your chat link.`,
      "",
      "Send:",
      "• *guests* for who's coming",
      "• *invite link* for the link and QR picture to post in your WhatsApp groups",
      "• *add guests* and then one guest a line: name, WhatsApp number, table, plus-ones",
      "• *test invite* to see what a guest gets",
      "• *waiting* for people who asked to come but aren't on the list",
      "• *print* for printed invite cards, wristbands and table cards",
      "• *door* for the screen your door team checks guests in with",
    ].join("\n");
  }

  async function addGuests(text: string): Promise<string> {
    const { guests, skipped } = parseGuestLines(text);
    if (!guests.length) {
      return "Send *add guests* and then one guest a line, like this:\n\nadd guests\nOkon Etim, 0803 123 4567, Table 4, 1\nAdaeze Bassey, 0812 345 6789, Bride's friends, 0\n\nName and WhatsApp number are needed. The table and plus-ones are optional.";
    }
    const { added, updated } = await opts.store.add(guests);
    const parts = [`Added ${added} guest${added === 1 ? "" : "s"}${updated ? ` and updated ${updated}` : ""}.`];
    if (skipped.length) parts.push(`Skipped ${skipped.length} line${skipped.length === 1 ? "" : "s"} without a name and WhatsApp number:\n${skipped.slice(0, 10).map((s) => `• ${s.slice(0, 60)}`).join("\n")}`);
    parts.push("They get their invite when they tap your chat link. Send *invite link* for it.");
    return parts.join("\n\n");
  }

  async function decide(e: GuestEvent, number: number, approve: boolean, ctx: Pick<GuestContext, "canMessageFreely">): Promise<Reply> {
    const g = await opts.store.byNumber(number);
    if (!g) return { text: `There's no guest G${number}. Send *waiting* for the list.` };
    if (!approve) {
      await opts.store.setStatus(g.id, "declined");
      return { text: `Done: ${g.name} (G${number}) isn't on the list. If they message again, they'll be asked to speak to you.` };
    }
    const listed = (await opts.store.setStatus(g.id, "listed")) ?? g;
    if (!listed.waId || listed.invitedAt || !(await ctx.canMessageFreely(listed.waId))) {
      return { text: `Done: ${g.name} (G${number}) is on the list. They'll get their invite the next time they message this chat.` };
    }
    const reply = await sendInvite(e, listed);
    if (reply.notify) return { text: `${g.name} (G${number}) is on the list, but all your package's invites have gone out. Ask the yarnOga team for a bigger guest package.` };
    return {
      text: `Done: ${g.name} (G${number}) is on the list and their invite is on its way.`,
      notify: [{ to: listed.waId, text: reply.text, images: reply.images, locations: reply.locations, buttons: reply.buttons }],
    };
  }

  async function addonCommand(text: string): Promise<string | null> {
    if (!opts.addons) return null;
    const toggle = text.match(ADDON);
    if (!toggle && !ADDONS.test(text)) return null;
    const products = await opts.addons.products();
    if (toggle) {
      const p = products[Number(toggle[1]) - 1];
      if (!p) return `There's no product ${toggle[1]}. Send *addons* to see the numbers.`;
      const on = toggle[2]!.toLowerCase() === "on";
      await opts.addons.set(p.id, on);
      return on ? `${p.name} is now offered to event hosts as a printed extra, at its price list price.` : `${p.name} is no longer offered as an event extra.`;
    }
    if (!products.length) return "Your price list is empty. Add your printed extras to it first, e.g. Wedding invite cards.";
    return [
      "Your price list. Products offered to event hosts as printed extras are marked ✚:",
      ...products.map((p, i) => `${i + 1}. ${p.name}${p.addon ? " ✚" : ""}`),
      "",
      "Send *addon 3 on* to offer product 3 to event hosts, or *addon 3 off* to stop. Hosts see it with your price and order it in your own chat, where you send a pay link as usual.",
    ].join("\n");
  }

  async function printReply(): Promise<string> {
    const extras = opts.printExtras ? await opts.printExtras() : null;
    if (!extras) return "Printed extras aren't available just now. Ask the yarnOga team about printed invites, wristbands and table cards.";
    return [
      `*Printed extras for your event, from ${extras.shopName}*`,
      ...extras.items.map((i) => `• ${i}`),
      "",
      extras.chat
        ? `To order, tap ${extras.chat} and say what you need. ${extras.shopName} sends you the total and a pay link.`
        : `To order, ask the yarnOga team and ${extras.shopName} will send you the total and a pay link.`,
    ].join("\n");
  }

  async function event(): Promise<GuestEvent | null> {
    try {
      return await opts.store.event();
    } catch (err) {
      // Most likely migration 0100 hasn't been run yet: the shop works as before.
      log.error("Guest list event lookup failed:", err);
      return null;
    }
  }

  function reminderFor(e: GuestEvent, g: Guest, which: "week" | "day"): Notice {
    const first = e.ceremony ?? e.reception;
    const when = first?.time ? `${dayText(e.eventDate)} at ${clockText(first.time)}` : dayText(e.eventDate);
    const where = first ? [first.place, first.address].filter(Boolean).join(", ") : "the venue on your invite";
    const places = venues(e).map(([name, v]) => `${name}: ${v.place}${v.time ? `, ${clockText(v.time)}` : ""}${v.pin ? "" : `\nDirections: ${directions(v)}`}`);
    const map = pins(e);
    const unanswered = !g.rsvp;
    const template: OutgoingTemplate | undefined = opts.reminderTemplate ? { ...opts.reminderTemplate, bodyParams: [e.title, when, where] } : undefined;
    return {
      to: g.waId!,
      text: [
        `Reminder: ${e.title} is ${which === "day" ? "tomorrow" : "next week"}, ${when}.`,
        ...places,
        e.dressCode ? `Dress code: ${e.dressCode}` : null,
        `Have your invite's QR code ready at the door. Send *my invite* if you can't find it.${map.length ? ` Tap the map ${map.length === 1 ? "pin" : "pins"} below for directions.` : ""}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      ...(map.length ? { locations: map } : {}),
      ...(unanswered ? { buttons: rsvpButtons(e) } : {}),
      ...(template ? { template } : {}),
    };
  }

  return {
    async running() {
      return (await event()) !== null;
    },

    async customerMessage(msg, ctx) {
      const e = await event();
      if (!e) return null;
      if (daysBetween(e.eventDate, lagos(now()).date) > 1) return { text: `Thank you for celebrating with ${e.hosts}!` };
      const g = await opts.store.byWaId(msg.from);
      if (!g) {
        const asked = await opts.store.ask(msg.from, msg.contactName ?? "Guest");
        return {
          text: `Thank you for your message! This number isn't on the guest list for ${e.title} yet, so I've asked ${e.hosts} to confirm you. Your invite will come to this chat once they do.`,
          notify: toHosts(`${asked.name} (${showWaId(msg.from)}) asked for an invite to ${e.title} but isn't on your guest list.`, {
            buttons: {
              body: `Add ${asked.name} (G${asked.number}) to the list?`,
              buttons: [
                { id: `approve guest ${asked.number}`, title: "Add to the list" },
                { id: `decline guest ${asked.number}`, title: "Not invited" },
              ],
            },
          }),
        };
      }
      if (g.status === "asked") return { text: `Thank you! ${e.hosts} haven't confirmed you yet. Your invite will come to this chat once they do.` };
      if (g.status === "declined") return { text: `Thank you for your message. The guest list for ${e.title} is set by ${e.hosts}, so please speak to them directly.` };
      return guestMessage(e, g, msg, ctx);
    },

    async ownerCommand(msg, ctx) {
      const text = (msg.text ?? "").trim();
      const addon = await addonCommand(text);
      if (addon) return { text: addon };
      const e = await event();
      if (!e) return null;
      if (REPORT.test(text)) return { text: await report(e) };
      if (HELP.test(text)) return { text: await hostsHelp(e) };
      const add = text.match(ADD_GUESTS);
      if (add) return { text: await addGuests(add[1] ?? "") };
      const approve = text.match(APPROVE);
      if (approve) return decide(e, Number(approve[1]), true, ctx);
      const decline = text.match(DECLINE);
      if (decline) return decide(e, Number(decline[1]), false, ctx);
      if (WAITING.test(text)) {
        const asked = (await opts.store.all()).filter((g) => g.status === "asked");
        if (!asked.length) return { text: "Nobody is waiting: everyone who asked has been answered." };
        return {
          text: [
            "Asked to come but not on your list:",
            ...asked.slice(0, 30).map((g) => `• G${g.number} ${g.name}, ${showWaId(g.waId ?? "")}`),
            "",
            "Send *approve G12* to add someone (they get their invite), or *decline G12*.",
          ].join("\n"),
        };
      }
      if (INVITE_LINK.test(text)) {
        const link = opts.chatLink ? await opts.chatLink() : null;
        if (!link) return { text: "This event's chat link isn't ready yet. Ask the yarnOga team to switch it on." };
        return {
          text: `Post this in your WhatsApp groups and on your invitation cards. Guests on your list who tap it get their personal invite with their QR code here:\n\n${link}\n\nYou can forward this message:\n\n"You're invited to ${e.title} by ${e.hosts}. Tap to get your personal invite on WhatsApp: ${link}"`,
          images: [
            {
              data: drawPoster({ hosts: e.hosts, title: e.title, day: dayText(e.eventDate), colourMain: e.colourMain, colourAccent: e.colourAccent, link }),
              mimeType: "image/jpeg",
              caption: `Get your invite: ${link}`,
            },
          ],
        };
      }
      if (TEST_INVITE.test(text)) {
        const sample: Guest = {
          id: "00000000-0000-0000-0000-000000000000",
          number: 0,
          name: "Mr & Mrs Sample Guest",
          waId: null,
          group: "Table 1",
          plusOnes: 1,
          status: "listed",
          code: "0000",
          invitedAt: null,
          rsvp: null,
          coming: null,
          checkedInAt: null,
          weekRemindedAt: null,
          dayRemindedAt: null,
        };
        const card = invite(e, sample);
        return { text: `This is what a guest gets (this sample's QR code doesn't let anyone in):\n\n${card.text}`, images: card.images, buttons: card.buttons };
      }
      if (PRINT.test(text)) return { text: await printReply() };
      if (DOOR.test(text)) {
        return {
          text: `Your door screen: ${opts.links.door(opts.businessId)}\n\nOpen it on the phone at the door and tap *Scan QR* for each guest. It shows their name, table and how many are with them, and lets each invite in once. If a QR code won't scan, type the code under it, e.g. G12 4827. Keep this link to your door team.`,
        };
      }
      return null;
    },

    async due(at) {
      const { date, hour } = lagos(at);
      if (hour < FIRST_HOUR || hour >= LAST_HOUR) return [];
      const e = await opts.store.event();
      if (!e) return [];
      const left = daysBetween(date, e.eventDate);
      const which = left === 1 ? "day" : left >= 2 && left <= 7 ? "week" : null;
      if (!which) return [];
      const out: Notice[] = [];
      for (const g of await opts.store.all()) {
        if (g.status !== "listed" || !g.waId || !g.invitedAt || g.rsvp === "no") continue;
        if (which === "day" && g.dayRemindedAt) continue;
        // A week-before reminder only for guests who've had their invite a couple of days.
        if (which === "week" && (g.weekRemindedAt || g.dayRemindedAt || at.getTime() - g.invitedAt.getTime() < 2 * DAY)) continue;
        try {
          if (await opts.store.claimReminder(g.id, which)) out.push(reminderFor(e, g, which));
        } catch (err) {
          log.error(`Couldn't claim the guest reminder for G${g.number}:`, err);
        }
      }
      return out;
    },
  };
}
