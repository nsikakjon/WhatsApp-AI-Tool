import { createCanvas, loadImage } from "@napi-rs/canvas";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono, type Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { formatPayMoney, isPayCurrency, type PayCurrency } from "../../core/money.js";
import { clientIp, createGuard } from "../../core/security/guard.js";
import { cookieSecret, hashToken, newLoginToken } from "../../owner/auth.js";
import { bare, doc, esc, field, meter, shareTags } from "../../owner/layout.js";
import { daysUntil, formatMonthDay, lagosNow, type MonthDay } from "./dates.js";
import { normalizeNumber, tidyName, type FlyerWeb } from "./index.js";
import { allowsDesign, cheapestWith, currentPlan, findPlan, formatNaira, onTrial, PLANS, type Plan } from "./plans.js";
import type { FlyerStore, Group, Member } from "./store.js";
import { THEMES, themeById } from "./themes.js";

// The My group page at /group, for admins of flyer groups. An admin sends
// "manage" to the flyer bot and gets a link that works once, for 15 minutes;
// the browser then stays logged in for 30 days. Every page checks the number
// is still an admin of the group, so removing an admin locks them out at once.

const COOKIE = "yarnoga_group";
const SESSION_DAYS = 30;
const LINK_MINUTES = 15;
/** Paying ahead: how many months at a time the page offers. Twelve uses the paid-yearly price. */
const MONTH_CHOICES = [1, 3, 6, 12];

export interface Receipt {
  reference: string;
  waId: string;
  planId: string;
  months: number;
  amountKobo: number;
  currency: PayCurrency;
  paidAt: Date;
}

export interface GroupPageStore {
  saveLink(hash: string, waId: string, expires: Date): Promise<void>;
  /** The number a link was for, marking it used; null when it's unknown, used or expired. */
  useLink(hash: string, now: Date): Promise<string | null>;
  admins(groupId: string): Promise<string[]>;
  /** Paid plan payments for the group, newest first. */
  receipts(groupId: string): Promise<Receipt[]>;
}

export interface GroupPageDeps {
  flyers: FlyerStore;
  store: GroupPageStore;
  web: FlyerWeb;
  /** Signs the login cookie. */
  secret: string;
  publicUrl: string;
  supportEmail: string;
  now?: () => Date;
  log?: Pick<Console, "info" | "warn" | "error">;
}

/** A one-time link to the page for this WhatsApp number. */
export async function groupLoginLink(store: GroupPageStore, publicUrl: string, waId: string, now = new Date()): Promise<string> {
  const { token, hash } = newLoginToken();
  await store.saveLink(hash, waId, new Date(now.getTime() + LINK_MINUTES * 60_000));
  return `${publicUrl.replace(/\/+$/, "")}/group/l/${token}`;
}

const FLASH: Record<string, { ok: boolean; text: string }> = {
  saved: { ok: true, text: "Saved." },
  added: { ok: true, text: "Added." },
  removed: { ok: true, text: "Removed." },
  design: { ok: true, text: "Design changed. Birthday flyers use it from now on." },
  admin: { ok: true, text: "Added. Ask them to send hi to the bot so it can send them birthday flyers." },
  bad: { ok: false, text: "Something in the form isn't right. Please check and try again." },
  date: { ok: false, text: "That date doesn't exist. Please check the day and month." },
  taken: { ok: false, text: "Someone in the group already has that name. Add a surname or initial to tell them apart." },
  full: { ok: false, text: "The group is full on its plan. Upgrade below to add more members." },
  locked: { ok: false, text: "That design isn't on your plan. Upgrade to use it." },
  admins_full: { ok: false, text: "Your plan has no room for another admin. Upgrade to add more." },
  already: { ok: false, text: "That number is already an admin of this group." },
  pay: { ok: false, text: "The payment link couldn't be made just now. Please try again, or send upgrade to the bot." },
};

type Env = { Variables: { waId: string; group: Group; groups: Group[] } };
type Ctx = Context<Env>;

export function createGroupPage(deps: GroupPageDeps) {
  const app = new Hono<Env>();
  const log = deps.log ?? console;
  const now = () => (deps.now ? deps.now() : new Date());
  const secret = cookieSecret(`${deps.secret}:flyer-group`);
  const guard = createGuard("My group page", { log });
  const secure = (c: Ctx) => new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";

  app.use("*", async (c, next) => {
    // Forms posted from another website are refused (the login cookie would go with them).
    if (c.req.method === "POST" && !sameSite(c)) return c.text("This form must be sent from the page itself.", 403);
    await next();
    if (!c.res.headers.get("Cache-Control")) c.header("Cache-Control", "no-store");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
  });

  app.onError((err, c) => {
    log.error("My group page failed:", err);
    return c.html(bare("Something went wrong", `<h1>Something went wrong</h1><p>The page couldn't load just now. Please try again in a minute.</p><p><a href="/group">Back to my group</a></p>`), 500);
  });

  // ---- Logging in ----

  // Opening the link only shows a button: link previews and virus scanners
  // open links too, and mustn't use up the one-time link.
  app.get("/l/:token", (c) =>
    c.html(
      bare(
        "Open my group",
        `<h1>Manage your group</h1><p class="muted">Members, birthdays, designs and your plan, all in one place.</p><form method="post" action="/group/l/${esc(c.req.param("token"))}"><button>Open my group</button></form>
<p class="muted small">This link works once. If it's expired, send <b>manage</b> to the bot again.</p>`,
        shareTags(deps.publicUrl, "Manage your group", "Members, birthdays, designs and your plan. This link works once."),
      ),
    ),
  );

  app.post("/l/:token", async (c) => {
    const ip = clientIp(c);
    if (guard.blocked(ip)) return c.html(bare("Try later", `<h1>Too many tries</h1><p>Wait 15 minutes, then send <b>manage</b> to the bot again.</p>`), 429);
    const waId = await deps.store.useLink(hashToken(c.req.param("token")), now());
    if (!waId || !(await deps.flyers.groupsForAdmin(waId)).length) {
      await guard.failed(ip);
      return c.html(bare("Link expired", `<h1>This link has expired</h1><p>Each link works once, for ${LINK_MINUTES} minutes. Send <b>manage</b> to the bot on WhatsApp for a new one.</p>`), 410);
    }
    guard.succeeded(ip);
    const expires = now().getTime() + SESSION_DAYS * 86_400_000;
    await setSignedCookie(c, COOKIE, `${waId}.${expires}`, secret, {
      path: "/group",
      httpOnly: true,
      secure: secure(c),
      sameSite: "Lax",
      maxAge: SESSION_DAYS * 86_400,
    });
    return c.redirect("/group", 303);
  });

  app.post("/logout", (c) => {
    deleteCookie(c, COOKIE, { path: "/group" });
    return c.html(bare("Logged out", `<h1>Logged out</h1><p>Send <b>manage</b> to the bot on WhatsApp whenever you want to come back.</p>`));
  });

  // ---- Everything below needs a login ----

  app.use("*", async (c, next) => {
    const value = await getSignedCookie(c, secret, COOKIE);
    const [waId, expires] = (value || "").split(".");
    const groups = waId && /^\d{8,15}$/.test(waId) && Number(expires) > now().getTime() ? await deps.flyers.groupsForAdmin(waId) : [];
    if (!waId || !groups.length) {
      return c.html(bare("Log in", `<h1>Open your group's page</h1><p>Send <b>manage</b> to the bot on WhatsApp from your own phone. It replies with a link that logs you in.</p>`), 401);
    }
    c.set("waId", waId);
    c.set("groups", groups);
    c.set("group", groups[0]!); // the one they used last, as in the chat
    await next();
  });

  const NAV = [
    ["/group", "Overview"],
    ["/group/members", "Members"],
    ["/group/designs", "Designs"],
    ["/group/plan", "Plan"],
    ["/group/admins", "Admins"],
  ];

  function render(c: Ctx, title: string, active: string, body: string, status: 200 | 404 = 200) {
    const group = c.get("group");
    const groups = c.get("groups");
    const flash = FLASH[c.req.query("msg") ?? ""];
    const switcher =
      groups.length > 1
        ? `<form method="post" action="/group/switch" class="inline"><select name="group" aria-label="Switch group">${groups
            .map((g) => `<option value="${g.id}"${g.id === group.id ? " selected" : ""}>${esc(g.name)}</option>`)
            .join("")}</select><button class="ghost small">Switch</button></form>`
        : "";
    return c.html(
      doc(
        title,
        `<div class="content"><header class="topbar"><div class="titles"><p class="crumb">${esc(group.name)}</p><h1>${esc(title)}</h1></div>
<div class="topactions">${switcher}<form method="post" action="/group/logout"><button class="ghost small">Log out</button></form></div></header>
<main style="margin:0 auto"><nav class="seg" aria-label="Sections" style="margin-bottom:20px">${NAV.map(([href, label]) => `<a href="${href}"${href === active ? ' class="on" aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
${flash ? `<p class="flash ${flash.ok ? "good" : "bad"}" role="status">${esc(flash.text)}</p>` : ""}${body}</main></div>`,
      ),
      status,
    );
  }

  const planOf = (group: Group) => currentPlan(group, now());
  const today = () => lagosNow(now());
  const byNextBirthday = (members: Member[]) => {
    const t = today();
    return members.map((m) => ({ m, days: daysUntil(m.birthday, t) })).sort((a, b) => a.days - b.days);
  };
  const when = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);
  const dateText = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });

  function planLine(group: Group): string {
    const plan = planOf(group);
    if (onTrial(group, now())) {
      return `Free <b>${esc(plan.label)}</b> trial${group.planUntil ? ` until ${dateText(group.planUntil)}` : ""}, ${group.trialFlyersLeft} flyer${group.trialFlyersLeft === 1 ? "" : "s"} left. Then the group moves to Free unless you upgrade.`;
    }
    if (plan.id !== group.plan) return `<b>Free</b> plan. Your ${esc(findPlan(group.plan)?.label ?? group.plan)} plan ran out${group.planUntil ? ` on ${dateText(group.planUntil)}` : ""}.`;
    if (plan.id === "free") return `<b>Free</b> plan.`;
    return `<b>${esc(plan.label)}</b> plan${group.planUntil ? ` until ${dateText(group.planUntil)}` : ""}.`;
  }

  app.post("/switch", async (c) => {
    const form = await c.req.parseBody();
    const target = c.get("groups").find((g) => g.id === field(form, "group"));
    if (target) await deps.flyers.useGroup(target.id, c.get("waId"));
    return c.redirect("/group", 303);
  });

  // ---- Overview ----

  app.get("/", async (c) => {
    const group = c.get("group");
    const plan = planOf(group);
    const members = await deps.flyers.members(group.id);
    const soon = byNextBirthday(members).filter((x) => x.days <= 30);
    const shown = soon.slice(0, 6);
    const upcoming = soon.length
      ? `<div class="cards">${shown
          .map(
            ({ m, days }) => `<div class="card"><p><b>${esc(m.name)}</b><br><span class="muted small">${formatMonthDay(m.birthday)} (${when(days)})</span></p>
<a href="/group/flyer/${m.id}.jpg" target="_blank" rel="noopener"><img src="/group/flyer/${m.id}.jpg" alt="${esc(m.name)}'s birthday flyer" loading="lazy" width="540" height="675" style="width:100%;height:auto;border-radius:12px"></a></div>`,
          )
          .join("")}</div>${soon.length > shown.length ? `<p class="muted small">And ${soon.length - shown.length} more in the next 30 days. See them all under <a href="/group/members">Members</a>.</p>` : ""}`
      : `<p class="muted">No birthdays in the next 30 days.</p>`;
    return render(
      c,
      "My group",
      "/group",
      `<div class="grid"><div class="card"><p class="label">Plan</p><p>${planLine(group)}</p><p><a href="/group/plan">${plan.id === "free" ? "Upgrade" : "Renew or upgrade"}</a></p></div>
<div class="card"><p class="label">Members</p><p><b>${members.length}</b>${plan.maxMembers === null ? "" : ` of ${plan.maxMembers}`}</p>${meter(members.length, plan.maxMembers)}<p><a href="/group/members">Add or edit members</a></p></div>
<div class="card"><p class="label">Design</p><p><b>${esc(themeById(group.theme).label)}</b></p><p><a href="/group/designs">Change design</a></p></div></div>
<h2>Coming up: birthday flyers</h2><p class="muted small">Each flyer goes to the admins on WhatsApp on the morning of the birthday, ready to forward to the group.</p>${upcoming}`,
    );
  });

  // ---- Members ----

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const dateFields = (b?: MonthDay) =>
    `<div><label>Day<select name="day" required>${Array.from({ length: 31 }, (_, i) => `<option${b?.day === i + 1 ? " selected" : ""}>${i + 1}</option>`).join("")}</select></label></div>
<div><label>Month<select name="month" required>${MONTHS.map((name, i) => `<option value="${i + 1}"${b?.month === i + 1 ? " selected" : ""}>${name}</option>`).join("")}</select></label></div>`;

  /** The birthday in a form, or null when it isn't a real date (29 February is allowed). */
  function birthdayFrom(form: Record<string, unknown>): MonthDay | null {
    const month = Number(field(form, "month"));
    const day = Number(field(form, "day"));
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1) return null;
    return day <= new Date(Date.UTC(2024, month, 0)).getUTCDate() ? { month, day } : null;
  }

  app.get("/members", async (c) => {
    const group = c.get("group");
    const plan = planOf(group);
    const members = byNextBirthday(await deps.flyers.members(group.id));
    const full = plan.maxMembers !== null && members.length >= plan.maxMembers;
    const add = full
      ? `<p class="flash bad">${esc(group.name)} has ${members.length} members, the most the ${esc(plan.label)} plan allows. <a href="/group/plan">Upgrade</a> to add more.</p>`
      : `<form method="post" action="/group/members/add" class="card"><h3>Add a member</h3><div class="row"><div style="flex:1 1 220px"><label>Name<input name="name" required maxlength="60" placeholder="Ada Okafor"></label></div>${dateFields()}<div><button>Add</button></div></div>
<p class="muted small">To add their photo, send it to the bot on WhatsApp with the caption <b>photo</b> and their name, e.g. <b>photo Ada Okafor</b>. Without one, the flyer uses their initials.</p></form>`;
    const rows = members
      .map(
        ({ m, days }) => `<tr><td><b>${esc(m.name)}</b>${m.photoPath ? "" : ` <span class="tag">No photo</span>`}</td><td>${formatMonthDay(m.birthday)}<br><span class="muted small">${when(days)}</span></td>
<td><a href="/group/flyer/${m.id}.jpg" target="_blank" rel="noopener">See flyer</a></td>
<td><details><summary>Edit</summary><form method="post" action="/group/members/${m.id}"><label>Name<input name="name" required maxlength="60" value="${esc(m.name)}"></label><div class="row">${dateFields(m.birthday)}</div><div class="actions"><button class="small">Save</button></div></form>
<form method="post" action="/group/members/${m.id}/remove" onsubmit="return confirm('Remove this member from the group?')"><button class="small danger">Remove</button></form></details></td></tr>`,
      )
      .join("");
    return render(
      c,
      "Members",
      "/group/members",
      `${add}<h2>${members.length} member${members.length === 1 ? "" : "s"}${plan.maxMembers === null ? "" : ` of ${plan.maxMembers}`}</h2><p class="muted small">Next birthday first.</p>
${members.length ? `<div class="scroll"><table><thead><tr><th>Name</th><th>Birthday</th><th>Flyer</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">No members yet.</p>`}`,
    );
  });

  app.post("/members/add", async (c) => {
    const group = c.get("group");
    const form = await c.req.parseBody();
    const name = tidyName(field(form, "name", 60));
    const birthday = birthdayFrom(form);
    if (!name) return c.redirect("/group/members?msg=bad", 303);
    if (!birthday) return c.redirect("/group/members?msg=date", 303);
    const members = await deps.flyers.members(group.id);
    const max = planOf(group).maxMembers;
    const known = members.some((m) => m.name.toLowerCase() === name.toLowerCase());
    if (known) return c.redirect("/group/members?msg=taken", 303);
    if (max !== null && members.length >= max) return c.redirect("/group/members?msg=full", 303);
    await deps.flyers.saveMember(group.id, name, birthday, null);
    return c.redirect("/group/members?msg=added", 303);
  });

  app.post("/members/:id", async (c) => {
    const group = c.get("group");
    const members = await deps.flyers.members(group.id);
    const member = members.find((m) => m.id === c.req.param("id"));
    if (!member) return c.redirect("/group/members?msg=bad", 303);
    const form = await c.req.parseBody();
    const name = tidyName(field(form, "name", 60));
    const birthday = birthdayFrom(form);
    if (!name) return c.redirect("/group/members?msg=bad", 303);
    if (!birthday) return c.redirect("/group/members?msg=date", 303);
    if (name !== member.name) {
      if (members.some((m) => m.id !== member.id && m.name.toLowerCase() === name.toLowerCase())) return c.redirect("/group/members?msg=taken", 303);
      await deps.flyers.renameMember(member.id, name);
    }
    if (birthday.month !== member.birthday.month || birthday.day !== member.birthday.day) {
      await deps.flyers.saveMember(group.id, name, birthday, null); // updates the birthday, keeping the photo
    }
    return c.redirect("/group/members?msg=saved", 303);
  });

  app.post("/members/:id/remove", async (c) => {
    const member = (await deps.flyers.members(c.get("group").id)).find((m) => m.id === c.req.param("id"));
    if (member) await deps.flyers.removeMember(member.id);
    return c.redirect(`/group/members?msg=${member ? "removed" : "bad"}`, 303);
  });

  // ---- Designs ----

  app.get("/designs", (c) => {
    const group = c.get("group");
    const plan = planOf(group);
    // Changes when anything on the previews changes, so the browser fetches new ones.
    const version = encodeURIComponent(`${group.name}|${group.accent ?? ""}|${group.logoPath ?? ""}|${plan.id}`).slice(0, 80);
    const cards = THEMES.map((t, i) => {
      const mine = t.id === themeById(group.theme).id;
      const allowed = allowsDesign(plan, t.id);
      const action = mine
        ? `<span class="tag lime">Your design</span>`
        : allowed
          ? `<form method="post" action="/group/designs"><input type="hidden" name="theme" value="${t.id}"><button class="small">Use this design</button></form>`
          : `<a class="button small ghost" href="/group/plan">On the ${esc(cheapestWith((p) => allowsDesign(p, t.id)).label)} plan</a>`;
      return `<div class="card"><p><b>${i + 1}. ${esc(t.label)}</b></p><img src="/group/design/${t.id}.jpg?v=${version}" alt="Design ${i + 1}, ${esc(t.label)}" loading="lazy" width="540" height="675" style="width:100%;height:auto;border-radius:12px;margin-bottom:10px">${action}</div>`;
    }).join("");
    return render(
      c,
      "Designs",
      "/group/designs",
      `<p class="muted">Each design is shown with your group's name and logo on it. The one you pick is used for every birthday flyer.</p><div class="cards">${cards}</div>`,
    );
  });

  app.post("/designs", async (c) => {
    const group = c.get("group");
    const wanted = field(await c.req.parseBody(), "theme");
    const theme = THEMES.find((t) => t.id === wanted);
    if (!theme) return c.redirect("/group/designs?msg=bad", 303);
    if (!allowsDesign(planOf(group), theme.id)) return c.redirect("/group/designs?msg=locked", 303);
    await deps.flyers.setStyle(group.id, { theme: theme.id });
    return c.redirect("/group/designs?msg=design", 303);
  });

  // ---- Flyer pictures (smaller than the real ones) ----

  app.get("/design/:file", async (c) => {
    const theme = THEMES.find((t) => `${t.id}.jpg` === c.req.param("file"));
    if (!theme) return c.notFound();
    return jpeg(c, await deps.web.designPreview(c.get("group"), theme.id));
  });

  app.get("/flyer/:file", async (c) => {
    const group = c.get("group");
    const member = (await deps.flyers.members(group.id)).find((m) => `${m.id}.jpg` === c.req.param("file"));
    if (!member) return c.notFound();
    return jpeg(c, await deps.web.memberPreview(group, member));
  });

  // ---- Plan ----

  app.get("/plan", async (c) => {
    const group = c.get("group");
    const plan = planOf(group);
    const [monthly, yearly, receipts] = await Promise.all([
      deps.flyers.planPrices(),
      deps.flyers.planYearlyPrices(),
      deps.store.receipts(group.id).catch((err) => (log.error("Couldn't load flyer receipts:", err), [] as Receipt[])),
    ]);
    const paid = PLANS.filter((p) => p.id !== "free" && monthly.get(p.id));
    const priceText = (p: Plan) => {
      const perYear = yearly.get(p.id);
      return `${formatNaira(monthly.get(p.id)!)} a month${perYear ? `, or ${formatNaira(perYear)} a month paid yearly` : ""}`;
    };
    const rows = PLANS.map(
      (p) => `<tr${p.id === plan.id ? ' style="background:var(--surface3)"' : ""}><td><b>${esc(p.label)}</b>${p.id === plan.id ? ` <span class="tag lime">Now</span>` : ""}</td><td>${p.id === "free" ? "Free" : monthly.get(p.id) ? priceText(p) : "Price agreed with you"}</td><td class="small">${esc(p.summary)}</td></tr>`,
    ).join("");
    const choose = paid.length
      ? `<form method="post" action="/group/plan/pay" class="card" style="margin-top:16px"><h3>${plan.id === "free" ? "Upgrade" : "Renew or upgrade"}</h3><div class="row">
<div><label>Plan<select name="plan">${paid.map((p) => `<option value="${p.id}"${p.id === (plan.id === "free" ? "standard" : plan.id) ? " selected" : ""}>${esc(p.label)}</option>`).join("")}</select></label></div>
<div><label>For<select name="months">${MONTH_CHOICES.map((m) => `<option value="${m}">${m === 12 ? "1 year" : `${m} month${m === 1 ? "" : "s"}`}</option>`).join("")}</select></label></div>
<div><button>Go to payment</button></div></div>
<p class="muted small">You'll see the exact amount before you pay. Renewing early adds the time on top of what's left. The group switches over as soon as the payment goes through, and the bot messages you on WhatsApp.</p></form>`
      : "";
    const list = receipts.length
      ? `<div class="scroll"><table><thead><tr><th>Date</th><th>For</th><th>Amount</th><th></th></tr></thead><tbody>${receipts
          .map(
            (r) => `<tr><td>${dateText(r.paidAt)}</td><td>${esc(findPlan(r.planId)?.label ?? r.planId)}, ${r.months === 12 ? "1 year" : `${r.months} month${r.months === 1 ? "" : "s"}`}</td><td>${esc(formatPayMoney(r.amountKobo, r.currency))}</td><td><a href="/group/receipt/${esc(r.reference)}" target="_blank" rel="noopener">Receipt</a></td></tr>`,
          )
          .join("")}</tbody></table></div>`
      : `<p class="muted">No payments yet.</p>`;
    return render(
      c,
      "Plan",
      "/group/plan",
      `<div class="card"><p>${planLine(group)}</p><p class="small muted">Includes: ${esc(plan.summary)}.</p></div>
${choose}<h2>Plans</h2><div class="scroll"><table><thead><tr><th>Plan</th><th>Price</th><th>Includes</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="muted small">Plans belong to the group, so every admin sees the same plan. Larger associations: email <a href="mailto:${esc(deps.supportEmail)}">${esc(deps.supportEmail)}</a> about Organisation.</p>
<h2>Payments and receipts</h2>${list}`,
    );
  });

  app.post("/plan/pay", async (c) => {
    const group = c.get("group");
    const form = await c.req.parseBody();
    const plan = findPlan(field(form, "plan"));
    const months = Number(field(form, "months"));
    if (!plan || plan.id === "free" || !MONTH_CHOICES.includes(months)) return c.redirect("/group/plan?msg=bad", 303);
    const link = await deps.web.planLink(group, plan, months, c.get("waId"));
    if (!link) return c.redirect("/group/plan?msg=pay", 303);
    log.info(`My group page: payment link for "${group.name}", ${plan.id} x${months}`);
    return c.redirect(link.url, 303);
  });

  app.get("/receipt/:reference", async (c) => {
    const group = c.get("group");
    const r = (await deps.store.receipts(group.id)).find((x) => x.reference === c.req.param("reference"));
    if (!r) return render(c, "Receipt", "/group/plan", `<p>That receipt isn't for ${esc(group.name)}.</p><p><a href="/group/plan">Back to your plan</a></p>`, 404);
    const plan = findPlan(r.planId);
    return c.html(
      bare(
        "Receipt",
        `<h1>Receipt</h1><table><tbody>
<tr><th>Group</th><td>${esc(group.name)}</td></tr>
<tr><th>For</th><td>${esc(plan?.label ?? r.planId)} plan, ${r.months === 12 ? "1 year" : `${r.months} month${r.months === 1 ? "" : "s"}`}</td></tr>
<tr><th>Amount paid</th><td><b>${esc(formatPayMoney(r.amountKobo, r.currency))}</b></td></tr>
<tr><th>Date</th><td>${dateText(r.paidAt)}</td></tr>
<tr><th>Paid from</th><td>+${esc(r.waId)}</td></tr>
<tr><th>Reference</th><td><code>${esc(r.reference)}</code></td></tr></tbody></table>
<p class="muted small">yarnOga, YarnOga Africa Ventures. Questions: <a href="mailto:${esc(deps.supportEmail)}">${esc(deps.supportEmail)}</a></p>
<div class="actions"><button onclick="window.print()">Print or save as PDF</button></div>`,
      ),
    );
  });

  // ---- Admins ----

  app.get("/admins", async (c) => {
    const group = c.get("group");
    const plan = planOf(group);
    const admins = await deps.store.admins(group.id);
    const room = plan.maxAdmins === null || admins.length < plan.maxAdmins;
    const add = room
      ? `<form method="post" action="/group/admins" class="card"><h3>Add a co-admin</h3><div class="row"><div style="flex:1 1 220px"><label>Their WhatsApp number<input name="number" required inputmode="tel" placeholder="0801 234 5678"></label></div><div><button>Add</button></div></div>
<p class="muted small">Co-admins can manage the group here and on WhatsApp, and get each birthday flyer too. Numbers outside Nigeria need the country code, e.g. +44.</p></form>`
      : `<p class="flash bad">The ${esc(plan.label)} plan allows ${plan.maxAdmins} admin${plan.maxAdmins === 1 ? "" : "s"}. <a href="/group/plan">Upgrade</a> to add more.</p>`;
    const me = c.get("waId");
    return render(
      c,
      "Admins",
      "/group/admins",
      `${add}<h2>${admins.length} admin${admins.length === 1 ? "" : "s"}${plan.maxAdmins === null ? "" : ` of ${plan.maxAdmins}`}</h2>
<ul class="list">${admins.map((a) => `<li class="card" style="margin-bottom:8px">+${esc(a)}${a === me ? ` <span class="tag">You</span>` : ""}</li>`).join("")}</ul>
<p class="muted small">To remove an admin, email <a href="mailto:${esc(deps.supportEmail)}">${esc(deps.supportEmail)}</a>.</p>`,
    );
  });

  app.post("/admins", async (c) => {
    const group = c.get("group");
    const number = normalizeNumber(field(await c.req.parseBody(), "number", 40));
    if (!number) return c.redirect("/group/admins?msg=bad", 303);
    const admins = await deps.store.admins(group.id);
    if (admins.includes(number)) return c.redirect("/group/admins?msg=already", 303);
    const max = planOf(group).maxAdmins;
    if (max !== null && admins.length >= max) return c.redirect("/group/admins?msg=admins_full", 303);
    await deps.flyers.addAdmin(group.id, number);
    log.info(`My group page: ${c.get("waId")} added an admin to "${group.name}"`);
    return c.redirect("/group/admins?msg=admin", 303);
  });

  return app;
}

/** A flyer at half size: plenty for a preview, and not a free full-size copy. */
async function jpeg(c: Ctx, full: Uint8Array): Promise<Response> {
  const image = await loadImage(Buffer.from(full));
  const width = 540;
  const height = Math.round((image.height * width) / image.width);
  const canvas = createCanvas(width, height);
  canvas.getContext("2d").drawImage(image, 0, 0, width, height);
  const data = await canvas.encode("jpeg", 82);
  return c.body(data as unknown as ArrayBuffer, 200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600" });
}

function sameSite(c: Ctx): boolean {
  if (c.req.header("sec-fetch-site") === "same-origin") return true;
  const origin = c.req.header("origin") ?? c.req.header("referer");
  if (!origin) return false;
  try {
    return new URL(origin).host === c.req.header("host");
  } catch {
    return false;
  }
}

export function createSupabaseGroupPageStore(db: SupabaseClient): GroupPageStore {
  return {
    async saveLink(hash, waId, expires) {
      const { error } = await db.from("flyer_login_links").insert({ token_hash: hash, wa_id: waId, expires_at: expires.toISOString() });
      if (error) throw new Error(`saveLink failed: ${error.message}`);
    },
    async useLink(hash, now) {
      // One update that only matches an unused, unexpired link, so two clicks can't both log in.
      const { data, error } = await db
        .from("flyer_login_links")
        .update({ used_at: now.toISOString() })
        .eq("token_hash", hash)
        .is("used_at", null)
        .gt("expires_at", now.toISOString())
        .select("wa_id");
      if (error) throw new Error(`useLink failed: ${error.message}`);
      return data?.length ? (data[0]!.wa_id as string) : null;
    },
    async admins(groupId) {
      const { data, error } = await db.from("flyer_admins").select("wa_id").eq("group_id", groupId).order("wa_id");
      if (error) throw new Error(`admins failed: ${error.message}`);
      return (data ?? []).map((r) => r.wa_id as string);
    },
    async receipts(groupId) {
      const { data, error } = await db
        .from("payments")
        .select("reference, wa_id, purpose, amount_kobo, currency, paid_at")
        .eq("product", "flyer")
        .eq("status", "paid")
        .eq("purpose->>groupId", groupId)
        .order("paid_at", { ascending: false })
        .limit(50);
      if (error) throw new Error(`receipts failed: ${error.message}`);
      return (data ?? []).map((r) => {
        const purpose = (r.purpose ?? {}) as { plan?: string; months?: number };
        return {
          reference: r.reference as string,
          waId: r.wa_id as string,
          planId: String(purpose.plan ?? ""),
          months: Number(purpose.months ?? 1),
          amountKobo: Number(r.amount_kobo),
          currency: isPayCurrency(r.currency) ? r.currency : "NGN",
          paidAt: new Date((r.paid_at as string) ?? Date.now()),
        };
      });
    },
  };
}
