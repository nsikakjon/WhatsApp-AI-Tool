import { createCanvas, GlobalFonts, type SKRSContext2D } from "@napi-rs/canvas";
import { fileURLToPath } from "node:url";
import { drawQr, loadFonts, wrap } from "../documents.js";

// Draws a guest's personal invite for WhatsApp in the hosts' colours: who
// invites, the event, the day, the venues and times, then the guest's own
// panel with their name, table, how many it admits, and a QR code for the
// door. Also the "tap to get your invite" picture the hosts post in their
// groups, with a QR code of the chat link.

export interface InviteInput {
  hosts: string;
  title: string;
  /** "Saturday 23 December 2026" */
  day: string;
  /** e.g. ["Church · 10am · St Mary's Cathedral, Calabar", "Reception · 2pm · Metropolitan Hall"] */
  venues: string[];
  dressCode: string | null;
  colourMain: string | null;
  colourAccent: string | null;
  guestName: string;
  group: string | null;
  /** How many people this invite lets in, the guest included. */
  admits: number;
  /** What the QR code holds: the invite's signed link. */
  qrText: string;
  /** e.g. "G1042 · 4827" */
  code: string;
}

const WIDTH = 1080;
const HEIGHT = 1500;
const MARGIN = 90;
const PANEL_TOP = 960;
const DEFAULT_MAIN = "#14213d";
const DEFAULT_ACCENT = "#d4af37";
const fontDir = fileURLToPath(new URL("../../../../assets/fonts/", import.meta.url));
let fontsLoaded = false;

function loadInviteFonts() {
  loadFonts();
  if (fontsLoaded) return;
  GlobalFonts.registerFromPath(`${fontDir}GreatVibes-Regular.ttf`, "Great Vibes");
  GlobalFonts.registerFromPath(`${fontDir}PlayfairDisplay-Bold.ttf`, "Playfair Display Bold");
  fontsLoaded = true;
}

/** How light a colour is, 0 (black) to 1 (white). */
function lightness(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function colours(main: string | null, accent: string | null) {
  const bg = main ?? DEFAULT_MAIN;
  const light = lightness(bg) > 0.6;
  return { bg, accent: accent ?? DEFAULT_ACCENT, ink: light ? "#1b1b1b" : "#fbf7ee", soft: light ? "#4a4a4a" : "#e6dfcf" };
}

/** Cuts text with "…" so it fits on one line. */
function fit(ctx: SKRSContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** The biggest font size up to `max` at which `text` fits on `lines` lines. */
function sized(ctx: SKRSContext2D, family: string, text: string, max: number, min: number, width: number, lines: number): { size: number; rows: string[] } {
  for (let size = max; size > min; size -= 4) {
    ctx.font = `${size}px ${family}`;
    const rows = wrap(ctx, text, width);
    if (rows.length <= lines) return { size, rows };
  }
  ctx.font = `${min}px ${family}`;
  return { size: min, rows: wrap(ctx, text, width).slice(0, lines) };
}

function frame(ctx: SKRSContext2D, accent: string) {
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, WIDTH - 72, HEIGHT - 72);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(50, 50, WIDTH - 100, HEIGHT - 100);
}

function rule(ctx: SKRSContext2D, y: number, accent: string) {
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(WIDTH / 2 - 120, y);
  ctx.lineTo(WIDTH / 2 + 120, y);
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(WIDTH / 2, y - 9);
  ctx.lineTo(WIDTH / 2 + 9, y);
  ctx.lineTo(WIDTH / 2, y + 9);
  ctx.lineTo(WIDTH / 2 - 9, y);
  ctx.closePath();
  ctx.fill();
}

/** The hosts, event, day, venues and dress code from `top` down. Returns where they end. */
function drawDetails(ctx: SKRSContext2D, input: InviteInput, c: ReturnType<typeof colours>, top: number): number {
  const inner = WIDTH - 2 * MARGIN;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = c.accent;
  ctx.font = "26px Inter SemiBold";
  ctx.fillText("Y O U   A R E   I N V I T E D", WIDTH / 2, top);

  const hosts = sized(ctx, "Great Vibes", input.hosts, 128, 64, inner, 2);
  ctx.fillStyle = c.accent;
  ctx.font = `${hosts.size}px Great Vibes`;
  let y = top + 50;
  for (const row of hosts.rows) {
    ctx.fillText(row, WIDTH / 2, y);
    y += hosts.size * 1.05;
  }

  ctx.fillStyle = c.ink;
  const title = sized(ctx, "Playfair Display Bold", input.title, 52, 34, inner, 2);
  ctx.font = `${title.size}px Playfair Display Bold`;
  y += 20;
  for (const row of title.rows) {
    ctx.fillText(row, WIDTH / 2, y);
    y += title.size * 1.25;
  }

  y += 14;
  rule(ctx, y, c.accent);
  y += 34;
  ctx.fillStyle = c.ink;
  ctx.font = "40px Inter SemiBold";
  ctx.fillText(fit(ctx, input.day, inner), WIDTH / 2, y);
  y += 66;
  ctx.fillStyle = c.soft;
  ctx.font = "30px Inter";
  for (const v of input.venues.slice(0, 2)) {
    for (const row of wrap(ctx, v, inner).slice(0, 2)) {
      ctx.fillText(row, WIDTH / 2, y);
      y += 40;
    }
    y += 8;
  }
  if (input.dressCode) {
    ctx.font = "28px Inter";
    ctx.fillText(fit(ctx, `Dress code: ${input.dressCode}`, inner), WIDTH / 2, y);
    y += 40;
  }
  return y;
}

export function renderInvite(input: InviteInput): Buffer {
  loadInviteFonts();
  const c = colours(input.colourMain, input.colourAccent);
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");
  const inner = WIDTH - 2 * MARGIN;
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  frame(ctx, c.accent);

  // The details sit in the middle of the space above the guest's panel.
  const used = drawDetails(createCanvas(WIDTH, HEIGHT).getContext("2d"), input, c, 0);
  drawDetails(ctx, input, c, Math.max(110, (PANEL_TOP - used) / 2));

  // The guest's own panel at the bottom: name, table, admits, QR code.
  const panelHeight = 440;
  ctx.fillStyle = "#fbf7ee";
  ctx.beginPath();
  ctx.roundRect(MARGIN - 10, PANEL_TOP, inner + 20, panelHeight, 24);
  ctx.fill();
  const qrSize = 340;
  const qrX = WIDTH - MARGIN - qrSize + 10;
  drawQr(ctx, input.qrText, qrX - 20, PANEL_TOP + 40, qrSize);

  const textWidth = qrX - MARGIN - 50;
  ctx.textAlign = "left";
  ctx.fillStyle = "#6b6e69";
  ctx.font = "24px Inter SemiBold";
  ctx.fillText("FOR", MARGIN + 20, PANEL_TOP + 46);
  const name = sized(ctx, "Playfair Display Bold", input.guestName, 50, 30, textWidth, 2);
  ctx.fillStyle = "#1b1b1b";
  ctx.font = `${name.size}px Playfair Display Bold`;
  let ny = PANEL_TOP + 84;
  for (const row of name.rows) {
    ctx.fillText(row, MARGIN + 20, ny);
    ny += name.size * 1.2;
  }
  ctx.font = "30px Inter SemiBold";
  ctx.fillStyle = "#1b1b1b";
  ny += 10;
  if (input.group) {
    ctx.fillText(fit(ctx, input.group, textWidth), MARGIN + 20, ny);
    ny += 44;
  }
  ctx.fillText(input.admits === 1 ? "Admits 1" : `Admits ${input.admits}`, MARGIN + 20, ny);
  ctx.fillStyle = "#6b6e69";
  ctx.font = "26px Inter";
  ctx.fillText(input.code, MARGIN + 20, PANEL_TOP + panelHeight - 110);
  wrap(ctx, "Show this QR code at the door", textWidth).forEach((row, i) => ctx.fillText(row, MARGIN + 20, PANEL_TOP + panelHeight - 70 + i * 32));

  return canvas.toBuffer("image/jpeg", 92);
}

export interface LinkPosterInput {
  hosts: string;
  title: string;
  day: string;
  colourMain: string | null;
  colourAccent: string | null;
  /** The chat link the QR code opens. */
  link: string;
}

/** The picture the hosts post in their groups: scan or tap to get your invite. */
export function renderLinkPoster(input: LinkPosterInput): Buffer {
  loadInviteFonts();
  const c = colours(input.colourMain, input.colourAccent);
  const canvas = createCanvas(WIDTH, 1350);
  const ctx = canvas.getContext("2d");
  const inner = WIDTH - 2 * MARGIN;
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, WIDTH, 1350);
  ctx.strokeStyle = c.accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, WIDTH - 72, 1350 - 72);

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const hosts = sized(ctx, "Great Vibes", input.hosts, 120, 60, inner, 2);
  ctx.fillStyle = c.accent;
  ctx.font = `${hosts.size}px Great Vibes`;
  let y = 110;
  for (const row of hosts.rows) {
    ctx.fillText(row, WIDTH / 2, y);
    y += hosts.size * 1.05;
  }
  ctx.fillStyle = c.ink;
  ctx.font = "44px Playfair Display Bold";
  ctx.fillText(fit(ctx, input.title, inner), WIDTH / 2, y + 16);
  ctx.font = "34px Inter SemiBold";
  ctx.fillText(fit(ctx, input.day, inner), WIDTH / 2, y + 90);

  drawQr(ctx, input.link, (WIDTH - 520) / 2, 560, 520);
  ctx.fillStyle = c.ink;
  ctx.font = "40px Inter ExtraBold";
  ctx.fillText("Get your invite on WhatsApp", WIDTH / 2, 1120);
  ctx.fillStyle = c.soft;
  ctx.font = "28px Inter";
  wrap(ctx, "Scan this code, or tap the link in the message, and your personal invite comes straight to your chat.", inner)
    .slice(0, 2)
    .forEach((row, i) => ctx.fillText(row, WIDTH / 2, 1185 + i * 38));
  return canvas.toBuffer("image/jpeg", 92);
}
