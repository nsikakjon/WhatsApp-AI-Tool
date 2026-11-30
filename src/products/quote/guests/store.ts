import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Guest lists in the database (migration 0100): the event's details, one row
// per guest, and the guest list packages (the free first try and jay's paid
// ones, prices in kobo).

export interface Venue {
  place: string;
  address: string | null;
  /** "10:00", or null when not set. */
  time: string | null;
  /** Its map pin, sent to guests as a WhatsApp location. */
  pin?: Pin | null;
}

export interface Pin {
  lat: number;
  lng: number;
}

export interface GuestEvent {
  businessId: string;
  title: string;
  hosts: string;
  /** "2026-12-23" */
  eventDate: string;
  ceremony: Venue | null;
  reception: Venue | null;
  dressCode: string | null;
  colourMain: string | null;
  colourAccent: string | null;
  parking: string | null;
  gifts: string | null;
  contactName: string | null;
  contactPhone: string | null;
  notes: string | null;
  /** How many invites can go out. Null: the free first try's number. */
  guestLimit: number | null;
}

export type GuestEventInput = Omit<GuestEvent, "businessId">;

export type GuestStatus = "listed" | "asked" | "declined";

export interface Guest {
  id: string;
  /** Shown as G1042. */
  number: number;
  name: string;
  waId: string | null;
  group: string | null;
  plusOnes: number;
  status: GuestStatus;
  code: string;
  invitedAt: Date | null;
  rsvp: "yes" | "no" | null;
  /** How many of their plus-ones are coming. */
  coming: number | null;
  checkedInAt: Date | null;
  weekRemindedAt: Date | null;
  dayRemindedAt: Date | null;
}

export interface GuestInput {
  name: string;
  waId: string;
  group: string | null;
  plusOnes: number;
}

export interface GuestPackage {
  code: string;
  name: string;
  guests: number;
  priceKobo: number;
}

export interface GuestStore {
  event(): Promise<GuestEvent | null>;
  saveEvent(event: GuestEventInput): Promise<void>;
  /** Active packages, the free first try first. */
  packages(): Promise<GuestPackage[]>;
  all(): Promise<Guest[]>;
  guest(id: string): Promise<Guest | null>;
  byWaId(waId: string): Promise<Guest | null>;
  byNumber(number: number): Promise<Guest | null>;
  /** The guest with this number and 4-digit code, for the door typing it in. */
  findByCode(number: number, code: string): Promise<Guest | null>;
  /** Adds new guests and updates the name, group and plus-ones of ones already on the list (matched by number). */
  add(list: GuestInput[]): Promise<{ added: number; updated: number }>;
  /** Someone not on the list who messaged: saved as waiting for the hosts. */
  ask(waId: string, name: string): Promise<Guest>;
  setStatus(id: string, status: "listed" | "declined"): Promise<Guest | null>;
  /** Marks the invite as sent. False when it already was, so it goes once. */
  markInvited(id: string): Promise<boolean>;
  rsvp(id: string, answer: "yes" | "no", coming: number): Promise<Guest | null>;
  /** Lets an invite in. Null when it was already in, so a second scan does nothing. */
  checkIn(id: string): Promise<Guest | null>;
  /** Marks a reminder as sent. False when another run already did. */
  claimReminder(id: string, which: "week" | "day"): Promise<boolean>;
}

type Row = {
  id: string;
  number: number | string;
  name: string;
  wa_id: string | null;
  group_name: string | null;
  plus_ones: number;
  status: GuestStatus;
  code: string;
  invited_at: string | null;
  rsvp: "yes" | "no" | null;
  coming: number | null;
  checked_in_at: string | null;
  week_reminded_at: string | null;
  day_reminded_at: string | null;
};

const date = (s: string | null) => (s ? new Date(s) : null);

function toGuest(r: Row): Guest {
  return {
    id: r.id,
    number: Number(r.number),
    name: r.name,
    waId: r.wa_id,
    group: r.group_name,
    plusOnes: r.plus_ones,
    status: r.status,
    code: r.code,
    invitedAt: date(r.invited_at),
    rsvp: r.rsvp,
    coming: r.coming,
    checkedInAt: date(r.checked_in_at),
    weekRemindedAt: date(r.week_reminded_at),
    dayRemindedAt: date(r.day_reminded_at),
  };
}

const newCode = () => String(randomInt(0, 10_000)).padStart(4, "0");
const time = (t: unknown) => (t ? String(t).slice(0, 5) : null);
const venue = (place: unknown, address: unknown, at: unknown, lat: unknown, lng: unknown): Venue | null =>
  place
    ? { place: String(place), address: (address as string | null) ?? null, time: time(at), pin: lat != null && lng != null ? { lat: Number(lat), lng: Number(lng) } : null }
    : null;

export function createSupabaseGuestStore(db: SupabaseClient, businessId: string): GuestStore {
  const fail = (what: string, error: { message: string }) => new Error(`${what} failed: ${error.message}`);
  const guests = () => db.from("quote_guests").select("*").eq("business_id", businessId);
  const one = async (query: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string) => {
    const { data, error } = await query;
    if (error) throw fail(what, error);
    const row = ((data ?? []) as Row[])[0];
    return row ? toGuest(row) : null;
  };
  const change = (id: string, values: Record<string, unknown>) =>
    db.from("quote_guests").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id).eq("business_id", businessId);

  const store: GuestStore = {
    async event() {
      const { data, error } = await db.from("quote_guest_events").select("*").eq("business_id", businessId).maybeSingle();
      if (error) throw fail("guest event", error);
      if (!data) return null;
      return {
        businessId,
        title: data.title,
        hosts: data.hosts,
        eventDate: data.event_date,
        ceremony: venue(data.ceremony_place, data.ceremony_address, data.ceremony_time, data.ceremony_lat, data.ceremony_lng),
        reception: venue(data.reception_place, data.reception_address, data.reception_time, data.reception_lat, data.reception_lng),
        dressCode: data.dress_code ?? null,
        colourMain: data.colour_main ?? null,
        colourAccent: data.colour_accent ?? null,
        parking: data.parking ?? null,
        gifts: data.gifts ?? null,
        contactName: data.contact_name ?? null,
        contactPhone: data.contact_phone ?? null,
        notes: data.notes ?? null,
        guestLimit: data.guest_limit ?? null,
      };
    },

    async saveEvent(e) {
      const { error } = await db.from("quote_guest_events").upsert(
        {
          business_id: businessId,
          title: e.title,
          hosts: e.hosts,
          event_date: e.eventDate,
          ceremony_place: e.ceremony?.place ?? null,
          ceremony_address: e.ceremony?.address ?? null,
          ceremony_time: e.ceremony?.time ?? null,
          ceremony_lat: e.ceremony?.pin?.lat ?? null,
          ceremony_lng: e.ceremony?.pin?.lng ?? null,
          reception_place: e.reception?.place ?? null,
          reception_address: e.reception?.address ?? null,
          reception_time: e.reception?.time ?? null,
          reception_lat: e.reception?.pin?.lat ?? null,
          reception_lng: e.reception?.pin?.lng ?? null,
          dress_code: e.dressCode,
          colour_main: e.colourMain,
          colour_accent: e.colourAccent,
          parking: e.parking,
          gifts: e.gifts,
          contact_name: e.contactName,
          contact_phone: e.contactPhone,
          notes: e.notes,
          guest_limit: e.guestLimit,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id" },
      );
      if (error) throw fail("save guest event", error);
    },

    async packages() {
      const { data, error } = await db.from("guest_list_packages").select("code, name, guests, price_kobo").eq("active", true).order("sort_order").order("price_kobo");
      if (error) throw fail("guest list packages", error);
      return (data ?? []).map((p) => ({ code: p.code as string, name: p.name as string, guests: Number(p.guests), priceKobo: Number(p.price_kobo) }));
    },

    async all() {
      const { data, error } = await guests().order("number").limit(5000);
      if (error) throw fail("guests", error);
      return ((data ?? []) as Row[]).map(toGuest);
    },

    guest: (id) => one(guests().eq("id", id).limit(1), "guest"),
    byWaId: (waId) => one(guests().eq("wa_id", waId).limit(1), "guest by number"),
    byNumber: (number) => one(guests().eq("number", number).limit(1), "guest by G number"),
    findByCode: (number, code) => one(guests().eq("number", number).eq("code", code).limit(1), "guest by code"),

    async add(list) {
      if (!list.length) return { added: 0, updated: 0 };
      const { data, error } = await db.from("quote_guests").select("id, wa_id").eq("business_id", businessId).in("wa_id", list.map((g) => g.waId));
      if (error) throw fail("guest list check", error);
      const known = new Map((data ?? []).map((r) => [r.wa_id as string, r.id as string]));
      const fresh = list.filter((g) => !known.has(g.waId));
      if (fresh.length) {
        const { error: insertError } = await db.from("quote_guests").insert(
          fresh.map((g) => ({ business_id: businessId, name: g.name, wa_id: g.waId, group_name: g.group, plus_ones: g.plusOnes, code: newCode() })),
        );
        if (insertError) throw fail("add guests", insertError);
      }
      let updated = 0;
      for (const g of list) {
        const id = known.get(g.waId);
        if (!id) continue;
        // Someone who asked to come and is now on the list counts as approved.
        const { error: updateError } = await change(id, { name: g.name, group_name: g.group, plus_ones: g.plusOnes, status: "listed" });
        if (updateError) throw fail("update guest", updateError);
        updated++;
      }
      return { added: fresh.length, updated };
    },

    async ask(waId, name) {
      const { data, error } = await db
        .from("quote_guests")
        .upsert({ business_id: businessId, wa_id: waId, name: name.slice(0, 80) || "Guest", status: "asked", code: newCode() }, { onConflict: "business_id,wa_id", ignoreDuplicates: true })
        .select("*");
      if (error) throw fail("ask to join", error);
      const row = ((data ?? []) as Row[])[0];
      return row ? toGuest(row) : (await store.byWaId(waId))!;
    },

    setStatus: (id, status) => one(change(id, { status }).select("*"), "guest status"),

    async markInvited(id) {
      const { data, error } = await change(id, { invited_at: new Date().toISOString() }).is("invited_at", null).select("id");
      if (error) throw fail("mark invited", error);
      return (data ?? []).length > 0;
    },

    rsvp: (id, answer, coming) => one(change(id, { rsvp: answer, coming, rsvp_at: new Date().toISOString() }).select("*"), "rsvp"),

    checkIn: (id) => one(change(id, { checked_in_at: new Date().toISOString() }).is("checked_in_at", null).select("*"), "guest check-in"),

    async claimReminder(id, which) {
      const column = which === "week" ? "week_reminded_at" : "day_reminded_at";
      const { data, error } = await change(id, { [column]: new Date().toISOString() }).is(column, null).select("id");
      if (error) throw fail("claim guest reminder", error);
      return (data ?? []).length > 0;
    },
  };
  return store;
}

/** The businesses with a guest list event between these days (inclusive), for the reminders. */
export async function guestEventsBetween(db: SupabaseClient, from: string, to: string): Promise<string[]> {
  const { data, error } = await db.from("quote_guest_events").select("business_id").gte("event_date", from).lte("event_date", to);
  if (error) throw new Error(`guest events failed: ${error.message}`);
  return (data ?? []).map((r) => r.business_id as string);
}
