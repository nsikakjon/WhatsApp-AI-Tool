import { describe, expect, it } from "vitest";
import type { IncomingMessage } from "../../core/whatsapp/types.js";
import { createDirectoryOwner, looksLikePlace, parsePlace, pickedCategory, showable, type DirectoryStore, type Listing } from "./directory.js";

const BIZ = "00000000-0000-0000-0000-0000000000a1";
const msg = (text: string): IncomingMessage => ({ waMessageId: `w-${text}`, from: "2348099990000", type: "text", text, timestamp: new Date() }) as IncomingMessage;

function memoryDirectory(start: Partial<Listing> | null = {}): DirectoryStore & { row: Listing | null; saves: number } {
  const store = {
    row: start && { listed: false, category: null, area: null, city: null, hidden: false, ...start },
    saves: 0,
    async get() {
      return store.row && { ...store.row };
    },
    async save(_id: string, change: Partial<Listing>) {
      store.saves++;
      store.row = { ...store.row!, ...change };
    },
    async entries() {
      return [];
    },
    async claimOffer() {
      return false;
    },
  };
  return store;
}

function owner(store: DirectoryStore, extra: { hasNumber?: boolean; listed?: string[]; now?: () => Date } = {}) {
  return createDirectoryOwner({
    businessId: BIZ,
    businessName: "Ada's Prints",
    store,
    directoryLink: "https://yarnoga.com/shops",
    hasNumber: async () => extra.hasNumber ?? true,
    onListed: async (id) => void extra.listed?.push(id),
    now: extra.now,
  });
}

describe("parsePlace", () => {
  it("reads an area and a city", () => {
    expect(parsePlace("lekki phase 1, lagos")).toEqual({ area: "Lekki Phase 1", city: "Lagos" });
    expect(parsePlace("Ewet Housing, Uyo, Nigeria")).toEqual({ area: "Ewet Housing", city: "Uyo" });
    expect(parsePlace("Ikeja, Lagos State.")).toEqual({ area: "Ikeja", city: "Lagos" });
  });

  it("takes a city on its own, and drops an area that repeats it", () => {
    expect(parsePlace("calabar")).toEqual({ area: null, city: "Calabar" });
    expect(parsePlace("Lagos, Lagos")).toEqual({ area: null, city: "Lagos" });
  });

  it("turns down what isn't a place", () => {
    expect(parsePlace("https://x.com, lagos")).toBeNull();
    expect(parsePlace("a, b, c, d")).toBeNull();
    expect(parsePlace(", ,")).toBeNull();
  });

  it("only treats a comma or a known city as an answer, so other commands still work", () => {
    expect(looksLikePlace("Lekki, Lagos")).toBe(true);
    expect(looksLikePlace("Port Harcourt")).toBe(true);
    expect(looksLikePlace("orders")).toBe(false);
    expect(looksLikePlace("plan")).toBe(false);
  });
});

describe("pickedCategory", () => {
  it("reads a tap on the list", () => {
    expect(pickedCategory("list as printing")).toBe("printing");
    expect(pickedCategory("List as Food")).toBe("food");
    expect(pickedCategory("list as cars")).toBeNull();
    expect(pickedCategory("printing")).toBeNull();
  });
});

describe("list me and unlist", () => {
  it("walks the owner through what they sell and where they are, then lists the shop", async () => {
    const store = memoryDirectory();
    const listed: string[] = [];
    const bot = owner(store, { listed });

    const first = await bot.ownerCommand(msg("list me"));
    expect(first?.text).toContain("yarnoga.com/shops");
    expect(first?.text).toContain("never");
    expect(first?.list?.rows).toHaveLength(10);
    expect(first?.list?.rows[0]).toEqual({ id: "list as printing", title: "Printing and signs" });

    expect((await bot.ownerCommand(msg("list as printing")))?.text).toContain("Which area and city");
    expect(store.row).toMatchObject({ category: "printing", listed: false });

    const done = await bot.ownerCommand(msg("Allen Avenue, Ikeja"));
    expect(done?.text).toContain("Printing and signs, Allen Avenue, Ikeja");
    expect(done?.text).toContain("unlist");
    expect(store.row).toMatchObject({ listed: true, area: "Allen Avenue", city: "Ikeja" });
    expect(listed).toEqual([BIZ]);
  });

  it("lets other commands through while it waits, and asks again for a place it can't read", async () => {
    const store = memoryDirectory();
    const bot = owner(store);
    await bot.ownerCommand(msg("list as food"));
    expect(await bot.ownerCommand(msg("orders"))).toBeNull();
    expect((await bot.ownerCommand(msg("www.site.com, lagos")))?.text).toContain("comma between them");
    expect((await bot.ownerCommand(msg("Uyo")))?.text).toContain("Food and drinks, Uyo");
  });

  it("stops waiting after half an hour", async () => {
    const store = memoryDirectory();
    let t = new Date("2026-12-06T10:00:00Z");
    const bot = owner(store, { now: () => t });
    await bot.ownerCommand(msg("list as food"));
    t = new Date("2026-12-06T10:31:00Z");
    expect(await bot.ownerCommand(msg("Lekki, Lagos"))).toBeNull();
    expect(store.row?.listed).toBe(false);
  });

  it("warns when customers have no number to message", async () => {
    const store = memoryDirectory({ category: "food" });
    const bot = owner(store, { hasNumber: false });
    await bot.ownerCommand(msg("list as food"));
    expect((await bot.ownerCommand(msg("Lekki, Lagos")))?.text).toContain("Until then your card doesn't show");
  });

  it("shows a listed shop its card and offers to change it, without alerting again", async () => {
    const store = memoryDirectory({ listed: true, category: "beauty", area: "Ajah", city: "Lagos" });
    const listed: string[] = [];
    const bot = owner(store, { listed });
    const reply = await bot.ownerCommand(msg("List my shop"));
    expect(reply?.text).toContain("Beauty, hair and spa, Ajah, Lagos");
    expect(reply?.list).toBeDefined();
    await bot.ownerCommand(msg("list as health"));
    await bot.ownerCommand(msg("Ajah, Lagos"));
    expect(listed).toEqual([]);
    expect(store.row).toMatchObject({ listed: true, category: "health" });
  });

  it("takes the shop off with unlist", async () => {
    const store = memoryDirectory({ listed: true, category: "food", city: "Lagos" });
    const bot = owner(store);
    expect((await bot.ownerCommand(msg("unlist")))?.text).toContain("off the yarnOga directory");
    expect(store.row?.listed).toBe(false);
    expect((await bot.ownerCommand(msg("Unlist my business")))?.text).toContain("isn't in the yarnOga directory");
  });

  it("says when the directory isn't ready (migration 0108 not run)", async () => {
    const bot = owner(memoryDirectory(null));
    expect((await bot.ownerCommand(msg("list me")))?.text).toContain("isn't ready yet");
  });

  it("ignores everything else", async () => {
    const bot = owner(memoryDirectory());
    expect(await bot.ownerCommand(msg("shopping list"))).toBeNull();
    expect(await bot.ownerCommand(msg("Lekki, Lagos"))).toBeNull();
  });
});

describe("showable", () => {
  const row = { directory_listed: true, directory_hidden: false, shop_slug: "adas-prints", whatsapp_number: "2348011112222", directory_category: "printing", directory_city: "Lagos", active: true, phone_number_id: "123" };

  it("shows a listed, complete business", () => {
    expect(showable(row)).toBe(true);
  });

  it("keeps out hidden, unlisted, half-filled and switched-off businesses", () => {
    expect(showable({ ...row, directory_hidden: true })).toBe(false);
    expect(showable({ ...row, directory_listed: false })).toBe(false);
    expect(showable({ ...row, directory_city: " " })).toBe(false);
    expect(showable({ ...row, whatsapp_number: null })).toBe(false);
    expect(showable({ ...row, active: false })).toBe(false);
  });

  it("shows a business that has never had its own number connected, which customers reach on the owner's phone", () => {
    expect(showable({ ...row, active: false, phone_number_id: null })).toBe(true);
  });
});

describe("the one-time invitation", () => {
  it("is offered once, through the store's claim", async () => {
    const store = memoryDirectory();
    let left = 1;
    store.claimOffer = async () => left-- > 0;
    const bot = owner(store);
    expect(await bot.offerOnce()).toContain("Send *list me*");
    expect(await bot.offerOnce()).toBeNull();
  });
});
