// Designs made in the design console: where they're saved (Supabase table
// flyer_designs and the private "flyer-designs" storage bucket), and how the
// switched-on ones join the bot's list of designs.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { GlobalFonts } from "@napi-rs/canvas";
import type { SupabaseClient } from "@supabase/supabase-js";
import { docSchema, FONTS, parseDoc, type AssetLoader, type DesignDoc } from "./layered.js";
import { THEMES, type Theme } from "./themes.js";

export type DesignPlan = "free" | "standard" | "premium" | "deluxe";
export const DESIGN_PLANS: DesignPlan[] = ["free", "standard", "premium", "deluxe"];

export interface StoredDesign {
  id: string;
  label: string;
  labelFr: string;
  plan: DesignPlan;
  active: boolean;
  sortOrder: number;
  doc: DesignDoc;
  sourcePath: string | null;
  updatedAt: string;
}

export interface FontFile {
  /** The name to pick it by, e.g. "Montserrat Bold". */
  family: string;
  path: string;
}

export interface DesignStore {
  list(): Promise<StoredDesign[]>;
  get(id: string): Promise<StoredDesign | null>;
  create(d: Omit<StoredDesign, "updatedAt">): Promise<void>;
  update(id: string, patch: Partial<Omit<StoredDesign, "id" | "updatedAt">>): Promise<void>;
  remove(id: string): Promise<void>;
  /** Saves a file in the bucket and returns its path. */
  putFile(path: string, bytes: Uint8Array, contentType: string): Promise<string>;
  getFile: AssetLoader;
  fonts(): Promise<FontFile[]>;
}

const BUCKET = "flyer-designs";
const FONT_DIR = "fonts";

/** "Montserrat-Bold.ttf" -> "Montserrat Bold". */
export function fontFamily(fileName: string): string {
  return fileName
    .replace(/\.(ttf|otf)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+Regular$/i, "")
    .trim();
}

/** A new design id from its name: "Gold frame" -> "u-gold-frame-3f9a". Ids never change once groups use them. */
export function newDesignId(label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "design";
  return `u-${slug}-${randomBytes(2).toString("hex")}`;
}

interface Row {
  id: string;
  label: string;
  label_fr: string;
  plan: DesignPlan;
  active: boolean;
  sort_order: number;
  doc: unknown;
  source_path: string | null;
  updated_at: string;
}

function toDesign(r: Row): StoredDesign | null {
  const doc = docSchema.safeParse(r.doc);
  if (!doc.success) return null;
  return { id: r.id, label: r.label, labelFr: r.label_fr, plan: r.plan, active: r.active, sortOrder: r.sort_order, doc: doc.data, sourcePath: r.source_path, updatedAt: r.updated_at };
}

export function createSupabaseDesignStore(db: SupabaseClient): DesignStore {
  const check = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what} failed: ${error.message}`);
  };
  return {
    async list() {
      const { data, error } = await db.from("flyer_designs").select("*").order("sort_order").order("created_at");
      check("Reading flyer_designs", error);
      return ((data ?? []) as Row[]).map(toDesign).filter((d): d is StoredDesign => d !== null);
    },
    async get(id) {
      const { data, error } = await db.from("flyer_designs").select("*").eq("id", id).maybeSingle();
      check("Reading a flyer design", error);
      return data ? toDesign(data as Row) : null;
    },
    async create(d) {
      const { error } = await db.from("flyer_designs").insert({
        id: d.id,
        label: d.label,
        label_fr: d.labelFr,
        plan: d.plan,
        active: d.active,
        sort_order: d.sortOrder,
        doc: d.doc,
        source_path: d.sourcePath,
      });
      check("Saving a new flyer design", error);
    },
    async update(id, p) {
      const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (p.label !== undefined) row.label = p.label;
      if (p.labelFr !== undefined) row.label_fr = p.labelFr;
      if (p.plan !== undefined) row.plan = p.plan;
      if (p.active !== undefined) row.active = p.active;
      if (p.sortOrder !== undefined) row.sort_order = p.sortOrder;
      if (p.doc !== undefined) row.doc = p.doc;
      if (p.sourcePath !== undefined) row.source_path = p.sourcePath;
      const { error } = await db.from("flyer_designs").update(row).eq("id", id);
      check(`Saving flyer design ${id}`, error);
    },
    async remove(id) {
      const { error } = await db.from("flyer_designs").delete().eq("id", id);
      check(`Deleting flyer design ${id}`, error);
    },
    async putFile(path, bytes, contentType) {
      const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
      check(`Uploading ${path}`, error);
      return path;
    },
    async getFile(path) {
      const { data, error } = await db.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error(`Reading ${path} failed: ${error?.message ?? "no data"}`);
      return new Uint8Array(await data.arrayBuffer());
    },
    async fonts() {
      const { data, error } = await db.storage.from(BUCKET).list(FONT_DIR, { limit: 500 });
      check("Listing fonts", error);
      return (data ?? []).filter((f) => /\.(ttf|otf)$/i.test(f.name)).map((f) => ({ family: fontFamily(f.name), path: `${FONT_DIR}/${f.name}` }));
    },
  };
}

export const fontPath = (fileName: string) => `${FONT_DIR}/${fileName.replace(/[^A-Za-z0-9._-]+/g, "-")}`;

// The built-in designs rebuilt as layers ship with the code in
// assets/designs/<id>; their pictures are named "builtin/<id>/...".
const builtInDir = fileURLToPath(new URL("../../../assets/designs/", import.meta.url));

/** The layered version of a built-in design, as the starting point for editing it; null if it has none. */
export function builtInDoc(id: string): DesignDoc | null {
  const path = `${builtInDir}${id}/doc.json`;
  if (!/^[a-z0-9-]+$/.test(id) || !existsSync(path)) return null;
  const doc = parseDoc(JSON.parse(readFileSync(path, "utf8")));
  return "problem" in doc ? null : doc;
}

/** Reads design pictures: built-in ones from the code, uploaded ones from storage. */
export function designLoader(store: Pick<DesignStore, "getFile">): AssetLoader {
  return async (path) => {
    if (path.startsWith("builtin/")) {
      const rel = path.slice("builtin/".length);
      if (!/^[a-z0-9-]+\/[a-z0-9.-]+$/.test(rel)) throw new Error(`Bad design picture path ${path}`);
      return readFile(`${builtInDir}${rel}`);
    }
    return store.getFile(path);
  };
}

// What the bot is using now, so the console and the bot agree.
let loader: AssetLoader = designLoader({
  getFile: async () => {
    throw new Error("Design pictures aren't connected yet.");
  },
});
const registeredFonts = new Set<string>();
let uploadedFonts: string[] = [];

export function designAssets(): AssetLoader {
  return (path) => loader(path);
}

/** Every font a text spot can use: the built-in ones and any uploaded. */
export function availableFonts(): string[] {
  return [...FONTS, ...uploadedFonts.filter((f) => !FONTS.includes(f))];
}

/** A stored design as one of the bot's designs. */
export function designTheme(d: Pick<StoredDesign, "id" | "label" | "labelFr" | "plan" | "doc">): Theme {
  return {
    id: d.id,
    label: d.label,
    labelFr: d.labelFr,
    layout: "layered",
    doc: d.doc,
    minPlan: d.plan,
    background: [d.doc.accent, d.doc.accent],
    accent: d.doc.accent,
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  };
}

// The designs written in code, kept so a design switched off in the console
// gives back the built-in one it replaced.
export const BUILT_IN: readonly Theme[] = THEMES.slice();

/**
 * Puts the switched-on designs in the bot's list, after the built-in ones and
 * in their console order. A design with a built-in design's id takes its place.
 */
export function useDesigns(designs: StoredDesign[]): void {
  const on = designs.filter((d) => d.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const byId = new Map(on.map((d) => [d.id, designTheme(d)]));
  const list = BUILT_IN.map((t) => byId.get(t.id) ?? t);
  for (const d of on) if (!BUILT_IN.some((t) => t.id === d.id)) list.push(byId.get(d.id)!);
  THEMES.splice(0, THEMES.length, ...list);
}

/** Reads the designs and fonts from the database into the bot. Safe to call again after any change. */
export async function refreshDesigns(store: DesignStore): Promise<void> {
  loader = designLoader(store);
  const [designs, fonts] = await Promise.all([store.list(), store.fonts()]);
  for (const f of fonts) {
    if (registeredFonts.has(f.path)) continue;
    try {
      GlobalFonts.register(Buffer.from(await store.getFile(f.path)), f.family);
      registeredFonts.add(f.path);
    } catch (err) {
      console.error(`Couldn't load font ${f.path}:`, err);
    }
  }
  uploadedFonts = fonts.filter((f) => registeredFonts.has(f.path)).map((f) => f.family);
  useDesigns(designs);
}
