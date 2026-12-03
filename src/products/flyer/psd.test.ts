import { createCanvas } from "@napi-rs/canvas";
import { writePsdBuffer, type Layer } from "ag-psd";
import { describe, expect, it } from "vitest";
import { renderLayered, type DesignDoc } from "./layered.js";
import { exportPsd, importPsd, keepSpotSettings, matchFont } from "./psd.js";
import { loadFonts, placeholderPortrait } from "./render.js";

function layer(name: string, w: number, h: number, draw: (ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>) => void, extra: Partial<Layer> = {}): Layer {
  const c = createCanvas(w, h);
  draw(c.getContext("2d"));
  const d = c.getContext("2d").getImageData(0, 0, w, h);
  return { name, left: 0, top: 0, right: w, bottom: h, imageData: { width: w, height: h, data: d.data }, ...extra };
}

/** A small flyer: navy background, a round {photo}, a gold frame over it, and a {name} spot. */
function samplePsd(): Buffer {
  const W = 540;
  const H = 675;
  const children: Layer[] = [
    layer("Background", W, H, (c) => {
      c.fillStyle = "#0d1b3d";
      c.fillRect(0, 0, W, H);
    }),
    layer("{photo}", W, H, (c) => {
      c.fillStyle = "#888";
      c.beginPath();
      c.arc(270, 260, 150, 0, Math.PI * 2);
      c.fill();
    }),
    layer("Frame", W, H, (c) => {
      c.strokeStyle = "#f5c451";
      c.lineWidth = 16;
      c.beginPath();
      c.arc(270, 260, 150, 0, Math.PI * 2);
      c.stroke();
    }),
    layer("{name}", W, H, (c) => {
      c.fillStyle = "#fff";
      c.fillRect(120, 470, 300, 50);
    }),
    layer("{date} • {group}", W, H, (c) => {
      c.fillStyle = "#fff";
      c.fillRect(150, 540, 240, 30);
    }),
    layer("{sparkle}", W, H, () => {}),
  ];
  // Layers come back trimmed to what's drawn, like a real Photoshop file.
  return writePsdBuffer({ width: W, height: H, children }, { trimImageData: true });
}

describe("Photoshop designs", () => {
  it("turns curly-bracket layers into spots and keeps the frame over the photo", () => {
    const { doc, files, warnings } = importPsd(samplePsd());
    expect(doc.width).toBe(540);
    expect(doc.layers.map((l) => l.kind)).toEqual(["art", "photo", "art", "text", "text"]);
    const photo = doc.layers[1]!;
    expect(photo.kind === "photo" && photo.shape).toBe("mask");
    expect(Math.round(photo.x)).toBe(120);
    expect(files.size).toBe(3);
    const date = doc.layers[4]!;
    expect(date.kind === "text" && date.content).toBe("{date} • {group}");
    expect(warnings.join(" ")).toContain("{sparkle}");
  });

  it("draws an uploaded design for a member", async () => {
    loadFonts();
    const { doc, files } = importPsd(samplePsd());
    const jpeg = await renderLayered(doc, { photo: await placeholderPortrait(), name: "Adaeze Okafor", dateLabel: "14 October", groupName: "Class of 98", wish: "" }, async (f) => files.get(f)!);
    expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it("keeps console settings when a new version of the file is uploaded", () => {
    const { doc } = importPsd(samplePsd());
    const edited: DesignDoc = { ...doc, accent: "#ff0000", layers: doc.layers.map((l) => (l.kind === "text" ? { ...l, font: "Anton", colour: "accent" } : l)) };
    const moved = { ...doc, layers: doc.layers.map((l) => (l.kind === "text" ? { ...l, y: l.y + 10 } : l)) };
    const kept = keepSpotSettings(moved, edited);
    const name = kept.layers.find((l) => l.name === "{name}")!;
    expect(name.kind === "text" && name.font).toBe("Anton");
    expect(name.y).toBe(doc.layers.find((l) => l.name === "{name}")!.y + 10);
    expect(kept.accent).toBe("#ff0000");
  });

  it("saves a design as a Photoshop file that reads back the same", async () => {
    loadFonts();
    const { doc, files } = importPsd(samplePsd());
    const photo = await placeholderPortrait();
    const psd = await exportPsd(doc, async (f) => files.get(f)!, { photo, composite: photo });
    const again = importPsd(psd);
    expect(again.doc.layers.map((l) => l.kind)).toEqual(["art", "photo", "art", "text", "text"]);
  });

  it("matches Photoshop font names to the server's fonts", () => {
    expect(matchFont("Poppins-ExtraBold", ["Poppins", "Poppins ExtraBold"])).toBe("Poppins ExtraBold");
    expect(matchFont("Poppins-Regular", ["Poppins", "Poppins ExtraBold"])).toBe("Poppins");
    expect(matchFont("Montserrat-Bold", ["Poppins"])).toBeNull();
  });

  it("explains a file that isn't a Photoshop file", () => {
    expect(() => importPsd(new Uint8Array([1, 2, 3, 4]))).toThrow(/Photoshop file/);
  });
});
