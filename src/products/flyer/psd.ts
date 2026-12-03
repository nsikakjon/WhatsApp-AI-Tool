// Turns a layered Photoshop file into a flyer design (layered.ts), and a
// design back into a Photoshop file to edit.
//
// Layers named in curly brackets become the spots filled in for each member:
//   {photo}   the member's photo, in that layer's shape ({cutout} stands them in front)
//   {logo}    the group logo
//   {name} {firstname} {date} {day} {month} {wish} {group} {happy} {birthday}
//             text; a text layer can also mix words and spots, e.g. "{date} • {group}"
//   {background} artwork that a group's own background picture replaces
// Everything else is artwork. Artwork layers between spots are merged into
// one picture, so the stacking order (frames over the photo) is kept.
import { createCanvas, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import { initializeCanvas, readPsd, writePsdBuffer, type Layer, type Psd } from "ag-psd";
import { FIELDS, FONTS, fieldValues, fillContent, drawText, type DesignDoc, type DesignLayer, type TextLayer } from "./layered.js";

// The Photoshop reader draws with the same canvas library as the flyers.
initializeCanvas(
  (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement,
  (w, h) => createCanvas(1, 1).getContext("2d").createImageData(w, h) as unknown as ImageData,
);

/** Widest a design is kept: bigger files are scaled down (WhatsApp shows about 1080 wide). */
const MAX_WIDTH = 1440;

export interface ImportedDesign {
  doc: DesignDoc;
  /** Pictures the design needs, by a name the store turns into a storage path (the doc refers to them by that name). */
  files: Map<string, Buffer>;
  /** Things that won't look the same, in plain words. */
  warnings: string[];
}

const SPOT = /^\s*\{\s*(\w+)[^}]*\}/;
const PHOTO_SPOTS = ["photo", "cutout", "picture"];

type Blend = Extract<DesignLayer, { kind: "art" }>["blend"];
const BLEND: Partial<Record<string, Blend>> = {
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "color dodge": "color-dodge",
  "color burn": "color-burn",
  "hard light": "hard-light",
  "soft light": "soft-light",
  difference: "difference",
  exclusion: "exclusion",
};

/** What a layer named "{name}" or a text layer saying "{date} • {group}" fills in, if anything. */
function spotOf(layer: Layer): string | null {
  const m = SPOT.exec(layer.name ?? "");
  if (m) return m[1]!.toLowerCase();
  if (layer.text && /\{\s*\w+\s*\}/.test(layer.text.text)) return "text";
  return null;
}

const norm = (s: string) => s.toLowerCase().replace(/regular|[\s_-]/g, "");

/** Our font for a Photoshop font name like "Poppins-ExtraBold"; null when the server doesn't have it. */
export function matchFont(psName: string | undefined, fonts: string[]): string | null {
  if (!psName) return null;
  const n = norm(psName);
  return fonts.find((f) => norm(f) === n) ?? null;
}

function hex(c: unknown): string | null {
  if (!c || typeof c !== "object") return null;
  const v = c as Record<string, number>;
  const to = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
  if ("r" in v) return `#${to(v.r!)}${to(v.g!)}${to(v.b!)}`;
  if ("fr" in v) return `#${to(v.fr! * 255)}${to(v.fg! * 255)}${to(v.fb! * 255)}`;
  return null;
}

function pixels(layer: Layer): Canvas | null {
  const img = layer.imageData;
  if (!img || !img.width || !img.height) return null;
  const c = createCanvas(img.width, img.height);
  const data = c.getContext("2d").createImageData(img.width, img.height);
  data.data.set(img.data as Uint8ClampedArray);
  c.getContext("2d").putImageData(data, 0, 0);
  return c;
}

/** Applies a layer mask (white shows, black hides) to the layer's pixels. */
function applyMask(layer: Layer, c: Canvas) {
  const m = layer.mask;
  if (!m || m.disabled) return;
  const left = layer.left ?? 0;
  const top = layer.top ?? 0;
  const alpha = createCanvas(c.width, c.height);
  const a = alpha.getContext("2d");
  const outside = m.defaultColor ?? 0;
  a.fillStyle = `rgba(0,0,0,${outside / 255})`;
  a.fillRect(0, 0, c.width, c.height);
  if (m.imageData && m.imageData.width && m.imageData.height) {
    const src = m.imageData;
    const img = a.createImageData(src.width, src.height);
    for (let i = 0; i < src.width * src.height; i++) {
      img.data[i * 4 + 3] = src.data[i * 4]!;
    }
    const tmp = createCanvas(src.width, src.height);
    tmp.getContext("2d").putImageData(img, 0, 0);
    a.clearRect((m.left ?? 0) - left, (m.top ?? 0) - top, src.width, src.height);
    a.drawImage(tmp, (m.left ?? 0) - left, (m.top ?? 0) - top);
  }
  const ctx = c.getContext("2d");
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(alpha, 0, 0);
  ctx.globalCompositeOperation = "source-over";
}

function hasEffects(layer: Layer): boolean {
  const e = layer.effects;
  if (!e || e.disabled) return false;
  return Object.entries(e).some(([k, v]) => k !== "scale" && k !== "disabled" && (Array.isArray(v) ? v.some((x) => x?.enabled !== false) : v && (v as { enabled?: boolean }).enabled !== false));
}

export function importPsd(bytes: Uint8Array, opts: { fonts?: string[] } = {}): ImportedDesign {
  let psd: Psd;
  try {
    psd = readPsd(bytes, { useImageData: true, skipThumbnail: true, skipCompositeImageData: true, skipLinkedFilesData: true });
  } catch (err) {
    throw new Error(`That doesn't look like a Photoshop file we can read (${(err as Error).message}). Save it from Photoshop as .psd, 8 bits per channel, RGB.`);
  }
  if (psd.colorMode !== undefined && psd.colorMode !== 3) {
    throw new Error("The file isn't in RGB colour. In Photoshop choose Image > Mode > RGB Color, then save again.");
  }
  if (psd.bitsPerChannel && psd.bitsPerChannel !== 8) {
    throw new Error("The file is 16 or 32 bits per channel. In Photoshop choose Image > Mode > 8 Bits/Channel, then save again.");
  }
  const fonts = opts.fonts ?? FONTS;
  const scale = Math.min(1, MAX_WIDTH / psd.width);
  const width = Math.round(psd.width * scale);
  const height = Math.round(psd.height * scale);
  const warnings: string[] = [];
  const files = new Map<string, Buffer>();
  const layers: DesignLayer[] = [];
  const ids = new Set<string>();
  const newId = (base: string) => {
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    return id;
  };

  // The artwork merged so far, waiting for the next spot.
  let art: Canvas | null = null;
  let artCount = 0;
  let artIsBackground = false;
  const artCtx = (): SKRSContext2D => {
    art ??= createCanvas(width, height);
    return art.getContext("2d");
  };
  const flush = () => {
    if (!art) return;
    const name = `art-${++artCount}.png`;
    files.set(name, art.encodeSync("png"));
    layers.push({ kind: "art", id: newId(`art-${artCount}`), name: artIsBackground ? "{background}" : `Artwork ${artCount}`, x: 0, y: 0, w: width, h: height, opacity: 1, hidden: false, file: name, blend: "normal", background: artIsBackground });
    art = null;
    artIsBackground = false;
  };

  // A layer with layers clipped to it is drawn on its own first.
  let base: { canvas: Canvas; opacity: number; blend: string } | null = null;
  const dropBase = () => {
    if (!base) return;
    const ctx = artCtx();
    ctx.save();
    ctx.globalAlpha = base.opacity;
    ctx.globalCompositeOperation = (BLEND[base.blend] ?? "source-over") as GlobalCompositeOperation;
    ctx.drawImage(base.canvas, 0, 0);
    ctx.restore();
    base = null;
  };

  const box = (l: Layer) => ({
    x: (l.left ?? 0) * scale,
    y: (l.top ?? 0) * scale,
    w: Math.max(1, ((l.right ?? 0) - (l.left ?? 0)) * scale),
    h: Math.max(1, ((l.bottom ?? 0) - (l.top ?? 0)) * scale),
  });

  const where = (l: Layer, path: string) => `"${path}${l.name ?? "unnamed"}"`;

  function addSpot(l: Layer, spot: string, opacity: number) {
    dropBase();
    flush();
    const b = box(l);
    const name = (l.name ?? "").trim();
    if (PHOTO_SPOTS.includes(spot)) {
      const c = pixels(l);
      let shape: "rect" | "mask" = "rect";
      let mask: string | undefined;
      if (c) {
        applyMask(l, c);
        const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let clear = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) clear++;
        if (clear > (c.width * c.height) / 200) {
          shape = "mask";
          mask = `mask-${layers.length + 1}.png`;
          files.set(mask, c.encodeSync("png"));
        }
      }
      layers.push({ kind: "photo", id: newId("photo"), name, ...b, opacity, hidden: false, shape, radius: 0, mask, cutout: spot === "cutout" || /cut-?out/i.test(name), filter: "", focusX: 0.5, focusY: 0.25 });
      return;
    }
    if (spot === "logo") {
      layers.push({ kind: "logo", id: newId("logo"), name, ...b, opacity, hidden: false, align: "center" });
      return;
    }
    if (spot !== "text" && !(FIELDS as readonly string[]).includes(spot)) {
      warnings.push(`Layer ${where(l, "")} is in curly brackets but {${spot}} isn't a spot I know, so it was left out. Use one of {photo}, {logo}, ${FIELDS.map((f) => `{${f}}`).join(", ")}.`);
      return;
    }
    layers.push(textSpot(l, b, opacity));
  }

  function textSpot(l: Layer, b: { x: number; y: number; w: number; h: number }, opacity: number): TextLayer {
    const name = (l.name ?? "").trim();
    const content = SPOT.test(name) ? name : (l.text?.text ?? name).replace(/\r/g, "\n");
    const t = l.text;
    const style = t?.style ?? t?.styleRuns?.[0]?.style;
    const just = t?.paragraphStyle?.justification ?? t?.paragraphStyleRuns?.[0]?.style.justification ?? "center";
    const align = just.includes("left") ? "left" : just.includes("right") ? "right" : "center";
    const transformScale = t?.transform ? Math.hypot(t.transform[2] ?? 0, t.transform[3] ?? 1) : 1;
    let size = (style?.fontSize ?? 0) * transformScale * scale;
    const lines = content.split("\n").length;
    // Photoshop's point sizes don't always match pixels; trust the drawn height if they disagree a lot.
    const fromPixels = (b.h / lines) * (t ? 1.25 : 0.8);
    if (!size || size > fromPixels * 2 || size < fromPixels / 2) size = fromPixels;
    const font = matchFont(style?.font?.name, opts.fonts ?? FONTS);
    if (t && !font) warnings.push(`The font "${style?.font?.name ?? "unknown"}" on ${where(l, "")} isn't on the server yet, so Poppins SemiBold stands in. Upload the font file on the designs page, or pick another font in the console.`);
    // A text box keeps its size; one-line text gets room for longer names.
    const isBox = t?.left !== undefined && t.right !== undefined && t.right - t.left > 0 && (t.bottom ?? 0) - (t.top ?? 0) > 0;
    let { x, w } = b;
    if (!isBox) {
      const room = Math.max(w, width * 0.8);
      x = align === "left" ? x : align === "right" ? x + w - room : x + w / 2 - room / 2;
      x = Math.max(0, Math.min(x, width - room));
      w = Math.min(room, width);
    }
    const effects = l.effects && !l.effects.disabled ? l.effects : undefined;
    const shadowFx = effects?.dropShadow?.find((s) => s.enabled !== false);
    const strokeFx = effects?.stroke?.find((s) => s.enabled !== false && (s.fillType ?? "color") === "color");
    const fill = hex(style?.fillColor) ?? "#ffffff";
    const shadow = shadowFx
      ? (() => {
          const dist = (shadowFx.distance?.value ?? 0) * scale;
          const angle = ((shadowFx.angle ?? 120) * Math.PI) / 180;
          const c = hex(shadowFx.color) ?? "#000000";
          const op = shadowFx.opacity ?? 0.75;
          const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
          return { colour: `rgba(${rgb.join(",")},${op})`, blur: (shadowFx.size?.value ?? 0) * scale, x: -Math.cos(angle) * dist, y: Math.sin(angle) * dist };
        })()
      : undefined;
    // A plain box marking a text spot is taken as drawn; real text gets a little room above and below.
    const pad = t ? b.h * 0.15 : 0;
    return {
      kind: "text",
      id: newId(SPOT.exec(content)?.[1]?.toLowerCase() ?? "text"),
      name,
      x,
      y: b.y - pad,
      w,
      h: b.h + 2 * pad,
      opacity,
      hidden: false,
      content,
      font: font ?? "Poppins SemiBold",
      size: Math.round(size),
      colour: fill,
      align,
      valign: "middle",
      uppercase: false,
      letterSpacing: style?.tracking ? Math.round(style.tracking / 10) : 0,
      maxLines: Math.max(lines, /\{wish\}/i.test(content) ? 6 : 1),
      lineHeight: 1.2,
      rotate: 0,
      ring: false,
      stroke: strokeFx ? { colour: hex(strokeFx.color) ?? "#000000", width: Math.max(1, (strokeFx.size?.value ?? 2) * scale) } : undefined,
      shadow,
    };
  }

  function drawArt(l: Layer, opacity: number, path: string) {
    if ((l as { adjustment?: unknown }).adjustment) {
      warnings.push(`Adjustment layer ${where(l, path)} was skipped. Merge it into the layers below (select them, then Layer > Merge Layers) to keep its effect.`);
      return;
    }
    const c = pixels(l);
    if (!c) return;
    applyMask(l, c);
    if (hasEffects(l)) warnings.push(`Layer ${where(l, path)} has a layer style (shadow, stroke, glow and so on) that won't show. In Photoshop right-click the layer > Rasterize Layer Style, then upload again.`);
    if (l.blendMode && l.blendMode !== "normal" && l.blendMode !== "pass through" && !BLEND[l.blendMode]) {
      warnings.push(`Layer ${where(l, path)} uses the "${l.blendMode}" blend mode, which is drawn as Normal.`);
    }
    const full = createCanvas(width, height);
    full.getContext("2d").drawImage(c, (l.left ?? 0) * scale, (l.top ?? 0) * scale, c.width * scale, c.height * scale);
    if (l.clipping && base) {
      const b = base.canvas.getContext("2d");
      b.save();
      b.globalAlpha = opacity;
      b.globalCompositeOperation = "source-atop";
      b.drawImage(full, 0, 0);
      b.restore();
      return;
    }
    dropBase();
    base = { canvas: full, opacity, blend: l.blendMode ?? "normal" };
  }

  function walk(list: Layer[], opacity: number, path: string) {
    for (const l of list) {
      if (l.hidden) continue;
      const o = opacity * (l.opacity ?? 1);
      const spot = spotOf(l);
      if (spot === "background") {
        dropBase();
        flush();
        artIsBackground = true;
        if (l.children) walk(l.children, o, `${path}${l.name} › `);
        else drawArt(l, o, path);
        dropBase();
        flush();
        continue;
      }
      if (spot) {
        addSpot(l, spot, o);
        continue;
      }
      if (l.children) walk(l.children, o, `${path}${l.name} › `);
      else drawArt(l, o, path);
    }
  }
  walk(psd.children ?? [], 1, "");
  dropBase();
  flush();

  if (!layers.some((l) => l.kind === "photo")) warnings.push("There's no {photo} layer, so the member's photo won't show. Name the layer that marks where it goes {photo}.");
  if (!layers.some((l) => l.kind === "text" && /\{(first)?name\}/i.test(l.content))) warnings.push("There's no {name} layer, so the member's name won't show.");

  return { doc: { width, height, accent: "#f5c451", layers }, files, warnings: [...new Set(warnings)] };
}

/**
 * Keeps the console settings (fonts, sizes, colours) of spots that are still
 * in a new version of the Photoshop file, matched by layer name, and takes
 * the new position from the file.
 */
export function keepSpotSettings(next: DesignDoc, previous: DesignDoc): DesignDoc {
  const old = new Map(previous.layers.filter((l) => l.kind !== "art" && l.name).map((l) => [l.name, l]));
  return {
    ...next,
    accent: previous.accent,
    layers: next.layers.map((l) => {
      const was = old.get(l.name);
      if (!was || was.kind !== l.kind || l.kind === "art") return l;
      const kept = { ...was, id: l.id, x: l.x, y: l.y, w: l.w, h: l.h } as DesignLayer;
      if (kept.kind === "photo" && l.kind === "photo") {
        kept.mask = l.mask;
        if (l.shape === "mask" || kept.shape === "mask") kept.shape = l.shape;
      }
      return kept;
    }),
  };
}

/**
 * A Photoshop file of a design: artwork as picture layers and each spot as a
 * layer named in curly brackets (showing the sample), ready to edit and upload again.
 */
export async function exportPsd(doc: DesignDoc, load: (file: string) => Promise<Uint8Array>, sample: { photo: Uint8Array; composite: Uint8Array }): Promise<Buffer> {
  const { loadImage } = await import("@napi-rs/canvas");
  const values = fieldValues({ name: "Your Member", dateLabel: "14 October", groupName: "Your Group", wish: "Wishing you joy, health and many more happy years.", lang: "en" });
  const toImageData = (c: Canvas) => {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    return { width: c.width, height: c.height, data: d.data };
  };
  const children: Layer[] = [];
  for (const l of doc.layers) {
    const c = createCanvas(doc.width, doc.height);
    const ctx = c.getContext("2d");
    if (l.kind === "art") {
      ctx.drawImage(await loadImage(await load(l.file)), l.x, l.y, l.w, l.h);
    } else if (l.kind === "shape") {
      ctx.fillStyle = l.fill[0] === "accent" ? doc.accent : (l.fill[0] ?? "#00000000");
      ctx.beginPath();
      if (l.shape === "ellipse") ctx.ellipse(l.x + l.w / 2, l.y + l.h / 2, l.w / 2, l.h / 2, 0, 0, Math.PI * 2);
      else ctx.rect(l.x, l.y, l.w, l.h);
      ctx.fill();
    } else if (l.kind === "photo") {
      const p = await loadImage(sample.photo);
      const s = Math.max(l.w / p.width, l.h / p.height);
      ctx.save();
      ctx.beginPath();
      if (l.shape === "circle") ctx.ellipse(l.x + l.w / 2, l.y + l.h / 2, l.w / 2, l.h / 2, 0, 0, Math.PI * 2);
      else ctx.rect(l.x, l.y, l.w, l.h);
      ctx.clip();
      ctx.drawImage(p, l.x + (l.w - p.width * s) / 2, l.y + (l.h - p.height * s) / 2, p.width * s, p.height * s);
      ctx.restore();
      if (l.shape === "mask" && l.mask) {
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(await loadImage(await load(l.mask)), l.x, l.y, l.w, l.h);
      }
    } else if (l.kind === "logo") {
      ctx.strokeStyle = "#888888";
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.strokeRect(l.x + 2, l.y + 2, l.w - 4, l.h - 4);
    } else {
      ctx.save();
      drawText(ctx, l, fillContent(l.content, values), (col) => (col === "accent" ? doc.accent : col));
      ctx.restore();
    }
    const name = l.kind === "art" ? (l.background ? "{background}" : l.name || "Artwork") : l.kind === "photo" ? (l.name.startsWith("{") ? l.name : l.cutout ? "{cutout}" : "{photo}") : l.kind === "logo" ? "{logo}" : l.kind === "text" ? (SPOT.test(l.name) ? l.name : l.content) : l.name || "Shape";
    children.push({ name, left: 0, top: 0, right: doc.width, bottom: doc.height, opacity: l.opacity, hidden: l.hidden, imageData: toImageData(c) });
  }
  const composite = createCanvas(doc.width, doc.height);
  composite.getContext("2d").drawImage(await loadImage(sample.composite), 0, 0, doc.width, doc.height);
  return writePsdBuffer({ width: doc.width, height: doc.height, children, imageData: toImageData(composite) }, { trimImageData: true });
}
