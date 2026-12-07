import { createStarterBoard } from "../starter.ts";
import { createId, type WorkspaceStore } from "../types.ts";
import {
  isIndexedDbAvailable,
  putAssetInIdb,
  readLegacyWereqetIdb,
  readWorkspaceFromIdb,
  writeWorkspaceToIdb,
} from "./idb.ts";
import { parseWorkspaceJson } from "./sanitize.ts";

export const WORKSPACE_STORAGE_KEY = "seleda-boards-v1";
const LEGACY_WORKSPACE_STORAGE_KEY = "wereqet-boards-v1";
const PENDING_FLUSH_TS_KEY = "seleda-boards-flush-ts";
const SYNC_CHANNEL_NAME = "seleda-workspace-sync";
const TAB_ID = createId("tab");

export type StorageBackend = "indexeddb" | "localstorage";

export interface SaveWorkspaceResult {
  ok: boolean;
  quotaExceeded: boolean;
  backend: StorageBackend;
}

export interface LoadWorkspaceAsyncResult {
  store: WorkspaceStore;
  backend: StorageBackend;
  migratedFromLocalStorage: boolean;
}

export interface StorageHealth {
  backend: StorageBackend;
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean | null;
}

let activeBackend: StorageBackend = isIndexedDbAvailable() ? "indexeddb" : "localstorage";
let persistentRequested = false;

export function getActiveStorageBackend(): StorageBackend {
  return activeBackend;
}

function readLocalStorageWorkspace(): WorkspaceStore | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.localStorage.getItem(WORKSPACE_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_WORKSPACE_STORAGE_KEY);
    return raw ? parseWorkspaceJson(raw) : null;
  } catch {
    return null;
  }
}

function readPendingFlushTs(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(PENDING_FLUSH_TS_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function clearPendingFlushTs(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PENDING_FLUSH_TS_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isSmallEnoughToMirror(store: WorkspaceStore): boolean {
  let noteCount = 0;
  let strokeCount = 0;
  for (const board of store.boards) {
    noteCount += board.notes.length;
    strokeCount += board.strokes?.length ?? 0;
    if (noteCount > 40 || strokeCount > 30) return false;
  }
  return true;
}

function notifyPeerTabs(): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({ type: "workspace-updated", senderId: TAB_ID, ts: Date.now() });
    ch.close();
  } catch {
    // Ignore restricted BroadcastChannel environments
  }
}

export function loadWorkspace(): WorkspaceStore {
  const fromLocal = readLocalStorageWorkspace();
  if (fromLocal) return fromLocal;
  const starter = createStarterBoard();
  return { version: 1, activeBoardId: starter.id, boards: [starter] };
}

export function saveWorkspace(store: WorkspaceStore): SaveWorkspaceResult {
  if (typeof window === "undefined") {
    return { ok: true, quotaExceeded: false, backend: "localstorage" };
  }
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
    return { ok: true, quotaExceeded: false, backend: "localstorage" };
  } catch (err) {
    const quotaExceeded =
      err instanceof DOMException &&
      (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED");
    return { ok: false, quotaExceeded, backend: "localstorage" };
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (persistentRequested || typeof navigator === "undefined") return false;
  persistentRequested = true;
  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      const already =
        typeof navigator.storage.persisted === "function"
          ? await navigator.storage.persisted()
          : false;
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported storage persistence API
  }
  return false;
}

export async function getStorageHealth(): Promise<StorageHealth> {
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let persisted: boolean | null = null;

  if (typeof navigator !== "undefined" && navigator.storage) {
    try {
      if (typeof navigator.storage.estimate === "function") {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === "number") usageBytes = est.usage;
        if (typeof est.quota === "number") quotaBytes = est.quota;
      }
      if (typeof navigator.storage.persisted === "function") {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      // Ignore estimate errors
    }
  }

  return { backend: activeBackend, usageBytes, quotaBytes, persisted };
}

export async function loadWorkspaceAsync(): Promise<LoadWorkspaceAsyncResult> {
  if (typeof window === "undefined") {
    const starter = createStarterBoard();
    return {
      store: { version: 1, activeBoardId: starter.id, boards: [starter] },
      backend: "localstorage",
      migratedFromLocalStorage: false,
    };
  }

  const pendingFlushTs = readPendingFlushTs();
  const localStore = readLocalStorageWorkspace();

  if (isIndexedDbAvailable()) {
    const idbResult = await readWorkspaceFromIdb();

    // Case A: A synchronous beforeunload flush wrote fresher state than the last IDB commit
    if (pendingFlushTs > 0 && localStore && (!idbResult || pendingFlushTs > idbResult.savedAt)) {
      const writeRes = await writeWorkspaceToIdb(localStore);
      if (writeRes.ok) {
        activeBackend = "indexeddb";
        clearPendingFlushTs();
        return { store: localStore, backend: "indexeddb", migratedFromLocalStorage: false };
      }
    }

    // Case B: IndexedDB already has the user's boards
    if (idbResult) {
      activeBackend = "indexeddb";
      if (pendingFlushTs > 0) clearPendingFlushTs();
      return { store: idbResult.store, backend: "indexeddb", migratedFromLocalStorage: false };
    }

    // Case B2: Migrate any legacy `wereqet-db` IndexedDB boards & image assets seamlessly
    const legacyIdb = await readLegacyWereqetIdb();
    if (legacyIdb) {
      for (const asset of legacyIdb.assets) {
        await putAssetInIdb(asset);
      }
      const migrated = await writeWorkspaceToIdb(legacyIdb.workspace.store);
      if (migrated.ok) {
        activeBackend = "indexeddb";
        clearPendingFlushTs();
        return {
          store: legacyIdb.workspace.store,
          backend: "indexeddb",
          migratedFromLocalStorage: false,
        };
      }
    }

    // Case C: First run after IndexedDB upgrade — migrate existing localStorage boards cleanly
    if (localStore) {
      const migrated = await writeWorkspaceToIdb(localStore);
      if (migrated.ok) {
        activeBackend = "indexeddb";
        clearPendingFlushTs();
        return { store: localStore, backend: "indexeddb", migratedFromLocalStorage: true };
      }
      activeBackend = "localstorage";
      return { store: localStore, backend: "localstorage", migratedFromLocalStorage: false };
    }

    // Case D: Brand new workspace — initialize starter board in IndexedDB
    const starter = createStarterBoard();
    const freshStore: WorkspaceStore = { version: 1, activeBoardId: starter.id, boards: [starter] };
    const initRes = await writeWorkspaceToIdb(freshStore);
    activeBackend = initRes.ok ? "indexeddb" : "localstorage";
    return { store: freshStore, backend: activeBackend, migratedFromLocalStorage: false };
  }

  activeBackend = "localstorage";
  if (localStore) {
    return { store: localStore, backend: "localstorage", migratedFromLocalStorage: false };
  }
  const starter = createStarterBoard();
  return {
    store: { version: 1, activeBoardId: starter.id, boards: [starter] },
    backend: "localstorage",
    migratedFromLocalStorage: false,
  };
}

export async function saveWorkspaceAsync(
  store: WorkspaceStore,
  dirtyBoardIds?: ReadonlySet<string>,
): Promise<SaveWorkspaceResult> {
  if (typeof window === "undefined") {
    return { ok: true, quotaExceeded: false, backend: "localstorage" };
  }

  if (isIndexedDbAvailable()) {
    const idbRes = await writeWorkspaceToIdb(store, dirtyBoardIds);
    if (idbRes.ok) {
      activeBackend = "indexeddb";
      clearPendingFlushTs();
      // Best-effort lightweight mirror for small workspaces only (zero JSON.stringify on large boards)
      if (isSmallEnoughToMirror(store)) {
        try {
          window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
        } catch {
          // Silently ignore localStorage quota once IndexedDB committed cleanly
        }
      }
      notifyPeerTabs();
      return { ok: true, quotaExceeded: false, backend: "indexeddb" };
    }

    if (idbRes.quotaExceeded) {
      return { ok: false, quotaExceeded: true, backend: "indexeddb" };
    }
  }

  // Fallback to localStorage when IndexedDB is unavailable or blocked
  activeBackend = "localstorage";
  const localRes = saveWorkspace(store);
  if (localRes.ok) {
    clearPendingFlushTs();
    notifyPeerTabs();
  }
  return localRes;
}

/**
 * Best-effort flush during `beforeunload` / `pagehide`:
 * kicks off an IndexedDB write AND writes a synchronous localStorage fallback marker
 * when the workspace fits, so sudden tab close never drops the final edit.
 */
export function flushWorkspaceBeforeUnload(
  store: WorkspaceStore,
  dirtyBoardIds?: ReadonlySet<string>,
): void {
  if (typeof window === "undefined") return;
  if (isIndexedDbAvailable()) {
    void writeWorkspaceToIdb(store, dirtyBoardIds);
  }
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
    window.localStorage.setItem(PENDING_FLUSH_TS_KEY, String(Date.now()));
  } catch {
    // Ignore localStorage quota overflow on large boards; IDB handles them asynchronously
  }
}

export function subscribeWorkspaceStorage(
  onExternalChange: (store: WorkspaceStore) => void,
): () => void {
  if (typeof window === "undefined") return () => {};

  let lastChannelUpdateAt = 0;
  let channel: BroadcastChannel | null = null;

  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; senderId?: string } | null;
        if (!data || data.type !== "workspace-updated" || data.senderId === TAB_ID) return;
        lastChannelUpdateAt = Date.now();
        void readWorkspaceFromIdb().then((res) => {
          if (res) {
            onExternalChange(res.store);
          } else {
            const fallback = readLocalStorageWorkspace();
            if (fallback) onExternalChange(fallback);
          }
        });
      };
    } catch {
      channel = null;
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== WORKSPACE_STORAGE_KEY || !event.newValue) return;
    if (channel && Date.now() - lastChannelUpdateAt < 1000) return;
    const parsed = parseWorkspaceJson(event.newValue);
    if (parsed) onExternalChange(parsed);
  };
  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener("storage", handleStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
    }
  };
}
