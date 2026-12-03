import { afterEach, describe, expect, it } from "vitest";
import { fontFamily, newDesignId, useDesigns, type StoredDesign } from "./designs-store.js";
import { allowsDesign, planById } from "./plans.js";
import { THEMES } from "./themes.js";

const doc = { width: 1080, height: 1350, accent: "#f5c451", layers: [] };
const design = (over: Partial<StoredDesign>): StoredDesign => ({ id: "u-test", label: "Test", labelFr: "Test", plan: "premium", active: true, sortOrder: 1, doc, sourcePath: null, updatedAt: "", ...over });
const builtIn = THEMES.length;

describe("console-made designs", () => {
  afterEach(() => useDesigns([]));

  it("adds switched-on designs after the built-in ones, and leaves off ones out", () => {
    useDesigns([design({ id: "u-b", sortOrder: 2 }), design({ id: "u-a", sortOrder: 1 }), design({ id: "u-off", active: false })]);
    expect(THEMES.length).toBe(builtIn + 2);
    expect(THEMES.slice(-2).map((t) => t.id)).toEqual(["u-a", "u-b"]);
    useDesigns([]);
    expect(THEMES.length).toBe(builtIn);
  });

  it("takes a built-in design's place when it has its id, and gives it back when removed", () => {
    useDesigns([design({ id: "royal" })]);
    expect(THEMES.length).toBe(builtIn);
    expect(THEMES[0]!.layout).toBe("layered");
    useDesigns([]);
    expect(THEMES[0]!.layout).not.toBe("layered");
  });

  it("is only on the plan picked for it and above", () => {
    useDesigns([design({ id: "u-p", plan: "premium" })]);
    expect(allowsDesign(planById("standard"), "u-p")).toBe(false);
    expect(allowsDesign(planById("premium"), "u-p")).toBe(true);
    expect(allowsDesign(planById("organisation"), "u-p")).toBe(true);
  });

  it("names ids and fonts plainly", () => {
    expect(newDesignId("Gold frame!")).toMatch(/^u-gold-frame-[0-9a-f]{4}$/);
    expect(fontFamily("Montserrat-Bold.ttf")).toBe("Montserrat Bold");
    expect(fontFamily("PlayfairDisplay-Regular.otf")).toBe("Playfair Display");
  });
});
