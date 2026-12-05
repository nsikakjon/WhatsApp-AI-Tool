import type { SupabaseClient } from "@supabase/supabase-js";
import { planLapsed } from "../products/quote/plan.js";
import { DEFAULT_BUSINESS_ID } from "../products/quote/store.js";
import { endOfLagosDay, lagosDate, lagosDateInput, notice, numberQuery, showNumber, SUPPORT_CSS } from "./flyer-support.js";
import { esc, pageShell } from "./page.js";

// Quote bot shops at /dashboard/shops: find a shop by its name or a WhatsApp
// number, then change its plan and last day (free Pro for a partner, or a plan
// paid by bank transfer), switch the 2.5% pay-link fee off or on, and switch
// the shop off or on. The main number's plan is QUOTE_PLAN, and a branch is on
// its main shop's plan, so neither is changed here.

export interface Shop {
  id: string;
  name: string;
  planCode: string | null;
  paidUntil: Date | null;
  graceUntil: Date | null;
  noFee: boolean;
  active: boolean;
  ownerWaId: string | null;
  whatsappNumber: string | null;
  /** True once the shop's own WhatsApp number is connected. */
  connected: boolean;
  branchOf: string | null;
  createdAt: Date;
}

export interface ShopPlanOption {
  code: string;
  name: string;
}

export interface ShopChanges {
  /** Left out for the main number and branches, whose plan is set elsewhere. */
  plan?: { code: string; until: Date | null };
  noFee: boolean;
  active: boolean;
}

export interface ShopStore {
  search(query: string): Promise<Shop[]>;
  /** Shops on a paid plan that hasn't run out, for the page before a search. */
  paying(): Promise<Shop[]>;
  shop(id: string): Promise<Shop | null>;
  plans(): Promise<ShopPlanOption[]>;
  save(id: string, changes: ShopChanges): Promise<void>;
}

type Form = Record<string, unknown>;
const text = (form: Form, name: string) => (typeof form[name] === "string" ? (form[name] as string).trim() : "");

export function planIsFixed(shop: Shop): boolean {
  return shop.id === DEFAULT_BUSINESS_ID || Boolean(shop.branchOf);
}

export function parseShopChanges(form: Form, plans: ShopPlanOption[], shop: Shop, now: Date): ShopChanges | { problem: string } {
  const active = form.active === "on";
  if (active && !shop.active && !shop.connected) return { problem: `${shop.name} can't be switched on until its WhatsApp number is connected.` };
  const base = { noFee: form.no_fee === "on", active };
  if (planIsFixed(shop)) return base;
  const plan = plans.find((p) => p.code === text(form, "plan"));
  if (!plan) return { problem: "Pick a plan." };
  const until = text(form, "until");
  if (plan.code === "free" || !until) return { ...base, plan: { code: plan.code, until: null } };
  const end = endOfLagosDay(until);
  if (!end) return { problem: "Pick the last day of the plan, or leave the date empty for no end date." };
  if (end <= now) return { problem: "That date has already passed. Pick a later one, or leave it empty for no end date." };
  return { ...base, plan: { code: plan.code, until: end } };
}

/** "Pro until 3 Jan 2027", "Pro, no end date", "Free (Pro ended 1 Dec 2026)". */
export function shopPlanStatus(s: Shop, plans: ShopPlanOption[], now: Date): string {
  const name = (code: string) => plans.find((p) => p.code === code)?.name ?? code;
  if (s.id === DEFAULT_BUSINESS_ID) return "Set by QUOTE_PLAN on Railway";
  if (s.branchOf) return "Same plan as its main shop";
  if (!s.planCode || s.planCode === "free") return "Free";
  if (planLapsed({ plan_paid_until: s.paidUntil?.toISOString(), plan_grace_until: s.graceUntil?.toISOString() }, now)) {
    return `Free (${name(s.planCode)} ended ${lagosDate(s.paidUntil!)})`;
  }
  if (!s.paidUntil) return `${name(s.planCode)}, no end date`;
  const grace = s.graceUntil && s.graceUntil > s.paidUntil && s.paidUntil <= now ? `, in grace until ${lagosDate(s.graceUntil)}` : "";
  return `${name(s.planCode)} until ${lagosDate(s.paidUntil)}${grace}`;
}

function shopCard(s: Shop, plans: ShopPlanOption[], now: Date): string {
  const number = s.whatsappNumber ?? s.ownerWaId;
  return `<a class="tool" href="/dashboard/shops/${encodeURIComponent(s.id)}"><b>${esc(s.name)}${s.active ? "" : ' <span class="flag">Off</span>'}</b>
<span>${esc(shopPlanStatus(s, plans, now))}</span>
<span>${number ? esc(showNumber(number)) : "No number yet"}</span></a>`;
}

const NAV_BACK = `<a href="/dashboard">Back to analytics</a><a href="/dashboard/shops">Find a shop</a>`;

export function renderShopSearch(
  query: string,
  found: Shop[] | "error",
  plans: ShopPlanOption[],
  now: Date,
  problem?: string,
): string {
  const cards = (list: Shop[]) => `<div class="tools">${list.map((s) => shopCard(s, plans, now)).join("")}</div>`;
  let results: string;
  if (found === "error") results = `<p class="problem">Couldn't search the database just now. Please try again in a minute.</p>`;
  else if (query) {
    results = `<section id="results"><h2>Shops</h2>${
      found.length ? cards(found) : `<p class="intro">No shops found for "${esc(query)}". Try the last 7 digits of the number, or part of the shop's name.</p>`
    }</section>`;
  } else {
    results = `<section id="results"><h2>On a paid plan now</h2>${found.length ? cards(found) : `<p class="intro">No shop is on a paid plan right now.</p>`}</section>`;
  }
  return pageShell({
    title: "Shops",
    crumb: "Quote bot shops",
    heading: "<b>Shops</b>",
    badge: "Changes apply straight away",
    nav: NAV_BACK,
    body: `${problem ? notice({ problem }) : ""}<p class="intro lead">Find a quote bot shop by its name, the owner's WhatsApp number or the shop's own number. Then change its plan, its pay-link fee, or switch it off.</p>
<form class="entry search" method="get" action="/dashboard/shops">
<label class="wide">Shop name or phone number<input name="q" value="${esc(query)}" placeholder="Maxxi Consult or 0803 123 4567" autocomplete="off" required></label>
<button type="submit">Find</button>
</form>
${results}
<footer>Only you can see this page. The shop isn't messaged when you change something here.</footer>`,
    css: SUPPORT_CSS,
  });
}

export function renderShop(shop: Shop, plans: ShopPlanOption[], now: Date, n: { saved?: string; problem?: string }): string {
  const lapsed = planLapsed({ plan_paid_until: shop.paidUntil?.toISOString(), plan_grace_until: shop.graceUntil?.toISOString() }, now);
  const current = !shop.planCode || lapsed ? "free" : shop.planCode;
  const options = plans.map((p) => `<option value="${esc(p.code)}"${p.code === current ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  const untilValue = current !== "free" && shop.paidUntil ? lagosDateInput(shop.paidUntil) : "";
  const planFixed = planIsFixed(shop);
  const number = shop.whatsappNumber ?? null;

  const form = `<form class="entry" method="post" action="/dashboard/shops/${encodeURIComponent(shop.id)}">
${
  planFixed
    ? `<p class="intro wide">${
        shop.branchOf
          ? `This is a branch, so it's on its main shop's plan. <a href="/dashboard/shops/${encodeURIComponent(shop.branchOf)}">Open the main shop</a> to change it.`
          : "The main number's plan is set by QUOTE_PLAN on Railway, so it isn't changed here."
      }</p>`
    : `<label>Plan<select name="plan">${options}</select></label>
<label>Last day<input type="date" name="until" value="${untilValue}"><span class="small">Empty = no end date, for a free or partner plan. Ignored for Free.</span></label>`
}
<label class="tick wide"><input type="checkbox" name="no_fee"${shop.noFee ? " checked" : ""}> No 2.5% fee on this shop's pay links</label>
<label class="tick wide"><input type="checkbox" name="active"${shop.active ? " checked" : ""}${shop.connected || shop.active ? "" : " disabled"}> Shop switched on${
    shop.connected ? "" : '<span class="small">Its WhatsApp number isn\'t connected yet, so it switches on by itself once it is.</span>'
  }</label>
<button type="submit">Save</button>
</form>`;

  const body = `${notice(n)}
<div class="tiles glance">
<div class="tile glow"><div class="label">Plan now</div><div class="value">${esc(plans.find((p) => p.code === current)?.name ?? current)}</div><div class="note">${esc(
    shopPlanStatus(shop, plans, now),
  )}</div></div>
<div class="tile"><div class="label">Shop number</div><div class="value">${number ? esc(showNumber(number)) : "None yet"}</div><div class="note">${
    shop.connected ? "Connected" : "Not connected"
  }</div></div>
<div class="tile"><div class="label">Owner</div><div class="value">${shop.ownerWaId ? esc(showNumber(shop.ownerWaId)) : "Unknown"}</div><div class="note">Signed up ${esc(
    lagosDate(shop.createdAt),
  )}</div></div>
</div>

<section id="plan"><h2>Plan and settings</h2>
<p class="intro">Use this to give a shop a free plan, to put it on a plan after a bank transfer, or to fix a plan. A plan with a last day gets the usual renewal reminders and goes back to Free when it ends. Paying through WhatsApp afterwards still works and adds on from today.</p>
${form}</section>
<footer>Changes are applied the moment you save them.</footer>`;

  return pageShell({
    title: `${shop.name} · Shops`,
    crumb: "Quote bot shops",
    heading: esc(shop.name),
    badge: "Changes apply straight away",
    nav: NAV_BACK,
    body,
    css: `${SUPPORT_CSS}
.entry .tick { display:flex; flex-wrap:wrap; gap:8px; align-items:flex-start; color:var(--text); grid-column:1/-1; }
.entry .tick .small { flex-basis:100%; padding-left:26px; }
.entry .intro.wide { grid-column:1/-1; margin:0; }`,
  });
}

interface ShopRow {
  id: string;
  name: string;
  plan_code: string | null;
  plan_paid_until: string | null;
  plan_grace_until: string | null;
  no_fee: boolean | null;
  active: boolean;
  owner_wa_id: string | null;
  whatsapp_number: string | null;
  phone_number_id: string | null;
  branch_of: string | null;
  created_at: string;
}

const SHOP_COLUMNS =
  "id, name, plan_code, plan_paid_until, plan_grace_until, no_fee, active, owner_wa_id, whatsapp_number, phone_number_id, branch_of, created_at";

function toShop(r: ShopRow): Shop {
  return {
    id: r.id,
    name: r.name,
    planCode: r.plan_code,
    paidUntil: r.plan_paid_until ? new Date(r.plan_paid_until) : null,
    graceUntil: r.plan_grace_until ? new Date(r.plan_grace_until) : null,
    noFee: Boolean(r.no_fee),
    active: r.active,
    ownerWaId: r.owner_wa_id,
    whatsappNumber: r.whatsapp_number,
    connected: Boolean(r.phone_number_id),
    branchOf: r.branch_of,
    createdAt: new Date(r.created_at),
  };
}

export function createSupabaseShopStore(db: SupabaseClient): ShopStore {
  const fail = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what} failed: ${error.message}`);
  };
  const shops = () => db.from("quote_businesses").select(SHOP_COLUMNS);

  return {
    async search(query) {
      const digits = numberQuery(query);
      const { data, error } = digits
        ? await shops().or(`owner_wa_id.like.%${digits}%,whatsapp_number.like.%${digits}%`).order("name").limit(20)
        : await shops().ilike("name", `%${query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`).order("name").limit(20);
      fail("Shop search", error);
      return ((data ?? []) as ShopRow[]).map(toShop);
    },

    async paying() {
      const { data, error } = await shops().not("plan_code", "is", null).neq("plan_code", "free").order("name").limit(100);
      fail("Paying shops", error);
      const now = new Date();
      return ((data ?? []) as ShopRow[]).filter((r) => !planLapsed(r, now)).map(toShop);
    },

    async shop(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const { data, error } = await shops().eq("id", id).maybeSingle();
      fail("Shop lookup", error);
      return data ? toShop(data as ShopRow) : null;
    },

    async plans() {
      const { data, error } = await db.from("quote_plans").select("code, name").eq("active", true).order("monthly_price_kobo");
      fail("Plans", error);
      return (data ?? []) as ShopPlanOption[];
    },

    async save(id, c) {
      const { error } = await db
        .from("quote_businesses")
        .update({
          ...(c.plan ? { plan_code: c.plan.code, plan_paid_until: c.plan.until?.toISOString() ?? null, plan_grace_until: null } : {}),
          no_fee: c.noFee,
          active: c.active,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      fail("Saving the shop", error);
    },
  };
}
