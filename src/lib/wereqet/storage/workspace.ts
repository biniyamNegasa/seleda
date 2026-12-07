import { createStarterBoard } from "../starter.ts";
import type { WorkspaceStore } from "../types.ts";
import { parseWorkspaceJson } from "./sanitize.ts";

const WORKSPACE_STORAGE_KEY = "wereqet-boards-v1";

export interface SaveWorkspaceResult {
  ok: boolean;
  quotaExceeded: boolean;
}

export function loadWorkspace(): WorkspaceStore {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
      if (raw) {
        const parsed = parseWorkspaceJson(raw);
        if (parsed) return parsed;
      }
    } catch {
      // Fall back to fresh starter board if storage is corrupted or unavailable
    }
  }
  const starter = createStarterBoard();
  return { version: 1, activeBoardId: starter.id, boards: [starter] };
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
    if (parsed) onExternalChange(parsed);
  };
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}
