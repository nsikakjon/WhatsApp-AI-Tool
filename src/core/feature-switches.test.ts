import { describe, expect, it } from "vitest";
import { FEATURE_SWITCHES, runningSwitches, startWithSwitches, switchOn, withSwitches, type SwitchStore } from "./feature-switches.js";

const store = (saved: Record<string, boolean>): SwitchStore => ({
  saved: async () => new Map(Object.entries(saved)),
  save: async () => {},
});
const quiet = { error: () => {} };

describe("feature switches", () => {
  it("lists each switch once", () => {
    expect(new Set(FEATURE_SWITCHES.map((s) => s.name)).size).toBe(FEATURE_SWITCHES.length);
  });

  it("reads Railway's values the way the settings do", () => {
    expect(switchOn({}, "true")).toBe(true);
    expect(switchOn({}, "")).toBe(false);
    expect(switchOn({ defaultOn: true }, undefined)).toBe(true);
    expect(switchOn({ defaultOn: true }, "false")).toBe(false);
  });

  it("puts saved switches on top of Railway's, and ignores names that aren't switches", () => {
    const env = withSwitches({ QUOTE_RATINGS: "true", OTHER: "x" }, new Map([["QUOTE_RATINGS", false], ["QUOTE_SHOP", true], ["PAYSTACK_SECRET_KEY", true]]));
    expect(env).toMatchObject({ QUOTE_RATINGS: "false", QUOTE_SHOP: "true", OTHER: "x" });
    expect(env.PAYSTACK_SECRET_KEY).toBeUndefined();
    expect(runningSwitches(env).get("QUOTE_SHOP")).toBe(true);
  });

  it("starts on Railway's settings when the saved switches stop the settings loading", async () => {
    const load = (env: NodeJS.ProcessEnv) => {
      if (env.EMAILS_ENABLED === "true") throw new Error("EMAILS_ENABLED needs RESEND_API_KEY too");
      return env.QUOTE_SHOP;
    };
    const ok = await startWithSwitches({}, store({ QUOTE_SHOP: true }), load, quiet);
    expect(ok).toMatchObject({ config: "true", problem: null });
    const bad = await startWithSwitches({}, store({ QUOTE_SHOP: true, EMAILS_ENABLED: true }), load, quiet);
    expect(bad.config).toBeUndefined();
    expect(bad.problem).toContain("RESEND_API_KEY");
    const unread = await startWithSwitches({ QUOTE_SHOP: "yes" }, { ...store({}), saved: async () => Promise.reject(new Error("no table")) }, load, quiet);
    expect(unread.config).toBe("yes");
  });
});
