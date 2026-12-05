import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPayMoney, isPayCurrency, type PayCurrency } from "../core/money.js";
import { formatMonthDay, type MonthDay } from "../products/flyer/dates.js";
import { currentPlan, findPlan, onTrial, PLANS, TRIAL } from "../products/flyer/plans.js";
import type { BirthdayDeliverer, FlyerBot } from "../products/flyer/index.js";
import { esc, pageShell } from "./page.js";

// Tech support for the flyer bot at /dashboard/flyers: find a group by an
// admin's phone number or the group's name, then change its plan, give it free
// trial flyers, send a birthday flyer again or refund a payment. Plans belong
// to groups, not phone numbers, so a number leads to the groups it manages.

export interface SupportGroup {
  id: string;
  name: string;
  plan: string;
  planUntil: Date | null;
  trialFlyersLeft: number | null;
  active: boolean;
  createdAt: Date;
  /** WhatsApp numbers that manage the group. */
  admins: string[];
}

export interface SupportPayment {
  reference: string;
  waId: string;
  amountKobo: number;
  currency: PayCurrency;
  provider: "paystack" | "flutterwave";
  status: "pending" | "paid";
  plan: string | null;
  months: number | null;
  groupId: string | null;
  createdAt: Date;
  paidAt: Date | null;
  /** Null until refunded from this page (migration 0102). */
  refundedAt: Date | null;
}

export interface SupportMember {
  id: string;
  name: string;
  birthday: MonthDay;
  hasPhoto: boolean;
  /** When this year's (or the latest) birthday flyer went out; null if never. */
  lastSent: Date | null;
}

export interface GroupDetail {
  group: SupportGroup;
  members: SupportMember[];
  payments: SupportPayment[];
}

export interface FlyerSupportStore {
  /** Groups an admin number manages (or whose name matches), and that number's payments. */
  search(query: string): Promise<{ groups: SupportGroup[]; payments: SupportPayment[] }>;
  group(id: string): Promise<GroupDetail | null>;
  /** Puts a group on a plan until a date (null: no end date), ending any free trial. */
  setPlan(groupId: string, plan: string, until: Date | null): Promise<void>;
  /** A free trial: the plan's features until a date or until the flyers run out. */
  startTrial(groupId: string, plan: string, until: Date, flyers: number): Promise<void>;
  /** Marks a paid, not yet refunded payment as refunded and returns it; null if it can't be. One call wins. */
  claimRefund(reference: string): Promise<SupportPayment | null>;
  /** Undoes claimRefund when the payment provider said no. */
  undoRefund(reference: string): Promise<void>;
}

export interface FlyerSupport {
  store: FlyerSupportStore;
  /** Makes a member's birthday flyer again and sends it to the group's admins. */
  resend?(groupId: string, memberId: string): Promise<{ sent: number; missed: number }>;
  /** A member's birthday flyer (JPEG) in the group's current design. */
  preview?(groupId: string, memberId: string): Promise<Uint8Array | null>;
  /** Asks Paystack to send a whole payment back. */
  refund?(reference: string): Promise<void>;
}

/**
 * Resending: the member's flyer is made again and goes to every admin the
 * flyer number can reach, the same way as on the birthday morning.
 */
export function birthdayResender(
  store: Pick<FlyerSupportStore, "group">,
  bot: Pick<FlyerBot, "remakeBirthday">,
  delivery: BirthdayDeliverer,
): NonNullable<FlyerSupport["resend"]> {
  return async (groupId, memberId) => {
    const detail = await store.group(groupId);
    if (!detail || !detail.members.some((m) => m.id === memberId)) return { sent: 0, missed: 0 };
    const reachable: string[] = [];
    for (const to of detail.group.admins) if (await delivery.canReach(to)) reachable.push(to);
    const missed = detail.group.admins.length - reachable.length;
    if (!reachable.length) return { sent: 0, missed };
    const made = await bot.remakeBirthday(groupId, memberId);
    if (!made) return { sent: 0, missed: 0 };
    let sent = 0;
    for (const to of reachable) {
      await delivery.send({ ...made, to });
      sent++;
    }
    return { sent, missed };
  };
}

type Form = Record<string, unknown>;
const text = (form: Form, name: string) => (typeof form[name] === "string" ? (form[name] as string).trim() : "");

const DAY_MS = 86_400_000;

/** The end of a Lagos calendar day, from "2026-12-31". */
export function endOfLagosDay(date: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T23:59:59+01:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function lagosDateInput(date: Date): string {
  return new Date(date.getTime() + 3_600_000).toISOString().slice(0, 10);
}

export function parsePlanForm(form: Form, now: Date): { plan: string; until: Date | null } | { problem: string } {
  const plan = findPlan(text(form, "plan"));
  if (!plan) return { problem: "Pick a plan." };
  if (plan.id === "free") return { plan: "free", until: null };
  const until = text(form, "until");
  if (!until) return { plan: plan.id, until: null };
  const end = endOfLagosDay(until);
  if (!end) return { problem: "Pick the last day of the plan, or leave the date empty for no end date." };
  if (end <= now) return { problem: "That date has already passed. Pick a later one, or leave it empty for no end date." };
  return { plan: plan.id, until: end };
}

/**
 * Free flyers are a free trial: a paid plan's features for this many flyers
 * or days, whichever runs out first. Flyers left on a running trial are added
 * to, and it never ends sooner than before.
 */
export function parseTrialForm(
  form: Form,
  group: SupportGroup,
  now: Date,
): { plan: string; until: Date; flyers: number } | { problem: string } {
  const flyers = Number(text(form, "flyers"));
  const days = Number(text(form, "days"));
  if (!Number.isInteger(flyers) || flyers < 1 || flyers > 500) return { problem: "Type how many free flyers to give, from 1 to 500." };
  if (!Number.isInteger(days) || days < 1 || days > 366) return { problem: "Type how many days the free flyers last, from 1 to 366." };
  const plan = currentPlan(group, now);
  const trial = onTrial(group, now);
  if (plan.id !== "free" && !trial) return { problem: `${group.name} is on a paid plan, which already has no flyer limit.` };
  const from = new Date(now.getTime() + days * DAY_MS);
  const until = trial && group.planUntil && group.planUntil > from ? group.planUntil : from;
  return { plan: trial ? plan.id : TRIAL.plan, until, flyers: (trial ? (group.trialFlyersLeft ?? 0) : 0) + flyers };
}

export function lagosDate(date: Date): string {
  return date.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" });
}

/** "Standard until 3 Jan 2027", "Standard free trial: 12 flyers left until ...", "Free (Premium ended 1 Dec 2026)". */
export function planStatus(g: SupportGroup, now: Date): string {
  const plan = currentPlan(g, now);
  const own = findPlan(g.plan);
  if (plan.id === "free") {
    if (own && own.id !== "free" && g.planUntil) return `Free (${own.label} ended ${lagosDate(g.planUntil)})`;
    if (own && own.id !== "free" && g.trialFlyersLeft !== null) return `Free (${own.label} free trial used up)`;
    return "Free";
  }
  if (onTrial(g, now)) {
    return `${plan.label} free trial: ${g.trialFlyersLeft} flyer${g.trialFlyersLeft === 1 ? "" : "s"} left${g.planUntil ? `, until ${lagosDate(g.planUntil)}` : ""}`;
  }
  return g.planUntil ? `${plan.label} until ${lagosDate(g.planUntil)}` : `${plan.label}, no end date`;
}

function paymentStatus(p: SupportPayment): string {
  if (p.refundedAt) return `Refunded ${lagosDate(p.refundedAt)}`;
  if (p.status === "paid") return `Paid ${p.paidAt ? lagosDate(p.paidAt) : ""}`.trim();
  return "Link sent, not paid";
}

function paymentFor(p: SupportPayment): string {
  const plan = p.plan ? (findPlan(p.plan)?.label ?? p.plan) : "Flyers";
  return p.months ? `${plan}, ${p.months} month${p.months === 1 ? "" : "s"}` : plan;
}

/** "+234 803 123 4567" for Nigerian numbers, "+" and the digits otherwise. */
export function showNumber(waId: string): string {
  const m = waId.match(/^234(\d{3})(\d{3})(\d{4})$/);
  return m ? `+234 ${m[1]} ${m[2]} ${m[3]}` : `+${waId}`;
}

export function notice(n: { saved?: string; problem?: string }): string {
  if (n.problem) return `<p class="problem" role="alert">${esc(n.problem)}</p>`;
  if (n.saved) return `<p class="saved" role="status">${esc(n.saved)}</p>`;
  return "";
}

function searchForm(query: string): string {
  return `<form class="entry search" method="get" action="/dashboard/flyers">
<label class="wide">Phone number or group name<input name="q" value="${esc(query)}" placeholder="0803 123 4567 or Class of 2009" autocomplete="off" required></label>
<button type="submit">Find</button>
</form>`;
}

function groupCard(g: SupportGroup, now: Date): string {
  return `<a class="tool" href="/dashboard/flyers/${encodeURIComponent(g.id)}"><b>${esc(g.name)}${g.active ? "" : ' <span class="flag">Closed</span>'}</b>
<span>${esc(planStatus(g, now))}</span>
<span>Admins: ${g.admins.length ? g.admins.map((a) => esc(showNumber(a))).join(", ") : "none"}</span></a>`;
}

function paymentsTable(payments: SupportPayment[], refund: { groupId: string; on: boolean } | null): string {
  if (!payments.length) return `<p class="intro">No payment links yet.</p>`;
  const rows = payments
    .map((p) => {
      let action = "";
      if (refund && p.status === "paid" && !p.refundedAt) {
        action =
          p.provider !== "paystack"
            ? `<span class="small">Refund from the Flutterwave dashboard.</span>`
            : refund.on
              ? `<details class="refund"><summary>Refund</summary><form method="post" action="/dashboard/flyers/${encodeURIComponent(refund.groupId)}/refund">
<input type="hidden" name="reference" value="${esc(p.reference)}">
<label class="tick"><input type="checkbox" name="sure" required> Send ${esc(formatPayMoney(p.amountKobo, p.currency))} back to ${esc(showNumber(p.waId))}. This can't be undone.</label>
<button type="submit" class="danger">Refund now</button></form></details>`
              : `<span class="small">Refunds need Paystack switched on.</span>`;
      }
      return `<tr><td>${esc(lagosDate(p.createdAt))}</td><td>${esc(paymentFor(p))}<span class="small">${esc(p.reference)}</span></td><td>${esc(
        showNumber(p.waId),
      )}</td><td>${esc(formatPayMoney(p.amountKobo, p.currency))}</td><td>${esc(paymentStatus(p))}</td>${refund ? `<td class="actions">${action}</td>` : ""}</tr>`;
    })
    .join("");
  return `<div class="scroll"><table class="wide payments"><thead><tr><th>Date</th><th>For</th><th>Paid by</th><th>Amount</th><th>Status</th>${
    refund ? "<th></th>" : ""
  }</tr></thead><tbody>${rows}</tbody></table></div>`;
}

const NAV_BACK = `<a href="/dashboard">Back to analytics</a><a href="/dashboard/flyers">Find a group</a>`;

export function renderFlyerSearch(
  query: string,
  found: { groups: SupportGroup[]; payments: SupportPayment[] } | "error" | null,
  now: Date,
  problem?: string,
): string {
  let results = "";
  if (found === "error") results = `<p class="problem">Couldn't search the database just now. Please try again in a minute.</p>`;
  else if (found) {
    const groups = found.groups.length
      ? `<div class="tools">${found.groups.map((g) => groupCard(g, now)).join("")}</div>`
      : `<p class="intro">No groups found for "${esc(query)}". Try the last 7 digits of the number, or part of the group's name.</p>`;
    results = `<section id="results"><h2>Groups</h2>${groups}</section>${
      found.payments.length ? `<section id="payments"><h2>Payments from this number</h2>${paymentsTable(found.payments, null)}</section>` : ""
    }`;
  }
  return pageShell({
    title: "Flyer support",
    crumb: "Flyer bot support",
    heading: "Flyer <b>support</b>",
    badge: "Changes apply straight away",
    nav: NAV_BACK,
    body: `${problem ? notice({ problem }) : ""}<p class="intro lead">Look up a flyer bot customer by their WhatsApp number or their group's name. Plans belong to groups, so a number shows every group that person manages.</p>
${searchForm(query)}
${results}
<footer>Only you can see this page. Every change is applied the moment you save it, and the customer isn't messaged unless you resend a flyer.</footer>`,
    css: SUPPORT_CSS,
  });
}

export function renderFlyerGroup(
  detail: GroupDetail,
  now: Date,
  options: { resend: boolean; refund: boolean; preview?: boolean; saved?: string; problem?: string },
): string {
  const g = detail.group;
  const current = currentPlan(g, now);
  const trial = onTrial(g, now);
  const planOptions = PLANS.map(
    (p) => `<option value="${p.id}"${p.id === current.id ? " selected" : ""}>${esc(p.label)}</option>`,
  ).join("");
  const untilValue = !trial && current.id !== "free" && g.planUntil ? lagosDateInput(g.planUntil) : "";
  const paid = current.id !== "free" && !trial;

  const flyerLink = (m: SupportMember) =>
    options.preview
      ? `<a href="/dashboard/flyers/${encodeURIComponent(g.id)}/flyer/${encodeURIComponent(m.id)}" target="_blank" rel="noopener">See flyer</a>`
      : "";
  const actions = options.resend || options.preview;
  const members = detail.members.length
    ? `<div class="scroll"><table class="wide"><thead><tr><th>Member</th><th>Birthday</th><th>Last flyer sent</th>${
        actions ? "<th></th>" : ""
      }</tr></thead><tbody>${detail.members
        .map(
          (m) =>
            `<tr><td>${esc(m.name)}${m.hasPhoto ? "" : '<span class="small">No photo yet</span>'}</td><td>${esc(formatMonthDay(m.birthday))}</td><td>${
              m.lastSent ? esc(lagosDate(m.lastSent)) : "Not yet"
            }</td>${
              actions
                ? `<td class="actions">${flyerLink(m)}${
                    options.resend
                      ? `<form method="post" action="/dashboard/flyers/${encodeURIComponent(g.id)}/resend"><input type="hidden" name="member" value="${esc(
                          m.id,
                        )}"><button type="submit" class="link">Send flyer to admins</button></form>`
                      : ""
                  }</td>`
                : ""
            }</tr>`,
        )
        .join("")}</tbody></table></div>`
    : `<p class="intro">No members yet.</p>`;

  const body = `${notice(options)}
<div class="tiles glance">
<div class="tile glow"><div class="label">Plan now</div><div class="value">${esc(current.label)}</div><div class="note">${esc(planStatus(g, now))}</div></div>
<div class="tile"><div class="label">Members</div><div class="value">${detail.members.length}</div><div class="note">${
    current.maxMembers === null ? "No member limit" : `Plan allows ${current.maxMembers}`
  }</div></div>
<div class="tile"><div class="label">Admins</div><div class="value">${g.admins.length}</div><div class="note">${
    g.admins.map((a) => esc(showNumber(a))).join(", ") || "None"
  }</div></div>
</div>

<section id="plan"><h2>Change plan</h2>
<p class="intro">Use this after someone pays by bank transfer, or to fix a plan. The new plan starts now and replaces any free trial. Leave the date empty for a plan with no end date.</p>
<form class="entry" method="post" action="/dashboard/flyers/${encodeURIComponent(g.id)}/plan">
<label>Plan<select name="plan">${planOptions}</select></label>
<label>Last day<input type="date" name="until" value="${untilValue}"><span class="small">Empty = no end date. Ignored for Free.</span></label>
<button type="submit">Save plan</button>
</form></section>

<section id="free-flyers"><h2>Give free flyers</h2>
${
  paid
    ? `<p class="intro">${esc(g.name)} is on a paid plan, which has no flyer limit, so there's nothing to add.</p>`
    : `<p class="intro">Free flyers come with ${esc(findPlan(trial ? g.plan : TRIAL.plan)?.label ?? "Standard")} features, until the flyers or the days run out, whichever comes first. ${
        trial ? "They're added to the flyers the group has left." : "The group goes back to Free afterwards."
      }</p>
<form class="entry" method="post" action="/dashboard/flyers/${encodeURIComponent(g.id)}/free-flyers">
<label>Flyers<input name="flyers" value="10" inputmode="numeric"></label>
<label>For how many days<input name="days" value="30" inputmode="numeric"></label>
<button type="submit">Give free flyers</button>
</form>`
}</section>

<section id="members"><h2>Members and birthday flyers</h2>
<p class="intro">${
    options.resend
      ? "Send flyer to admins makes the member's birthday flyer again, with a fresh wish, and sends it to every admin of the group. It doesn't use up free trial flyers."
      : "Resending flyers is on when the flyer bot runs on this server."
  }</p>
${members}</section>

<section id="payments"><h2>Payments</h2>
<p class="intro">Every payment link sent for this group. A refund sends the whole amount back through Paystack, usually within a few working days. It doesn't change the plan: change that above if needed.</p>
${paymentsTable(detail.payments, { groupId: g.id, on: options.refund })}</section>
<footer>Group started ${esc(lagosDate(g.createdAt))}.${g.active ? "" : " This group is closed."} Changes are applied the moment you save them.</footer>`;

  return pageShell({
    title: `${g.name} · Flyer support`,
    crumb: "Flyer bot support",
    heading: esc(g.name),
    badge: "Changes apply straight away",
    nav: `${NAV_BACK}<a href="#plan">Plan</a><a href="#free-flyers">Free flyers</a><a href="#members">Members</a><a href="#payments">Payments</a>`,
    body,
    css: SUPPORT_CSS,
  });
}

export const SUPPORT_CSS = `.lead { margin-top:24px; }
.entry.search { grid-template-columns:minmax(0,1fr) auto; align-items:end; }
.entry.search label.wide { grid-column:auto; }
.entry.search button[type=submit] { grid-column:auto; }
@media (max-width:480px) { .entry.search { grid-template-columns:1fr; } }
.tools { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:12px; margin-top:12px; }
.tool { display:flex; flex-direction:column; gap:6px; padding:18px; border-radius:14px; background:var(--glass),var(--surface); border:1px solid var(--line); color:var(--text); text-decoration:none; }
.tool b { font:600 15px/1.3 var(--accent); color:var(--lime); }
.tool span { color:var(--muted); font-size:13.5px; }
.tool:hover { border-color:rgba(198,255,31,.35); }
.glance { margin-top:24px; }
.glance .value { font-size:clamp(1.25rem,4.5vw,1.6rem); }
td.actions { white-space:nowrap; }
td.actions form { display:inline; }
td.actions a { margin-right:16px; font-size:13px; }
button.link:hover { color:var(--lime); }
.payments { min-width:640px; }
details.refund { margin:0; }
details.refund form { display:flex; flex-direction:column; gap:10px; margin-top:10px; white-space:normal; max-width:260px; }
details.refund label { display:flex; gap:8px; align-items:flex-start; color:var(--text); }
button.danger { align-self:flex-start; font:600 14px/1 var(--accent); background:var(--red); color:#1a0703; border:0; border-radius:10px; padding:11px 16px; cursor:pointer; }`;

interface GroupRow {
  id: string;
  name: string;
  plan: string;
  plan_until: string | null;
  trial_flyers_left: number | null;
  active: boolean;
  created_at: string;
  flyer_admins?: Array<{ wa_id: string }>;
}

interface PaymentRow {
  reference: string;
  wa_id: string;
  amount_kobo: number | string;
  currency?: string | null;
  provider?: string | null;
  status: "pending" | "paid";
  purpose: Record<string, unknown> | null;
  created_at: string;
  paid_at: string | null;
  refunded_at?: string | null;
}

const GROUP_COLUMNS = "id, name, plan, plan_until, trial_flyers_left, active, created_at, flyer_admins(wa_id)";

function toGroup(r: GroupRow): SupportGroup {
  return {
    id: r.id,
    name: r.name,
    plan: r.plan,
    planUntil: r.plan_until ? new Date(r.plan_until) : null,
    trialFlyersLeft: r.trial_flyers_left,
    active: r.active,
    createdAt: new Date(r.created_at),
    admins: (r.flyer_admins ?? []).map((a) => a.wa_id),
  };
}

function toPayment(r: PaymentRow): SupportPayment {
  const purpose = r.purpose ?? {};
  return {
    reference: r.reference,
    waId: r.wa_id,
    amountKobo: Number(r.amount_kobo),
    currency: isPayCurrency(r.currency) ? r.currency : "NGN",
    provider: r.provider === "flutterwave" ? "flutterwave" : "paystack",
    status: r.status,
    plan: typeof purpose.plan === "string" ? purpose.plan : null,
    months: typeof purpose.months === "number" ? purpose.months : null,
    groupId: typeof purpose.groupId === "string" ? purpose.groupId : null,
    createdAt: new Date(r.created_at),
    paidAt: r.paid_at ? new Date(r.paid_at) : null,
    refundedAt: r.refunded_at ? new Date(r.refunded_at) : null,
  };
}

/** The digits to look for in admin numbers, or null when the search is a group name. */
export function numberQuery(query: string): string | null {
  if (/[a-z]/i.test(query)) return null;
  const digits = query.replace(/\D/g, "");
  if (digits.length < 7) return null;
  // 0803 123 4567 -> 2348031234567; part of a number is searched as it is, without a leading 0.
  return digits.length === 11 && digits.startsWith("0") ? `234${digits.slice(1)}` : digits.replace(/^0/, "");
}

export function createSupabaseFlyerSupport(db: SupabaseClient): FlyerSupportStore {
  const fail = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what} failed: ${error.message}`);
  };
  // Every column, so refunded_at (migration 0102) is read once it's there.
  const payments = () => db.from("payments").select("*").eq("product", "flyer").order("created_at", { ascending: false }).limit(50);

  return {
    async search(query) {
      const digits = numberQuery(query);
      if (!digits) {
        const pattern = `%${query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const { data, error } = await db.from("flyer_groups").select(GROUP_COLUMNS).ilike("name", pattern).order("name").limit(20);
        fail("Group search", error);
        return { groups: ((data ?? []) as GroupRow[]).map(toGroup), payments: [] };
      }
      const admins = await db.from("flyer_admins").select("group_id").like("wa_id", `%${digits}%`).limit(50);
      fail("Admin search", admins.error);
      const ids = [...new Set((admins.data ?? []).map((a) => a.group_id as string))];
      const [groups, paid] = await Promise.all([
        ids.length ? db.from("flyer_groups").select(GROUP_COLUMNS).in("id", ids).order("name") : Promise.resolve({ data: [], error: null }),
        payments().like("wa_id", `%${digits}%`),
      ]);
      fail("Group lookup", groups.error);
      fail("Payment lookup", paid.error);
      return { groups: ((groups.data ?? []) as GroupRow[]).map(toGroup), payments: ((paid.data ?? []) as PaymentRow[]).map(toPayment) };
    },

    async group(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const [group, members, paid] = await Promise.all([
        db.from("flyer_groups").select(GROUP_COLUMNS).eq("id", id).maybeSingle(),
        db.from("flyer_members").select("id, name, birth_month, birth_day, photo_path, flyer_birthday_sends(sent_at)").eq("group_id", id).order("name"),
        payments().eq("purpose->>groupId", id),
      ]);
      fail("Group lookup", group.error);
      fail("Member lookup", members.error);
      fail("Payment lookup", paid.error);
      if (!group.data) return null;
      return {
        group: toGroup(group.data as GroupRow),
        members: (members.data ?? []).map((m) => {
          const sends = ((m.flyer_birthday_sends ?? []) as Array<{ sent_at: string }>).map((s) => new Date(s.sent_at).getTime());
          return {
            id: m.id as string,
            name: m.name as string,
            birthday: { month: m.birth_month as number, day: m.birth_day as number },
            hasPhoto: Boolean(m.photo_path),
            lastSent: sends.length ? new Date(Math.max(...sends)) : null,
          };
        }),
        payments: ((paid.data ?? []) as PaymentRow[]).map(toPayment),
      };
    },

    async setPlan(groupId, plan, until) {
      const { error } = await db
        .from("flyer_groups")
        .update({ plan, plan_until: until ? until.toISOString() : null, trial_flyers_left: null })
        .eq("id", groupId);
      fail("Saving the plan", error);
    },

    async startTrial(groupId, plan, until, flyers) {
      const { error } = await db
        .from("flyer_groups")
        .update({ plan, plan_until: until.toISOString(), trial_flyers_left: flyers })
        .eq("id", groupId);
      fail("Saving free flyers", error);
    },

    async claimRefund(reference) {
      const { data, error } = await db
        .from("payments")
        .update({ refunded_at: new Date().toISOString() })
        .eq("reference", reference)
        .eq("product", "flyer")
        .eq("status", "paid")
        .is("refunded_at", null)
        .select("*");
      fail("Marking the refund", error);
      const row = (data ?? [])[0] as PaymentRow | undefined;
      return row ? toPayment(row) : null;
    },

    async undoRefund(reference) {
      const { error } = await db.from("payments").update({ refunded_at: null }).eq("reference", reference);
      fail("Undoing the refund mark", error);
    },
  };
}
