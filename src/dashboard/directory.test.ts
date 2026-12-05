import { describe, expect, it } from "vitest";
import { contactKey, renderDirectoryAdmin, type AdminListing } from "./directory.js";

const NOW = new Date("2026-12-07T12:00:00Z");
const listing = (over: Partial<AdminListing>): AdminListing => ({
  id: "b1",
  name: "Ada's Prints",
  slug: "adas-prints",
  category: "printing",
  area: "Lekki",
  city: "Lagos",
  listed: true,
  hidden: false,
  showing: true,
  listedAt: new Date("2026-12-05T10:00:00Z"),
  featuredUntil: null,
  ...over,
});

describe("contactKey", () => {
  it("keeps emails in lower case and phone numbers as digits", () => {
    expect(contactKey(" Hello@Shop.COM ")).toBe("hello@shop.com");
    expect(contactKey("0803 123 4567")).toBe("2348031234567");
    expect(contactKey("not a contact")).toBeNull();
  });
});

describe("the dashboard's directory page", () => {
  const data = {
    listings: [
      listing({}),
      listing({ id: "b2", name: "Spam Co", slug: "spam", hidden: true, showing: false, listedAt: new Date("2026-11-01T10:00:00Z") }),
      listing({ id: "b3", name: "No Number Yet", slug: "nn", showing: false }),
    ],
    sources: [{ source: "shops lekki", started: 3, finished: 2 }],
    dnc: [{ contact: "no@thanks.ng", name: "Thanks Ltd", note: "Replied STOP", createdAt: new Date("2026-12-01T10:00:00Z") }],
  };

  it("counts listings and offers Hide and Show again", () => {
    const page = renderDirectoryAdmin(data, { now: NOW, link: "https://yarnoga.com/shops" });
    expect(page).toContain("On the directory now");
    expect(page).toContain('action="/dashboard/directory/b1/hide"');
    expect(page).toContain('action="/dashboard/directory/b2/show"');
    expect(page).toContain("Hidden by you");
    expect(page).toContain("Not showing yet");
    expect(page).toContain("shops lekki");
    expect(page).toContain("Thanks Ltd");
  });

  it("offers business of the week on showing listings, and Stop on the current one", () => {
    const page = renderDirectoryAdmin(data, { now: NOW, link: "x" });
    expect(page).toContain('action="/dashboard/directory/b1/feature"');
    expect(page).not.toContain('action="/dashboard/directory/b2/feature"');
    expect(page).not.toContain('action="/dashboard/directory/b3/feature"');
    const starred = renderDirectoryAdmin({ ...data, listings: [listing({ featuredUntil: new Date(NOW.getTime() + 86_400_000) })] }, { now: NOW, link: "x" });
    expect(starred).toContain("<b>Business of the week</b>");
    expect(starred).toContain('action="/dashboard/directory/b1/unfeature"');
  });

  it("says plainly whether a contact may be reached", () => {
    expect(renderDirectoryAdmin(data, { now: NOW, link: "x", check: "NO@thanks.ng" })).toContain("Don't contact");
    expect(renderDirectoryAdmin(data, { now: NOW, link: "x", check: "yes@shop.ng" })).toContain("isn't on the list");
  });

  it("explains when it can't load", () => {
    expect(renderDirectoryAdmin("error", { now: NOW, link: "x" })).toContain("migration 0108");
  });
});
