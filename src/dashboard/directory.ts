import type { SupabaseClient } from "@supabase/supabase-js";
import { categoryName, showable } from "../products/quote/directory.js";
import { phoneDigits } from "../products/quote/listing-signup.js";
import { lagosDate, notice, SUPPORT_CSS } from "./flyer-support.js";
import { esc, pageShell } from "./page.js";

// The shop directory at /dashboard/directory (QUOTE_DIRECTORY, migration 0108):
// every business that chose to be listed, with a Hide button for spam, a fake
// business or a complaint (the owner can't undo it, and their own choice is
// kept), and how many listed themselves this week and where they came from.
//
// "Make business of the week" puts one card at the top of the directory for
// 7 days (migration 0109); picking another replaces it.
//
// Below it, the do-not-contact list: anyone who asked never to hear from
// yarnOga again. Check a number or email before any outreach, and add
// whoever says STOP, says no, or asks for their listing to come down.

export interface AdminListing {
  id: string;
  name: string;
  slug: string | null;
  category: string | null;
  area: string | null;
  city: string | null;
  listed: boolean;
  hidden: boolean;
  /** On the public page now: listed, not hidden, and complete. */
  showing: boolean;
  listedAt: Date | null;
  /** Business of the week until then, or null. */
  featuredUntil: Date | null;
}

export interface DoNotContact {
  contact: string;
  name: string | null;
  note: string | null;
  createdAt: Date;
}

export interface DirectoryAdmin {
  listings(): Promise<AdminListing[]>;
  setHidden(businessId: string, hidden: boolean): Promise<void>;
  /** Makes this the only business of the week until then; null stops it. */
  setFeatured(businessId: string, until: Date | null): Promise<void>;
  /** Where this week's "List my business" chats came from, and how many finished. */
  sources(since: Date): Promise<Array<{ source: string; started: number; finished: number }>>;
  doNotContact(): Promise<DoNotContact[]>;
  addDoNotContact(row: { contact: string; name: string | null; note: string | null }): Promise<void>;
  removeDoNotContact(contact: string): Promise<void>;
}

/** An email in lower case, or a phone number as digits only. Null when it's neither. */
export function contactKey(typed: string): string | null {
  const t = typed.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return t.toLowerCase();
  return phoneDigits(t);
}

const NAV = `<a href="/dashboard">Back to analytics</a><a href="/dashboard/shops">Find a shop</a>`;

export function renderDirectoryAdmin(
  data: { listings: AdminListing[]; sources: Array<{ source: string; started: number; finished: number }>; dnc: DoNotContact[] } | "error",
  opts: { now: Date; link: string; check?: string; saved?: string; problem?: string },
): string {
  if (data === "error") {
    return pageShell({
      title: "Directory",
      crumb: "Shop directory",
      heading: "<b>Directory</b>",
      nav: NAV,
      body: `<p class="problem">Couldn't read the directory just now. If migration 0108 hasn't been run in Supabase yet, run it first.</p>`,
      css: SUPPORT_CSS,
    });
  }
  const week = opts.now.getTime() - 7 * 86_400_000;
  const showing = data.listings.filter((l) => l.showing);
  const newThisWeek = data.listings.filter((l) => l.listed && l.listedAt && l.listedAt.getTime() >= week);
  const hidden = data.listings.filter((l) => l.hidden);
  const waiting = data.listings.filter((l) => l.listed && !l.hidden && !l.showing);

  const starred = (l: AdminListing) => Boolean(l.featuredUntil && l.featuredUntil > opts.now);
  const button = (l: AdminListing, action: string, label: string) =>
    `<form method="post" action="/dashboard/directory/${encodeURIComponent(l.id)}/${action}"><button class="small-button" type="submit">${label}</button></form>`;
  const row = (l: AdminListing) => `<tr><td>${l.slug ? `<a href="/shop/${esc(l.slug)}" target="_blank" rel="noopener">${esc(l.name)}</a>` : esc(l.name)}<span class="small">${esc(
    [categoryName(l.category), [l.area, l.city].filter(Boolean).join(", ")].filter(Boolean).join(" · "),
  )}</span></td><td>${l.hidden ? "Hidden by you" : l.showing ? (starred(l) ? "<b>Business of the week</b>" : "Showing") : l.listed ? "Not showing yet" : "Owner took it off"}${
    starred(l) ? `<span class="small">Until ${esc(lagosDate(l.featuredUntil!))}</span>` : l.listedAt ? `<span class="small">Listed ${esc(lagosDate(l.listedAt))}</span>` : ""
  }</td><td><div class="actions">${l.showing ? (starred(l) ? button(l, "unfeature", "Stop") : button(l, "feature", "Make business of the week")) : ""}${button(l, l.hidden ? "show" : "hide", l.hidden ? "Show again" : "Hide")}</div></td></tr>`;

  const checkKey = opts.check ? contactKey(opts.check) : null;
  const checkResult = opts.check
    ? !checkKey
      ? `<p class="problem">That isn't an email address or a phone number.</p>`
      : data.dnc.some((d) => d.contact === checkKey)
        ? `<p class="problem" role="alert"><b>Don't contact ${esc(opts.check)}.</b> They asked us not to.</p>`
        : `<p class="saved" role="status">${esc(opts.check)} isn't on the list. Keep it personal, and give them an easy way to say no.</p>`
    : "";

  const body = `${notice({ saved: opts.saved, problem: opts.problem })}
<div class="tiles glance">
<div class="tile glow"><div class="label">On the directory now</div><div class="value">${showing.length}</div><div class="note"><a href="${esc(opts.link)}" target="_blank" rel="noopener">Open the page</a></div></div>
<div class="tile"><div class="label">Listed this week</div><div class="value">${newThisWeek.length}</div><div class="note">Last 7 days</div></div>
<div class="tile"><div class="label">Hidden by you</div><div class="value">${hidden.length}</div><div class="note">${waiting.length} more listed but missing a number or details</div></div>
</div>

<section id="sources"><h2>"List my business" this week</h2>${
    data.sources.length
      ? `<div class="scroll"><table class="plans"><thead><tr><th>Came from</th><th>Started</th><th>Finished</th></tr></thead><tbody>${data.sources
          .map((s) => `<tr><td>${esc(s.source)}</td><td>${s.started}</td><td>${s.finished}</td></tr>`)
          .join("")}</tbody></table></div><p class="intro small">"Came from" is whatever followed "List my business" in the first message: <code>shops</code> from the directory page, or the code on a poster or ad.</p>`
      : `<p class="intro">Nobody started "List my business" in the last 7 days.</p>`
  }</section>

<section id="listings"><h2>Listings</h2>${
    data.listings.length
      ? `<div class="scroll"><table class="plans wide"><thead><tr><th>Business</th><th>Status</th><th></th></tr></thead><tbody>${data.listings.map(row).join("")}</tbody></table></div>`
      : `<p class="intro">No business has listed itself yet.</p>`
  }<p class="intro small">Business of the week puts one card at the top of the directory for 7 days; picking another replaces it. Tell the owner, and share their card on yarnOga's status and socials. Hide takes a card off the page straight away. The owner isn't messaged, and "list me" won't bring it back until you show it again.</p></section>

<section id="dnc"><h2>Do not contact</h2>
<p class="intro">Before you or anyone selling yarnOga emails, calls, messages or visits a business, check them here. Add anyone who replies STOP, says no thanks, or asks for their listing to come down. They're never contacted again.</p>
<form class="entry search" method="get" action="/dashboard/directory#dnc">
<label class="wide">Check an email or phone number<input name="check" value="${esc(opts.check ?? "")}" placeholder="hello@shop.com or 0803 123 4567" autocomplete="off" required></label>
<button type="submit">Check</button>
</form>
${checkResult}
<form class="entry" method="post" action="/dashboard/directory/dnc">
<label>Email or phone number<input name="contact" required maxlength="120" placeholder="hello@shop.com or 0803 123 4567"></label>
<label>Business or person <span class="small">(optional)</span><input name="name" maxlength="120"></label>
<label class="wide">Note <span class="small">(optional: how they asked)</span><input name="note" maxlength="200" placeholder="Replied STOP to the intro email, 8 Dec"></label>
<button type="submit">Add to the list</button>
</form>
${
  data.dnc.length
    ? `<div class="scroll"><table class="plans wide"><thead><tr><th>Contact</th><th>Note</th><th></th></tr></thead><tbody>${data.dnc
        .map(
          (d) =>
            `<tr><td>${esc(d.contact)}${d.name ? `<span class="small">${esc(d.name)}</span>` : ""}</td><td>${esc(d.note ?? "")}<span class="small">Added ${esc(lagosDate(d.createdAt))}</span></td><td><form method="post" action="/dashboard/directory/dnc/remove"><input type="hidden" name="contact" value="${esc(d.contact)}"><button class="small-button" type="submit">Remove</button></form></td></tr>`,
        )
        .join("")}</tbody></table></div>`
    : `<p class="intro">Nobody is on the list yet.</p>`
}</section>
<footer>Only you can see this page.</footer>`;

  return pageShell({
    title: "Directory",
    crumb: "Shop directory",
    heading: "<b>Directory</b>",
    badge: "Changes apply within a minute",
    nav: NAV,
    body,
    css: `${SUPPORT_CSS}
td .small { display:block; }
.small-button { padding:6px 12px; font-size:13px; }
#dnc .entry { margin-top:12px; }
.actions { display:flex; gap:6px; flex-wrap:wrap; }`,
  });
}

export function createSupabaseDirectoryAdmin(db: SupabaseClient): DirectoryAdmin {
  return {
    async listings() {
      const { data, error } = await db
        .from("quote_businesses")
        .select("*")
        .or("directory_listed.eq.true,directory_hidden.eq.true,directory_listed_at.not.is.null")
        .order("directory_listed_at", { ascending: false, nullsFirst: false })
        .limit(2000);
      if (error) throw new Error(`reading directory listings failed: ${error.message}`);
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        slug: (r.shop_slug as string | null) ?? null,
        category: (r.directory_category as string | null) ?? null,
        area: (r.directory_area as string | null) ?? null,
        city: (r.directory_city as string | null) ?? null,
        listed: Boolean(r.directory_listed),
        hidden: Boolean(r.directory_hidden),
        showing: showable(r),
        listedAt: r.directory_listed_at ? new Date(String(r.directory_listed_at)) : null,
        featuredUntil: r.directory_featured_until ? new Date(String(r.directory_featured_until)) : null,
      }));
    },
    async setHidden(businessId, hidden) {
      const { error } = await db.from("quote_businesses").update({ directory_hidden: hidden }).eq("id", businessId);
      if (error) throw new Error(`hiding the listing failed: ${error.message}`);
    },
    async setFeatured(businessId, until) {
      if (until) {
        const { error: clear } = await db.from("quote_businesses").update({ directory_featured_until: null }).not("directory_featured_until", "is", null).neq("id", businessId);
        if (clear) throw new Error(`clearing business of the week failed: ${clear.message}`);
      }
      const { error } = await db.from("quote_businesses").update({ directory_featured_until: until?.toISOString() ?? null }).eq("id", businessId);
      if (error) throw new Error(`setting business of the week failed: ${error.message}`);
    },
    async sources(since) {
      const { data, error } = await db.from("directory_signups").select("source, finished_at").gte("started_at", since.toISOString()).limit(5000);
      if (error) throw new Error(`reading listing sign-ups failed: ${error.message}`);
      const by = new Map<string, { started: number; finished: number }>();
      for (const r of data ?? []) {
        const key = (r.source as string | null) || "(nothing typed after it)";
        const s = by.get(key) ?? { started: 0, finished: 0 };
        s.started++;
        if (r.finished_at) s.finished++;
        by.set(key, s);
      }
      return [...by.entries()].map(([source, s]) => ({ source, ...s })).sort((a, b) => b.started - a.started);
    },
    async doNotContact() {
      const { data, error } = await db.from("outreach_do_not_contact").select("*").order("created_at", { ascending: false }).limit(5000);
      if (error) throw new Error(`reading the do-not-contact list failed: ${error.message}`);
      return (data ?? []).map((r) => ({ contact: String(r.contact), name: r.name ?? null, note: r.note ?? null, createdAt: new Date(String(r.created_at)) }));
    },
    async addDoNotContact(row) {
      const { error } = await db.from("outreach_do_not_contact").upsert(row, { onConflict: "contact" });
      if (error) throw new Error(`adding to the do-not-contact list failed: ${error.message}`);
    },
    async removeDoNotContact(contact) {
      const { error } = await db.from("outreach_do_not_contact").delete().eq("contact", contact);
      if (error) throw new Error(`removing from the do-not-contact list failed: ${error.message}`);
    },
  };
}
