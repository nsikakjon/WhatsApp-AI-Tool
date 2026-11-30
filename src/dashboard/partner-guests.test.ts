import { describe, expect, it } from "vitest";
import { EVENT } from "../products/quote/guests/testing.js";
import type { Guest } from "../products/quote/guests/store.js";
import { guestCsv, guestState, parseEventForm, parsePin, renderGuests } from "./partner-guests.js";

const guest = (n: number, extra: Partial<Guest> = {}): Guest => ({
  id: `g${n}`,
  number: n,
  name: `Guest ${n}`,
  waId: `23480000000${n}`,
  group: "Table 4",
  plusOnes: 1,
  status: "listed",
  code: "4827",
  invitedAt: null,
  rsvp: null,
  coming: null,
  checkedInAt: null,
  weekRemindedAt: null,
  dayRemindedAt: null,
  ...extra,
});

describe("guest list panel", () => {
  it("reads the event form, keeping the package's allowance", () => {
    const form = {
      hosts: "Ekaette & Bassey",
      title: "Traditional and White Wedding",
      event_date: "2026-12-23",
      ceremony_place: "St Mary's Cathedral",
      ceremony_address: "Calabar Road",
      ceremony_time: "10:00",
      colour_main: "#0f3d2e",
      colour_accent: "#d4af37",
      notes: "Children are welcome.\r\nAfter-party from 8pm.",
    };
    const event = parseEventForm(form, 300);
    expect(event).toMatchObject({
      hosts: "Ekaette & Bassey",
      ceremony: { place: "St Mary's Cathedral", address: "Calabar Road", time: "10:00" },
      reception: null,
      notes: "Children are welcome.\nAfter-party from 8pm.",
      guestLimit: 300,
    });
    expect(parseEventForm({ ...form, ceremony_place: "" }, null)).toEqual({ problem: "Add at least one venue." });
    expect(parseEventForm({ ...form, colour_main: "green" }, null)).toEqual({ problem: "Pick the invite's colours with the colour boxes." });
  });

  it("reads a venue's map pin from Google Maps' numbers or a full link", () => {
    expect(parsePin("")).toBeNull();
    expect(parsePin("4.9757, 8.3417")).toEqual({ lat: 4.9757, lng: 8.3417 });
    expect(parsePin("4.9757 8.3417")).toEqual({ lat: 4.9757, lng: 8.3417 });
    expect(parsePin("https://www.google.com/maps/place/Metropolitan+Hall/@4.95,8.32,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d4.9583!4d8.3269")).toEqual({ lat: 4.9583, lng: 8.3269 });
    expect(parsePin("https://maps.google.com/?q=4.9583,8.3269")).toEqual({ lat: 4.9583, lng: 8.3269 });
    expect(parsePin("https://www.google.com/maps/search/?api=1&query=4.9583%2C8.3269")).toEqual({ lat: 4.9583, lng: 8.3269 });
    expect(parsePin("https://maps.app.goo.gl/AbCd123")).toBe("bad");
    expect(parsePin("Calabar")).toBe("bad");
    expect(parsePin("100%, 3")).toBe("bad");
    const form = { hosts: "A & B", title: "Wedding", event_date: "2026-12-23", ceremony_place: "St Mary's", ceremony_pin: "4.9757, 8.3417" };
    expect(parseEventForm(form, null)).toMatchObject({ ceremony: { place: "St Mary's", pin: { lat: 4.9757, lng: 8.3417 } } });
    expect(parseEventForm({ ...form, ceremony_pin: "https://maps.app.goo.gl/x" }, null)).toHaveProperty("problem");
  });

  it("shows the numbers so far and the free first try", () => {
    const panel = {
      event: EVENT,
      guests: [guest(1, { invitedAt: new Date(), rsvp: "yes", coming: 1, checkedInAt: new Date() }), guest(2, { invitedAt: new Date(), rsvp: "no" }), guest(3), guest(4, { status: "asked" })],
      packages: [{ code: "first-try", name: "First try", guests: 100, priceKobo: 0 }, { code: "p300", name: "Up to 300", guests: 300, priceKobo: 5_000_000 }],
    };
    const html = renderGuests(7, panel);
    expect(html).toContain('<span class="g-label">Invites sent</span><span class="g-value">2 / 100</span><span class="g-note">free first try</span>');
    expect(html).toContain('<span class="g-label">Coming</span><span class="g-value">1</span><span class="g-note">2 people</span>');
    expect(html).toContain("1 waiting for the hosts");
    expect(html).toContain('<option value="first-try" selected>First try: 100 invites, free</option>');
    expect(html).toContain("Up to 300: 300 invites, ₦50,000");
    expect(guestState(panel)).toBe("3 on the list · 1 coming");
    // Before the event is saved, only the details form shows.
    expect(renderGuests(7, { event: null, guests: [], packages: [] })).not.toContain("Add guests");
  });

  it("downloads the list with RSVPs", () => {
    const csv = guestCsv([guest(1, { name: "Okon, Jr", rsvp: "yes", coming: 1, invitedAt: new Date() })]);
    expect(csv.split("\n")[1]).toBe('G1,"Okon, Jr",+234800000001,Table 4,1,On the list,Yes,Yes,2,,4827');
  });
});
