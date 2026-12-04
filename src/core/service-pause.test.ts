import { describe, expect, it } from "vitest";
import { createServicePause, type ServicePauseStore } from "./service-pause.js";

function memoryStore() {
  let row: { paused: boolean; changedAt: Date } | null = null;
  let reads = 0;
  let broken = false;
  const store: ServicePauseStore = {
    async read() {
      reads++;
      if (broken) throw new Error("relation service_pause does not exist");
      return row;
    },
    async write(paused, at) {
      row = { paused, changedAt: at };
    },
  };
  return { store, reads: () => reads, breakIt: () => (broken = true), set: (r: typeof row) => (row = r) };
}

describe("service pause", () => {
  it("is off until switched on, and remembers when it was paused", async () => {
    const mem = memoryStore();
    const at = new Date("2026-12-04T09:00:00Z");
    const pause = createServicePause(mem.store, { now: () => at });
    expect(await pause.isPaused()).toBe(false);
    await pause.set(true);
    expect(await pause.isPaused()).toBe(true);
    expect(await pause.pausedSince()).toEqual(at);
    await pause.set(false);
    expect(await pause.pausedSince()).toBeNull();
  });

  it("reads the database at most every 15 seconds", async () => {
    const mem = memoryStore();
    let at = new Date("2026-12-04T09:00:00Z");
    const pause = createServicePause(mem.store, { now: () => at });
    await pause.isPaused();
    mem.set({ paused: true, changedAt: at });
    expect(await pause.isPaused()).toBe(false);
    expect(mem.reads()).toBe(1);
    at = new Date(at.getTime() + 16_000);
    expect(await pause.isPaused()).toBe(true);
  });

  it("keeps running, and says so only once, when the table isn't there yet", async () => {
    const mem = memoryStore();
    mem.breakIt();
    const errors: unknown[] = [];
    let at = new Date("2026-12-04T09:00:00Z");
    const pause = createServicePause(mem.store, { now: () => at, log: { error: (...a: unknown[]) => errors.push(a) } });
    expect(await pause.isPaused()).toBe(false);
    at = new Date(at.getTime() + 60_000);
    expect(await pause.isPaused()).toBe(false);
    expect(errors).toHaveLength(1);
  });
});
