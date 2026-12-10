import {
  BOARD_NAME_MAX_LENGTH,
  CLUSTER_LABEL_MAX_LENGTH,
  CONNECTOR_LABEL_MAX_LENGTH,
  createId,
  NOTE_DEFAULT_WIDTH,
  NOTE_MAX_HEIGHT,
  NOTE_MAX_WIDTH,
  NOTE_MIN_HEIGHT,
  NOTE_MIN_WIDTH,
  type Board,
  type ClusterMeta,
  type Connector,
  type InkColor,
  type InkStroke,
  type Note,
  type PaperTone,
} from "../types.ts";
import {
  isSafeKey,
  isValidInkColor,
  isValidTone,
  MAX_IMPORT_CONNECTORS,
  MAX_IMPORT_NOTES,
  MAX_IMPORT_STROKES,
  MAX_STROKE_POINTS,
  sanitizeBoard,
} from "./sanitize.ts";

const SHARE_HASH_PREFIX = "#b=";
const MAX_DECOMPRESSED_BYTES = 512 * 1024;
export const SHARE_URL_WARN_LENGTH = 6000;

interface CompactPayloadV1 {
  v: 1;
  n: string;
  c: Record<string, string>;
  notes: Array<[string, number, number, number, number, PaperTone, 0 | 1, string | null]>;
}

interface CompactPayloadV2 {
  v: 2;
  n: string;
  c: Record<string, string>;
  cc?: string[];
  notes: Array<
    [string, number, number, number, number, PaperTone, 0 | 1, string | null, number?]
  >;
  e?: Array<[number, number, string?, ("ink" | "accent")?]>;
  s?: Array<[InkColor, number, number[]]>;
}

export interface EncodedShareResult {
  url: string;
  tooLong: boolean;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function compressBytes(data: Uint8Array): Promise<{ compressed: boolean; bytes: Uint8Array }> {
  if (typeof CompressionStream !== "undefined") {
    try {
      const cs = new CompressionStream("deflate-raw");
      // Start reading concurrently before writing/closing so browser TransformStream backpressure never deadlocks
      const readPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close());
      const [, buffer] = await Promise.all([writePromise, readPromise]);
      return { compressed: true, bytes: new Uint8Array(buffer) };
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

export async function encodeBoardToShareUrl(
  board: Board,
  baseUrlOverride?: string,
): Promise<EncodedShareResult> {
  const clusters: Record<string, string> = {};
  const collapsedClusters: string[] = [];
  for (const [k, meta] of Object.entries(board.clusters)) {
    if (!isSafeKey(k)) continue;
    if (meta.label.trim()) clusters[k] = meta.label.trim().slice(0, CLUSTER_LABEL_MAX_LENGTH);
    if (meta.collapsed) collapsedClusters.push(k);
  }

  const orderedNotes = [...board.notes].sort((a, b) => a.zOrder - b.zOrder);
  const noteIdxMap = new Map(orderedNotes.map((n, idx) => [n.id, idx]));

  const compactConnectors: NonNullable<CompactPayloadV2["e"]> = [];
  for (const conn of board.connectors ?? []) {
    const fi = noteIdxMap.get(conn.fromId);
    const ti = noteIdxMap.get(conn.toId);
    if (fi === undefined || ti === undefined || fi === ti) continue;
    compactConnectors.push(
      conn.label || conn.color === "accent"
        ? [fi, ti, conn.label ?? "", conn.color ?? "ink"]
        : [fi, ti],
    );
  }

  const compactStrokes: NonNullable<CompactPayloadV2["s"]> = [];
  for (const st of board.strokes ?? []) {
    if (st.points.length < 2) continue;
    const flat: number[] = [];
    for (const [px, py] of st.points) flat.push(Math.round(px), Math.round(py));
    compactStrokes.push([st.color, Number(st.width.toFixed(1)), flat]);
  }

  const payload: CompactPayloadV2 = {
    v: 2,
    n: board.name.slice(0, BOARD_NAME_MAX_LENGTH),
    c: clusters,
    ...(collapsedClusters.length > 0 ? { cc: collapsedClusters } : {}),
    notes: orderedNotes.map((note) =>
      typeof note.height === "number"
        ? [
            note.text,
            Math.round(note.x),
            Math.round(note.y),
            Math.round(note.width),
            Number(note.angle.toFixed(2)),
            note.tone,
            note.pinned ? 1 : 0,
            note.clusterId,
            Math.round(note.height),
          ]
        : [
            note.text,
            Math.round(note.x),
            Math.round(note.y),
            Math.round(note.width),
            Number(note.angle.toFixed(2)),
            note.tone,
            note.pinned ? 1 : 0,
            note.clusterId,
          ],
    ),
    ...(compactConnectors.length > 0 ? { e: compactConnectors } : {}),
    ...(compactStrokes.length > 0 ? { s: compactStrokes } : {}),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const { compressed, bytes } = await compressBytes(jsonBytes);
  const encoded = `${compressed ? "z" : "j"}.${bytesToBase64Url(bytes)}`;
  const baseUrl =
    baseUrlOverride ??
    (typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "");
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
    const jsonBytes = tag === "z" ? await decompressBytesBounded(bytes) : bytes;
    const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as
      | CompactPayloadV1
      | CompactPayloadV2;
    if (!parsed || (parsed.v !== 1 && parsed.v !== 2) || !Array.isArray(parsed.notes)) return null;

    const now = Date.now();
    const collapsedSet = new Set<string>(
      parsed.v === 2 && Array.isArray(parsed.cc) ? parsed.cc : [],
    );
    const clusters: Record<string, ClusterMeta> = {};
    if (parsed.c && typeof parsed.c === "object") {
      for (const [k, label] of Object.entries(parsed.c)) {
        if (isSafeKey(k) && typeof label === "string") {
          clusters[k] = {
            id: k,
            label: label.slice(0, CLUSTER_LABEL_MAX_LENGTH),
            ...(collapsedSet.has(k) ? { collapsed: true } : {}),
          };
        }
      }
    }
    for (const cid of collapsedSet) {
      if (isSafeKey(cid) && !clusters[cid]) {
        clusters[cid] = { id: cid, label: "", collapsed: true };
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
            ? Math.max(NOTE_MIN_WIDTH, Math.min(NOTE_MAX_WIDTH, Math.round(tuple[3])))
            : NOTE_DEFAULT_WIDTH,
        ...(typeof tuple[8] === "number" && Number.isFinite(tuple[8])
          ? { height: Math.max(NOTE_MIN_HEIGHT, Math.min(NOTE_MAX_HEIGHT, Math.round(tuple[8]))) }
          : {}),
        angle: typeof tuple[4] === "number" ? tuple[4] : 0,
        tone: isValidTone(tuple[5]) ? tuple[5] : "parchment",
        pinned: tuple[6] === 1,
        clusterId: typeof tuple[7] === "string" && isSafeKey(tuple[7]) ? tuple[7] : null,
        zOrder: idx + 1,
        createdAt: now + idx,
      }));

    const connectors: Connector[] = [];
    if (parsed.v === 2 && Array.isArray(parsed.e)) {
      for (const entry of parsed.e.slice(0, MAX_IMPORT_CONNECTORS)) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const fromNote = notes[entry[0]];
        const toNote = notes[entry[1]];
        if (!fromNote || !toNote || fromNote.id === toNote.id) continue;
        connectors.push({
          id: createId("e"),
          fromId: fromNote.id,
          toId: toNote.id,
          ...(typeof entry[2] === "string" && entry[2].trim()
            ? { label: entry[2].trim().slice(0, CONNECTOR_LABEL_MAX_LENGTH) }
            : {}),
          color: entry[3] === "accent" ? "accent" : "ink",
        });
      }
    }

    const strokes: InkStroke[] = [];
    if (parsed.v === 2 && Array.isArray(parsed.s)) {
      for (const entry of parsed.s.slice(0, MAX_IMPORT_STROKES)) {
        if (!Array.isArray(entry) || entry.length < 3 || !Array.isArray(entry[2])) continue;
        const flat = entry[2];
        const pts: Array<[number, number]> = [];
        for (let i = 0; i + 1 < flat.length && pts.length < MAX_STROKE_POINTS; i += 2) {
          if (typeof flat[i] === "number" && typeof flat[i + 1] === "number") {
            pts.push([flat[i], flat[i + 1]]);
          }
        }
        if (pts.length >= 2) {
          strokes.push({
            id: createId("s"),
            color: isValidInkColor(entry[0]) ? entry[0] : "ink",
            width: typeof entry[1] === "number" ? entry[1] : 2.5,
            points: pts,
          });
        }
      }
    }

    const baseName =
      typeof parsed.n === "string" && parsed.n.trim() ? parsed.n.trim() : "Shared Board";
    const displayName = baseName.endsWith("(Shared)") ? baseName : `${baseName} (Shared)`;

    return sanitizeBoard({
      id: createId("board"),
      name: displayName.slice(0, BOARD_NAME_MAX_LENGTH),
      updatedAt: now,
      notes,
      clusters,
      connectors,
      strokes,
      camera: { x: 0, y: 0, zoom: 1 },
    });
  } catch {
    return null;
  }
}
