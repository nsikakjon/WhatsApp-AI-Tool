// Shared by the guest list tests: guests kept in memory, shaped like the Supabase tables.
import type { Guest, GuestEvent, GuestPackage, GuestStore } from "./store.js";

export const EVENT: GuestEvent = {
  businessId: "00000000-0000-0000-0000-000000000003",
  title: "Traditional and White Wedding",
  hosts: "Ekaette & Bassey",
  eventDate: "2026-12-23",
  ceremony: { place: "St Mary's Cathedral", address: "Calabar Road, Calabar", time: "10:00", pin: { lat: 4.9757, lng: 8.3417 } },
  reception: { place: "Metropolitan Hall", address: "Marian Road, Calabar", time: "14:00" },
  dressCode: "Emerald green and gold",
  colourMain: "#0f3d2e",
  colourAccent: "#d4af37",
  parking: "Free parking behind the hall.",
  gifts: null,
  contactName: "Ime",
  contactPhone: "0803 000 1111",
  notes: null,
  guestLimit: null,
};

export function memoryGuests(event: GuestEvent | null = EVENT, packages: GuestPackage[] = [{ code: "first-try", name: "First try", guests: 100, priceKobo: 0 }]) {
  const guests: Guest[] = [];
  let next = 1;
  let current = event;
  const find = (id: string) => guests.find((g) => g.id === id) ?? null;
  const copy = (g: Guest | null) => (g ? { ...g } : null);

  const store: GuestStore = {
    event: async () => current,
    async saveEvent(e) {
      current = { ...e, businessId: EVENT.businessId };
    },
    packages: async () => packages,
    all: async () => guests.map((g) => ({ ...g })),
    guest: async (id) => copy(find(id)),
    byWaId: async (waId) => copy(guests.find((g) => g.waId === waId) ?? null),
    byNumber: async (n) => copy(guests.find((g) => g.number === n) ?? null),
    findByCode: async (n, code) => copy(guests.find((g) => g.number === n && g.code === code) ?? null),
    async add(list) {
      let added = 0;
      let updated = 0;
      for (const input of list) {
        const known = guests.find((g) => g.waId === input.waId);
        if (known) {
          Object.assign(known, { name: input.name, group: input.group, plusOnes: input.plusOnes, status: "listed" });
          updated++;
          continue;
        }
        guests.push(blank({ ...input, number: next++ }));
        added++;
      }
      return { added, updated };
    },
    async ask(waId, name) {
      const known = guests.find((g) => g.waId === waId);
      if (known) return { ...known };
      const g = blank({ name, waId, group: null, plusOnes: 0, number: next++, status: "asked" });
      guests.push(g);
      return { ...g };
    },
    async setStatus(id, status) {
      const g = find(id);
      if (g) g.status = status;
      return copy(g);
    },
    async markInvited(id) {
      const g = find(id);
      if (!g || g.invitedAt) return false;
      g.invitedAt = new Date("2026-12-01T10:00:00Z");
      return true;
    },
    async rsvp(id, answer, coming) {
      const g = find(id);
      if (g) Object.assign(g, { rsvp: answer, coming });
      return copy(g);
    },
    async checkIn(id) {
      const g = find(id);
      if (!g || g.checkedInAt) return null;
      g.checkedInAt = new Date("2026-12-23T10:05:00Z");
      return { ...g };
    },
    async claimReminder(id, which) {
      const g = find(id);
      const key = which === "week" ? "weekRemindedAt" : "dayRemindedAt";
      if (!g || g[key]) return false;
      g[key] = new Date();
      return true;
    },
  };
  return { store, guests };
}

function blank(g: Pick<Guest, "name" | "waId" | "group" | "plusOnes" | "number"> & Partial<Guest>): Guest {
  return {
    id: `00000000-0000-0000-0000-${String(g.number).padStart(12, "0")}`,
    status: "listed",
    code: String(1000 + g.number),
    invitedAt: null,
    rsvp: null,
    coming: null,
    checkedInAt: null,
    weekRemindedAt: null,
    dayRemindedAt: null,
    ...g,
  };
}
