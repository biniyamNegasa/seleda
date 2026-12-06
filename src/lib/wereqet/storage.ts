import { createStarterBoard } from "./starter.ts";
import {
  BOARD_NAME_MAX_LENGTH,
  CLUSTER_LABEL_MAX_LENGTH,
  createId,
  normalizeZOrders,
  NOTE_TEXT_MAX_LENGTH,
  PAPER_TONE_MAP,
  sanitizeFilenameSegment,
  type Board,
  type ClusterMeta,
  type Note,
  type PaperTone,
  type WorkspaceStore,
} from "./types.ts";

const WORKSPACE_STORAGE_KEY = "wereqet-boards-v1";
const SHARE_HASH_PREFIX = "#b=";
const MAX_IMPORT_NOTES = 500;
const MAX_IMPORT_CLUSTERS = 250;
const MAX_DECOMPRESSED_BYTES = 512 * 1024;
export const SHARE_URL_WARN_LENGTH = 6000;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeKey(key: string): boolean {
  return key.length > 0 && key.length <= 64 && !FORBIDDEN_KEYS.has(key);
}

function isValidTone(value: unknown): value is PaperTone {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PAPER_TONE_MAP, value);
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
    let noteId =
      typeof n.id === "string" && isSafeKey(n.id) ? n.id : createId("n");
    if (seenNoteIds.has(noteId)) {
      noteId = createId("n");
    }
    seenNoteIds.add(noteId);

    const clusterId =
      typeof n.clusterId === "string" && isSafeKey(n.clusterId) ? n.clusterId : null;

    rawSanitizedNotes.push({
      id: noteId,
      text: typeof n.text === "string" ? n.text.slice(0, NOTE_TEXT_MAX_LENGTH) : "",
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
      clusterId,
      zOrder:
        typeof n.zOrder === "number" && Number.isFinite(n.zOrder) ? n.zOrder : i + 1,
      createdAt:
        typeof n.createdAt === "number" && Number.isFinite(n.createdAt)
          ? n.createdAt
          : Date.now(),
      flickCue: Boolean(n.flickCue),
    });
  }

  // Count cluster memberships so orphan / single-note clusters are cleaned up
  const clusterCounts = new Map<string, number>();
  for (const note of rawSanitizedNotes) {
    if (note.clusterId) {
      clusterCounts.set(note.clusterId, (clusterCounts.get(note.clusterId) ?? 0) + 1);
    }
  }

  const validClusterIds = new Set<string>();
  for (const [cid, count] of clusterCounts) {
    if (count >= 2 && validClusterIds.size < MAX_IMPORT_CLUSTERS) {
      validClusterIds.add(cid);
    }
  }

  const notes = normalizeZOrders(
    rawSanitizedNotes.map((n) =>
      n.clusterId && !validClusterIds.has(n.clusterId) ? { ...n, clusterId: null } : n,
    ),
  );

  const clusters: Record<string, ClusterMeta> = {};
  if (obj.clusters && typeof obj.clusters === "object") {
    for (const [key, val] of Object.entries(obj.clusters as Record<string, unknown>)) {
      if (!isSafeKey(key) || !validClusterIds.has(key)) continue;
      if (val && typeof val === "object") {
        const c = val as Record<string, unknown>;
        clusters[key] = {
          id: key,
          label:
            typeof c.label === "string"
              ? c.label.trim().slice(0, CLUSTER_LABEL_MAX_LENGTH)
              : "",
        };
      }
    }
  }
  // Ensure every valid cluster has a metadata entry
  for (const cid of validClusterIds) {
    if (!Object.prototype.hasOwnProperty.call(clusters, cid)) {
      clusters[cid] = { id: cid, label: "" };
    }
  }

  const camObj =
    obj.camera && typeof obj.camera === "object"
      ? (obj.camera as Record<string, unknown>)
      : {};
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

export function parseWorkspaceJson(raw: string): WorkspaceStore | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    if (!Array.isArray(parsed.boards) || parsed.boards.length === 0) return null;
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
      typeof parsed.activeBoardId === "string" &&
      boards.some((b) => b.id === parsed.activeBoardId)
        ? parsed.activeBoardId
        : boards[0].id;
    return { version: 1, activeBoardId: activeId, boards };
  } catch {
    return null;
  }
}

export function loadWorkspace(): WorkspaceStore {
  if (typeof window === "undefined") {
    const starter = createStarterBoard();
    return { version: 1, activeBoardId: starter.id, boards: [starter] };
  }

  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = parseWorkspaceJson(raw);
      if (parsed) return parsed;
    }
  } catch {
    // Fall back to fresh starter board if storage is corrupted or unavailable
  }

  const starter = createStarterBoard();
  return { version: 1, activeBoardId: starter.id, boards: [starter] };
}

export interface SaveWorkspaceResult {
  ok: boolean;
  quotaExceeded: boolean;
}

export function saveWorkspace(store: WorkspaceStore): SaveWorkspaceResult {
  if (typeof window === "undefined") return { ok: true, quotaExceeded: false };
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    const quotaExceeded =
      err instanceof DOMException &&
      (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED");
    return { ok: false, quotaExceeded };
  }
}

export function subscribeWorkspaceStorage(
  onExternalChange: (store: WorkspaceStore) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== WORKSPACE_STORAGE_KEY || !event.newValue) return;
    const parsed = parseWorkspaceJson(event.newValue);
    if (parsed) {
      onExternalChange(parsed);
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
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
  const padded =
    input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function compressBytes(
  data: Uint8Array,
): Promise<{ compressed: boolean; bytes: Uint8Array }> {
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

async function decompressBytesBounded(
  data: Uint8Array,
  maxBytes = MAX_DECOMPRESSED_BYTES,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream unsupported");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close());

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error("Decompressed payload exceeds safety limit");
        }
        chunks.push(value);
      }
    }
    await writePromise;
  } catch (err) {
    reader.releaseLock();
    throw err;
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

interface CompactPayload {
  v: 1;
  n: string;
  c: Record<string, string>;
  notes: Array<
    [string, number, number, number, number, PaperTone, 0 | 1, string | null]
  >;
}

export interface EncodedShareResult {
  url: string;
  tooLong: boolean;
}

export async function encodeBoardToShareUrl(
  board: Board,
  baseUrlOverride?: string,
): Promise<EncodedShareResult> {
  const clusters: Record<string, string> = {};
  for (const [k, meta] of Object.entries(board.clusters)) {
    if (isSafeKey(k) && meta.label.trim()) {
      clusters[k] = meta.label.trim().slice(0, CLUSTER_LABEL_MAX_LENGTH);
    }
  }

  // Sort by zOrder so stacking order survives share-link round-trip
  const orderedNotes = [...board.notes].sort((a, b) => a.zOrder - b.zOrder);

  const payload: CompactPayload = {
    v: 1,
    n: board.name.slice(0, BOARD_NAME_MAX_LENGTH),
    c: clusters,
    notes: orderedNotes.map((note) => [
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
  const baseUrl =
    baseUrlOverride ??
    (typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}`
      : "");
  const url = `${baseUrl}${SHARE_HASH_PREFIX}${encoded}`;
  return { url, tooLong: url.length > SHARE_URL_WARN_LENGTH };
}

export async function decodeBoardFromHash(hash: string): Promise<Board | null> {
  if (!hash.startsWith(SHARE_HASH_PREFIX)) return null;
  const raw = hash.slice(SHARE_HASH_PREFIX.length);
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;

  const tag = raw.slice(0, dot);
  if (tag !== "z" && tag !== "j") return null;
  const payloadStr = raw.slice(dot + 1);
  if (!payloadStr || payloadStr.length > MAX_DECOMPRESSED_BYTES) return null;

  try {
    const bytes = base64UrlToBytes(payloadStr);
    if (bytes.byteLength > MAX_DECOMPRESSED_BYTES) return null;
    const jsonBytes =
      tag === "z" ? await decompressBytesBounded(bytes) : bytes;
    const parsed = JSON.parse(
      new TextDecoder().decode(jsonBytes),
    ) as CompactPayload;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.notes)) return null;

    const now = Date.now();
    const clusters: Record<string, ClusterMeta> = {};
    if (parsed.c && typeof parsed.c === "object") {
      for (const [k, label] of Object.entries(parsed.c)) {
        if (isSafeKey(k) && typeof label === "string") {
          clusters[k] = { id: k, label: label.slice(0, CLUSTER_LABEL_MAX_LENGTH) };
        }
      }
    }

    const notes: Note[] = parsed.notes
      .slice(0, MAX_IMPORT_NOTES)
      .filter((tuple) => Array.isArray(tuple))
      .map((tuple, idx) => ({
        id: createId("n"),
        text: typeof tuple[0] === "string" ? tuple[0] : "",
        x: typeof tuple[1] === "number" ? tuple[1] : 0,
        y: typeof tuple[2] === "number" ? tuple[2] : 0,
        width:
          typeof tuple[3] === "number"
            ? Math.max(210, Math.min(260, tuple[3]))
            : 236,
        angle: typeof tuple[4] === "number" ? tuple[4] : 0,
        tone: isValidTone(tuple[5]) ? tuple[5] : "parchment",
        pinned: tuple[6] === 1,
        clusterId:
          typeof tuple[7] === "string" && isSafeKey(tuple[7]) ? tuple[7] : null,
        zOrder: idx + 1,
        createdAt: now + idx,
      }));

    const baseName =
      typeof parsed.n === "string" && parsed.n.trim() ? parsed.n.trim() : "Shared Board";
    const displayName = baseName.endsWith("(Shared)")
      ? baseName
      : `${baseName} (Shared)`;

    return sanitizeBoard({
      id: createId("board"),
      name: displayName.slice(0, BOARD_NAME_MAX_LENGTH),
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
  const safeName = sanitizeFilenameSegment(board.name);
  a.href = url;
  a.download = `wereqet-${safeName}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatBoardMarkdown(board: Board): string {
  const lines: string[] = [`# ${board.name}`, ""];
  const clusterGroups = new Map<string, Note[]>();
  const looseNotes: Note[] = [];

  const sorted = [...board.notes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const note of sorted) {
    if (note.clusterId) {
      const list = clusterGroups.get(note.clusterId) ?? [];
      list.push(note);
      clusterGroups.set(note.clusterId, list);
    } else {
      looseNotes.push(note);
    }
  }

  let clusterIndex = 1;
  for (const [cid, members] of clusterGroups) {
    if (members.length < 2) {
      looseNotes.push(...members);
      continue;
    }
    const label = board.clusters[cid]?.label?.trim() || `Cluster ${clusterIndex++}`;
    lines.push(`## ${label}`, "");
    for (const note of members) {
      const body = note.text.trim() || "_Empty note_";
      lines.push(note.pinned ? `${body}\n\n_(Pinned)_` : body, "", "---", "");
    }
  }

  if (looseNotes.length > 0) {
    if (clusterGroups.size > 0) {
      lines.push("## Loose Notes", "");
    }
    for (const note of looseNotes) {
      const body = note.text.trim() || "_Empty note_";
      lines.push(note.pinned ? `${body}\n\n_(Pinned)_` : body, "", "---", "");
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function exportBoardMarkdown(board: Board): void {
  const markdown = formatBoardMarkdown(board);
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = sanitizeFilenameSegment(board.name);
  a.href = url;
  a.download = `wereqet-${safeName}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function parseImportedBoardJson(text: string): Board | null {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const candidate =
      parsed.board && typeof parsed.board === "object" ? parsed.board : parsed;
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
