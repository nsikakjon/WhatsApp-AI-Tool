import { describe, expect, it } from "vitest";
import { createDashboard } from "./index.js";
import { parseShopChanges, renderShop, shopPlanStatus, type Shop, type ShopChanges, type ShopStore } from "./shops.js";
import { NOW, sampleStats } from "./testing.js";
import { DEFAULT_BUSINESS_ID } from "../products/quote/store.js";

const ID = "22222222-2222-4222-8222-222222222222";
const PLANS = [
  { code: "free", name: "Free" },
  { code: "starter", name: "Starter" },
  { code: "pro", name: "Pro" },
];

function shop(over: Partial<Shop> = {}): Shop {
  return {
    id: ID,
    name: "Maxxi Consult",
    planCode: "free",
    paidUntil: null,
    graceUntil: null,
    noFee: false,
    active: true,
    ownerWaId: "2348031234567",
    whatsappNumber: "2348031112222",
    connected: true,
    branchOf: null,
    createdAt: new Date("2026-10-01T10:00:00Z"),
    ...over,
  };
}

describe("plan status", () => {
  it("says what the shop is on now", () => {
    expect(shopPlanStatus(shop(), PLANS, NOW)).toBe("Free");
    expect(shopPlanStatus(shop({ planCode: "pro" }), PLANS, NOW)).toBe("Pro, no end date");
    expect(shopPlanStatus(shop({ planCode: "pro", paidUntil: new Date("2026-11-30T22:59:59Z") }), PLANS, NOW)).toBe("Pro until 30 Nov 2026");
    expect(shopPlanStatus(shop({ planCode: "pro", paidUntil: new Date("2026-10-01T00:00:00Z") }), PLANS, NOW)).toBe("Free (Pro ended 1 Oct 2026)");
    expect(shopPlanStatus(shop({ id: DEFAULT_BUSINESS_ID }), PLANS, NOW)).toBe("Set by QUOTE_PLAN on Railway");
    expect(shopPlanStatus(shop({ branchOf: "x" }), PLANS, NOW)).toBe("Same plan as its main shop");
  });
});

describe("the form", () => {
  it("puts a shop on a plan with or without a last day", () => {
    expect(parseShopChanges({ plan: "pro", active: "on" }, PLANS, shop(), NOW)).toEqual({ plan: { code: "pro", until: null }, noFee: false, active: true });
    const dated = parseShopChanges({ plan: "starter", until: "2026-12-31", no_fee: "on", active: "on" }, PLANS, shop(), NOW) as ShopChanges;
    expect(dated.plan?.until?.toISOString()).toBe("2026-12-31T22:59:59.000Z");
    expect(dated.noFee).toBe(true);
    expect(parseShopChanges({ plan: "free", until: "2026-12-31" }, PLANS, shop(), NOW)).toMatchObject({ plan: { code: "free", until: null }, active: false });
  });

  it("refuses unknown plans, past dates and switching on a shop with no number", () => {
    expect(parseShopChanges({ plan: "standard" }, PLANS, shop(), NOW)).toHaveProperty("problem");
    expect(parseShopChanges({ plan: "pro", until: "2026-10-01" }, PLANS, shop(), NOW)).toHaveProperty("problem");
    expect(parseShopChanges({ plan: "pro", active: "on" }, PLANS, shop({ active: false, connected: false }), NOW)).toHaveProperty("problem");
  });

  it("leaves the plan alone for the main number and branches", () => {
    expect(parseShopChanges({ plan: "pro", active: "on" }, PLANS, shop({ branchOf: "x" }), NOW)).toEqual({ noFee: false, active: true });
    expect(renderShop(shop({ branchOf: "x" }), PLANS, NOW, {})).not.toContain('name="plan"');
  });
});

describe("routes", () => {
  const auth = { Authorization: `Basic ${btoa("jay:secret")}`, Host: "x.up.railway.app", Origin: "https://x.up.railway.app" };

  function app() {
    const s = shop();
    const saved: ShopChanges[] = [];
    const store: ShopStore = {
      search: async (q) => (q.includes("Maxxi") ? [s] : []),
      paying: async () => [],
      shop: async (id) => (id === ID ? s : null),
      plans: async () => PLANS,
      save: async (_id, c) => {
        saved.push(c);
      },
    };
    const dashboard = createDashboard({ password: "secret", stats: { load: async () => sampleStats() }, shops: store, now: () => NOW, log: { error: () => {} } });
    return { dashboard, saved };
  }

  it("finds a shop and saves its plan, only from the dashboard itself", async () => {
    const { dashboard, saved } = app();
    expect(await (await dashboard.request("/shops?q=Maxxi", { headers: auth })).text()).toContain(`/dashboard/shops/${ID}`);
    expect(await (await dashboard.request("/?tab=overview", { headers: auth })).text()).toContain("/dashboard/shops");
    const body = () => new URLSearchParams({ plan: "pro", active: "on" });
    const outside = await dashboard.request(`/shops/${ID}`, { method: "POST", body: body(), headers: { ...auth, Origin: "https://evil.example" } });
    expect(outside.status).toBe(403);
    const res = await dashboard.request(`/shops/${ID}`, { method: "POST", body: body(), headers: auth });
    expect(res.headers.get("location")).toContain("saved=");
    expect(saved).toEqual([{ plan: { code: "pro", until: null }, noFee: false, active: true }]);
  });
});
