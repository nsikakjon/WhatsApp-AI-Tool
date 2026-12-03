import { describe, expect, it } from "vitest";
import { createGroupPage, groupLoginLink, type GroupPageStore, type Receipt } from "./page.js";
import type { FlyerWeb } from "./index.js";
import type { FlyerStore, Group, Member } from "./store.js";

const ADMIN = "2348000000002";
const OTHER = "2348000000009";
const NOW = new Date("2026-12-03T09:00:00Z");
const silent = { info: () => {}, warn: () => {}, error: () => {} };

function setup(plan = "free") {
  const group: Group = {
    id: "g1",
    name: "Unilag Class of 2010",
    logoPath: null,
    theme: "royal",
    accent: null,
    backgroundPath: null,
    plan,
    planUntil: plan === "free" ? null : new Date("2027-01-01T00:00:00Z"),
    trialFlyersLeft: null,
    language: "en",
  };
  const otherGroup: Group = { ...group, id: "g2", name: "Church choir" };
  const admins = [{ groupId: "g1", waId: ADMIN }, { groupId: "g2", waId: OTHER }];
  const members: Member[] = [{ id: "m1", groupId: "g1", name: "Ada Okafor", birthday: { month: 12, day: 10 }, photoPath: null }];
  const links = new Map<string, { waId: string; expires: Date; used: boolean }>();
  const receipts: Array<Receipt & { groupId: string }> = [
    { groupId: "g2", reference: "ref-other", waId: OTHER, planId: "standard", months: 1, amountKobo: 450000, currency: "NGN", paidAt: NOW },
  ];
  const paid: Array<{ plan: string; months: number }> = [];

  const flyers = {
    async groupsForAdmin(waId: string) {
      return admins.filter((a) => a.waId === waId).map((a) => (a.groupId === "g1" ? group : otherGroup));
    },
    async addAdmin(groupId: string, waId: string) {
      admins.push({ groupId, waId });
    },
    async useGroup() {},
    async members(groupId: string) {
      return members.filter((m) => m.groupId === groupId);
    },
    async saveMember(groupId: string, name: string, birthday: Member["birthday"]) {
      const found = members.find((m) => m.groupId === groupId && m.name.toLowerCase() === name.toLowerCase());
      if (found) {
        found.birthday = birthday;
        return { ...found, isNew: false };
      }
      const m = { id: `m${members.length + 1}`, groupId, name, birthday, photoPath: null };
      members.push(m);
      return { ...m, isNew: true };
    },
    async renameMember(id: string, name: string) {
      members.find((m) => m.id === id)!.name = name;
    },
    async removeMember(id: string) {
      members.splice(members.findIndex((m) => m.id === id), 1);
    },
    async setStyle(_: string, style: { theme?: string }) {
      Object.assign(group, style);
    },
    async planPrices() {
      return new Map<string, number | null>([["free", 0], ["standard", 450000], ["premium", 800000], ["deluxe", 1000000], ["organisation", null]]);
    },
    async planYearlyPrices() {
      return new Map<string, number | null>();
    },
  } as unknown as FlyerStore;

  const store: GroupPageStore = {
    async saveLink(hash, waId, expires) {
      links.set(hash, { waId, expires, used: false });
    },
    async useLink(hash, now) {
      const link = links.get(hash);
      if (!link || link.used || link.expires <= now) return null;
      link.used = true;
      return link.waId;
    },
    async admins(groupId) {
      return admins.filter((a) => a.groupId === groupId).map((a) => a.waId);
    },
    async receipts(groupId) {
      return receipts.filter((r) => r.groupId === groupId);
    },
  };

  const web: FlyerWeb = {
    designPreview: async () => tinyJpeg,
    memberPreview: async () => tinyJpeg,
    async planLink(_group, plan, months) {
      paid.push({ plan: plan.id, months });
      return { url: "https://checkout.paystack.com/abc", price: "₦4,500" };
    },
  };

  const app = createGroupPage({ flyers, store, web, secret: "test-secret", publicUrl: "https://example.up.railway.app", supportEmail: "support@yarnoga.com", now: () => NOW, log: silent });
  return { app, store, group, members, admins, paid };
}

// A 1x1 JPEG, so previews can be shrunk without the real flyer designs.
const tinyJpeg = new Uint8Array(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
    "base64",
  ),
);

const sameSite = { Origin: "http://localhost", Host: "localhost" };

async function login(app: ReturnType<typeof setup>["app"], store: GroupPageStore, waId = ADMIN): Promise<string> {
  const link = await groupLoginLink(store, "https://example.up.railway.app", waId, NOW);
  const res = await app.request(new URL(link).pathname.replace(/^\/group/, ""), { method: "POST", headers: sameSite });
  expect(res.status).toBe(303);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

function post(app: ReturnType<typeof setup>["app"], path: string, cookie: string, body: Record<string, string>) {
  return app.request(path, { method: "POST", headers: { ...sameSite, Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() });
}

describe("My group page", () => {
  it("logs in once from the link the bot sends, and not again", async () => {
    const { app, store } = setup();
    const link = await groupLoginLink(store, "https://example.up.railway.app/", ADMIN, NOW);
    expect(link).toMatch(/^https:\/\/example\.up\.railway\.app\/group\/l\/[\w-]+$/);
    const path = new URL(link).pathname.replace(/^\/group/, "");
    // Opening the link (e.g. WhatsApp's preview) doesn't use it up.
    expect(await (await app.request(path)).text()).toContain("Open my group");
    const first = await app.request(path, { method: "POST", headers: sameSite });
    expect(first.status).toBe(303);
    const cookie = first.headers.get("set-cookie")!.split(";")[0]!;
    const home = await app.request("/", { headers: { Cookie: cookie } });
    expect(await home.text()).toContain("Unilag Class of 2010");
    expect((await app.request(path, { method: "POST", headers: sameSite })).status).toBe(410);
  });

  it("asks people without a login to send manage", async () => {
    const { app } = setup();
    const res = await app.request("/members");
    expect(res.status).toBe(401);
    expect(await res.text()).toContain("manage");
  });

  it("locks out someone who is no longer an admin", async () => {
    const { app, store, admins } = setup();
    const cookie = await login(app, store);
    admins.splice(0, 1);
    expect((await app.request("/", { headers: { Cookie: cookie } })).status).toBe(401);
  });

  it("refuses forms posted from another website", async () => {
    const { app, store, members } = setup();
    const cookie = await login(app, store);
    const res = await app.request("/members/add", {
      method: "POST",
      headers: { Origin: "https://evil.example", Host: "localhost", Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: "name=Eve&day=1&month=1",
    });
    expect(res.status).toBe(403);
    expect(members).toHaveLength(1);
  });

  it("adds, edits and removes members", async () => {
    const { app, store, members } = setup();
    const cookie = await login(app, store);
    expect((await post(app, "/members/add", cookie, { name: "chidi  eze", day: "29", month: "2" })).headers.get("location")).toBe("/group/members?msg=added");
    expect(members.map((m) => m.name)).toContain("Chidi Eze");
    expect((await post(app, "/members/add", cookie, { name: "Bad Date", day: "31", month: "4" })).headers.get("location")).toBe("/group/members?msg=date");
    expect((await post(app, "/members/add", cookie, { name: "ada okafor", day: "1", month: "1" })).headers.get("location")).toBe("/group/members?msg=taken");

    await post(app, "/members/m1", cookie, { name: "Ada Okafor-Bello", day: "11", month: "12" });
    expect(members[0]).toMatchObject({ name: "Ada Okafor-Bello", birthday: { month: 12, day: 11 } });

    await post(app, "/members/m1/remove", cookie, {});
    expect(members.map((m) => m.name)).toEqual(["Chidi Eze"]);
  });

  it("keeps to the plan's member limit", async () => {
    const { app, store, members } = setup("free");
    for (let i = 0; i < 9; i++) members.push({ id: `x${i}`, groupId: "g1", name: `Member ${i}`, birthday: { month: 1, day: 1 }, photoPath: null });
    const cookie = await login(app, store);
    expect((await post(app, "/members/add", cookie, { name: "Eleventh Person", day: "1", month: "1" })).headers.get("location")).toBe("/group/members?msg=full");
    expect(await (await app.request("/members", { headers: { Cookie: cookie } })).text()).toContain("the most the Free plan allows");
  });

  it("can't touch another group's members", async () => {
    const { app, store, members } = setup();
    members.push({ id: "theirs", groupId: "g2", name: "Not Mine", birthday: { month: 5, day: 5 }, photoPath: null });
    const cookie = await login(app, store);
    expect((await post(app, "/members/theirs/remove", cookie, {})).headers.get("location")).toBe("/group/members?msg=bad");
    expect(members.some((m) => m.id === "theirs")).toBe(true);
    expect((await app.request("/flyer/theirs.jpg", { headers: { Cookie: cookie } })).status).toBe(404);
  });

  it("only switches to designs on the group's plan", async () => {
    const { app, store, group } = setup("free");
    const cookie = await login(app, store);
    expect((await post(app, "/designs", cookie, { theme: "glass" })).headers.get("location")).toBe("/group/designs?msg=locked");
    expect((await post(app, "/designs", cookie, { theme: "classic" })).headers.get("location")).toBe("/group/designs?msg=design");
    expect(group.theme).toBe("classic");
    const page = await (await app.request("/designs", { headers: { Cookie: cookie } })).text();
    expect(page).toContain("On the Standard plan");
  });

  it("shows flyer previews at half size", async () => {
    const { app, store } = setup();
    const cookie = await login(app, store);
    const res = await app.request("/flyer/m1.jpg", { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
  });

  it("sends the admin to checkout for the plan and months they picked", async () => {
    const { app, store, paid } = setup();
    const cookie = await login(app, store);
    const page = await (await app.request("/plan", { headers: { Cookie: cookie } })).text();
    expect(page).toContain("₦4,500 a month");
    const res = await post(app, "/plan/pay", cookie, { plan: "premium", months: "3" });
    expect(res.headers.get("location")).toBe("https://checkout.paystack.com/abc");
    expect(paid).toEqual([{ plan: "premium", months: 3 }]);
    expect((await post(app, "/plan/pay", cookie, { plan: "premium", months: "7" })).headers.get("location")).toBe("/group/plan?msg=bad");
  });

  it("shows only the group's own receipts", async () => {
    const { app, store } = setup();
    const cookie = await login(app, store);
    expect((await app.request("/receipt/ref-other", { headers: { Cookie: cookie } })).status).toBe(404);
  });

  it("adds co-admins up to the plan's limit", async () => {
    const { app, store, admins } = setup("standard");
    const cookie = await login(app, store);
    expect((await post(app, "/admins", cookie, { number: "0803 111 2222" })).headers.get("location")).toBe("/group/admins?msg=admin");
    expect(admins).toContainEqual({ groupId: "g1", waId: "2348031112222" });
    expect((await post(app, "/admins", cookie, { number: "08034445555" })).headers.get("location")).toBe("/group/admins?msg=admins_full");
  });
});
