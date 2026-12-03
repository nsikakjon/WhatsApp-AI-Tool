import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILT_IN, builtInDoc, designLoader } from "./designs-store.js";
import { renderLayered } from "./layered.js";
import { loadFonts, placeholderPortrait } from "./render.js";

const ids = readdirSync(new URL("../../../assets/designs/", import.meta.url));

describe("built-in designs rebuilt as layers", () => {
  it("has a layered copy for each built-in design except the calendar and gold portrait", () => {
    expect(ids.sort()).toEqual(BUILT_IN.map((t) => t.id).filter((id) => id !== "calendar" && id !== "goldportrait").sort());
  });

  it.each(ids)("%s reads and draws in English and French", async (id) => {
    loadFonts();
    const doc = builtInDoc(id)!;
    expect(doc).not.toBeNull();
    expect(doc.layers.some((l) => l.kind === "photo")).toBe(true);
    const load = designLoader({ getFile: async () => { throw new Error("not stored"); } });
    for (const lang of ["en", "fr"] as const) {
      const jpeg = await renderLayered(doc, { photo: await placeholderPortrait(), name: "Adaeze Okafor", dateLabel: "14 October", groupName: "Class of 98", wish: "Many happy returns.", lang }, load);
      expect(jpeg.length).toBeGreaterThan(10_000);
    }
  });

  it("only reads pictures inside the designs folder", async () => {
    const load = designLoader({ getFile: async () => new Uint8Array() });
    await expect(load("builtin/../../package.json")).rejects.toThrow(/Bad design picture/);
  });
});
