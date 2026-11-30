import { formatNaira } from "../core/money.js";
import type { Guest, GuestEvent, GuestEventInput, GuestPackage, GuestStore, Pin, Venue } from "../products/quote/guests/store.js";
import { esc } from "./page.js";

// The guest list part of a partner's package on /dashboard/partners, for an
// invited-guest event like a wedding (QUOTE_GUEST_LISTS, migration 0100): the
// event's details (all the bot may tell guests), the guest list pasted from
// a spreadsheet, the package that sets how many invites can go out, and the
// numbers so far. See docs/GUEST_LISTS.md.

export interface GuestPanel {
  event: GuestEvent | null;
  guests: Guest[];
  packages: GuestPackage[];
}

const HEX = /^#[0-9a-f]{6}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const field = (form: Record<string, unknown>, name: string, max = 200) => {
  const value = form[name];
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
};

/**
 * A venue's map pin from what was pasted: the numbers Google Maps shows when
 * you press and hold a place ("4.9757, 8.3417"), or a full Google Maps link.
 * Null when empty; "bad" when it can't be read (e.g. a short maps.app.goo.gl
 * link, which doesn't hold the numbers).
 */
export function parsePin(text: string): Pin | null | "bad" {
  let s = text.trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // A stray % in what was pasted: read it as it is.
  }
  if (!s) return null;
  const n = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const found =
    s.match(new RegExp(`!3d${n}!4d${n}`)) ??
    s.match(new RegExp(`[?&](?:q|query|ll|destination|daddr)=(?:loc:)?${n}, ?${n}`)) ??
    s.match(new RegExp(`@${n},${n}`)) ??
    s.match(new RegExp(`^${n}°?\\s*[, ]\\s*${n}°?$`));
  if (!found) return "bad";
  const lat = Number(found[1]);
  const lng = Number(found[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat, lng } : "bad";
}

export async function loadGuestPanel(store: GuestStore): Promise<GuestPanel> {
  const [event, packages] = await Promise.all([store.event(), store.packages()]);
  return { event, guests: event ? await store.all() : [], packages };
}

export function parseEventForm(form: Record<string, unknown>, guestLimit: number | null): GuestEventInput | { problem: string } {
  const title = field(form, "title", 80);
  const hosts = field(form, "hosts", 80);
  const eventDate = field(form, "event_date", 10);
  if (!hosts) return { problem: "Type who's inviting, e.g. Ekaette & Bassey." };
  if (!title) return { problem: "Type the event, e.g. Traditional and White Wedding." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return { problem: "Pick the event's day from the calendar." };
  const venue = (prefix: string): Venue | null | { problem: string } => {
    const place = field(form, `${prefix}_place`, 120);
    const time = field(form, `${prefix}_time`, 5);
    if (time && !TIME.test(time)) return { problem: "Pick the times from the clock." };
    const pin = parsePin(field(form, `${prefix}_pin`, 2000));
    if (pin === "bad") return { problem: "Couldn't read the map pin. In Google Maps, press and hold the venue, then copy the numbers it shows (like 4.9757, 8.3417) and paste them here." };
    return place ? { place, address: field(form, `${prefix}_address`, 200) || null, time: time || null, pin } : null;
  };
  const ceremony = venue("ceremony");
  const reception = venue("reception");
  if (ceremony && "problem" in ceremony) return ceremony;
  if (reception && "problem" in reception) return reception;
  if (!ceremony && !reception) return { problem: "Add at least one venue." };
  const colourMain = field(form, "colour_main", 7);
  const colourAccent = field(form, "colour_accent", 7);
  if ((colourMain && !HEX.test(colourMain)) || (colourAccent && !HEX.test(colourAccent))) return { problem: "Pick the invite's colours with the colour boxes." };
  const notes = field(form, "notes", 2000);
  return {
    title,
    hosts,
    eventDate,
    ceremony,
    reception,
    dressCode: field(form, "dress_code") || null,
    colourMain: colourMain || null,
    colourAccent: colourAccent || null,
    parking: field(form, "parking", 400) || null,
    gifts: field(form, "gifts", 400) || null,
    contactName: field(form, "contact_name", 80) || null,
    contactPhone: field(form, "contact_phone", 40) || null,
    notes: notes || null,
    guestLimit,
  };
}

const pinText = (v: Venue | null | undefined) => (v?.pin ? `${v.pin.lat}, ${v.pin.lng}` : "");

const people = (gs: Guest[]) => gs.reduce((n, g) => n + 1 + (g.coming ?? 0), 0);

/** What the summary line on the part says, e.g. "120 on the list · 80 coming". */
export function guestState(panel: GuestPanel | "error" | undefined): string {
  if (!panel || panel === "error" || !panel.event) return panel === "error" ? "" : "not set up";
  const listed = panel.guests.filter((g) => g.status === "listed");
  return `${listed.length} on the list · ${listed.filter((g) => g.rsvp === "yes").length} coming`;
}

export function renderGuests(partnerId: number, panel: GuestPanel | "error"): string {
  if (panel === "error") return `<p class="problem">Couldn't read the guest list. If 0100_guest_lists.sql hasn't been run in Supabase yet, run it.</p>`;
  const base = `/dashboard/partners/${partnerId}/guests`;
  const e = panel.event;
  const v = (x: string | null | undefined) => esc(x ?? "");
  const free = panel.packages.find((p) => p.priceKobo === 0);
  const limit = e?.guestLimit ?? free?.guests ?? 0;
  const listed = panel.guests.filter((g) => g.status === "listed");
  const yes = listed.filter((g) => g.rsvp === "yes");
  const sent = listed.filter((g) => g.invitedAt).length;
  const asked = panel.guests.filter((g) => g.status === "asked").length;
  const no = listed.filter((g) => g.rsvp === "no").length;
  const inside = listed.filter((g) => g.checkedInAt);
  const numbers = e
    ? `<div class="guest-now"><div class="guest-tiles">${[
        tile("On the list", String(listed.length), asked ? `${asked} waiting for the hosts` : "guests"),
        tile("Invites sent", `${sent} / ${limit}`, e.guestLimit === null ? "free first try" : "in their package"),
        tile("Coming", String(yes.length), `${people(yes)} people`, true),
        tile("Can't come", String(no), ""),
        tile("No answer yet", String(sent - yes.length - no), ""),
        tile("Checked in", String(inside.length), `${people(inside)} people`),
      ].join("")}</div><a class="guest-csv" href="${base}.csv">Download the guest list with RSVPs (CSV)</a></div>`
    : "";

  const details = `<form class="entry" method="post" action="${base}/event">
<h3>Event details</h3>
<p class="small wide-all">This is all the bot tells guests. Anything it can't answer from here goes to the hosts instead of a guess. The colours go on every guest's invite. For each map pin, press and hold the venue in Google Maps and copy the numbers it shows (or paste a full Google Maps link): guests get the pin on WhatsApp and tap it for directions.</p>
<label>Who's inviting <input name="hosts" required maxlength="80" value="${v(e?.hosts)}" placeholder="e.g. Ekaette &amp; Bassey"></label>
<label>Event <input name="title" required maxlength="80" value="${v(e?.title)}" placeholder="e.g. Traditional and White Wedding"></label>
<label>Day <input type="date" name="event_date" required value="${v(e?.eventDate)}"></label>
<label>Dress code and colours <input name="dress_code" maxlength="200" value="${v(e?.dressCode)}" placeholder="e.g. Emerald green and gold"></label>
<label>Ceremony venue <input name="ceremony_place" maxlength="120" value="${v(e?.ceremony?.place)}" placeholder="e.g. St Mary's Cathedral"></label>
<label>Ceremony address <input name="ceremony_address" maxlength="200" value="${v(e?.ceremony?.address)}" placeholder="e.g. Calabar Road, Calabar"></label>
<label>Ceremony starts <input type="time" name="ceremony_time" value="${v(e?.ceremony?.time)}"></label>
<label>Ceremony map pin <input name="ceremony_pin" maxlength="2000" value="${pinText(e?.ceremony)}" placeholder="e.g. 4.9757, 8.3417"></label>
<label>Reception venue <input name="reception_place" maxlength="120" value="${v(e?.reception?.place)}" placeholder="e.g. Metropolitan Hall"></label>
<label>Reception address <input name="reception_address" maxlength="200" value="${v(e?.reception?.address)}"></label>
<label>Reception starts <input type="time" name="reception_time" value="${v(e?.reception?.time)}"></label>
<label>Reception map pin <input name="reception_pin" maxlength="2000" value="${pinText(e?.reception)}" placeholder="e.g. 4.9583, 8.3269"></label>
<label>Invite colour <input type="color" name="colour_main" value="${v(e?.colourMain ?? "#14213d")}"></label>
<label>Accent colour <input type="color" name="colour_accent" value="${v(e?.colourAccent ?? "#d4af37")}"></label>
<label>Contact on the day <input name="contact_name" maxlength="80" value="${v(e?.contactName)}" placeholder="e.g. Ime (best man)"></label>
<label>Contact's number <input name="contact_phone" maxlength="40" inputmode="tel" value="${v(e?.contactPhone)}"></label>
<label class="wide-all">Parking <input name="parking" maxlength="400" value="${v(e?.parking)}" placeholder="e.g. Free parking behind the hall"></label>
<label class="wide-all">Gifts <input name="gifts" maxlength="400" value="${v(e?.gifts)}" placeholder="e.g. Your presence is enough. For gifts: account details..."></label>
<label class="wide-all">Anything else guests may ask (programme, children, after-party) <textarea name="notes" rows="5" maxlength="2000">${v(e?.notes)}</textarea></label>
<div class="buttons"><button type="submit">Save event details</button></div>
</form>`;

  if (!e) return details;

  const choices = panel.packages
    .map((p) => `<option value="${esc(p.code)}"${p.guests === limit ? " selected" : ""}>${esc(p.name)}: ${p.guests} invites, ${p.priceKobo ? esc(formatNaira(p.priceKobo)) : "free"}</option>`)
    .join("");
  const list = `<form class="entry" method="post" action="${base}/list">
<h3>Add guests</h3>
<p class="small wide-all">Paste from a spreadsheet or type one guest a line: name, WhatsApp number, table or group, plus-ones. Only the name and number are needed. A number already on the list updates that guest. Nobody is messaged: guests get their invite when they tap the event's chat link.</p>
<label class="wide-all">Guests <textarea name="guests" rows="8" placeholder="Okon Etim, 0803 123 4567, Table 4, 1&#10;Adaeze Bassey, 0812 345 6789, Bride's friends, 0"></textarea></label>
<div class="buttons"><button type="submit">Add guests</button></div>
</form>
<form class="entry" method="post" action="${base}/package">
<h3>Guest package</h3>
<p class="small wide-all">How many invites can go out. Every event starts on the free first try. Pick a bigger package once the hosts have paid for it; prices come from the guest_list_packages table.</p>
<label class="wide">Package <select name="package">${choices}</select></label>
<div class="buttons"><button type="submit">Save package</button></div>
</form>`;
  return `${numbers}${details}${list}`;
}

/** The guest list as a spreadsheet, for the hosts and the door team. */
export function guestCsv(guests: Guest[]): string {
  const cell = (s: string | number | null) => {
    const text = String(s ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = guests.map((g) => [
    `G${g.number}`,
    g.name,
    g.waId ? `+${g.waId}` : "",
    g.group,
    g.plusOnes,
    g.status === "listed" ? "On the list" : g.status === "asked" ? "Asked, waiting for the hosts" : "Not invited",
    g.invitedAt ? "Yes" : "No",
    g.rsvp === "yes" ? "Yes" : g.rsvp === "no" ? "No" : "",
    g.rsvp === "yes" ? 1 + (g.coming ?? 0) : "",
    g.checkedInAt ? "Yes" : "",
    g.code,
  ]);
  return [["Guest", "Name", "WhatsApp", "Table or group", "Plus-ones allowed", "Status", "Has invite", "Coming", "People", "Checked in", "Door code"], ...rows]
    .map((r) => r.map(cell).join(","))
    .join("\n");
}


function tile(label: string, value: string, note: string, glow = false): string {
  return `<div class="g-tile${glow ? " glow" : ""}"><span class="g-label">${esc(label)}</span><span class="g-value">${esc(value)}</span>${note ? `<span class="g-note">${esc(note)}</span>` : ""}</div>`;
}

export const GUESTS_CSS = `.part > .guest-now { margin:0 12px 14px; display:grid; gap:12px; }
.guest-tiles { display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; }
.g-tile { display:grid; gap:4px; align-content:start; padding:14px 16px; border:1px solid var(--line); border-radius:12px; background:var(--bg); }
.g-tile.glow { border-color:var(--lime); box-shadow:inset 0 0 0 1px var(--limesoft); }
.g-label { font-size:13px; color:var(--muted); }
.g-value { font:700 26px/1.1 var(--accent); color:var(--text); }
.g-tile.glow .g-value { color:var(--lime); }
.g-note { font-size:13px; color:var(--muted); }
.guest-csv { justify-self:start; font-size:14px; padding:9px 14px; border:1px solid var(--line2); border-radius:10px; text-decoration:none; color:var(--lime); }
.package input[type=color] { width:100%; height:46px; padding:4px; border:1px solid var(--line2); border-radius:10px; background:var(--bg); cursor:pointer; }`;
