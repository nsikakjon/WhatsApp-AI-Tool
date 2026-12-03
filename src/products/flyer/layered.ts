// Flyer designs kept as data instead of code: a stack of layers (artwork
// pictures, shapes, the member's photo, the group logo and text) that the
// design console at /dashboard/designs edits and a Photoshop file can fill
// (psd.ts). This file draws one of them for a member.
import { createCanvas, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { z } from "zod";
import { drawCredit } from "./credit.js";
import { dateOf } from "./designs7.js";
import { flyerWords } from "./words.js";
import type { Lang } from "../../core/i18n.js";

const colour = z.string().regex(/^(#[0-9a-f]{6}|accent)$/i, "a colour like #f5c451, or accent");
const box = {
  id: z.string().min(1).max(40),
  name: z.string().max(80).default(""),
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
  opacity: z.number().min(0).max(1).default(1),
  hidden: z.boolean().default(false),
};

export const BLENDS = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion"] as const;

const artLayer = z.object({
  ...box,
  kind: z.literal("art"),
  /** Where the picture is kept in storage. */
  file: z.string().min(1).max(200),
  /** The same artwork with its words in French, when it has fixed words drawn in. */
  fileFr: z.string().max(200).optional(),
  blend: z.enum(BLENDS).default("normal"),
  /** Swapped for the group's own background picture when it has one. */
  background: z.boolean().default(false),
});

const shapeLayer = z.object({
  ...box,
  kind: z.literal("shape"),
  shape: z.enum(["rect", "ellipse"]),
  /** One colour for a flat fill, two for a top-left to bottom-right fade. */
  fill: z.array(colour).min(0).max(2).default([]),
  stroke: z.object({ colour, width: z.number().positive().max(200) }).optional(),
  radius: z.number().min(0).max(2000).default(0),
});

const photoLayer = z.object({
  ...box,
  kind: z.literal("photo"),
  /** rect (with rounded corners), circle, or the shape of a picture (mask). */
  shape: z.enum(["rect", "circle", "mask"]).default("rect"),
  radius: z.number().min(0).max(2000).default(0),
  /** A black-and-see-through picture the size of the box: the photo shows where it's solid. */
  mask: z.string().max(200).optional(),
  /** Stand the person in front using their cut-out (background removed) when there is one. */
  cutout: z.boolean().default(false),
  ring: z.object({ colour, width: z.number().positive().max(200) }).optional(),
  /** A picture effect on the photo, like "grayscale(1)", "sepia(0.3)" or "blur(40px)". */
  filter: z.string().max(120).regex(/^[a-z\-]+\([\d.]+(px|%|deg)?\)( [a-z\-]+\([\d.]+(px|%|deg)?\))*$|^$/, "an effect like grayscale(1) or blur(20px)").default(""),
  /** Which part of the photo stays when it's trimmed to the box: 0 left/top, 1 right/bottom. */
  focusX: z.number().min(0).max(1).default(0.5),
  focusY: z.number().min(0).max(1).default(0.25),
});

const logoLayer = z.object({
  ...box,
  kind: z.literal("logo"),
  align: z.enum(["left", "center", "right"]).default("center"),
});

export const FIELDS = ["name", "firstname", "lastname", "date", "day", "dd", "suffix", "month", "mon", "ordinal", "wish", "group", "happy", "birthday", "happybirthday", "celebration", "birthdayof"] as const;
export type Field = (typeof FIELDS)[number];

export const FONTS = [
  "Poppins",
  "Poppins SemiBold",
  "Poppins ExtraBold",
  "Great Vibes",
  "Playfair Display Bold",
  "Playfair Display Black",
  "Pacifico",
  "Anton",
  "Permanent Marker",
  "Inter",
  "Inter ExtraBold",
];

const textLayer = z.object({
  ...box,
  kind: z.literal("text"),
  /** What it says. {name}, {date} and the other FIELDS are filled in for each member. */
  content: z.string().min(1).max(300),
  /** The words for French-speaking groups, when they aren't just the spots (which translate themselves). */
  contentFr: z.string().max(300).optional(),
  /** Where the box goes for French-speaking groups, when the longer French words move it. */
  xFr: z.number().finite().optional(),
  yFr: z.number().finite().optional(),
  font: z.string().min(1).max(80),
  /** The biggest size; long names shrink to fit the box. */
  size: z.number().min(6).max(1200),
  colour,
  align: z.enum(["left", "center", "right"]).default("center"),
  valign: z.enum(["top", "middle", "bottom"]).default("middle"),
  uppercase: z.boolean().default(false),
  letterSpacing: z.number().min(-50).max(200).default(0),
  /** More than one lets long text (a birthday wish) wrap. */
  maxLines: z.number().int().min(1).max(12).default(1),
  lineHeight: z.number().min(0.6).max(5).default(1.2),
  /** Degrees, clockwise. */
  rotate: z.number().min(-180).max(180).default(0),
  stroke: z.object({ colour, width: z.number().positive().max(60) }).optional(),
  shadow: z.object({ colour: z.string().max(40), blur: z.number().min(0).max(200), x: z.number(), y: z.number() }).optional(),
  /** A top-to-bottom metallic fade instead of the flat colour; y0 and y1 are measured from the top of the box. */
  gradient: z.object({ y0: z.number(), y1: z.number(), stops: z.array(z.tuple([z.number().min(0).max(1), colour])).min(2).max(8) }).optional(),
  /** Repeats the words ("OCTOBER • OCTOBER • …") all the way round a circle the size of the box. */
  ring: z.boolean().default(false),
});

export const layerSchema = z.discriminatedUnion("kind", [artLayer, shapeLayer, photoLayer, logoLayer, textLayer]);
export const docSchema = z.object({
  width: z.number().int().min(200).max(4000),
  height: z.number().int().min(200).max(4000),
  /** The design's highlight colour; groups can swap it with "colour". */
  accent: z.string().regex(/^#[0-9a-f]{6}$/i).default("#f5c451"),
  /** Bottom to top. */
  layers: z.array(layerSchema).max(200),
});

export type DesignDoc = z.infer<typeof docSchema>;
export type DesignLayer = z.infer<typeof layerSchema>;
export type TextLayer = z.infer<typeof textLayer>;
export type PhotoLayer = z.infer<typeof photoLayer>;

/** Checks a design from the console or the database; the problem in plain words if it's not right. */
export function parseDoc(value: unknown): DesignDoc | { problem: string } {
  const r = docSchema.safeParse(value);
  if (r.success) return r.data;
  const issue = r.error.issues[0]!;
  return { problem: `${issue.path.join(" › ") || "design"}: ${issue.message}` };
}

export interface LayeredInput {
  photo: Uint8Array;
  cutout?: Uint8Array;
  logo?: Uint8Array;
  name: string;
  dateLabel: string;
  groupName: string;
  wish: string;
  lang?: Lang;
  accent?: string;
  /** The group's own background picture. */
  background?: Uint8Array;
  credit?: string;
}

/** Reads a stored picture (artwork, masks) by its storage path. */
export type AssetLoader = (path: string) => Promise<Uint8Array>;

/** The words a text layer's {placeholders} stand for. */
export function fieldValues(input: Pick<LayeredInput, "name" | "dateLabel" | "groupName" | "wish" | "lang">): Record<Field, string> {
  const words = flyerWords(input.lang);
  const name = input.name.trim();
  const first = name.split(/\s+/)[0] ?? name;
  const { day, month } = dateOf(input.dateLabel);
  const monthName = words.months[month] ?? "";
  return {
    name,
    firstname: first,
    lastname: name.split(/\s+/).slice(1).join(" "),
    date: input.dateLabel,
    day: String(day),
    dd: String(day).padStart(2, "0"),
    suffix: words.ordinal(day).replace(/^\d+/, ""),
    month: monthName,
    mon: monthName.slice(0, 3),
    ordinal: words.ordinal(day),
    // The wish writer marks words to stress with **; these designs show it plain.
    wish: input.wish.replace(/\*\*/g, ""),
    group: input.groupName,
    happy: words.happy,
    birthday: words.birthday,
    happybirthday: words.happyBirthday,
    celebration: words.celebration,
    birthdayof: words.birthdayOf(first),
  };
}

export function fillContent(content: string, values: Record<Field, string>): string {
  return content.replace(/\{(\w+)\}/g, (all, key: string) => (key.toLowerCase() in values ? values[key.toLowerCase() as Field] : all));
}

const imageCache = new Map<string, Promise<Image>>();

/** Artwork rarely changes, so decoded pictures are kept; a new upload gets a new path. */
function cachedImage(path: string, load: AssetLoader): Promise<Image> {
  let img = imageCache.get(path);
  if (!img) {
    img = load(path).then((bytes) => loadImage(bytes));
    img.catch(() => imageCache.delete(path));
    imageCache.set(path, img);
    if (imageCache.size > 300) imageCache.delete(imageCache.keys().next().value!);
  }
  return img;
}

export async function renderLayered(doc: DesignDoc, input: LayeredInput, load: AssetLoader, format: "jpeg" | "png" = "jpeg"): Promise<Buffer> {
  const canvas = createCanvas(doc.width, doc.height);
  const ctx = canvas.getContext("2d");
  const accent = input.accent ?? doc.accent;
  const paint = (c: string) => (c === "accent" ? accent : c);
  const values = fieldValues(input);
  const photo = await loadImage(input.photo);
  const cutout = input.cutout ? await loadImage(input.cutout) : undefined;
  const logo = input.logo ? await loadImage(input.logo) : undefined;
  const ownBackground = input.background ? await loadImage(input.background) : undefined;

  for (const layer of doc.layers) {
    if (layer.hidden || layer.opacity === 0) continue;
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    switch (layer.kind) {
      case "art":
        if (layer.background && ownBackground) {
          drawCover(ctx, ownBackground, layer.x, layer.y, layer.w, layer.h, 0.5, 0.5);
        } else {
          ctx.globalCompositeOperation = layer.blend === "normal" ? "source-over" : layer.blend;
          const file = input.lang === "fr" && layer.fileFr ? layer.fileFr : layer.file;
          ctx.drawImage(await cachedImage(file, load), layer.x, layer.y, layer.w, layer.h);
        }
        break;
      case "shape":
        drawShape(ctx, layer, paint);
        break;
      case "photo":
        await drawPhoto(ctx, layer, photo, layer.cutout ? cutout : undefined, load, paint);
        break;
      case "logo":
        if (logo) {
          const s = Math.min(layer.w / logo.width, layer.h / logo.height);
          const w = logo.width * s;
          const h = logo.height * s;
          const x = layer.align === "left" ? layer.x : layer.align === "right" ? layer.x + layer.w - w : layer.x + (layer.w - w) / 2;
          ctx.drawImage(logo, x, layer.y + (layer.h - h) / 2, w, h);
        }
        break;
      case "text":
        if (input.lang === "fr") {
          const moved = { ...layer, x: layer.xFr ?? layer.x, y: layer.yFr ?? layer.y };
          drawText(ctx, moved, fillContent(layer.contentFr || layer.content, values), paint);
        } else {
          drawText(ctx, layer, fillContent(layer.content, values), paint);
        }
        break;
    }
    ctx.restore();
  }
  drawCredit(ctx, input.credit, doc.width, doc.height);
  return format === "png" ? canvas.encode("png") : canvas.encode("jpeg", 90);
}

function drawShape(ctx: SKRSContext2D, layer: z.infer<typeof shapeLayer>, paint: (c: string) => string) {
  const path = () => {
    ctx.beginPath();
    if (layer.shape === "ellipse") ctx.ellipse(layer.x + layer.w / 2, layer.y + layer.h / 2, layer.w / 2, layer.h / 2, 0, 0, Math.PI * 2);
    else ctx.roundRect(layer.x, layer.y, layer.w, layer.h, Math.min(layer.radius, layer.w / 2, layer.h / 2));
  };
  if (layer.fill.length) {
    path();
    if (layer.fill.length === 2) {
      const g = ctx.createLinearGradient(layer.x, layer.y, layer.x + layer.w, layer.y + layer.h);
      g.addColorStop(0, paint(layer.fill[0]!));
      g.addColorStop(1, paint(layer.fill[1]!));
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = paint(layer.fill[0]!);
    }
    ctx.fill();
  }
  if (layer.stroke) {
    path();
    ctx.strokeStyle = paint(layer.stroke.colour);
    ctx.lineWidth = layer.stroke.width;
    ctx.stroke();
  }
}

async function drawPhoto(ctx: SKRSContext2D, layer: PhotoLayer, photo: Image, cutout: Image | undefined, load: AssetLoader, paint: (c: string) => string) {
  const { x, y, w, h } = layer;
  if (layer.ring && layer.shape !== "mask") {
    const r = layer.ring.width;
    ctx.save();
    ctx.fillStyle = paint(layer.ring.colour);
    ctx.beginPath();
    if (layer.shape === "circle") ctx.ellipse(x + w / 2, y + h / 2, w / 2 + r, h / 2 + r, 0, 0, Math.PI * 2);
    else ctx.roundRect(x - r, y - r, w + 2 * r, h + 2 * r, layer.radius ? layer.radius + r : 0);
    ctx.fill();
    ctx.restore();
  }
  // Drawn on its own canvas first, so the mask only cuts the photo.
  const own = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  const o = own.getContext("2d");
  if (cutout) {
    // The person stands on the bottom edge of the box, as big as fits.
    const s = Math.min(own.width / cutout.width, own.height / cutout.height);
    const cw = cutout.width * s;
    const ch = cutout.height * s;
    o.drawImage(cutout, (own.width - cw) / 2, own.height - ch, cw, ch);
  } else {
    if (layer.filter) o.filter = layer.filter;
    drawCover(o, photo, 0, 0, own.width, own.height, layer.focusY, layer.focusX);
    o.filter = "none";
  }
  if (!cutout) {
    o.globalCompositeOperation = "destination-in";
    o.beginPath();
    if (layer.shape === "circle") {
      o.ellipse(own.width / 2, own.height / 2, own.width / 2, own.height / 2, 0, 0, Math.PI * 2);
      o.fill();
    } else if (layer.shape === "mask" && layer.mask) {
      o.drawImage(await cachedImage(layer.mask, load), 0, 0, own.width, own.height);
    } else {
      o.roundRect(0, 0, own.width, own.height, Math.min(layer.radius, own.width / 2, own.height / 2));
      o.fill();
    }
  }
  ctx.drawImage(own, x, y, w, h);
}

/** Fills the box with the picture, trimming what spills over; `top` and `left` say how much of the trim comes off the top and left. */
function drawCover(ctx: SKRSContext2D, img: Image, x: number, y: number, w: number, h: number, top: number, left: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.width - sw) * left, (img.height - sh) * top, sw, sh, x, y, w, h);
}

/** Splits text into at most maxLines lines that fit the width; null when it doesn't fit. */
function wrap(ctx: SKRSContext2D, text: string, width: number, maxLines: number): string[] | null {
  const lines: string[] = [];
  for (const para of text.split(/\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= width || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
      if (ctx.measureText(line).width > width) return null;
    }
    lines.push(line);
  }
  return lines.length <= maxLines ? lines : null;
}

export function drawText(ctx: SKRSContext2D, layer: TextLayer, raw: string, paint: (c: string) => string) {
  const text = layer.uppercase ? raw.toUpperCase() : raw;
  if (!text.trim()) return;
  if (layer.ring) return drawRing(ctx, layer, text, paint);
  const cx = layer.x + layer.w / 2;
  const cy = layer.y + layer.h / 2;
  ctx.translate(cx, cy);
  if (layer.rotate) ctx.rotate((layer.rotate * Math.PI) / 180);
  ctx.translate(-layer.w / 2, -layer.h / 2);

  // Biggest size where the lines fit the box.
  let size = layer.size;
  let lines: string[] | null = null;
  for (; size >= 6; size = Math.floor(size * 0.94)) {
    ctx.font = `${size}px "${layer.font}"`;
    ctx.letterSpacing = `${(layer.letterSpacing * size) / 100}px`;
    lines = wrap(ctx, text, layer.w, layer.maxLines);
    if (lines && lines.length * size * layer.lineHeight <= layer.h * 1.02 + size * (layer.lineHeight - 1)) break;
    if (size === 6) break;
  }
  lines ??= [text];
  const lineH = size * layer.lineHeight;
  const total = size + (lines.length - 1) * lineH;
  let y = layer.valign === "top" ? 0 : layer.valign === "bottom" ? layer.h - total : (layer.h - total) / 2;
  const x = layer.align === "left" ? 0 : layer.align === "right" ? layer.w : layer.w / 2;
  ctx.textAlign = layer.align;
  ctx.textBaseline = "top";
  for (const line of lines) {
    if (layer.shadow) {
      ctx.save();
      ctx.shadowColor = layer.shadow.colour;
      ctx.shadowBlur = layer.shadow.blur;
      ctx.shadowOffsetX = layer.shadow.x;
      ctx.shadowOffsetY = layer.shadow.y;
      ctx.fillStyle = paint(layer.colour);
      ctx.fillText(line, x, y);
      ctx.restore();
    }
    if (layer.stroke) {
      ctx.strokeStyle = paint(layer.stroke.colour);
      ctx.lineWidth = layer.stroke.width * 2;
      ctx.lineJoin = "round";
      ctx.strokeText(line, x, y);
    }
    ctx.fillStyle = fillFor(ctx, layer, paint);
    ctx.fillText(line, x, y);
    y += lineH;
  }
}

function fillFor(ctx: SKRSContext2D, layer: TextLayer, paint: (c: string) => string) {
  if (!layer.gradient) return paint(layer.colour);
  const g = ctx.createLinearGradient(0, layer.gradient.y0, 0, layer.gradient.y1);
  for (const [at, c] of layer.gradient.stops) g.addColorStop(at, paint(c));
  return g;
}

/** The words repeated round the circle that fits the box, letters standing out from the centre. */
function drawRing(ctx: SKRSContext2D, layer: TextLayer, text: string, paint: (c: string) => string) {
  const r = Math.min(layer.w, layer.h) / 2;
  const cx = layer.x + layer.w / 2;
  const cy = layer.y + layer.h / 2;
  ctx.font = `${layer.size}px "${layer.font}"`;
  const unit = `${text} • `;
  const n = Math.max(1, Math.floor((2 * Math.PI * r) / ctx.measureText(unit).width));
  const spare = 2 * Math.PI * r - n * ctx.measureText(unit).width;
  const gap = spare / [...unit.repeat(n)].length;
  let a = -Math.PI / 2 + (layer.rotate * Math.PI) / 180;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = paint(layer.colour);
  for (const ch of unit.repeat(n)) {
    const w = ctx.measureText(ch).width + gap;
    a += w / 2 / r;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    a += w / 2 / r;
  }
}
