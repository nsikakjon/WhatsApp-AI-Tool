import type { Hono } from "hono";
import { askBot, type TestAnswer } from "../../bottest/sandbox.js";
import { showWaId } from "../../core/whatsapp/ids.js";
import { ordersCsv, salesReportPdf } from "../exports.js";
import type { SectionContext } from "../index.js";
import { esc, field } from "../layout.js";
import { renderPoster, renderPosterPdf, safeColour, type Orientation, type PosterLang } from "../posters.js";
import type { AppContext, Env } from "../types.js";
import { isPhoto } from "./prices.js";
import { NETWORKS, SOCIALS, socialLink, type ShopSocials } from "../../products/quote/shop.js";
import { CATEGORIES, isCategory, parsePlace } from "../../products/quote/directory.js";

// Test your bot, QR posters, and exports.

const MAX_QUESTION = 500;
const SUGGESTIONS = [
  "How much for 100 of your best seller?",
  "Do you deliver to Lekki?",
  "Send me your price list",
  "What's the cheapest thing you have?",
  "I want to talk to someone",
];

/** "2026-10-01" -> that day's first moment in Lagos (UTC+1). Null when it isn't a date. */
export function lagosMidnight(text: string): Date | null {
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const [y, mo, day] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const check = new Date(Date.UTC(y, mo, day));
  // 2026-02-31 rolls over into March: not a real date.
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo || check.getUTCDate() !== day) return null;
  return new Date(check.getTime() - 3_600_000);
}

/** "2026-10" -> [first moment of the month, first moment of the next], in Lagos. */
export function lagosMonth(text: string): [Date, Date] | null {
  const m = text.match(/^(\d{4})-(\d{2})$/);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  return [new Date(Date.UTC(y, mo, 1, -1)), new Date(Date.UTC(y, mo + 1, 1, -1))];
}

export function registerTools(app: Hono<Env>, ctx: SectionContext) {
  for (const path of ["/test", "/posters", "/posters/*"]) app.use(path, async (c, next) => (await ctx.need(c, "tools")) ?? next());

  // ---- Test your bot ----
  const tests = new Map<string, { day: string; count: number }>();
  const perDay = ctx.deps.botTestsPerDay ?? 60;

  const testPage = (c: AppContext, question = "", answer: TestAnswer | null = null, error = "") => {
    const biz = c.get("biz");
    const used = tests.get(biz.id);
    const left = Math.max(0, perDay - (used && used.day === today(ctx.now()) ? used.count : 0));
    const result = answer
      ? `<div class="chat" style="margin-top:16px"><div class="bubble">${esc(question)}<span class="muted">Pretend customer</span></div>
<div class="bubble out">${esc(answer.text || "(no text reply)")}${answer.choices.length ? `\n\nChoices: ${esc(answer.choices.join(" · "))}` : ""}<span class="muted">Your bot${answer.pictures ? ` · ${answer.pictures} picture${answer.pictures === 1 ? "" : "s"}` : ""}${answer.alerts ? ` · ${answer.alerts} alert${answer.alerts === 1 ? "" : "s"} to you (not sent)` : ""}</span></div></div>`
      : "";
    return ctx.render(
      c,
      "Test your bot",
      "/home/test",
      `<p>Ask what a customer would ask and see exactly what your bot replies, using your real price list. Nothing is sent on WhatsApp and no order is saved.</p>
${error ? `<p class="flash bad">${esc(error)}</p>` : ""}
<form method="post" action="/home/test"><label for="q">Customer's message</label><textarea id="q" name="q" maxlength="${MAX_QUESTION}" required>${esc(question)}</textarea>
<div class="actions"><button${biz.testBot ? "" : " disabled"}>Ask</button></div></form>
<p class="muted small">Try: ${SUGGESTIONS.map((s) => `<a href="/home/test?q=${encodeURIComponent(s)}">${esc(s)}</a>`).join(" · ")}</p>
${result}
<p class="muted small">${left} test questions left today. Each is a new pretend customer, so it doesn't remember earlier questions.</p>`,
    );
  };

  app.get("/test", (c) => testPage(c, (c.req.query("q") ?? "").slice(0, MAX_QUESTION)));

  app.post("/test", async (c) => {
    const biz = c.get("biz");
    const question = field(await c.req.parseBody(), "q", MAX_QUESTION);
    if (!question) return testPage(c, "", null, "Type a question first.");
    if (!biz.testBot) return testPage(c, question, null, "Testing isn't available for your business yet.");
    const day = today(ctx.now());
    const used = tests.get(biz.id);
    const count = used && used.day === day ? used.count : 0;
    if (count >= perDay) return testPage(c, question, null, "That's all the test questions for today. Try again tomorrow.");
    tests.set(biz.id, { day, count: count + 1 });
    try {
      return testPage(c, question, await askBot(biz.testBot(), question));
    } catch (err) {
      ctx.log.error("Owner app: bot test failed:", err);
      return testPage(c, question, null, "The bot couldn't answer just now. Please try again in a minute.");
    }
  });

  // ---- Shop link (on the posters page: both are ways to share the business) ----
  const shopCard = async (c: AppContext) => {
    if (!ctx.deps.shop) return "";
    const biz = c.get("biz");
    try {
      const link = await ctx.deps.shop.link(biz.id, biz.name);
      const slug = link.slice(link.lastIndexOf("/") + 1);
      const owner = c.get("user").role === "owner";
      const rename = owner
        ? `<form method="post" action="/home/posters/shop-name"><label>Change the name in the link<input name="slug" maxlength="40" value="${esc(slug)}" pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" required></label>
<div class="actions"><button class="ghost small">Save</button></div></form>`
        : "";
      const look = owner && ctx.deps.shop.look ? await ctx.deps.shop.look.get(biz.id).catch(() => null) : null;
      const noticeForm =
        look && look.notice !== undefined
          ? `<form method="post" action="/home/posters/shop-notice" style="margin-top:16px">
<h3 style="margin:0 0 4px">Notice at the top</h3><p class="muted small" style="margin:0">One line across the top of your shop, for a sale, a discount code or a holiday. Leave it empty to take it off.</p>
<input name="notice" maxlength="120" value="${esc(look.notice ?? "")}" placeholder="Free delivery in Lekki this week · Use XMAS for 20% off">
<div class="actions"><button class="ghost small">Save the notice</button></div></form>`
          : "";
      const lookForm = look
        ? `${noticeForm}<form method="post" action="/home/posters/shop-look" enctype="multipart/form-data" style="margin-top:16px">
<h3 style="margin:0 0 4px">How your shop looks</h3><p class="muted small" style="margin:0">Your logo comes from Settings.</p>
<div class="row"><label>Your colour <span class="muted">(buttons and highlights)</span><input type="color" name="accent" value="${esc(look.accent ?? "#c6ff1f")}" style="height:44px"></label>
<label style="align-self:end"><input type="checkbox" name="plain"${look.accent ? "" : " checked"}> Use yarnOga's colours</label></div>
<label>Cover photo <span class="muted">(JPEG or PNG, up to 5 MB; a wide photo of your shop or your best work)</span><input type="file" name="cover" accept="image/jpeg,image/png"></label>
${look.cover ? `<label><input type="checkbox" name="nocover"> Take the cover photo off</label>` : ""}
<div class="actions"><button class="ghost small">Save the look</button></div></form>
<form method="post" action="/home/posters/shop-contact" style="margin-top:16px">
<h3 style="margin:0 0 4px">Where customers find you</h3><p class="muted small" style="margin:0">Leave anything empty to keep it off your shop. The rest of the page fills itself: "What you do", "What customers often ask" and opening hours come from <a href="/home/settings">Settings</a>, delivery areas and fees from Delivery, ratings from your customers, and "Popular" from your orders.</p>
<label>Shop address <span class="muted">(customers tap Directions and their map app opens on it)</span><input name="address" maxlength="200" value="${esc(look.address ?? "")}" placeholder="12 Allen Avenue, Ikeja, Lagos"></label>
<div class="row">${NETWORKS.map((n) => `<label>${SOCIALS[n].name}<input name="${n}" maxlength="200" value="${esc(look.socials[n] ?? "")}" placeholder="@yourshop or the page's link"></label>`).join("")}</div>
<div class="actions"><button class="ghost small">Save</button></div></form>`
        : "";
      const listing = owner && ctx.deps.shop.directory ? await ctx.deps.shop.directory.store.get(biz.id).catch(() => null) : null;
      const directoryForm = listing
        ? `<form method="post" action="/home/posters/shop-directory" style="margin-top:16px">
<h3 style="margin:0 0 4px">yarnOga directory</h3><p class="muted small" style="margin:0">Free. People looking for a business near them find your card at <a href="${esc(ctx.deps.shop.directory!.link)}" target="_blank" rel="noopener">${esc(ctx.deps.shop.directory!.link.replace(/^https:\/\//, ""))}</a> and open your shop page. It shows your name, what you sell, your area and city, your logo or cover photo and opening hours, never your number.${listing.hidden ? " <b>The yarnOga team has paused your listing.</b> Message support if that's a mistake." : ""}</p>
<label><input type="checkbox" name="listed"${listing.listed ? " checked" : ""}> Show my shop in the directory</label>
<div class="row"><label>What you sell<select name="category"><option value="">Choose…</option>${CATEGORIES.map((cat) => `<option value="${cat.id}"${listing.category === cat.id ? " selected" : ""}>${esc(cat.name)}</option>`).join("")}</select></label>
<label>Area <span class="muted">(optional)</span><input name="area" maxlength="40" value="${esc(listing.area ?? "")}" placeholder="Lekki"></label>
<label>City<input name="city" maxlength="40" value="${esc(listing.city ?? "")}" placeholder="Lagos"></label></div>
<div class="actions"><button class="ghost small">Save</button></div></form>`
        : "";
      return `<div class="card"><h2 style="margin-top:0">Your shop link</h2>
<p>Put it in your Instagram bio, on your WhatsApp status or on flyers. Customers see your products and prices, pick how many, and WhatsApp opens with their order already typed.</p>
<p style="word-break:break-all"><a href="${esc(link)}" target="_blank" rel="noopener"><b>${esc(link)}</b></a></p>${rename}${lookForm}${directoryForm}</div>`;
    } catch (err) {
      ctx.log.error("Owner app: shop link failed:", err);
      return "";
    }
  };

  app.post("/posters/shop-name", async (c) => {
    const denied = await ctx.ownerOnly(c);
    if (denied) return denied;
    if (!ctx.deps.shop) return c.notFound();
    const result = await ctx.deps.shop.rename(c.get("biz").id, field(await c.req.parseBody(), "slug", 60));
    return c.redirect(`/home/posters?msg=${result.ok ? "shop_renamed" : result.reason === "taken" ? "shop_taken" : "shop_name"}`, 303);
  });

  app.post("/posters/shop-look", async (c) => {
    const denied = await ctx.ownerOnly(c);
    if (denied) return denied;
    const look = ctx.deps.shop?.look;
    if (!look) return c.notFound();
    const biz = c.get("biz");
    const form = (await c.req.parseBody()) as Record<string, unknown>;
    const accent = field(form, "accent", 7).toLowerCase();
    let cover: { data: Uint8Array; type: string } | null = null;
    const file = form.cover;
    if (file instanceof File && file.size > 0) {
      const data = new Uint8Array(await file.arrayBuffer());
      const type = isPhoto(data);
      if (file.size > 5 * 1024 * 1024 || !type) return c.redirect("/home/posters?msg=shop_cover_bad", 303);
      cover = { data, type };
    }
    try {
      await look.setAccent(biz.id, form.plain || !/^#[0-9a-f]{6}$/.test(accent) ? null : accent);
      if (cover) await look.saveCover(biz.id, cover.data, cover.type);
      else if (form.nocover) await look.removeCover(biz.id);
    } catch (err) {
      ctx.log.error("Owner app: saving the shop's look failed:", err);
      return c.redirect("/home/posters?msg=shop_look_failed", 303);
    }
    return c.redirect("/home/posters?msg=shop_look", 303);
  });

  app.post("/posters/shop-notice", async (c) => {
    const denied = await ctx.ownerOnly(c);
    if (denied) return denied;
    const look = ctx.deps.shop?.look;
    if (!look) return c.notFound();
    try {
      await look.saveNotice(c.get("biz").id, field(await c.req.parseBody(), "notice", 120) || null);
    } catch (err) {
      ctx.log.error("Owner app: saving the shop's notice failed:", err);
      return c.redirect("/home/posters?msg=shop_look_failed", 303);
    }
    return c.redirect("/home/posters?msg=shop_notice", 303);
  });

  app.post("/posters/shop-contact", async (c) => {
    const denied = await ctx.ownerOnly(c);
    if (denied) return denied;
    const look = ctx.deps.shop?.look;
    if (!look) return c.notFound();
    const form = (await c.req.parseBody()) as Record<string, unknown>;
    const socials: ShopSocials = {};
    for (const n of NETWORKS) {
      const typed = field(form, n, 200);
      if (!typed) continue;
      const link = socialLink(n, typed);
      if (!link) return c.redirect(`/home/posters?msg=shop_social_bad`, 303);
      socials[n] = link;
    }
    try {
      await look.saveContact(c.get("biz").id, field(form, "address", 200) || null, socials);
    } catch (err) {
      ctx.log.error("Owner app: saving the shop's address and pages failed:", err);
      return c.redirect("/home/posters?msg=shop_look_failed", 303);
    }
    return c.redirect("/home/posters?msg=shop_contact", 303);
  });

  app.post("/posters/shop-directory", async (c) => {
    const denied = await ctx.ownerOnly(c);
    if (denied) return denied;
    const directory = ctx.deps.shop?.directory;
    if (!directory) return c.notFound();
    const form = (await c.req.parseBody()) as Record<string, unknown>;
    const category = field(form, "category", 20);
    const typed = [field(form, "area", 40), field(form, "city", 40)].filter(Boolean).join(", ");
    const place = field(form, "city", 40) ? parsePlace(typed) : null;
    const listed = Boolean(form.listed);
    if (listed && (!isCategory(category) || !place)) return c.redirect("/home/posters?msg=directory_missing", 303);
    const biz = c.get("biz");
    try {
      const before = await directory.store.get(biz.id);
      await directory.store.save(biz.id, {
        ...(isCategory(category) ? { category } : {}),
        ...(place ? { area: place.area, city: place.city } : {}),
        ...(before?.listed !== listed ? { listed } : {}),
      });
    } catch (err) {
      ctx.log.error("Owner app: saving the directory listing failed:", err);
      return c.redirect("/home/posters?msg=shop_look_failed", 303);
    }
    return c.redirect(`/home/posters?msg=${listed ? "directory_on" : "directory_off"}`, 303);
  });

  // ---- QR posters ----
  const posterInput = async (c: AppContext) => {
    const biz = c.get("biz");
    const info = await biz.data.info().catch(() => null);
    const orientation: Orientation = c.req.query("o") === "landscape" ? "landscape" : "portrait";
    const lang: PosterLang = c.req.query("lang") === "fr" ? "fr" : "en";
    return {
      businessName: info?.name ?? biz.name,
      whatsappNumber: info?.whatsappNumber ?? null,
      logo: await biz.logo().catch(() => null),
      tagline: (c.req.query("tagline") ?? "").slice(0, 70) || null,
      colour: safeColour(`#${(c.req.query("colour") ?? "").replace(/^#/, "")}`),
      orientation,
      lang,
    };
  };

  app.get("/posters", async (c) => {
    const p = await posterInput(c);
    const shop = await shopCard(c);
    if (!p.whatsappNumber) {
      return ctx.render(
        c,
        "QR posters",
        "/home/posters",
        `${shop}<p>Posters need the WhatsApp number your customers message. ${c.get("user").role === "owner" ? `<a href="/home/settings">Add it in Settings</a>` : "Ask the owner to add it in Settings"}, then come back.</p>`,
      );
    }
    const qs = (o: Orientation, ext: string) =>
      `/home/posters/poster.${ext}?o=${o}&lang=${p.lang}&colour=${encodeURIComponent(p.colour.slice(1))}${p.tagline ? `&tagline=${encodeURIComponent(p.tagline)}` : ""}`;
    const preview = (o: Orientation) => `<div class="card"><h3>${o === "portrait" ? "Portrait (A4 upright)" : "Landscape (A4 sideways)"}</h3>
<img src="${qs(o, "png")}" alt="${o} poster preview" style="width:100%;border-radius:8px;background:#fff" loading="lazy">
<div class="actions"><a class="button small" href="${qs(o, "pdf")}" download>Download PDF to print</a><a class="button ghost small" href="${qs(o, "png")}" download>Download picture</a></div></div>`;
    return ctx.render(
      c,
      "QR posters",
      "/home/posters",
      `${shop}<p>Put these at your counter, door or window. Customers scan the code with their phone camera and a WhatsApp chat with your bot opens, with a greeting already typed.</p>
<form method="get" class="card"><div class="row">
<label>Language<select name="lang"><option value="en"${p.lang === "en" ? " selected" : ""}>English</option><option value="fr"${p.lang === "fr" ? " selected" : ""}>Français</option></select></label>
<label>Colour<input type="color" name="colour" value="${esc(p.colour)}" style="height:44px"></label></div>
<label>Line under the number <span class="muted">(optional, e.g. what you sell)</span><input name="tagline" maxlength="70" value="${esc(p.tagline ?? "")}" placeholder="Flyers, banners and branded shirts"></label>
<div class="actions"><button class="ghost">Update posters</button></div></form>
<div class="cards" style="margin-top:16px;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${preview("portrait")}${preview("landscape")}</div>
<p class="muted small">The code opens a chat with ${esc(showWaId(p.whatsappNumber))}. Print on A4 or bigger, and test it with your own phone before putting it up.</p>`,
    );
  });

  app.get("/posters/poster.png", async (c) => {
    const p = await posterInput(c);
    if (!p.whatsappNumber) return c.notFound();
    const png = await renderPoster({ ...p, whatsappNumber: p.whatsappNumber });
    return c.body(new Uint8Array(png) as unknown as ArrayBuffer, 200, { "Content-Type": "image/png", "Content-Disposition": `inline; filename="poster-${p.orientation}.png"` });
  });

  app.get("/posters/poster.pdf", async (c) => {
    const p = await posterInput(c);
    if (!p.whatsappNumber) return c.notFound();
    const pdf = await renderPosterPdf({ ...p, whatsappNumber: p.whatsappNumber });
    return c.body(pdf as unknown as ArrayBuffer, 200, { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="poster-${p.orientation}.pdf"` });
  });

  // ---- Export (owners only) ----
  app.use("/export/*", async (c, next) => (await ctx.ownerOnly(c)) ?? next());
  app.use("/export", async (c, next) => (await ctx.ownerOnly(c)) ?? next());

  app.get("/export", async (c) => {
    const biz = c.get("biz");
    const info = await biz.data.info();
    const at = ctx.now();
    const lagos = new Date(at.getTime() + 3_600_000).toISOString();
    const thisMonth = lagos.slice(0, 7);
    const firstOfMonth = `${thisMonth}-01`;
    const sheetUrl = info?.sheetKey ? `${ctx.deps.publicUrl}/home/sheet/${biz.id}/${info.sheetKey}.csv` : null;
    return ctx.render(
      c,
      "Export orders and sales",
      "/home/export",
      `<h2>Spreadsheet (CSV)</h2>
<p>Every quote and order between two dates: order number, status, dates, customer, items and total. Opens in Excel, Google Sheets or Numbers.</p>
<form method="get" action="/home/export/orders.csv" class="card"><div class="row">
<label>From<input type="date" name="from" value="${firstOfMonth}" required></label><label>To (including)<input type="date" name="to" value="${lagos.slice(0, 10)}" required></label></div>
<div class="actions"><button>Download CSV</button></div></form>
<h2>Google Sheets, always up to date</h2>
${
  sheetUrl
    ? `<p>Paste this into cell A1 of a Google Sheet. The sheet then fills itself with your last 12 months of orders and refreshes about every hour.</p>
<p class="card" style="word-break:break-all"><code>=IMPORTDATA("${esc(sheetUrl)}")</code></p>
<p class="muted small">Anyone with this link can see your orders, so only paste it into sheets you control. If it gets out, make a new link: the old one stops working.</p>
<form method="post" action="/home/export/new-sheet-link"><button class="ghost small">Make a new link</button></form>`
    : `<p class="muted">This needs migration 0049. Ask yarnOga support.</p>`
}
<h2>PDF sales report</h2>
<p>A printable report for one month: quotes, orders, money paid in and still owed, and every order.</p>
<form method="get" action="/home/export/report.pdf" class="card"><label>Month<input type="month" name="month" value="${thisMonth}" required></label>
<div class="actions"><button>Download PDF</button></div></form>`,
    );
  });

  app.get("/export/orders.csv", async (c) => {
    const from = lagosMidnight(c.req.query("from") ?? "");
    const toDay = lagosMidnight(c.req.query("to") ?? "");
    if (!from || !toDay || toDay < from) return c.redirect("/home/export?msg=bad", 303);
    const to = new Date(toDay.getTime() + 86_400_000);
    const rows = await c.get("biz").data.exportRows(from, to);
    const name = `orders-${c.req.query("from")}-to-${c.req.query("to")}.csv`;
    return c.body(ordersCsv(rows, c.get("biz").currency), 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` });
  });

  app.get("/export/report.pdf", async (c) => {
    const month = c.req.query("month") ?? "";
    const range = lagosMonth(month);
    if (!range) return c.redirect("/home/export?msg=bad", 303);
    const biz = c.get("biz");
    const rows = await biz.data.exportRows(range[0], range[1]);
    const label = new Date(range[0].getTime() + 3_600_000).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    const pdf = salesReportPdf({ businessName: biz.name, period: label, rows, generatedAt: ctx.now(), currency: biz.currency });
    return c.body(pdf as unknown as ArrayBuffer, 200, { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="sales-${month}.pdf"` });
  });

  app.post("/export/new-sheet-link", async (c) => {
    await c.get("biz").data.newSheetKey();
    return c.redirect("/home/export?msg=new_link", 303);
  });
}

function today(d: Date): string {
  return new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);
}
