import { describe, expect, it } from "vitest";
import type { SwitchStore } from "../core/feature-switches.js";
import { createDashboard } from "./index.js";
import { NOW, sampleStats } from "./testing.js";

describe("feature switches page", () => {
  const auth = { Authorization: `Basic ${btoa("jay:secret")}`, Host: "x.up.railway.app", Origin: "https://x.up.railway.app" };
  const post = (to: string) => ({ method: "POST", headers: auth, body: new URLSearchParams({ to }) });

  function app() {
    const saved = new Map<string, boolean>();
    let restarts = 0;
    const store: SwitchStore = {
      saved: async () => new Map(saved),
      save: async (name, on) => {
        if (on === null) saved.delete(name);
        else saved.set(name, on);
      },
    };
    const dashboard = createDashboard({
      password: "secret",
      stats: { load: async () => sampleStats() },
      switches: {
        store,
        running: new Map([["QUOTE_RATINGS", true]]),
        railway: (name) => (name === "QUOTE_RATINGS" ? "true" : undefined),
        startProblem: null,
        check: (next) => (next.get("EMAILS_ENABLED") ? "EMAILS_ENABLED needs RESEND_API_KEY too" : null),
        restart: () => {
          restarts++;
        },
      },
      now: () => NOW,
      log: { error: () => {} },
    });
    return { dashboard, saved, restarts: () => restarts };
  }

  it("saves a switch, shows it waiting, and restarts when asked", async () => {
    const { dashboard, saved, restarts } = app();
    const res = await dashboard.request("/switches/QUOTE_RATINGS", post("off"));
    expect(res.headers.get("location")).toContain("saved=");
    expect(saved.get("QUOTE_RATINGS")).toBe(false);
    const page = await (await dashboard.request("/switches", { headers: auth })).text();
    expect(page).toContain("1 change waiting");
    expect(page).toContain("Ratings goes off");
    await dashboard.request("/switches/QUOTE_RATINGS", post("railway"));
    expect(saved.has("QUOTE_RATINGS")).toBe(false);
    const unticked = await dashboard.request("/switches/restart", { method: "POST", headers: auth, body: new URLSearchParams({}) });
    expect(unticked.headers.get("location")).toContain("problem=");
    await dashboard.request("/switches/restart", { method: "POST", headers: auth, body: new URLSearchParams({ sure: "on" }) });
    expect(restarts()).toBe(1);
  });

  it("refuses a switch the settings can't start with, unknown names and other sites", async () => {
    const { dashboard, saved } = app();
    const res = await dashboard.request("/switches/EMAILS_ENABLED", post("on"));
    expect(decodeURIComponent(res.headers.get("location") ?? "")).toContain("RESEND_API_KEY");
    expect(saved.size).toBe(0);
    expect((await dashboard.request("/switches/PAYSTACK_SECRET_KEY", post("on"))).headers.get("location")).toContain("problem=");
    const outside = await dashboard.request("/switches/QUOTE_RATINGS", { ...post("off"), headers: { ...auth, Origin: "https://evil.example" } });
    expect(outside.status).toBe(403);
  });
});
