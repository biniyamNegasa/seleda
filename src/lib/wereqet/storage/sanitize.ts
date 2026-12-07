import {
  BOARD_NAME_MAX_LENGTH,
  CLUSTER_LABEL_MAX_LENGTH,
  CONNECTOR_LABEL_MAX_LENGTH,
  createId,
  INK_COLOR_MAP,
  normalizeZOrders,
  NOTE_DEFAULT_WIDTH,
  NOTE_MAX_HEIGHT,
  NOTE_MAX_WIDTH,
  NOTE_MIN_HEIGHT,
  NOTE_MIN_WIDTH,
  NOTE_TEXT_MAX_LENGTH,
  PAPER_TONE_MAP,
  type Board,
  type ClusterMeta,
  type Connector,
  type InkColor,
  type InkStroke,
  type Note,
  type PaperTone,
  type WorkspaceStore,
} from "../types.ts";

export const MAX_IMPORT_NOTES = 500;
export const MAX_IMPORT_CLUSTERS = 250;
export const MAX_IMPORT_CONNECTORS = 400;
export const MAX_IMPORT_STROKES = 300;
export const MAX_STROKE_POINTS = 400;
export const MAX_WORLD_COORD = 50000;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function isSafeKey(key: string): boolean {
  return key.length > 0 && key.length <= 64 && !FORBIDDEN_KEYS.has(key);
}

export function isValidTone(value: unknown): value is PaperTone {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PAPER_TONE_MAP, value);
}

export function isValidInkColor(value: unknown): value is InkColor {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(INK_COLOR_MAP, value);
}

export function clampCoord(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.max(-MAX_WORLD_COORD, Math.min(MAX_WORLD_COORD, v));
}

function clampFinite(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function uniqueId(raw: unknown, prefix: string, seen: Set<string>): string {
  let id = typeof raw === "string" && isSafeKey(raw) ? raw : createId(prefix);
  if (seen.has(id)) id = createId(prefix);
  seen.add(id);
  return id;
}

export function sanitizeBoard(raw: unknown): Board | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name =
    typeof obj.name === "string" && obj.name.trim()
      ? obj.name.trim().slice(0, BOARD_NAME_MAX_LENGTH)
      : "Imported Board";
  const id = typeof obj.id === "string" && isSafeKey(obj.id) ? obj.id : createId("board");
  const updatedAt =
    typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt)
      ? obj.updatedAt
      : Date.now();

  const rawNotes = Array.isArray(obj.notes) ? obj.notes.slice(0, MAX_IMPORT_NOTES) : [];
  const seenNoteIds = new Set<string>();
  const rawSanitizedNotes: Note[] = [];

  for (let i = 0; i < rawNotes.length; i++) {
    const item = rawNotes[i];
    if (!item || typeof item !== "object") continue;
    const n = item as Record<string, unknown>;
    let image: Note["image"];
    if (n.image && typeof n.image === "object") {
      const img = n.image as Record<string, unknown>;
      if (typeof img.assetId === "string" && isSafeKey(img.assetId)) {
        const alt = typeof img.alt === "string" ? img.alt.trim().slice(0, 120) : undefined;
        image = {
          assetId: img.assetId,
          width: Math.round(clampFinite(img.width, 32, 4096, 480)),
          height: Math.round(clampFinite(img.height, 32, 4096, 360)),
          ...(alt ? { alt } : {}),
        };
      }
    }

    const height =
      typeof n.height === "number" && Number.isFinite(n.height)
        ? Math.round(clampFinite(n.height, NOTE_MIN_HEIGHT, NOTE_MAX_HEIGHT, 160))
        : undefined;

    rawSanitizedNotes.push({
      id: uniqueId(n.id, "n", seenNoteIds),
      text: typeof n.text === "string" ? n.text.slice(0, NOTE_TEXT_MAX_LENGTH) : "",
      x: clampCoord(n.x),
      y: clampCoord(n.y),
      width: Math.round(clampFinite(n.width, NOTE_MIN_WIDTH, NOTE_MAX_WIDTH, NOTE_DEFAULT_WIDTH)),
      ...(height !== undefined ? { height } : {}),
      angle: clampFinite(n.angle, -8, 8, 0),
      tone: isValidTone(n.tone) ? n.tone : "parchment",
      pinned: Boolean(n.pinned),
      clusterId: typeof n.clusterId === "string" && isSafeKey(n.clusterId) ? n.clusterId : null,
      zOrder: typeof n.zOrder === "number" && Number.isFinite(n.zOrder) ? n.zOrder : i + 1,
      createdAt:
        typeof n.createdAt === "number" && Number.isFinite(n.createdAt) ? n.createdAt : Date.now(),
      flickCue: Boolean(n.flickCue),
      ...(image ? { image } : {}),
    });
  }

  // Prune orphan / single-note clusters
  const clusterCounts = new Map<string, number>();
  for (const note of rawSanitizedNotes) {
    if (note.clusterId) {
      clusterCounts.set(note.clusterId, (clusterCounts.get(note.clusterId) ?? 0) + 1);
    }
  }
  const validClusterIds = new Set<string>();
  for (const [cid, count] of clusterCounts) {
    if (count >= 2 && validClusterIds.size < MAX_IMPORT_CLUSTERS) validClusterIds.add(cid);
  }

  const notes = normalizeZOrders(
    rawSanitizedNotes.map((n) =>
      n.clusterId && !validClusterIds.has(n.clusterId) ? { ...n, clusterId: null } : n,
    ),
  );

  const clusters: Record<string, ClusterMeta> = {};
  if (obj.clusters && typeof obj.clusters === "object") {
    for (const [key, val] of Object.entries(obj.clusters as Record<string, unknown>)) {
      if (!isSafeKey(key) || !validClusterIds.has(key) || !val || typeof val !== "object") continue;
      const c = val as Record<string, unknown>;
      clusters[key] = {
        id: key,
        label: typeof c.label === "string" ? c.label.trim().slice(0, CLUSTER_LABEL_MAX_LENGTH) : "",
        ...(c.collapsed === true ? { collapsed: true } : {}),
      };
    }
  }
  for (const cid of validClusterIds) {
    if (!Object.prototype.hasOwnProperty.call(clusters, cid)) {
      clusters[cid] = { id: cid, label: "" };
    }
  }

  // Sanitize elastic ink connectors (drop dangling, self-loop, or duplicate pairs)
  const validNoteIds = new Set(notes.map((n) => n.id));
  const rawConnectors = Array.isArray(obj.connectors)
    ? obj.connectors.slice(0, MAX_IMPORT_CONNECTORS)
    : [];
  const seenConnectorIds = new Set<string>();
  const seenPairs = new Set<string>();
  const connectors: Connector[] = [];

  for (const item of rawConnectors) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    if (typeof c.fromId !== "string" || typeof c.toId !== "string" || c.fromId === c.toId) continue;
    if (!validNoteIds.has(c.fromId) || !validNoteIds.has(c.toId)) continue;
    const pairKey = `${c.fromId}->${c.toId}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    const label =
      typeof c.label === "string" ? c.label.trim().slice(0, CONNECTOR_LABEL_MAX_LENGTH) : undefined;
    connectors.push({
      id: uniqueId(c.id, "e", seenConnectorIds),
      fromId: c.fromId,
      toId: c.toId,
      ...(label ? { label } : {}),
      color: c.color === "accent" ? "accent" : "ink",
    });
  }

  // Sanitize freehand desk ink strokes
  const rawStrokes = Array.isArray(obj.strokes) ? obj.strokes.slice(0, MAX_IMPORT_STROKES) : [];
  const seenStrokeIds = new Set<string>();
  const strokes: InkStroke[] = [];

  for (const item of rawStrokes) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    if (!Array.isArray(s.points) || s.points.length < 2) continue;

    const points: Array<[number, number]> = [];
    for (const pt of s.points.slice(0, MAX_STROKE_POINTS)) {
      if (
        Array.isArray(pt) &&
        pt.length >= 2 &&
        typeof pt[0] === "number" &&
        typeof pt[1] === "number" &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1])
      ) {
        points.push([
          Math.round(clampCoord(pt[0]) * 10) / 10,
          Math.round(clampCoord(pt[1]) * 10) / 10,
        ]);
      }
    }
    if (points.length < 2) continue;

    strokes.push({
      id: uniqueId(s.id, "s", seenStrokeIds),
      points,
      color: isValidInkColor(s.color) ? s.color : "ink",
      width: clampFinite(s.width, 1.5, 8, 2.5),
    });
  }

  const camObj =
    obj.camera && typeof obj.camera === "object" ? (obj.camera as Record<string, unknown>) : {};
  const camera = {
    x: typeof camObj.x === "number" && Number.isFinite(camObj.x) ? camObj.x : 0,
    y: typeof camObj.y === "number" && Number.isFinite(camObj.y) ? camObj.y : 0,
    zoom: clampFinite(camObj.zoom, 0.35, 2.2, 1),
  };

  return { id, name, updatedAt, notes, clusters, connectors, strokes, camera };
}

export function parseWorkspaceJson(raw: string): WorkspaceStore | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.boards)) return null;
    const seenBoardIds = new Set<string>();
    const boards: Board[] = [];
    for (const item of parsed.boards) {
      const sanitized = sanitizeBoard(item);
      if (!sanitized) continue;
      const board = seenBoardIds.has(sanitized.id)
        ? { ...sanitized, id: createId("board") }
        : sanitized;
      seenBoardIds.add(board.id);
      boards.push(board);
    }
    if (boards.length === 0) return null;
    const activeId =
      typeof parsed.activeBoardId === "string" && boards.some((b) => b.id === parsed.activeBoardId)
        ? parsed.activeBoardId
        : boards[0].id;
    return { version: 1, activeBoardId: activeId, boards };
  } catch {
    return null;
  }
}

export function parseImportedBoardJson(text: string): Board | null {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const candidate = parsed.board && typeof parsed.board === "object" ? parsed.board : parsed;
    const sanitized = sanitizeBoard(candidate);
    if (!sanitized) return null;
    return { ...sanitized, id: createId("board"), updatedAt: Date.now() };
  } catch {
    return null;
  }
}

export interface ParsedImportPayload {
  kind: "board" | "workspace";
  boards: Board[];
  activeBoardId: string;
  assets: Record<string, string>;
}

const MAX_IMPORT_BOARDS = 50;
const MAX_IMPORT_ASSETS = 100;

function extractAssetsMap(rawAssets: unknown): Record<string, string> {
  const assets: Record<string, string> = {};
  if (!rawAssets || typeof rawAssets !== "object") return assets;
  let count = 0;
  for (const [k, v] of Object.entries(rawAssets as Record<string, unknown>)) {
    if (count >= MAX_IMPORT_ASSETS) break;
    if (isSafeKey(k) && typeof v === "string" && v.startsWith("data:image/")) {
      assets[k] = v;
      count++;
    }
  }
  return assets;
}

export function parseImportedJson(text: string): ParsedImportPayload | null {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const assets = extractAssetsMap(parsed.assets);

    if (Array.isArray(parsed.boards)) {
      const boards: Board[] = [];
      const idRemap = new Map<string, string>();
      for (const item of parsed.boards.slice(0, MAX_IMPORT_BOARDS)) {
        const sanitized = sanitizeBoard(item);
        if (!sanitized) continue;
        const freshId = createId("board");
        idRemap.set(sanitized.id, freshId);
        boards.push({ ...sanitized, id: freshId });
      }
      if (boards.length === 0) return null;
      const mappedActive =
        typeof parsed.activeBoardId === "string" ? idRemap.get(parsed.activeBoardId) : undefined;
      return {
        kind: "workspace",
        boards,
        activeBoardId: mappedActive ?? boards[0].id,
        assets,
      };
    }

    const candidate = parsed.board && typeof parsed.board === "object" ? parsed.board : parsed;
    const sanitized = sanitizeBoard(candidate);
    if (!sanitized) return null;
    const freshBoard: Board = { ...sanitized, id: createId("board"), updatedAt: Date.now() };
    return {
      kind: "board",
      boards: [freshBoard],
      activeBoardId: freshBoard.id,
      assets,
    };
  } catch {
    return null;
  }
}
