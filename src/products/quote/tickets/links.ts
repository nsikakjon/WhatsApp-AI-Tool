import { createHmac, timingSafeEqual } from "node:crypto";

// Signed links for event tickets, so nobody can make up a ticket or find a
// business's door screen:
//   /ticket/<business>.<ticket>.<sig>   what each ticket's QR code holds
//   /door/<business>.<sig>              the door screen that checks tickets in
//   /invite/<business>.<guest>.<sig>    what a guest list invite's QR code holds

const UUID = /^[0-9a-f-]{36}$/;

function sign(secret: string, what: string): string {
  return createHmac("sha256", secret).update(what).digest("base64url").slice(0, 24);
}

function matches(secret: string, what: string, sig: string): boolean {
  const expected = Buffer.from(sign(secret, what));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export interface TicketLinks {
  ticket(businessId: string, ticketId: string): string;
  door(businessId: string): string;
  invite(businessId: string, guestId: string): string;
}

export function createTicketLinks(secret: string, publicUrl: string): TicketLinks {
  const base = publicUrl.replace(/\/+$/, "");
  return {
    ticket: (businessId, ticketId) => `${base}/ticket/${businessId}.${ticketId}.${sign(secret, `ticket:${businessId}:${ticketId}`)}`,
    door: (businessId) => `${base}/door/${businessId}.${sign(secret, `door:${businessId}`)}`,
    invite: (businessId, guestId) => `${base}/invite/${businessId}.${guestId}.${sign(secret, `invite:${businessId}:${guestId}`)}`,
  };
}

export function readTicketToken(secret: string, token: string): { businessId: string; ticketId: string } | null {
  const [businessId, ticketId, sig] = token.split(".");
  if (!businessId || !ticketId || !sig || !UUID.test(businessId) || !UUID.test(ticketId)) return null;
  return matches(secret, `ticket:${businessId}:${ticketId}`, sig) ? { businessId, ticketId } : null;
}

export function readDoorToken(secret: string, token: string): string | null {
  const [businessId, sig] = token.split(".");
  if (!businessId || !sig || !UUID.test(businessId)) return null;
  return matches(secret, `door:${businessId}`, sig) ? businessId : null;
}

export function readInviteToken(secret: string, token: string): { businessId: string; guestId: string } | null {
  const [businessId, guestId, sig] = token.split(".");
  if (!businessId || !guestId || !sig || !UUID.test(businessId) || !UUID.test(guestId)) return null;
  return matches(secret, `invite:${businessId}:${guestId}`, sig) ? { businessId, guestId } : null;
}
