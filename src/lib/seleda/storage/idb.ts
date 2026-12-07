import type { Board, WorkspaceStore } from "../types.ts";
import { sanitizeBoard } from "./sanitize.ts";

export const IDB_DB_NAME = "seleda-db";
export const LEGACY_IDB_DB_NAME = "wereqet-db";
export const IDB_DB_VERSION = 2;
const STORE_META = "meta";
const STORE_BOARDS = "boards";
const STORE_ASSETS = "assets";
const META_KEY = "workspace";

export interface AssetRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface WorkspaceMetaRecord {
  version: 1;
  activeBoardId: string;
  boardOrder: string[];
  savedAt: number;
}

export interface IdbReadResult {
  store: WorkspaceStore;
  savedAt: number;
}

export interface IdbWriteResult {
  ok: boolean;
  quotaExceeded: boolean;
  unavailable?: boolean;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

export function resetIdbConnectionCache(): void {
  cachedDbPromise = null;
}

export function openWorkspaceDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (cachedDbPromise) return cachedDbPromise;

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_BOARDS)) {
        const boards = db.createObjectStore(STORE_BOARDS, { keyPath: "id" });
        boards.createIndex("updatedAt", "updatedAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: "id" });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        if (cachedDbPromise === promise) cachedDbPromise = null;
      };
      db.onclose = () => {
        if (cachedDbPromise === promise) cachedDbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      if (cachedDbPromise === promise) cachedDbPromise = null;
      reject(request.error ?? new Error("Failed to open IndexedDB"));
    };

    request.onblocked = () => {
      if (cachedDbPromise === promise) cachedDbPromise = null;
      reject(new Error("IndexedDB upgrade blocked by another tab"));
    };
  });

  cachedDbPromise = promise;
  return promise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

export function assembleWorkspaceFromRecords(
  meta: WorkspaceMetaRecord | null | undefined,
  rawBoards: unknown[],
): IdbReadResult | null {
  if (!Array.isArray(rawBoards) || rawBoards.length === 0) return null;

  const byId = new Map<string, Board>();
  for (const raw of rawBoards) {
    const clean = sanitizeBoard(raw);
    if (clean && !byId.has(clean.id)) {
      byId.set(clean.id, clean);
    }
  }
  if (byId.size === 0) return null;

  const ordered: Board[] = [];
  const placed = new Set<string>();
  if (meta && Array.isArray(meta.boardOrder)) {
    for (const id of meta.boardOrder) {
      const found = byId.get(id);
      if (found && !placed.has(id)) {
        ordered.push(found);
        placed.add(id);
      }
    }
  }
  for (const [id, board] of byId) {
    if (!placed.has(id)) ordered.push(board);
  }

  const activeBoardId =
    meta && typeof meta.activeBoardId === "string" && byId.has(meta.activeBoardId)
      ? meta.activeBoardId
      : ordered[0].id;

  const savedAt =
    meta && typeof meta.savedAt === "number" && Number.isFinite(meta.savedAt)
      ? meta.savedAt
      : ordered.reduce((max, b) => Math.max(max, b.updatedAt), 0);

  return {
    store: { version: 1, activeBoardId, boards: ordered },
    savedAt,
  };
}

export async function readWorkspaceFromIdb(): Promise<IdbReadResult | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction([STORE_META, STORE_BOARDS], "readonly");
    const metaStore = tx.objectStore(STORE_META);
    const boardsStore = tx.objectStore(STORE_BOARDS);

    const [meta, rawBoards] = await Promise.all([
      reqToPromise(metaStore.get(META_KEY) as IDBRequest<WorkspaceMetaRecord | undefined>),
      reqToPromise(boardsStore.getAll()),
    ]);

    return assembleWorkspaceFromRecords(meta, rawBoards);
  } catch {
    return null;
  }
}

export async function writeWorkspaceToIdb(
  store: WorkspaceStore,
  dirtyBoardIds?: ReadonlySet<string>,
): Promise<IdbWriteResult> {
  if (!isIndexedDbAvailable()) {
    return { ok: false, quotaExceeded: false, unavailable: true };
  }
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction([STORE_META, STORE_BOARDS], "readwrite");
    const metaStore = tx.objectStore(STORE_META);
    const boardsStore = tx.objectStore(STORE_BOARDS);

    const keepIds = new Set(store.boards.map((b) => b.id));
    const existingKeys = await reqToPromise(boardsStore.getAllKeys());
    const existingKeySet = new Set(existingKeys.map(String));

    for (const key of existingKeys) {
      if (!keepIds.has(String(key))) {
        boardsStore.delete(key);
      }
    }

    const writeAll = dirtyBoardIds === undefined;
    for (const board of store.boards) {
      if (writeAll || dirtyBoardIds.has(board.id) || !existingKeySet.has(board.id)) {
        boardsStore.put(board);
      }
    }

    const metaRecord: WorkspaceMetaRecord = {
      version: 1,
      activeBoardId: store.activeBoardId,
      boardOrder: store.boards.map((b) => b.id),
      savedAt: Date.now(),
    };
    metaStore.put(metaRecord, META_KEY);

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });

    return { ok: true, quotaExceeded: false };
  } catch (err) {
    return { ok: false, quotaExceeded: isQuotaError(err) };
  }
}

export async function putAssetInIdb(record: AssetRecord): Promise<IdbWriteResult> {
  if (!isIndexedDbAvailable()) {
    return { ok: false, quotaExceeded: false, unavailable: true };
  }
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction([STORE_ASSETS], "readwrite");
    tx.objectStore(STORE_ASSETS).put(record);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to store image asset"));
      tx.onabort = () => reject(tx.error ?? new Error("Image asset transaction aborted"));
    });
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    return { ok: false, quotaExceeded: isQuotaError(err) };
  }
}

export async function getAssetFromIdb(assetId: string): Promise<AssetRecord | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction([STORE_ASSETS], "readonly");
    const rec = await reqToPromise(
      tx.objectStore(STORE_ASSETS).get(assetId) as IDBRequest<AssetRecord | undefined>,
    );
    return rec ?? null;
  } catch {
    return null;
  }
}

export async function deleteAssetFromIdb(assetId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction([STORE_ASSETS], "readwrite");
    tx.objectStore(STORE_ASSETS).delete(assetId);
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Reads any legacy `wereqet-db` IndexedDB workspace & image assets without creating the legacy DB
 * if it does not already exist, so existing users seamlessly keep all boards & images after rename.
 */
export async function readLegacyWereqetIdb(): Promise<{
  workspace: IdbReadResult;
  assets: AssetRecord[];
} | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    if (typeof indexedDB.databases === "function") {
      const dbs = await indexedDB.databases();
      if (!dbs.some((d) => d.name === LEGACY_IDB_DB_NAME)) return null;
    }
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      const req = indexedDB.open(LEGACY_IDB_DB_NAME);
      let createdEmpty = false;
      req.onupgradeneeded = () => {
        createdEmpty = true;
      };
      req.onsuccess = () => {
        const result = req.result;
        if (createdEmpty || !result.objectStoreNames.contains(STORE_BOARDS)) {
          result.close();
          if (createdEmpty) {
            try {
              indexedDB.deleteDatabase(LEGACY_IDB_DB_NAME);
            } catch {
              // Ignore cleanup error
            }
          }
          resolve(null);
          return;
        }
        resolve(result);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
    if (!db) return null;

    try {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const hasAssets = db.objectStoreNames.contains(STORE_ASSETS);
      const stores: string[] = [STORE_BOARDS];
      if (hasMeta) stores.push(STORE_META);
      if (hasAssets) stores.push(STORE_ASSETS);
      const tx = db.transaction(stores, "readonly");
      const meta = hasMeta
        ? await reqToPromise(tx.objectStore(STORE_META).get(META_KEY) as IDBRequest<WorkspaceMetaRecord | undefined>)
        : undefined;
      const rawBoards = await reqToPromise(tx.objectStore(STORE_BOARDS).getAll());
      const assets = hasAssets
        ? ((await reqToPromise(tx.objectStore(STORE_ASSETS).getAll())) as AssetRecord[])
        : [];
      const workspace = assembleWorkspaceFromRecords(meta, rawBoards);
      return workspace ? { workspace, assets } : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}
