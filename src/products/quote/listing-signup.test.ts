import { describe, expect, it } from "vitest";
import type { Product, ProductContext } from "../../core/product.js";
import type { IncomingMessage } from "../../core/whatsapp/types.js";
import type { Signup } from "./chat-signup.js";
import type { DirectoryStore, Listing } from "./directory.js";
import { phoneDigits, withListingSignup, type ListingSignup, type ListingSignupStore } from "./listing-signup.js";

const LINE = "line-1";
const OWNER = "2348031234567";

const msg = (text: string, extra: Partial<IncomingMessage> = {}): IncomingMessage =>
  ({ waMessageId: `w-${text}-${Math.random()}`, from: OWNER, businessNumberId: LINE, type: "text", text, timestamp: new Date(), ...extra }) as IncomingMessage;

function setup(opts: { owned?: { id: string; name: string; whatsappNumber: string | null }; signup?: Partial<Signup> } = {}) {
  const rows = new Map<string, ListingSignup>();
  const numbers = new Map<string, string>();
  const listings = new Map<string, Listing>();
  const covers: string[] = [];
  const created: string[] = [];
  let signup: Partial<Signup> | null = opts.signup ?? null;
  let owned = opts.owned ?? null;
  const store: ListingSignupStore = {
    async get(waId) {
      return rows.get(waId) ?? null;
    },
    async save(waId, c) {
      const { finished: _f, ...rest } = c;
      const before = rows.get(waId) ?? { waId, step: "name", businessId: null, businessName: null, category: null, area: null, city: null, whatsappNumber: null, source: null, updatedAt: new Date() };
      rows.set(waId, { ...before, ...rest, updatedAt: new Date() });
    },
    async businessOf() {
      return owned;
    },
    async setNumber(id, digits) {
      numbers.set(id, digits);
    },
  };
  const directory: DirectoryStore = {
    async get(id) {
      return listings.get(id) ?? { listed: false, category: null, area: null, city: null, hidden: false };
    },
    async save(id, c) {
      listings.set(id, { ...(await directory.get(id))!, ...c });
    },
    async entries() {
      return [];
    },
  };
  const inner: Product = { name: "line", handle: async (m) => ({ text: `inner: ${m.text}` }) };
  const bot = withListingSignup(inner, {
    numberId: LINE,
    store,
    directory,
    signups: {
      async get() {
        return signup as Signup | null;
      },
      async save(_waId, c) {
        signup = { ...signup, ...c } as Partial<Signup>;
      },
      async createBusiness(b) {
        created.push(b.name);
        owned = { id: "new-biz", name: b.name, whatsappNumber: null };
        return "new-biz";
      },
    },
    shopLink: async (_id, name) => `https://yarnoga.com/s/${name.toLowerCase().replace(/\W+/g, "-")}`,
    saveCover: async (id) => void covers.push(id),
    directoryLink: "https://yarnoga.com/shops",
    alertWaId: "2340000000000",
    log: { error: () => undefined },
  });
  const ctx = {
    downloadMedia: async () => ({ data: new Blob([new Uint8Array([0xff, 0xd8, 0xff])]), mimeType: "image/jpeg" }),
  } as unknown as ProductContext;
  const say = (text: string, extra?: Partial<IncomingMessage>) => bot.handle(msg(text, extra), ctx);
  return { say, rows, numbers, listings, covers, created, signup: () => signup };
}

describe("phoneDigits", () => {
  it("reads Nigerian and international numbers", () => {
    expect(phoneDigits("0803 123 4567")).toBe("2348031234567");
    expect(phoneDigits("+234 (803) 123-4567")).toBe("2348031234567");
    expect(phoneDigits("447700900123")).toBe("447700900123");
    expect(phoneDigits("12345")).toBeNull();
    expect(phoneDigits("Lekki, Lagos")).toBeNull();
  });
});

describe("List my business", () => {
  it("asks four questions and a photo, then makes a Free business with its card on the directory", async () => {
    const t = setup();
    expect((await t.say("List my business shops lekki"))?.text).toContain("what's your business called?");
    expect(t.rows.get(OWNER)?.source).toBe("shops lekki");
    expect((await t.say("Ada's Prints"))?.list?.rows).toHaveLength(10);
    expect((await t.say("list as printing"))?.text).toContain("Which area and city");
    const number = await t.say("Allen Avenue, Ikeja");
    expect(number?.buttons?.body).toContain("+234 803 123 4567");
    expect((await t.say("use this number"))?.buttons?.body).toContain("photo");
    expect(t.created).toEqual([]);

    const done = await t.say("", { type: "image", mediaId: "m1", text: undefined });
    expect(done?.text).toContain("*Ada's Prints* is on the yarnOga directory under Printing and signs, Allen Avenue, Ikeja");
    expect(done?.text).toContain("https://yarnoga.com/s/ada-s-prints");
    expect(done?.text).toContain("Send *prices*");
    expect(done?.notify?.[0]?.text).toContain("New directory listing (new business): Ada's Prints");
    expect(done?.notify?.[0]?.text).toContain("From: shops lekki");
    expect(t.created).toEqual(["Ada's Prints"]);
    expect(t.numbers.get("new-biz")).toBe(OWNER);
    expect(t.covers).toEqual(["new-biz"]);
    expect(t.listings.get("new-biz")).toMatchObject({ listed: true, category: "printing", area: "Allen Avenue", city: "Ikeja" });
    expect(t.signup()).toMatchObject({ step: "done", businessId: "new-biz", businessName: "Ada's Prints" });
    expect(t.rows.get(OWNER)?.step).toBe("done");

    // Afterwards the line works as before.
    expect((await t.say("hello"))?.text).toBe("inner: hello");
  });

  it("takes another number and lets the photo be skipped", async () => {
    const t = setup();
    await t.say("list my shop");
    await t.say("Mama Put");
    await t.say("list as food");
    await t.say("Uyo");
    expect((await t.say("call me"))?.buttons?.body).toBeDefined();
    await t.say("0805 000 1111");
    const done = await t.say("skip photo");
    expect(done?.text).toContain("Food and drinks, Uyo");
    expect(t.numbers.get("new-biz")).toBe("2348050001111");
    expect(t.covers).toEqual([]);
  });

  it("lists an owner's existing business without asking its name or number", async () => {
    const t = setup({ owned: { id: "biz-9", name: "Glam Hub", whatsappNumber: "2348000000009" }, signup: { step: "done" } });
    const first = await t.say("List your business free");
    expect(first?.text).toContain("*Glam Hub*");
    await t.say("list as beauty");
    const done = await t.say("Ajah, Lagos");
    expect(done?.text).toContain("*Glam Hub* is on the yarnOga directory");
    expect(done?.text).not.toContain("Send *prices*");
    expect(t.created).toEqual([]);
    expect(t.listings.get("biz-9")?.listed).toBe(true);

    expect((await t.say("unlist"))?.text).toContain("off the yarnOga directory");
    expect(t.listings.get("biz-9")?.listed).toBe(false);
  });

  it("asks an owner part way through signing up to finish that first", async () => {
    const t = setup({ signup: { step: "prices" } });
    expect((await t.say("list my business"))?.text).toContain("finish your sign-up first");
  });

  it("can be stopped, and leaves other numbers and other messages alone", async () => {
    const t = setup();
    await t.say("list my business");
    expect((await t.say("cancel"))?.text).toContain("nothing was listed");
    expect((await t.say("hi"))?.text).toBe("inner: hi");
    const elsewhere = await t.say("list my business", { businessNumberId: "other" });
    expect(elsewhere?.text).toBe("inner: list my business");
  });
});
