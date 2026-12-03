// The flyer designs groups can choose from (they send "design" to see them).
//
// To change a design, edit its colours or layout below. To add one, copy a
// block and give it a new id. Colours are web colour codes like "#f5c451";
// pick them with any online "colour picker". Changes go live on the next deploy.

import type { DesignDoc } from "./layered.js";

export interface Theme {
  /** Short id saved for the group, e.g. "royal". Don't rename once groups use it. */
  id: string;
  /** Name shown to admins. */
  label: string;
  /** The name shown to French-speaking groups. */
  labelFr: string;
  /**
   * "circle": round photo in the middle with a coloured ring.
   * "full": the photo fills the top of the flyer and fades into the colour below.
   * "stars": a gold card with a big round photo, the birthday message beside it,
   *   and foil balloon stars (drawn in goldstars.ts; the colours below are only
   *   used for the photo outline when a member has no photo).
   * "gala", "sunflower", "whitegold", "calendar": the four ready-made designs
   *   in designs4.ts. They draw their own colours; the ones below are only used
   *   for the initials picture when a member has no photo.
   * "goldportrait", "redpeach", "blackgold", "whiteconfetti", "bigdate",
   *   "polaroidnote", "balloons": the seven ready-made designs in designs7.ts.
   * "editorial", "swiss", "minimal", "retro", "popart", "y2k", "glass",
   *   "collage", "scribble", "aurora": the ten design styles in designs10.ts.
   * "layered": made in the design console (/dashboard/designs), drawn from `doc` (layered.ts).
   */
  layout:
    | "circle"
    | "full"
    | "stars"
    | "gala"
    | "sunflower"
    | "whitegold"
    | "calendar"
    | "goldportrait"
    | "redpeach"
    | "blackgold"
    | "whiteconfetti"
    | "bigdate"
    | "polaroidnote"
    | "balloons"
    | "editorial"
    | "swiss"
    | "minimal"
    | "retro"
    | "popart"
    | "y2k"
    | "glass"
    | "collage"
    | "scribble"
    | "aurora"
    | "layered";
  /** The layers of a "layered" design. */
  doc?: DesignDoc;
  /** The cheapest plan with a console-made design; built-in designs are listed in plans.ts instead. */
  minPlan?: "free" | "standard" | "premium" | "deluxe";
  /**
   * Stands the person in front of the design using their cut-out photo (the
   * background removed, see cutout.ts), falling back to the plain photo.
   */
  cutout?: boolean;
  /** Background, top-left to bottom-right. Use the same colour twice for a flat one. */
  background: [string, string];
  /** "Happy", the photo ring, the date, and the line on event flyers. */
  accent: string;
  /** "BIRTHDAY" and the name. */
  text: string;
  /** The group name and small print. */
  muted: string;
  /** Sprinkle confetti on the background. */
  confetti: boolean;
}

export const THEMES: Theme[] = [
  {
    id: "royal",
    label: "Royal purple",
    labelFr: "Violet royal",
    layout: "circle",
    background: ["#1d1350", "#6b1757"],
    accent: "#f5c451",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: true,
  },
  {
    id: "emerald",
    label: "Emerald and gold",
    labelFr: "Émeraude et or",
    layout: "circle",
    background: ["#04382b", "#0b6e4f"],
    accent: "#f5c451",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: true,
  },
  {
    id: "sunset",
    label: "Sunset",
    labelFr: "Coucher de soleil",
    layout: "circle",
    background: ["#ff7a45", "#d6246e"],
    accent: "#fff3c4",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.9)",
    confetti: true,
  },
  {
    id: "classic",
    label: "Classic cream",
    labelFr: "Crème classique",
    layout: "circle",
    background: ["#fbf6ec", "#efe3c8"],
    accent: "#b8860b",
    text: "#1f2a44",
    muted: "rgba(31,42,68,0.75)",
    confetti: false,
  },
  {
    id: "photo",
    cutout: true,
    label: "Big photo, navy",
    labelFr: "Grande photo, bleu marine",
    layout: "full",
    background: ["#0d1b3d", "#0d1b3d"],
    accent: "#f5c451",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.8)",
    confetti: false,
  },
  {
    id: "midnight",
    cutout: true,
    label: "Big photo, black and gold",
    labelFr: "Grande photo, noir et or",
    layout: "full",
    background: ["#0b0b0b", "#0b0b0b"],
    accent: "#d4af37",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.75)",
    confetti: false,
  },
  {
    id: "goldstars",
    label: "Gold stars and glitter",
    labelFr: "Étoiles dorées et paillettes",
    layout: "stars",
    background: ["#c98a2c", "#e8a33a"],
    accent: "#fff3c4",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },  {
    id: "gala",
    cutout: true,
    label: "Evening gala",
    labelFr: "Soirée de gala",
    layout: "gala",
    background: ["#2a1109", "#5a2414"],
    accent: "#f3cf6b",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "sunflower",
    cutout: true,
    label: "Sunflowers",
    labelFr: "Tournesols",
    layout: "sunflower",
    background: ["#e8731c", "#f59a2c"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "whitegold",
    cutout: true,
    label: "White and gold",
    labelFr: "Blanc et or",
    layout: "whitegold",
    background: ["#b8862f", "#e2c172"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "calendar",
    cutout: true,
    label: "Calendar",
    labelFr: "Calendrier",
    layout: "calendar",
    background: ["#c62828", "#e0524f"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "goldportrait",
    label: "Gold portrait",
    labelFr: "Portrait doré",
    layout: "goldportrait",
    cutout: true,
    background: ["#8c5a22", "#b7843a"],
    accent: "#ffe2a8",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "redpeach",
    label: "Red and peach",
    labelFr: "Rouge et pêche",
    layout: "redpeach",
    cutout: true,
    background: ["#cf1f2e", "#f7dcc6"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "blackgold",
    label: "Black and gold rings",
    labelFr: "Anneaux noir et or",
    layout: "blackgold",
    background: ["#0b0b0b", "#2a2a2a"],
    accent: "#d4af37",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "whiteconfetti",
    label: "White confetti",
    labelFr: "Confettis blancs",
    layout: "whiteconfetti",
    background: ["#e8452c", "#f6c90e"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "bigdate",
    label: "Big date, blue",
    labelFr: "Grande date, bleu",
    layout: "bigdate",
    cutout: true,
    background: ["#0a2a8f", "#2f6bff"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "polaroidnote",
    label: "Polaroid note",
    labelFr: "Note polaroid",
    layout: "polaroidnote",
    background: ["#c98a5c", "#f9ead6"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "balloons",
    label: "Orange balloons",
    labelFr: "Ballons orange",
    layout: "balloons",
    background: ["#ff6a00", "#ff8c1a"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "editorial",
    label: "Magazine cover",
    labelFr: "Couverture de magazine",
    layout: "editorial",
    cutout: true,
    background: ["#a59a88", "#e9e3d8"],
    accent: "#c8102e",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "swiss",
    label: "Swiss grid",
    labelFr: "Grille suisse",
    layout: "swiss",
    background: ["#f1eee7", "#d8d3c8"],
    accent: "#e3001b",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "minimal",
    label: "Minimal cream",
    labelFr: "Crème minimaliste",
    layout: "minimal",
    background: ["#f6f1e8", "#e6dccb"],
    accent: "#b08d57",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "retro",
    label: "Retro sunburst",
    labelFr: "Soleil rétro",
    layout: "retro",
    background: ["#e8891c", "#f2b632"],
    accent: "#7a2e0e",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "popart",
    label: "Pop art comic",
    labelFr: "Bande dessinée pop art",
    layout: "popart",
    cutout: true,
    background: ["#ffd60a", "#3ab0ff"],
    accent: "#111111",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "y2k",
    label: "Y2K chrome",
    labelFr: "Chrome style Y2K",
    layout: "y2k",
    cutout: true,
    background: ["#2d0a5c", "#8a2be2"],
    accent: "#ff8be8",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "glass",
    label: "Frosted glass",
    labelFr: "Verre dépoli",
    layout: "glass",
    background: ["#3d2b52", "#7a4fb0"],
    accent: "#ffffff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "collage",
    label: "Paper collage",
    labelFr: "Collage papier",
    layout: "collage",
    background: ["#c9a37a", "#e8d2b0"],
    accent: "#e5383b",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "scribble",
    label: "Red marker scribble",
    labelFr: "Gribouillis au feutre rouge",
    layout: "scribble",
    cutout: true,
    background: ["#e5383b", "#f7f3ea"],
    accent: "#111111",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
  {
    id: "aurora",
    label: "Aurora night",
    labelFr: "Nuit d'aurore",
    layout: "aurora",
    background: ["#050b1f", "#2b3f8f"],
    accent: "#7df9ff",
    text: "#ffffff",
    muted: "rgba(255,255,255,0.85)",
    confetti: false,
  },
];

export const DEFAULT_THEME_ID = "royal";

/** Finds a design by number ("2"), id ("emerald") or name ("emerald and gold"). */
export function findTheme(query: string): Theme | undefined {
  const q = query.trim().toLowerCase();
  const n = Number(q);
  if (Number.isInteger(n) && n >= 1 && n <= THEMES.length) return THEMES[n - 1];
  const names = (t: Theme) => [t.label.toLowerCase(), t.labelFr.toLowerCase()];
  return THEMES.find((t) => t.id === q || names(t).includes(q)) ?? THEMES.find((t) => names(t).some((n) => n.includes(q)));
}

/** The group's design, falling back to the default if it was removed. */
export function themeById(id: string | null | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME_ID)!;
}

/** Colour names admins can type after "colour". Anything else must be a code like #1a7f37. */
const NAMED_COLOURS: Record<string, string> = {
  gold: "#f5c451",
  yellow: "#ffd60a",
  orange: "#ff8c1a",
  red: "#e63946",
  pink: "#ff6fae",
  purple: "#9b5de5",
  blue: "#3a86ff",
  green: "#2dc653",
  teal: "#14b8a6",
  white: "#ffffff",
  silver: "#c0c0c0",
  black: "#111111",
};

/** "gold" or "#F5C451" -> "#f5c451"; anything else -> null. */
export function parseColour(text: string): string | null {
  const t = text.trim().toLowerCase();
  if (NAMED_COLOURS[t]) return NAMED_COLOURS[t];
  return /^#?[0-9a-f]{6}$/.test(t) ? `#${t.replace("#", "")}` : null;
}

export const COLOUR_NAMES = Object.keys(NAMED_COLOURS);
