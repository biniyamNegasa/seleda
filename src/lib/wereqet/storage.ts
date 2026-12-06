import { createStarterBoard } from "./starter";
import {
  createId,
  PAPER_TONE_MAP,
  type Board,
  type ClusterMeta,
  type Note,
  type PaperTone,
  type WorkspaceStore,
} from "./types";

const WORKSPACE_STORAGE_KEY = "wereqet-boards-v1";
const SHARE_HASH_PREFIX = "#b=";

function isValidTone(value: unknown): value is PaperTone {
  return typeof value === "string" && value in PAPER_TONE_MAP;
}

export function sanitizeBoard(raw: unknown): Board | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim().slice(0, 60) : "Imported Board";
  const id = typeof obj.id === "string" && obj.id ? obj.id : createId("board");
  const updatedAt = typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now();

  const rawNotes = Array.isArray(obj.notes) ? obj.notes : [];
  const notes: Note[] = [];
  for (let i = 0; i < rawNotes.length; i++) {
    const item = rawNotes[i];
    if (!item || typeof item !== "object") continue;
    const n = item as Record<string, unknown>;
    notes.push({
      id: typeof n.id === "string" && n.id ? n.id : createId("n"),
      text: typeof n.text === "string" ? n.text.slice(0, 4000) : "",
      x: typeof n.x === "number" && Number.isFinite(n.x) ? n.x : 0,
      y: typeof n.y === "number" && Number.isFinite(n.y) ? n.y : 0,
      width:
        typeof n.width === "number" && Number.isFinite(n.width)
          ? Math.max(210, Math.min(260, n.width))
          : 236,
      angle:
        typeof n.angle === "number" && Number.isFinite(n.angle)
          ? Math.max(-8, Math.min(8, n.angle))
          : 0,
      tone: isValidTone(n.tone) ? n.tone : "parchment",
      pinned: Boolean(n.pinned),
      clusterId: typeof n.clusterId === "string" && n.clusterId ? n.clusterId : null,
      zOrder: typeof n.zOrder === "number" && Number.isFinite(n.zOrder) ? n.zOrder : i + 1,
      createdAt: typeof n.createdAt === "number" ? n.createdAt : Date.now(),
      flickCue: Boolean(n.flickCue),
    });
  }

  const clusters: Record<string, ClusterMeta> = {};
  if (obj.clusters && typeof obj.clusters === "object") {
    for (const [key, val] of Object.entries(obj.clusters as Record<string, unknown>)) {
      if (val && typeof val === "object") {
        const c = val as Record<string, unknown>;
        clusters[key] = {
          id: typeof c.id === "string" && c.id ? c.id : key,
          label: typeof c.label === "string" ? c.label.slice(0, 48) : "",
        };
      }
    }
  }

  const camObj = obj.camera && typeof obj.camera === "object" ? (obj.camera as Record<string, unknown>) : {};
  const camera = {
    x: typeof camObj.x === "number" && Number.isFinite(camObj.x) ? camObj.x : 0,
    y: typeof camObj.y === "number" && Number.isFinite(camObj.y) ? camObj.y : 0,
    zoom:
      typeof camObj.zoom === "number" && Number.isFinite(camObj.zoom)
        ? Math.max(0.35, Math.min(2.2, camObj.zoom))
        : 1,
  };

  return { id, name, updatedAt, notes, clusters, camera };
}

export function loadWorkspace(): WorkspaceStore {
  if (typeof window === "undefined") {
    const starter = createStarterBoard();
    return { version: 1, activeBoardId: starter.id, boards: [starter] };
  }

  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (Array.isArray(parsed.boards) && parsed.boards.length > 0) {
        const boards = parsed.boards
          .map(sanitizeBoard)
          .filter((b): b is Board => b !== null);
        if (boards.length > 0) {
          const activeId =
            typeof parsed.activeBoardId === "string" &&
            boards.some((b) => b.id === parsed.activeBoardId)
              ? parsed.activeBoardId
              : boards[0].id;
          return { version: 1, activeBoardId: activeId, boards };
        }
      }
    }
  } catch {
    // Fall back to fresh starter board if storage is corrupted or unavailable
  }

  const starter = createStarterBoard();
  return { version: 1, activeBoardId: starter.id, boards: [starter] };
}

export function saveWorkspace(store: WorkspaceStore): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage full or unavailable
  }
}

/* Base64URL helpers */
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function compressBytes(data: Uint8Array): Promise<{ compressed: boolean; bytes: Uint8Array }> {
  if (typeof CompressionStream !== "undefined") {
    try {
      const cs = new CompressionStream("deflate-raw");
      const writer = cs.writable.getWriter();
      await writer.write(new Uint8Array(data));
      await writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return { compressed: true, bytes: new Uint8Array(buf) };
    } catch {
      // Fallback uncompressed
    }
  }
  return { compressed: false, bytes: data };
}

async function decompressBytes(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream unsupported");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  await writer.write(new Uint8Array(data));
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

interface CompactPayload {
  v: 1;
  n: string;
  c: Record<string, string>;
  notes: Array<[string, number, number, number, number, PaperTone, 0 | 1, string | null]>;
}

export async function encodeBoardToShareUrl(board: Board): Promise<string> {
  const clusters: Record<string, string> = {};
  for (const [k, meta] of Object.entries(board.clusters)) {
    if (meta.label.trim()) clusters[k] = meta.label.trim();
  }
  const payload: CompactPayload = {
    v: 1,
    n: board.name,
    c: clusters,
    notes: board.notes.map((note) => [
      note.text,
      Math.round(note.x),
      Math.round(note.y),
      Math.round(note.width),
      Number(note.angle.toFixed(2)),
      note.tone,
      note.pinned ? 1 : 0,
      note.clusterId,
    ]),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const { compressed, bytes } = await compressBytes(jsonBytes);
  const tag = compressed ? "z" : "j";
  const encoded = `${tag}.${bytesToBase64Url(bytes)}`;
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  return `${baseUrl}${SHARE_HASH_PREFIX}${encoded}`;
}

export async function decodeBoardFromHash(hash: string): Promise<Board | null> {
  if (!hash.startsWith(SHARE_HASH_PREFIX)) return null;
  const raw = hash.slice(SHARE_HASH_PREFIX.length);
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;

  const tag = raw.slice(0, dot);
  const payloadStr = raw.slice(dot + 1);

  try {
    const bytes = base64UrlToBytes(payloadStr);
    const jsonBytes = tag === "z" ? await decompressBytes(bytes) : bytes;
    const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as CompactPayload;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.notes)) return null;

    const now = Date.now();
    const clusters: Record<string, ClusterMeta> = {};
    if (parsed.c && typeof parsed.c === "object") {
      for (const [k, label] of Object.entries(parsed.c)) {
        if (typeof label === "string") {
          clusters[k] = { id: k, label };
        }
      }
    }

    const notes: Note[] = parsed.notes.map((tuple, idx) => ({
      id: createId("n"),
      text: typeof tuple[0] === "string" ? tuple[0] : "",
      x: typeof tuple[1] === "number" ? tuple[1] : 0,
      y: typeof tuple[2] === "number" ? tuple[2] : 0,
      width: typeof tuple[3] === "number" ? Math.max(210, Math.min(260, tuple[3])) : 236,
      angle: typeof tuple[4] === "number" ? tuple[4] : 0,
      tone: isValidTone(tuple[5]) ? tuple[5] : "parchment",
      pinned: tuple[6] === 1,
      clusterId: typeof tuple[7] === "string" ? tuple[7] : null,
      zOrder: idx + 1,
      createdAt: now + idx,
    }));

    return sanitizeBoard({
      id: createId("board"),
      name: typeof parsed.n === "string" && parsed.n.trim() ? `${parsed.n.trim()} (Shared)` : "Shared Board",
      updatedAt: now,
      notes,
      clusters,
      camera: { x: 0, y: 0, zoom: 1 },
    });
  } catch {
    return null;
  }
}

export function exportBoardJson(board: Board): void {
  const data = JSON.stringify(
    {
      format: "wereqet-board",
      version: 1,
      exportedAt: new Date().toISOString(),
      board,
    },
    null,
    2,
  );
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = board.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "board";
  a.href = url;
  a.download = `wereqet-${safeName}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function parseImportedBoardJson(text: string): Board | null {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const candidate = parsed.board && typeof parsed.board === "object" ? parsed.board : parsed;
    const sanitized = sanitizeBoard(candidate);
    if (!sanitized) return null;
    return {
      ...sanitized,
      id: createId("board"),
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}
