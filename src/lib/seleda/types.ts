export type PaperTone =
  | "parchment"
  | "butter"
  | "terracotta"
  | "sage"
  | "slate"
  | "blush";

export type InkColor = "ink" | "accent" | "sage" | "slate";

export const BOARD_NAME_MAX_LENGTH = 48;
export const CLUSTER_LABEL_MAX_LENGTH = 48;
export const CONNECTOR_LABEL_MAX_LENGTH = 48;
export const NOTE_TEXT_MAX_LENGTH = 4000;
export const NOTE_MIN_WIDTH = 210;
export const NOTE_DEFAULT_WIDTH = 236;
export const IMAGE_NOTE_DEFAULT_WIDTH = 296;
export const DIAGRAM_DEFAULT_WIDTH = 380;
export const NOTE_MAX_WIDTH = 960;
export const NOTE_MIN_HEIGHT = 96;
export const NOTE_MAX_HEIGHT = 900;

export interface ToneInfo {
  id: PaperTone;
  label: string;
  dayFill: string;
  nightFill: string;
  border: string;
}

export const PAPER_TONES: readonly ToneInfo[] = [
  {
    id: "parchment",
    label: "Parchment",
    dayFill: "#fbf7ec",
    nightFill: "#e7decb",
    border: "rgba(82, 66, 44, 0.18)",
  },
  {
    id: "butter",
    label: "Butter",
    dayFill: "#f7e8a4",
    nightFill: "#decb7f",
    border: "rgba(128, 102, 24, 0.22)",
  },
  {
    id: "terracotta",
    label: "Terracotta",
    dayFill: "#f2c6b4",
    nightFill: "#d8a38e",
    border: "rgba(148, 72, 46, 0.22)",
  },
  {
    id: "sage",
    label: "Sage",
    dayFill: "#cfe0c8",
    nightFill: "#afc5a6",
    border: "rgba(56, 94, 52, 0.22)",
  },
  {
    id: "slate",
    label: "Slate",
    dayFill: "#cddae6",
    nightFill: "#a9bccd",
    border: "rgba(52, 78, 108, 0.22)",
  },
  {
    id: "blush",
    label: "Blush",
    dayFill: "#edd2da",
    nightFill: "#d1aeb8",
    border: "rgba(132, 64, 86, 0.22)",
  },
] as const;

export const PAPER_TONE_MAP: Record<PaperTone, ToneInfo> = Object.fromEntries(
  PAPER_TONES.map((t) => [t.id, t]),
) as Record<PaperTone, ToneInfo>;

export interface InkPaletteInfo {
  id: InkColor;
  label: string;
  dayStroke: string;
  nightStroke: string;
}

export const INK_COLORS: readonly InkPaletteInfo[] = [
  { id: "ink", label: "Espresso Ink", dayStroke: "#241f1a", nightStroke: "#efe7d9" },
  { id: "accent", label: "Terracotta", dayStroke: "#b85a3a", nightStroke: "#e08b63" },
  { id: "sage", label: "Forest Sage", dayStroke: "#3e6b3a", nightStroke: "#8ebd87" },
  { id: "slate", label: "Drafting Slate", dayStroke: "#395c80", nightStroke: "#8cb4db" },
] as const;

export const INK_COLOR_MAP: Record<InkColor, InkPaletteInfo> = Object.fromEntries(
  INK_COLORS.map((c) => [c.id, c]),
) as Record<InkColor, InkPaletteInfo>;

export interface NoteImage {
  assetId: string;
  width: number;
  height: number;
  alt?: string;
}

export interface Note {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  angle: number;
  tone: PaperTone;
  pinned: boolean;
  clusterId: string | null;
  zOrder: number;
  createdAt: number;
  flickCue?: boolean;
  image?: NoteImage;
}

export interface ClusterMeta {
  id: string;
  label: string;
  collapsed?: boolean;
}

export interface Connector {
  id: string;
  fromId: string;
  toId: string;
  label?: string;
  color?: "ink" | "accent";
}

export interface InkStroke {
  id: string;
  points: Array<[number, number]>;
  color: InkColor;
  width: number;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Board {
  id: string;
  name: string;
  updatedAt: number;
  notes: Note[];
  clusters: Record<string, ClusterMeta>;
  connectors: Connector[];
  strokes: InkStroke[];
  camera: Camera;
}

export interface WorkspaceStore {
  version: 1;
  activeBoardId: string;
  boards: Board[];
}

export function createId(prefix = "n"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function randomOrganicAngle(): number {
  return Number(((Math.random() - 0.5) * 3.0).toFixed(2));
}

export function normalizeZOrders(notes: Note[]): Note[] {
  const ordered = notes
    .map((n, index) => ({ id: n.id, zOrder: n.zOrder, index }))
    .sort((a, b) => a.zOrder - b.zOrder || a.index - b.index);
  const rankMap = new Map<string, number>();
  for (let i = 0; i < ordered.length; i++) {
    rankMap.set(ordered[i].id, i + 1);
  }
  return notes.map((n) => {
    const nextZ = rankMap.get(n.id) ?? 1;
    return n.zOrder === nextZ ? n : { ...n, zOrder: nextZ };
  });
}

export function sanitizeFilenameSegment(name: string, fallback = "board"): string {
  const cleaned = name
    .trim()
    .replace(/[/\\?%*:|"<>]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return cleaned || fallback;
}
