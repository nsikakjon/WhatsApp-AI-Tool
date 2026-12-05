import { registerScannerAssets } from "./scanner.js";
import { registerCounter } from "./sections/counter.js";
import { lockToPlan } from "./plan-locks.js";
import { registerCustomers } from "./sections/customers.js";
import { registerTill, registerTillAssets } from "./sections/till.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { clientIp, createGuard } from "../core/security/guard.js";
import { checkPassword, cookieSecret, hashToken, normaliseWaId, readSession, SESSION_DAYS, sameText, sessionValue } from "./auth.js";
import { ordersCsv } from "./exports.js";
import { bare, esc, page, shareTags } from "./layout.js";
import { lagosDate } from "./summary.js";
import { eventPhase, REPORT_DAYS } from "../dashboard/partner-access.js";
import { registerDashboard } from "./sections/dashboard.js";
import { registerInbox } from "./sections/inbox.js";
import { registerOrders } from "./sections/orders.js";
import { registerPrices } from "./sections/prices.js";
import { registerDelivery } from "./sections/delivery.js";
import { registerMonthly } from "./sections/monthly.js";
import { registerPay } from "./sections/pay.js";
import { registerSettings } from "./sections/settings.js";
import { registerTax } from "./sections/tax.js";
import { registerAds } from "./sections/ads.js";
import { registerAdvisor } from "./sections/advisor.js";
import { registerFlyers } from "./sections/flyers.js";
import { registerTools } from "./sections/tools.js";
import { registerVerify } from "./sections/verify.js";
import { can, ROLE_LABEL, type Permission } from "./roles.js";
import type { AppUser } from "./store.js";
import type { AppContext, Env, OwnerAppDeps } from "./types.js";

export type { OwnerAppDeps, AppBusiness, BankDirectory } from "./types.js";
export { field } from "./layout.js";

// The owners' and staff web app at /home (app.yarnoga.com). Each person logs
// in (see auth.ts) and sees only their own business. Owners see everything;
// what staff see depends on the role the owner gave them (roles.ts).

const COOKIE = "yarnoga_app";

/** Short notes shown at the top of a page after a form, by code (never text from the address bar). */
export const FLASH: Record<string, { ok: boolean; text: string }> = {
  saved: { ok: true, text: "Saved." },
  removed: { ok: true, text: "Removed." },
  added: { ok: true, text: "Added." },
  sent: { ok: true, text: "Sent." },
  paid: { ok: true, text: "Marked paid. The customer has been sent their receipt." },
  moved: { ok: true, text: "Order moved." },
  password: { ok: true, text: "Password saved. Your other logins have been logged out." },
  logout_all: { ok: true, text: "Every other login has been logged out." },
  new_link: { ok: true, text: "New link made. The old one no longer works." },
  bad: { ok: false, text: "Something in the form isn't right. Please check and try again." },
  email_bad: { ok: false, text: "That email address doesn't look right. Please check it and try again." },
  email_typo: { ok: false, text: "That email address looks mistyped (for example gamil.com instead of gmail.com). Please check it and save again." },
  not_paid: { ok: false, text: "That order couldn't be marked paid (it may be paid already or cancelled)." },
  window: { ok: false, text: "WhatsApp won't deliver this: the customer last wrote more than a day ago." },
  send: { ok: false, text: "Sending failed. Please try again." },
  owner_only: { ok: false, text: "Only the owner can do that." },
  not_allowed: { ok: false, text: "Your role doesn't include that. Ask the owner if you need it." },
  staff_plan: { ok: false, text: "Staff logins come with Starter and above. Send plan to your bot on WhatsApp to upgrade." },
  is_owner: { ok: false, text: "That's the owner's number. The owner already sees everything." },
  roles_update: { ok: false, text: "That couldn't be saved. If roles are new for your business, yarnOga support needs to finish an update (migration 0058)." },
  sent_review: { ok: true, text: "Sent. We'll review your business in 1 to 2 working days and message you on WhatsApp." },
  shop_renamed: { ok: true, text: "Shop link changed. The old one no longer works." },
  shop_taken: { ok: false, text: "Another business already has that shop name. Try a different one." },
  shop_name: { ok: false, text: "Use 3 to 40 lowercase letters, numbers or dashes, e.g. mama-put." },
  shop_look: { ok: true, text: "Saved. Your shop shows the new look within 10 minutes." },
  shop_contact: { ok: true, text: "Saved. Your shop shows it within a minute." },
  shop_notice: { ok: true, text: "Saved. Your shop shows it within a minute." },
  shop_social_bad: { ok: false, text: "One of those pages didn't look right. Type the name (like @yourshop) or paste the page's link in its own box." },
  shop_cover_bad: { ok: false, text: "The cover photo must be a JPEG or PNG picture under 5 MB." },
  shop_look_failed: { ok: false, text: "That didn't save. Please try again, and message support if it keeps happening." },
  directory_on: { ok: true, text: "Your shop is in the yarnOga directory. It shows within a minute." },
  directory_off: { ok: true, text: "Your shop is off the yarnOga directory. Your shop page still works." },
  directory_missing: { ok: false, text: "Pick what you sell and type your city to go on the directory." },
  sold: { ok: true, text: "Sale recorded. The stock has been updated." },
  sale_cancelled: { ok: true, text: "Sale cancelled. Its items are back in stock." },
  pay_sent: { ok: true, text: "Sent. Paystack has paid it into their account." },
  pay_pending: { ok: true, text: "Sent to Paystack. Their bank is still processing it; this page shows when it lands." },
  pay_failed: { ok: false, text: "That payment didn't go through. The money is back on your payout balance." },
  pay_unsure: { ok: false, text: "Paystack didn't answer clearly. Don't send it again: tap Check again on the payment below in a few minutes." },
  pay_otp: { ok: false, text: "Paystack is asking for a code before it sends. yarnOga support has been alerted to switch that off; the money is held until then." },
  pay_low: { ok: false, text: "Your payout balance is too low for that. Add money first." },
  pay_expired: { ok: false, text: "That confirm screen was open for over 10 minutes, so nothing was sent. Please start again." },
  pay_gone: { ok: false, text: "That payment was already sent or cancelled. Check the list below before trying again." },
  pay_twice: { ok: false, text: "That delivery has already been paid." },
  bank_saved: { ok: true, text: "Bank details saved and checked with the bank." },
  flyer_sent: { ok: true, text: "Your flyer is on its way to your customers, a few a minute. You'll get a WhatsApp message when it's done." },
  flyer_send_nobody: { ok: false, text: "Nobody is opted in to your offers, so the flyer went to no one." },
  flyer_send_limit: { ok: false, text: "You have no broadcast messages left, so the flyer wasn't sent." },
  flyer_send_failed: { ok: false, text: "The flyer couldn't be sent just now. Please try again." },
  flyer_pack_failed: { ok: false, text: "The payment link couldn't be made just now. Please try again." },
  payments_paused: { ok: false, text: "yarnOga has paused online payments and payouts for your business. Please message yarnOga support." },
  payout_limit: { ok: false, text: "That's over the payout limit for businesses yarnOga hasn't verified yet. Verify your business (More > Verify business) to add more." },
  topup_failed: { ok: false, text: "The payment link couldn't be made just now. Please try again, or send top up to your bot." },
};

export function createOwnerApp(deps: OwnerAppDeps) {
  const app = new Hono<Env>();
  const log = deps.log ?? console;
  const secret = cookieSecret(deps.secret);
  const guard = createGuard("Owner app", { log });
  const now = () => (deps.now ? deps.now() : new Date());
  const secure = (c: AppContext) => new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";

  app.use("*", async (c, next) => {
    // Forms posted from another website are refused (the login cookie would go with them).
    if (c.req.method === "POST" && !sameSite(c)) return c.text("This form must be sent from the yarnOga app itself.", 403);
    await next();
    // Pages are never cached; the logo files set their own (longer) caching.
    if (!c.res.headers.get("Cache-Control")) c.header("Cache-Control", "no-store");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
  });
  // Photos and logos are the biggest uploads.
  app.use("*", bodyLimit({ maxSize: 6 * 1024 * 1024, onError: (c) => c.text("That file is too big. Please use one under 5 MB.", 413) }));

  app.onError((err, c) => {
    log.error("Owner app page failed:", err);
    return c.html(
      bare(
        "Something went wrong",
        `<h1>Something went wrong</h1><p>The page couldn't load just now. We've been alerted. Please try again in a minute.</p><p><a href="/home">Back to the app</a></p>`,
      ),
      500,
    );
  });

  async function startSession(c: AppContext, user: AppUser) {
    const expires = now().getTime() + SESSION_DAYS * 86_400_000;
    await setSignedCookie(c, COOKIE, sessionValue({ userId: user.id, expires, epoch: user.sessionEpoch }), secret, {
      path: "/home",
      httpOnly: true,
      secure: secure(c),
      sameSite: "Lax",
      maxAge: SESSION_DAYS * 86_400,
    });
    deps.users.touchLogin(user.id).catch((err) => log.warn(`Owner app: couldn't note the login time: ${String(err)}`));
  }

  // The yarnOga logo and mark (assets/brand/web), for the pages and the browser tab.
  app.get("/brand/:file", (c) => {
    const file = BRAND_FILES.has(c.req.param("file")) ? brandFile(c.req.param("file")) : null;
    if (!file) return c.notFound();
    const type = c.req.param("file").endsWith(".jpg") ? "image/jpeg" : "image/png";
    return c.body(file as unknown as ArrayBuffer, 200, { "Content-Type": type, "Cache-Control": "public, max-age=604800" });
  });

  registerScannerAssets(app);
  if (deps.offline) registerTillAssets(app);

  // ---- Logging in ----

  // Where to go after logging in: a page of the app the person was sent to (e.g. a chat from a WhatsApp alert).
  const backTo = (raw: unknown) => {
    const path = String(raw ?? "");
    return /^\/home\/[\w\-/?=&.%]*$/.test(path) && !path.includes("//") ? path : "/home";
  };

  const loginPage = (error = "", waId = "", next = "/home") =>
    bare(
      "Log in",
      `<h1>Log in</h1>${error ? `<p class="flash bad">${esc(error)}</p>` : ""}
<form method="post" action="/home/login">${next === "/home" ? "" : `<input type="hidden" name="next" value="${esc(next)}">`}
<label for="wa">Your WhatsApp number</label><input id="wa" name="wa" inputmode="tel" autocomplete="username" required value="${esc(waId)}" placeholder="0801 234 5678">
<label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required>
<div class="actions"><button>Log in</button></div></form>
<h2>No password yet?</h2>
<p>Send <b>app</b> to your business's WhatsApp number from your own phone. The bot replies with a link that logs you in. You can set a password in the app afterwards.</p>
<p class="muted small">Trouble logging in? <a href="mailto:${esc(deps.support.email)}">${esc(deps.support.email)}</a></p>`,
    );

  app.get("/login", (c) => c.html(loginPage("", "", backTo(c.req.query("next")))));

  app.post("/login", async (c) => {
    const ip = clientIp(c);
    const form = await c.req.parseBody();
    const waId = normaliseWaId(String(form.wa ?? "")) ?? "";
    const password = String(form.password ?? "");
    const next = backTo(form.next);
    // Counted per address and per number, so one phone number can't be guessed from many places.
    if (guard.blocked(ip) || (waId && guard.blocked(`wa:${waId}`))) {
      return c.html(loginPage("Too many wrong passwords. Wait 15 minutes and try again, or send app to your bot on WhatsApp.", "", next), 429);
    }
    const rows = waId ? await deps.users.byWaId(waId) : [];
    let user: AppUser | null = null;
    for (const r of rows) {
      if (r.passwordHash && (await checkPassword(password, r.passwordHash))) {
        user = r;
        break;
      }
    }
    if (!rows.length) await checkPassword(password, null); // same wait whether or not the number is known
    if (!user) {
      await guard.failed(ip);
      if (waId) await guard.failed(`wa:${waId}`);
      return c.html(loginPage("That number and password don't match.", String(form.wa ?? ""), next), 401);
    }
    guard.succeeded(ip);
    guard.succeeded(`wa:${waId}`);
    await startSession(c, user);
    return c.redirect(next, 303);
  });

  // The link from WhatsApp. Opening it only shows a button: link previews and
  // virus scanners open links too, and mustn't use up the one-time link.
  app.get("/l/:token", (c) =>
    c.html(
      bare(
        "Open your app",
        `<h1>See what you've sold today</h1><p class="muted">Orders, money in and delivered orders, all in one place.</p><form method="post" action="/home/l/${esc(c.req.param("token"))}"><button>Open my app</button></form>
<p class="muted small">This link works once. If it's expired, send <b>app</b> to your bot again.</p>`,
        shareTags(deps.publicUrl, "Open your yarnOga app", "Your orders, money in and chats, all in one place. This link works once."),
      ),
    ),
  );

  app.post("/l/:token", async (c) => {
    const ip = clientIp(c);
    if (guard.blocked(ip)) return c.html(bare("Try later", `<h1>Too many tries</h1><p>Wait 15 minutes, then send <b>app</b> to your bot again.</p>`), 429);
    const userId = await deps.users.useToken(hashToken(c.req.param("token")), now());
    const user = userId ? await deps.users.get(userId) : null;
    if (!user || !user.active) {
      await guard.failed(ip);
      return c.html(
        bare("Link expired", `<h1>This link has expired</h1><p>Each link works once, for 15 minutes. Send <b>app</b> to your bot on WhatsApp for a new one.</p><p><a href="/home/login">Log in with a password</a></p>`),
        410,
      );
    }
    await startSession(c, user);
    return c.redirect("/home", 303);
  });

  app.post("/logout", (c) => {
    deleteCookie(c, COOKIE, { path: "/home" });
    return c.redirect("/home/login", 303);
  });

  // The Google Sheets link: a private address the sheet reads with
  // =IMPORTDATA(...). It has no login, so its key is long and random, and the
  // owner can change it (Export > new link) to turn the old one off.
  app.get("/sheet/:businessId/:key", async (c) => {
    const ip = clientIp(c);
    if (guard.blocked(ip)) return c.text("Too many tries", 429);
    const key = c.req.param("key").replace(/\.csv$/, "");
    const biz = /^[0-9a-f-]{36}$/.test(c.req.param("businessId")) ? await deps.business(c.req.param("businessId")) : null;
    const info = biz ? await biz.data.info() : null;
    if (!biz || !info?.sheetKey || !sameText(key, info.sheetKey)) {
      await guard.failed(ip);
      return c.text("Not found", 404);
    }
    const to = now();
    const from = new Date(to.getTime() - 365 * 86_400_000);
    const csv = ordersCsv(await biz.data.exportRows(from, to), biz.currency);
    return c.body(csv, 200, { "Content-Type": "text/csv; charset=utf-8" });
  });

  // ---- Everything below needs a login ----

  app.use("*", async (c, next) => {
    const session = readSession(await getSignedCookie(c, secret, COOKIE), now().getTime());
    let user = session ? await deps.users.get(session.userId) : null;
    if (!session || !user || !user.active || user.sessionEpoch !== session.epoch) {
      if (c.req.method === "GET") {
        const url = new URL(c.req.url);
        const next = backTo(url.pathname + url.search);
        return c.redirect(next === "/home" ? "/home/login" : `/home/login?next=${encodeURIComponent(next)}`, 303);
      }
      return c.text("Please log in again.", 401);
    }
    // A link for one business (?b=<id>, e.g. a chat from an owner alert) switches to it when this person runs more than one.
    const wanted = c.req.method === "GET" ? c.req.query("b") : undefined;
    if (wanted && wanted !== user.businessId) {
      const row = (await deps.users.byWaId(user.waId)).find((u) => u.businessId === wanted && u.active);
      if (row) {
        await startSession(c, row);
        user = row;
      }
    }
    const found = await deps.business(user.businessId);
    const biz = found && (await lockToPlan(found));
    if (!biz) return c.html(bare("Not set up", `<h1>Your business isn't set up yet</h1><p>Please contact <a href="mailto:${esc(deps.support.email)}">${esc(deps.support.email)}</a>.</p>`), 404);
    const others: Array<{ userId: string; name: string }> = [];
    for (const row of await deps.users.byWaId(user.waId)) {
      if (row.id === user.id) continue;
      const b = await deps.business(row.businessId);
      if (b) others.push({ userId: row.id, name: b.name });
    }
    // An event partner's organisers: only the report once the event is over, and nothing a month after.
    let event: { endsOn: string | null } | null = null;
    if (deps.events) {
      try {
        event = await deps.events.find(biz.id);
      } catch (err) {
        log.error("Event lookup failed:", err);
      }
    }
    if (event && user.role === "organiser") {
      const phase = eventPhase(event.endsOn, lagosDate(now()));
      if (phase === "closed") {
        return c.html(bare("Access ended", `<h1>This event's access has ended</h1><p>Organiser logins for ${esc(biz.name)} closed ${REPORT_DAYS} days after the event. Thank you for running it with yarnOga.</p><p>Need anything from it? Email <a href="mailto:${esc(deps.support.email)}">${esc(deps.support.email)}</a>.</p>`), 403);
      }
      if (phase === "report" && !new URL(c.req.url).pathname.endsWith("/event-report")) {
        return c.req.method === "GET" ? c.redirect("/home/event-report", 303) : c.text("The event is over: only the report is open.", 403);
      }
    }
    c.set("user", user);
    c.set("biz", event ? { ...biz, event } : biz);
    c.set("others", others);
    await next();
  });

  app.post("/switch", async (c) => {
    const form = await c.req.parseBody();
    const target = String(form.user ?? "");
    const me = c.get("user");
    const row = target ? (await deps.users.byWaId(me.waId)).find((u) => u.id === target) : undefined;
    if (row) await startSession(c, row);
    return c.redirect("/home", 303);
  });

  const ctx: SectionContext = {
    deps,
    now,
    log,
    relogin: startSession,
    render(c: AppContext, title: string, active: string, body: string, status: 200 | 400 | 404 = 200) {
      const user = c.get("user");
      const flash = FLASH[c.req.query("msg") ?? ""] ?? null;
      return c.html(
        page(
          {
            title,
            active,
            businessName: c.get("biz").name,
            userName: user.name ?? ROLE_LABEL[user.role],
            role: user.role,
            counter: Boolean(c.get("biz").counter),
            payouts: Boolean(c.get("biz").payouts),
            tax: Boolean(c.get("biz").tax),
            ads: Boolean(c.get("biz").ads),
            monthly: Boolean(c.get("biz").monthly),
            event: Boolean(c.get("biz").event),
            advisor: Boolean(c.get("biz").advisor),
            others: c.get("others"),
            flash,
            tour: deps.tour && active === "/home" ? { userId: user.id, start: c.req.query("tour") === "1" } : undefined,
          },
          body,
        ),
        status,
      );
    },
    /** Owners only: staff get a polite page instead. */
    ownerOnly(c: AppContext) {
      return c.get("user").role === "owner"
        ? null
        : ctx.render(c, "Owners only", "", `<p>Only the business owner can open this page.</p><p><a href="/home">Back to the dashboard</a></p>`);
    },
    can: (c, permission) => can(c.get("user").role, permission),
    need(c: AppContext, permission: Permission) {
      if (can(c.get("user").role, permission)) return null;
      if (c.req.method !== "GET") return c.redirect("/home?msg=not_allowed", 303);
      return ctx.render(c, "Not for your role", "", `<p>Your role (${ROLE_LABEL[c.get("user").role]}) doesn't include this page. Ask the owner if you need it.</p><p><a href="/home">Back to the dashboard</a></p>`);
    },
  };

  app.get("/event-report", async (c) => {
    const blocked = ctx.need(c, "money");
    if (blocked) return blocked;
    c.header("Cache-Control", "no-store");
    const html = c.get("biz").event && deps.events ? await deps.events.reportPage(c.get("biz").id).catch((err) => (log.error("Event report failed:", err), null)) : null;
    return html ? c.html(html) : ctx.render(c, "Event report", "/home/event-report", `<p>There's no event report for this business.</p><p><a href="/home">Back to the dashboard</a></p>`, 404);
  });

  registerDashboard(app, ctx);
  registerInbox(app, ctx);
  registerOrders(app, ctx);
  registerCounter(app, ctx);
  if (deps.offline) registerTill(app, ctx);
  registerCustomers(app, ctx);
  registerPrices(app, ctx);
  registerDelivery(app, ctx);
  registerPay(app, ctx);
  registerMonthly(app, ctx);
  registerTools(app, ctx);
  registerFlyers(app, ctx);
  registerTax(app, ctx);
  registerAds(app, ctx);
  registerAdvisor(app, ctx);
  registerVerify(app, ctx);
  registerSettings(app, ctx);

  return app;
}

export type SectionContext = {
  deps: OwnerAppDeps;
  now: () => Date;
  log: Pick<Console, "info" | "warn" | "error">;
  render(c: AppContext, title: string, active: string, body: string, status?: 200 | 400 | 404): Response | Promise<Response>;
  ownerOnly(c: AppContext): Response | Promise<Response> | null;
  /** Whether the person logged in has this permission (roles.ts). */
  can(c: AppContext, permission: Permission): boolean;
  /** Null when allowed; otherwise a "not for your role" page (or, for a form, a redirect). */
  need(c: AppContext, permission: Permission): Response | Promise<Response> | null;
  /** Gives this browser a fresh login (after the person's session epoch changed). */
  relogin(c: AppContext, user: AppUser): Promise<void>;
};

const BRAND_FILES = new Set(["logo-96.png", "mark-128.png", "mark-64.png", "mark-32.png", "app-192.png", "app-512.png", "share-1200.jpg"]);
const brandDir = fileURLToPath(new URL("../../assets/brand/web/", import.meta.url));
const brandCache = new Map<string, Uint8Array | null>();
function brandFile(name: string): Uint8Array | null {
  if (!brandCache.has(name)) {
    try {
      brandCache.set(name, new Uint8Array(readFileSync(brandDir + name)));
    } catch {
      brandCache.set(name, null);
    }
  }
  return brandCache.get(name)!;
}

function sameSite(c: AppContext): boolean {
  if (c.req.header("sec-fetch-site") === "same-origin") return true;
  const origin = c.req.header("origin") ?? c.req.header("referer");
  if (!origin) return false;
  try {
    return new URL(origin).host === c.req.header("host");
  } catch {
    return false;
  }
}
