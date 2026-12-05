import { describe, expect, it } from "vitest";
import type { DirectoryEntry } from "./directory.js";
import { createDirectoryPage, filtered, places, readFilter } from "./directory-page.js";

const entry = (over: Partial<DirectoryEntry>): DirectoryEntry => ({
  id: "b1",
  name: "Ada's Prints",
  slug: "adas-prints",
  tagline: "Flyers, banners and cards",
  category: "printing",
  area: "Lekki",
  city: "Lagos",
  hasCover: false,
  hours: null,
  accent: null,
  listedAt: null,
  featuredUntil: null,
  ...over,
});

const ENTRIES = [
  entry({}),
  entry({ id: "b2", name: "Mama Put Kitchen", slug: "mama-put", category: "food", area: "Ikeja", tagline: null, hasCover: true }),
  entry({ id: "b3", name: "Uyo Glam", slug: "uyo-glam", category: "beauty", area: "Ewet Housing", city: "Uyo" }),
  entry({ id: "b4", name: "Lekki Bites", slug: "lekki-bites", category: "food", area: "Lekki", hours: { mon: ["08:00", "20:00"], tue: ["08:00", "20:00"], wed: ["08:00", "20:00"], thu: ["08:00", "20:00"], fri: ["08:00", "20:00"], sat: ["08:00", "20:00"], sun: ["08:00", "20:00"] } }),
];

function app(entries = ENTRIES) {
  return createDirectoryPage({
    entries: async () => entries,
    link: "https://yarnoga.com/shops",
    canonical: "https://app.yarnoga.com/shops",
    listLink: (source) => `https://wa.me/2347048971600?text=${encodeURIComponent(`List my business ${source}`)}`,
    now: () => new Date("2026-12-07T11:00:00Z"),
    log: { error: () => undefined },
  });
}

describe("readFilter", () => {
  it("reads category and place pages", () => {
    expect(readFilter("printing-in-lekki")).toEqual({ category: "printing", place: "lekki" });
    expect(readFilter("in-port-harcourt")).toEqual({ category: null, place: "port-harcourt" });
    expect(readFilter("food")).toEqual({ category: "food", place: null });
  });

  it("turns down anything else", () => {
    expect(readFilter("cars-in-lekki")).toBeNull();
    expect(readFilter("sitemap")).toBeNull();
    expect(readFilter("in-")).toBeNull();
  });
});

describe("filtered and places", () => {
  it("matches an area or a city", () => {
    expect(filtered(ENTRIES, { category: null, place: "lagos" }).shown.map((e) => e.id)).toEqual(["b1", "b2", "b4"]);
    expect(filtered(ENTRIES, { category: "food", place: "lekki" })).toMatchObject({ shown: [{ id: "b4" }], placeName: "Lekki" });
    expect(filtered(ENTRIES, { category: "beauty", place: "lekki" }).shown).toEqual([]);
  });

  it("lists cities first, busiest first, then areas", () => {
    expect(places(ENTRIES).map((p) => p.slug)).toEqual(["lagos", "uyo", "lekki", "ewet-housing", "ikeja"]);
  });
});

describe("the directory page", () => {
  it("lists every business with its shop link, and never a phone number", async () => {
    const res = await app().request("/shops");
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain("Ada&#39;s Prints");
    expect(page).toContain('href="/shop/mama-put"');
    expect(page).toContain("/shop/mama-put/cover?w=360");
    expect(page).toContain("4 businesses");
    expect(page).toContain("Open now, until 20:00");
    expect(page).toContain("List your business free");
    expect(page).not.toContain("2348");
    expect(page).toContain('"@type":"LocalBusiness"');
  });

  it("has a page for each category and place, titled for Google", async () => {
    const page = await (await app().request("/shops/food-in-lekki")).text();
    expect(page).toContain("<title>Food and drinks in Lekki | yarnOga shops</title>");
    expect(page).toContain("Lekki Bites");
    expect(page).not.toContain("Mama Put Kitchen");
    expect(page).toContain('<link rel="canonical" href="https://app.yarnoga.com/shops/food-in-lekki">');
  });

  it("keeps empty pages out of Google, and sends unknown ones to the main list", async () => {
    const empty = await app().request("/shops/beauty-in-lekki");
    expect(empty.status).toBe(404);
    expect(await empty.text()).toContain('name="robots" content="noindex"');
    const unknown = await app().request("/shops/whatever");
    expect(unknown.status).toBe(302);
  });

  it("lists every page with a business in the sitemap", async () => {
    const xml = await (await app().request("/shops/sitemap.xml")).text();
    expect(xml).toContain("<loc>https://app.yarnoga.com/shops</loc>");
    expect(xml).toContain("<loc>https://app.yarnoga.com/shops/printing-in-lekki</loc>");
    expect(xml).toContain("<loc>https://app.yarnoga.com/shops/in-uyo</loc>");
    expect(xml).not.toContain("beauty-in-lekki");
  });

  it("puts business of the week at the top of the pages it belongs on, until its week is up", async () => {
    const week = (until: string) => [ENTRIES[0]!, { ...ENTRIES[1]!, featuredUntil: new Date(until) }, ENTRIES[2]!, ENTRIES[3]!];
    const page = await (await app(week("2026-12-10T00:00:00Z")).request("/shops")).text();
    const star = page.indexOf("Business of the week");
    expect(star).toBeGreaterThan(-1);
    expect(page.indexOf('href="/shop/mama-put"')).toBeGreaterThan(star);
    expect(page.indexOf('href="/shop/mama-put"')).toBeLessThan(page.indexOf('id="list"'));
    expect(page.match(/href="\/shop\/mama-put"/g)).toHaveLength(1);
    expect(await (await app(week("2026-12-10T00:00:00Z")).request("/shops/in-uyo")).text()).not.toContain("Business of the week");
    expect(await (await app(week("2026-12-06T00:00:00Z")).request("/shops")).text()).not.toContain("Business of the week");
  });

  it("says sorry rather than breaking when the list can't load", async () => {
    const broken = createDirectoryPage({ entries: async () => Promise.reject(new Error("down")), link: "https://yarnoga.com/shops", canonical: "https://app.yarnoga.com/shops", listLink: () => null, log: { error: () => undefined } });
    const res = await broken.request("/shops");
    expect(res.status).toBe(503);
  });
});
