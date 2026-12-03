import { describe, expect, it } from "vitest";
import { createDashboard } from "./index.js";
import {
  birthdayResender,
  numberQuery,
  parsePlanForm,
  parseTrialForm,
  planStatus,
  renderFlyerGroup,
  showNumber,
  type FlyerSupportStore,
  type GroupDetail,
  type SupportGroup,
  type SupportPayment,
} from "./flyer-support.js";
import { NOW, sampleStats } from "./testing.js";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN = "2348031234567";

function group(over: Partial<SupportGroup> = {}): SupportGroup {
  return {
    id: GROUP_ID,
    name: "Class of 2009",
    plan: "free",
    planUntil: null,
    trialFlyersLeft: null,
    active: true,
    createdAt: new Date("2026-09-01T10:00:00Z"),
    admins: [ADMIN, "2348039876543"],
    ...over,
  };
}

function payment(over: Partial<SupportPayment> = {}): SupportPayment {
  return {
    reference: "yarnoga-flyer-1",
    waId: ADMIN,
    amountKobo: 450000,
    currency: "NGN",
    provider: "paystack",
    status: "paid",
    plan: "standard",
    months: 1,
    groupId: GROUP_ID,
    createdAt: new Date("2026-10-10T10:00:00Z"),
    paidAt: new Date("2026-10-10T10:05:00Z"),
    refundedAt: null,
    ...over,
  };
}

function memoryStore(detail: GroupDetail) {
  const calls: string[] = [];
  const store: FlyerSupportStore = {
    async search(q) {
      return { groups: q.includes("2009") || numberQuery(q) ? [detail.group] : [], payments: [] };
    },
    async group(id) {
      return id === detail.group.id ? detail : null;
    },
    async setPlan(_id, plan, until) {
      Object.assign(detail.group, { plan, planUntil: until, trialFlyersLeft: null });
      calls.push(`plan ${plan}`);
    },
    async startTrial(_id, plan, until, flyers) {
      Object.assign(detail.group, { plan, planUntil: until, trialFlyersLeft: flyers });
      calls.push(`trial ${plan} ${flyers}`);
    },
    async claimRefund(reference) {
      const p = detail.payments.find((x) => x.reference === reference && x.status === "paid" && !x.refundedAt);
      if (!p) return null;
      p.refundedAt = NOW;
      return p;
    },
    async undoRefund(reference) {
      const p = detail.payments.find((x) => x.reference === reference);
      if (p) p.refundedAt = null;
    },
  };
  return { store, calls };
}

const sample = (): GroupDetail => ({
  group: group(),
  members: [{ id: "m1", name: "Ada Okafor", birthday: { month: 3, day: 14 }, hasPhoto: true, lastSent: null }],
  payments: [payment()],
});

describe("finding a customer", () => {
  it("reads a Nigerian number however it's typed, and anything with letters as a group name", () => {
    expect(numberQuery("0803 123 4567")).toBe(ADMIN);
    expect(numberQuery("+234 803 123 4567")).toBe(ADMIN);
    expect(numberQuery("1234567")).toBe("1234567");
    expect(numberQuery("Class of 2009")).toBeNull();
    expect(numberQuery("2009")).toBeNull();
    expect(showNumber(ADMIN)).toBe("+234 803 123 4567");
  });
});

describe("plan status", () => {
  it("says what the group gets now", () => {
    expect(planStatus(group(), NOW)).toBe("Free");
    expect(planStatus(group({ plan: "standard", planUntil: new Date("2026-11-30T22:59:59Z") }), NOW)).toBe("Standard until 30 Nov 2026");
    expect(planStatus(group({ plan: "premium", planUntil: new Date("2026-10-01T00:00:00Z") }), NOW)).toBe("Free (Premium ended 1 Oct 2026)");
    expect(planStatus(group({ plan: "standard", planUntil: new Date("2026-10-30T00:00:00Z"), trialFlyersLeft: 1 }), NOW)).toBe(
      "Standard free trial: 1 flyer left, until 30 Oct 2026",
    );
    expect(planStatus(group({ plan: "deluxe" }), NOW)).toBe("Deluxe, no end date");
  });
});

describe("forms", () => {
  it("takes a plan and a last day in Lagos time", () => {
    expect(parsePlanForm({ plan: "standard", until: "2026-12-31" }, NOW)).toEqual({ plan: "standard", until: new Date("2026-12-31T22:59:59Z") });
    expect(parsePlanForm({ plan: "premium", until: "" }, NOW)).toEqual({ plan: "premium", until: null });
    expect(parsePlanForm({ plan: "free", until: "2026-12-31" }, NOW)).toEqual({ plan: "free", until: null });
    expect(parsePlanForm({ plan: "gold" }, NOW)).toHaveProperty("problem");
    expect(parsePlanForm({ plan: "standard", until: "2026-01-01" }, NOW)).toHaveProperty("problem");
  });

  it("gives free flyers as a trial, adds to a running one, and refuses on a paid plan", () => {
    const fresh = parseTrialForm({ flyers: "10", days: "30" }, group(), NOW);
    expect(fresh).toEqual({ plan: "standard", until: new Date(NOW.getTime() + 30 * 86_400_000), flyers: 10 });
    const later = new Date("2027-02-01T00:00:00Z");
    const running = parseTrialForm({ flyers: "5", days: "7" }, group({ plan: "standard", planUntil: later, trialFlyersLeft: 3 }), NOW);
    expect(running).toEqual({ plan: "standard", until: later, flyers: 8 });
    expect(parseTrialForm({ flyers: "5", days: "7" }, group({ plan: "premium", planUntil: later }), NOW)).toHaveProperty("problem");
    expect(parseTrialForm({ flyers: "0", days: "7" }, group(), NOW)).toHaveProperty("problem");
  });
});

describe("the group page", () => {
  it("escapes names and only offers a refund on paid Paystack payments", () => {
    const d = sample();
    d.group.name = "<b>Class</b>";
    d.payments.push(payment({ reference: "r2", status: "pending", paidAt: null }), payment({ reference: "r3", provider: "flutterwave", currency: "GHS" }));
    const html = renderFlyerGroup(d, NOW, { resend: true, refund: true });
    expect(html).not.toContain("<b>Class</b>");
    expect(html.match(/Refund now/g)).toHaveLength(1);
    expect(html).toContain("Refund from the Flutterwave dashboard");
    expect(html).toContain("Send flyer to admins");
  });
});

describe("resending a flyer", () => {
  it("remakes it once and sends it to every admin the number can reach", async () => {
    const d = sample();
    const sent: string[] = [];
    let made = 0;
    const resend = birthdayResender(
      memoryStore(d).store,
      {
        async remakeBirthday() {
          made++;
          return { memberName: "Ada Okafor", groupName: d.group.name, flyer: new Uint8Array([1]), wish: "Happy birthday" };
        },
      },
      { canReach: async (to) => to === ADMIN, send: async (x) => void sent.push(x.to) },
    );
    expect(await resend(GROUP_ID, "m1")).toEqual({ sent: 1, missed: 1 });
    expect(sent).toEqual([ADMIN]);
    expect(made).toBe(1);
    expect(await resend(GROUP_ID, "someone-else")).toEqual({ sent: 0, missed: 0 });
  });
});

describe("routes", () => {
  const auth = { Authorization: `Basic ${btoa("jay:secret")}`, Host: "x.up.railway.app", Origin: "https://x.up.railway.app" };
  const post = (body: Record<string, string>) => ({ method: "POST", headers: auth, body: new URLSearchParams(body) });

  function app(refund?: (reference: string) => Promise<void>) {
    const d = sample();
    const { store, calls } = memoryStore(d);
    const preview = async (_g: string, member: string) => (member === "m1" ? new Uint8Array([0xff, 0xd8]) : null);
    const dashboard = createDashboard({
      password: "secret",
      stats: { load: async () => sampleStats() },
      flyers: { store, refund, preview },
      now: () => NOW,
      log: { error: () => {} },
    });
    return { dashboard, d, calls };
  }

  it("finds groups by number and shows the tool on the dashboard", async () => {
    const { dashboard } = app();
    const html = await (await dashboard.request("/flyers?q=0803%20123%204567", { headers: auth })).text();
    expect(html).toContain("Class of 2009");
    expect(html).toContain(`/dashboard/flyers/${GROUP_ID}`);
    expect(await (await dashboard.request("/?tab=overview", { headers: auth })).text()).toContain("/dashboard/flyers");
  });

  it("shows a member's flyer", async () => {
    const { dashboard } = app();
    const page = await (await dashboard.request(`/flyers/${GROUP_ID}`, { headers: auth })).text();
    expect(page).toContain(`/dashboard/flyers/${GROUP_ID}/flyer/m1`);
    const res = await dashboard.request(`/flyers/${GROUP_ID}/flyer/m1`, { headers: auth });
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect((await dashboard.request(`/flyers/${GROUP_ID}/flyer/gone`, { headers: auth })).status).toBe(404);
  });

  it("changes the plan only from the dashboard itself", async () => {
    const { dashboard, d, calls } = app();
    const outside = await dashboard.request(`/flyers/${GROUP_ID}/plan`, { ...post({ plan: "standard" }), headers: { ...auth, Origin: "https://evil.example" } });
    expect(outside.status).toBe(403);
    const res = await dashboard.request(`/flyers/${GROUP_ID}/plan`, post({ plan: "standard", until: "2026-12-31" }));
    expect(res.headers.get("location")).toContain("saved=");
    expect(calls).toEqual(["plan standard"]);
    expect(d.group.planUntil).toEqual(new Date("2026-12-31T22:59:59Z"));
  });

  it("refunds a payment once, and frees it again when Paystack says no", async () => {
    const asked: string[] = [];
    const { dashboard, d } = app(async (ref) => void asked.push(ref));
    const unticked = await dashboard.request(`/flyers/${GROUP_ID}/refund`, post({ reference: "yarnoga-flyer-1" }));
    expect(unticked.headers.get("location")).toContain("problem=");
    await dashboard.request(`/flyers/${GROUP_ID}/refund`, post({ reference: "yarnoga-flyer-1", sure: "on" }));
    const again = await dashboard.request(`/flyers/${GROUP_ID}/refund`, post({ reference: "yarnoga-flyer-1", sure: "on" }));
    expect(asked).toEqual(["yarnoga-flyer-1"]);
    expect(again.headers.get("location")).toContain("already%20refunded");
    expect(d.payments[0]!.refundedAt).toEqual(NOW);

    const failing = app(async () => {
      throw new Error("Paystack /refund failed (400): Transaction has been fully reversed");
    });
    const res = await failing.dashboard.request(`/flyers/${GROUP_ID}/refund`, post({ reference: "yarnoga-flyer-1", sure: "on" }));
    expect(decodeURIComponent(res.headers.get("location")!)).toContain("Paystack didn't accept the refund: Transaction has been fully reversed");
    expect(failing.d.payments[0]!.refundedAt).toBeNull();
  });
});
