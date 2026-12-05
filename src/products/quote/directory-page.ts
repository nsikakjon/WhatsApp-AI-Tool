import { Hono, type Context } from "hono";
import { compress } from "hono/compress";
import { html, raw } from "hono/html";
import { mark } from "../../core/brand.js";
import { nextOpenText, openState } from "./about.js";
import { CATEGORIES, categoryName, isCategory, type CategoryId, type DirectoryEntry } from "./directory.js";
import { BG, shopTheme, slugify } from "./shop.js";

// The public directory page (QUOTE_DIRECTORY): <PUBLIC_URL>/shops, which
// yarnoga.com/shops forwards to (docs/DIRECTORY.md).
//
// /shops lists every business on the directory, newest first, with a search
// box and chips for what they sell and where they are. Each category and place
// also has its own page that Google can find, like /shops/printing-in-lekki
// ("Printing and signs in Lekki"), /shops/food and /shops/in-uyo; the
// sitemap at /shops/sitemap.xml lists every one that has a business on it.
//
// A business picked as "business of the week" on /dashboard/directory gets a
// big card at the top of every page it belongs on, until its week is up.
//
// Every card opens the business's own shop page. No phone numbers or emails
// are shown here. Like the shop pages it's built for 3G: no libraries, one
// small script for the search box, pictures sized on the server.

export interface DirectoryPageDeps {
  entries(): Promise<DirectoryEntry[]>;
  /** The directory's address people see, e.g. https://yarnoga.com/shops. */
  link: string;
  /**
   * Where the page really lives, <PUBLIC_URL>/shops: what Google is told in
   * canonical links and the sitemap, since yarnoga.com/shops forwards here.
   */
  canonical: string;
  /** "List your business free": the WhatsApp chat that lists a new business, or null when that's off. */
  listLink(source: string): string | null;
  now?: () => Date;
  log?: Pick<Console, "error">;
}

const SITE = "https://yarnoga.com";
const CACHE_MS = 60_000;

/** A place's part of an address: "Lekki Phase 1" -> "lekki-phase-1". */
export const placeSlug = (place: string) => slugify(place);

/** What a page under /shops/ is about: "printing-in-lekki", "food", "in-uyo". Null when it isn't one. */
export function readFilter(path: string): { category: CategoryId | null; place: string | null } | null {
  const m = path.match(/^(?:([a-z]+)-)?in-([a-z0-9-]{2,40})$/);
  if (m) {
    if (m[1] && !isCategory(m[1])) return null;
    return { category: (m[1] as CategoryId | undefined) ?? null, place: m[2]! };
  }
  return isCategory(path) ? { category: path, place: null } : null;
}

export const filterPath = (category: CategoryId | null, place: string | null) =>
  category && place ? `${category}-in-${place}` : category ? category : place ? `in-${place}` : "";

/** The entries a page shows, and the place's own spelling ("Lekki") for its title. */
export function filtered(entries: DirectoryEntry[], f: { category: CategoryId | null; place: string | null }) {
  let placeName: string | null = null;
  const shown = entries.filter((e) => {
    if (f.category && e.category !== f.category) return false;
    if (!f.place) return true;
    if (e.area && placeSlug(e.area) === f.place) return (placeName ??= e.area), true;
    if (placeSlug(e.city) === f.place) return (placeName ??= e.city), true;
    return false;
  });
  return { shown, placeName };
}

/** The places with at least one business, most businesses first: each city, then each area inside it. */
export function places(entries: DirectoryEntry[]): Array<{ slug: string; name: string; count: number; city: boolean }> {
  const count = new Map<string, { name: string; count: number; city: boolean }>();
  const add = (name: string, city: boolean) => {
    const slug = placeSlug(name);
    const row = count.get(slug) ?? { name, count: 0, city };
    row.count++;
    row.city ||= city;
    count.set(slug, row);
  };
  for (const e of entries) {
    add(e.city, true);
    if (e.area) add(e.area, false);
  }
  return [...count.entries()].map(([slug, r]) => ({ slug, ...r })).sort((a, b) => Number(b.city) - Number(a.city) || b.count - a.count || a.name.localeCompare(b.name));
}

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export function createDirectoryPage(deps: DirectoryPageDeps) {
  const app = new Hono();
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? console;
  const base = deps.canonical.replace(/\/+$/, "");
  const appBase = base.replace(/\/shops$/, "");
  let cache: { at: number; entries: DirectoryEntry[] } | null = null;

  async function entries(): Promise<DirectoryEntry[]> {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache.entries;
    const fresh = await deps.entries();
    cache = { at: Date.now(), entries: fresh };
    return fresh;
  }

  app.use("/shops", compress());
  app.use("/shops/*", compress());

  app.get("/shops/sitemap.xml", async (c) => {
    const all = await entries().catch((err) => (log.error("Directory: reading listings failed:", err), [] as DirectoryEntry[]));
    const paths = new Set<string>([""]);
    for (const e of all) {
      const spots = [placeSlug(e.city), ...(e.area ? [placeSlug(e.area)] : [])];
      paths.add(e.category);
      for (const p of spots) {
        paths.add(`in-${p}`);
        paths.add(`${e.category}-in-${p}`);
      }
    }
    const urls = [...paths].map((p) => `<url><loc>${base}${p ? `/${p}` : ""}</loc></url>`).join("");
    return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, 200, {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    });
  });

  const page = async (filter: { category: CategoryId | null; place: string | null }) => {
    const all = await entries();
    const { shown, placeName } = filtered(all, filter);
    const cat = categoryName(filter.category);
    const where = placeName ?? (filter.place ? filter.place.replace(/-/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()) : null);
    const heading = cat && where ? `${cat} in ${where}` : cat ? cat : where ? `Businesses in ${where}` : "Find a business on WhatsApp";
    const title = filter.category || filter.place ? `${heading} | yarnOga shops` : "Shops and businesses near you, on WhatsApp | yarnOga";
    const description =
      shown.length > 0
        ? `${shown.length} ${shown.length === 1 ? "business" : "businesses"}${cat ? ` in ${cat.toLowerCase()}` : ""}${where ? ` in ${where}` : ""} on yarnOga. See their prices and order on WhatsApp.`
        : `Businesses on yarnOga${where ? ` in ${where}` : ""}: see prices and order on WhatsApp. List your business free.`;
    const url = `${base}${filter.category || filter.place ? `/${filterPath(filter.category, filter.place)}` : ""}`;
    const listLink = deps.listLink(filter.place ? `shops ${filter.place}` : "shops");
    const at = now();
    const cityChips = places(all).filter((p) => p.city);
    const areaChips = filter.place ? places(all.filter((e) => placeSlug(e.city) === filter.place)).filter((p) => !p.city) : [];
    const usedCategories = CATEGORIES.filter((ct) => all.some((e) => e.category === ct.id && (!filter.place || filtered([e], { category: null, place: filter.place }).shown.length)));

    /** Business of the week, when it belongs on this page; the latest pick if there's more than one. */
    const star = shown.filter((e) => e.featuredUntil && e.featuredUntil > at).sort((a, b) => b.featuredUntil!.getTime() - a.featuredUntil!.getTime())[0] ?? null;
    const rest = star ? shown.filter((e) => e !== star) : shown;

    const card = (e: DirectoryEntry) => {
      const state = openState(e.hours, at);
      const theme = shopTheme(e.accent);
      const find = [e.name, e.tagline, categoryName(e.category), e.area, e.city].filter(Boolean).join(" ").toLowerCase();
      return html`<li><a class="biz" href="/shop/${e.slug}" data-find="${find}">
  <div class="pic${e.hasCover ? "" : " plain"}" style="--tile:${theme.accent};--tile-ink:${theme.ink}">${e.hasCover
    ? html`<img src="/shop/${e.slug}/cover?w=360" srcset="/shop/${e.slug}/cover?w=360 360w, /shop/${e.slug}/cover?w=720 720w" sizes="(min-width: 640px) 300px, 100vw" alt="" loading="lazy" decoding="async" width="640" height="360">`
    : html`<span class="tile" aria-hidden="true">${initials(e.name)}</span>`}<img class="logo" src="/shop/${e.slug}/logo?w=96" alt="" loading="lazy" decoding="async" width="48" height="48" onerror="this.remove()"></div>
  <div class="body">
    <h3>${e.name}</h3>
    <p class="meta">${categoryName(e.category)} · ${[e.area, e.city].filter(Boolean).join(", ")}</p>
    ${e.tagline ? html`<p class="tag">${e.tagline}</p>` : ""}
    ${state ? html`<p class="status${state.open ? " open" : ""}">${state.open ? `Open now, until ${state.closes}` : state.next ? `Closed, opens ${nextOpenText(state.next)}` : "Closed"}</p>` : ""}
  </div>
</a></li>`;
    };

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: heading,
      url,
      itemListElement: shown.slice(0, 100).map((e, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "LocalBusiness",
          name: e.name,
          url: `${appBase}/shop/${e.slug}`,
          address: { "@type": "PostalAddress", addressLocality: e.city, ...(e.area ? { streetAddress: e.area } : {}), addressCountry: "NG" },
        },
      })),
    };

    const chip = (href: string, label: string, current: boolean) => html`<a href="${href}"${current ? raw(' aria-current="page"') : ""}>${label}</a>`;
    const body = html`
<header class="top"><a class="brand" href="${SITE}">${raw(mark("m", 30))}<span>yarnOga</span></a>${listLink ? html`<a class="pill main" href="${listLink}">List your business free</a>` : ""}</header>
<main>
  <section class="hero">
    <p class="kicker">Shops on yarnOga</p>
    <h1>${heading}</h1>
    <p class="lead">${shown.length
      ? `${shown.length} ${shown.length === 1 ? "business" : "businesses"} that answer on WhatsApp. Tap one to see what they sell and their prices, then order in a chat.`
      : "No businesses here yet."}</p>
    ${all.length > 6 ? html`<input id="find" type="search" placeholder="Search by name or what you need" aria-label="Search businesses">` : ""}
  </section>
  <nav class="chips" aria-label="What they sell">${chip(`/shops${filter.place ? `/in-${filter.place}` : ""}`, "Everything", !filter.category)}${usedCategories.map((ct) =>
    chip(`/shops/${filterPath(ct.id, filter.place)}`, ct.name, filter.category === ct.id),
  )}</nav>
  ${cityChips.length > 1 || filter.place
    ? html`<nav class="chips" aria-label="Where">${chip(`/shops${filter.category ? `/${filter.category}` : ""}`, "Everywhere", !filter.place)}${cityChips.map((p) =>
        chip(`/shops/${filterPath(filter.category, p.slug)}`, p.name, filter.place === p.slug),
      )}${areaChips.map((p) => chip(`/shops/${filterPath(filter.category, p.slug)}`, p.name, filter.place === p.slug))}</nav>`
    : ""}
  ${star ? html`<section class="star" aria-labelledby="star"><h2 id="star">Business of the week</h2><ul class="grid one">${card(star)}</ul></section>` : ""}
  ${rest.length ? html`<ul class="grid" id="list">${rest.map(card)}</ul><p class="none" id="none" hidden>Nothing matches that search.</p>` : ""}
  <section class="cta">
    <h2>Own a business${cat ? ` in ${cat.toLowerCase()}` : ""}${where ? ` in ${where}` : ""}?</h2>
    <p>Get a free shop page with your prices and a place on this list. Customers find you, see what you sell and order on WhatsApp. It takes two minutes in a WhatsApp chat.</p>
    ${listLink ? html`<a class="pill main" href="${listLink}">List your business free</a>` : html`<a class="pill main" href="${SITE}/small-shops.html">See how it works</a>`}
  </section>
</main>
<footer><p>Every business here chose to be listed and can leave any time. Want a listing taken down? <a href="${SITE}/contact.html">Tell us</a>.</p>
<p><a href="${SITE}">yarnoga.com</a> · <a href="${SITE}/privacy.html">Privacy</a> · <a href="${SITE}/terms.html">Terms</a></p></footer>
${all.length > 6
  ? raw(`<script>(function(){var f=document.getElementById("find"),l=document.getElementById("list"),n=document.getElementById("none");if(!f||!l)return;f.addEventListener("input",function(){var q=f.value.trim().toLowerCase(),any=false;l.querySelectorAll("a.biz").forEach(function(a){var ok=!q||a.dataset.find.indexOf(q)>-1;a.parentNode.hidden=!ok;if(ok)any=true});n.hidden=any});})();</script>`)
  : ""}`;
    return { title, description, url, body, jsonLd, index: shown.length > 0 };
  };

  const render = async (c: Context, filter: { category: CategoryId | null; place: string | null }) => {
    try {
      const p = await page(filter);
      return c.html(shell(p.title, p.description, p.url, p.body, p.jsonLd, p.index), p.index || !(filter.category || filter.place) ? 200 : 404, {
        "Cache-Control": "public, max-age=60",
      });
    } catch (err) {
      log.error("Directory page failed:", err);
      return c.html(shell("yarnOga shops", "", base, html`<main><p class="lead">The list couldn't load just now. Please try again in a minute.</p></main>`, null, false), 503);
    }
  };

  app.get("/shops", (c) => render(c, { category: null, place: null }));
  app.get("/shops/", (c) => c.redirect("/shops", 301));
  app.get("/shops/:filter", (c) => {
    const f = readFilter(c.req.param("filter").toLowerCase());
    return f ? render(c, f) : c.redirect("/shops", 302);
  });

  return app;
}

function shell(title: string, description: string, url: string, body: unknown, jsonLd: unknown, index: boolean) {
  const lime = shopTheme(null);
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
${index ? "" : raw('<meta name="robots" content="noindex">')}
<meta property="og:type" content="website"><meta property="og:site_name" content="yarnOga"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/img/og-small-business.jpg"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${BG}">
<link rel="icon" type="image/png" href="${SITE}/img/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@700&family=Instrument+Sans:wght@400;600&family=Schibsted+Grotesk:wght@700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
${jsonLd ? raw(`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`) : ""}
<style>
  /* yarnOga's colours and type, as on yarnoga.com and the shop pages. */
  :root { --bg: ${BG}; --edge: rgba(255,255,255,.16); --text: #f3f1e6; --muted: rgba(243,241,230,.68); --accent: ${lime.accent}; --ink: ${lime.ink}; --hi: ${lime.hi}; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.5 "Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; }
  body::before { content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none; background:
    radial-gradient(60vmax circle at 0% 8%, rgba(198,255,31,.18), transparent 62%),
    radial-gradient(55vmax circle at 100% 46%, rgba(46,229,160,.12), transparent 62%); }
  a { color: var(--hi); text-underline-offset: 3px; }
  .top, main, footer { max-width: 1040px; margin: 0 auto; padding-left: 16px; padding-right: 16px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 16px; padding-bottom: 8px; }
  .brand { display: inline-flex; align-items: center; gap: 8px; color: var(--text); text-decoration: none; font: 700 1.2rem "Chakra Petch", Arial, sans-serif; }
  .pill { display: inline-flex; align-items: center; min-height: 42px; padding: 8px 18px; border-radius: 999px; border: 1px solid var(--edge); background: rgba(255,255,255,.07); color: var(--text); text-decoration: none; font-size: 14px; font-weight: 600; }
  .pill.main { background: var(--accent); color: var(--ink); border-color: var(--accent); }
  .top .pill { min-height: 38px; padding: 6px 14px; }
  .hero { padding: 24px 0 8px; }
  .kicker { margin: 0 0 6px; font: 700 .9rem "Schibsted Grotesk", Arial, sans-serif; letter-spacing: .02em; color: var(--hi); }
  h1 { font: 700 clamp(1.8rem, 5vw, 2.6rem)/1.1 "Chakra Petch", Arial, sans-serif; margin: 0; letter-spacing: -.01em; }
  .lead { color: var(--muted); max-width: 640px; margin: 10px 0 0; }
  #find { width: 100%; max-width: 560px; margin-top: 16px; padding: 12px 16px; border-radius: 999px; border: 1px solid var(--edge); background: rgba(255,255,255,.07); color: var(--text); font: 16px "Instrument Sans", sans-serif; }
  #find:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
  .chips { display: flex; gap: 8px; overflow-x: auto; padding: 12px 0 2px; scrollbar-width: none; }
  .chips::-webkit-scrollbar { display: none; }
  .chips a { flex: none; padding: 6px 14px; border-radius: 999px; border: 1px solid var(--edge); background: rgba(255,255,255,.06); color: var(--text); text-decoration: none; font-size: 14px; font-weight: 600; }
  .chips a[aria-current] { background: var(--accent); color: var(--ink); border-color: var(--accent); }
  .grid { list-style: none; padding: 0; margin: 20px 0 0; display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
  .grid li[hidden] { display: none; }
  .biz { display: flex; flex-direction: column; height: 100%; overflow: hidden; color: var(--text); text-decoration: none; border-radius: 18px; border: 1px solid var(--edge);
    background: linear-gradient(135deg, rgba(255,255,255,.1), rgba(255,255,255,.035)); box-shadow: inset 0 1px 0 rgba(255,255,255,.14), 0 12px 32px rgba(0,0,0,.28); }
  .biz:hover, .biz:focus-visible { border-color: var(--accent); }
  .pic { position: relative; aspect-ratio: 16 / 9; background: #161c18; }
  .pic.plain { aspect-ratio: auto; height: 88px; }
  .pic > img:first-child { width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile { display: grid; place-items: center; width: 100%; height: 100%; background: var(--tile); color: var(--tile-ink); font: 700 2rem "Chakra Petch", Arial, sans-serif; }
  .logo { position: absolute; left: 12px; bottom: -20px; width: 48px; height: 48px; border-radius: 12px; object-fit: contain; background: #fff; border: 3px solid var(--bg); }
  .body { padding: 24px 16px 16px; display: flex; flex-direction: column; gap: 4px; }
  h3 { font: 700 1.15rem/1.25 "Schibsted Grotesk", Arial, sans-serif; margin: 0; }
  .meta, .status, .tag { margin: 0; font-size: 14px; color: var(--muted); }
  .tag { color: var(--text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .status { display: flex; align-items: center; gap: 6px; }
  .status::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .status.open { color: var(--text); }
  .status.open::before { background: #2ee5a0; box-shadow: 0 0 0 3px rgba(46,229,160,.2); }
  .none { color: var(--muted); }
  .star { margin-top: 20px; }
  .star h2 { font: 700 .9rem "Schibsted Grotesk", Arial, sans-serif; letter-spacing: .02em; color: var(--hi); margin: 0; }
  .grid.one { margin-top: 10px; grid-template-columns: minmax(0, 520px); }
  .star .biz { border-color: var(--accent); }
  .cta { margin: 32px 0 8px; padding: 20px; border-radius: 18px; border: 1px solid var(--accent); background: rgba(198,255,31,.06); }
  .cta h2 { font: 700 1.3rem/1.2 "Chakra Petch", Arial, sans-serif; margin: 0 0 6px; }
  .cta p { margin: 0 0 14px; color: var(--muted); max-width: 620px; }
  footer { padding-top: 16px; padding-bottom: 32px; color: var(--muted); font-size: 14px; }
  footer a { color: var(--text); }
  @media (max-width: 420px) { .top .pill { font-size: 13px; padding: 6px 12px; } }
</style>
</head>
<body>${body}</body>
</html>`;
}
