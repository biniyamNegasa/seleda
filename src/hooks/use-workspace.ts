"use client";

import * as React from "react";
import { toast } from "@ui-sdk/react/toast";
import { BoardHistoryManager, type BoardSnapshot } from "../lib/wereqet/history";
import { createBlankBoard, createStarterBoard } from "../lib/wereqet/starter";
import {
  decodeBoardFromHash,
  flushWorkspaceBeforeUnload,
  loadWorkspaceAsync,
  parseImportedBoardJson,
  requestPersistentStorage,
  saveWorkspaceAsync,
  subscribeWorkspaceStorage,
} from "../lib/wereqet/storage";
import {
  BOARD_NAME_MAX_LENGTH,
  createId,
  type Board,
  type WorkspaceStore,
} from "../lib/wereqet/types";

function getNextBoardName(boards: Board[]): string {
  const used = new Set(boards.map((b) => b.name.toLowerCase()));
  let idx = boards.length + 1;
  while (used.has(`board ${idx}`)) idx++;
  return `Board ${idx}`;
}

export function checkStarterLine(board: Board, pattern: string): Board {
  const unchecked = `- [ ] ${pattern}`;
  const checked = `- [x] ${pattern}`;
  let changed = false;
  const nextNotes = board.notes.map((n) => {
    if (!n.text.includes(unchecked)) return n;
    changed = true;
    return { ...n, text: n.text.replace(unchecked, checked) };
  });
  return changed ? { ...board, notes: nextNotes } : board;
}

export function useWorkspace(options: {
  getLiveActiveBoard: () => Board;
  onHydratedBoard: (board: Board) => void;
  onBeforeSwitchBoard: () => void;
}) {
  const { getLiveActiveBoard, onHydratedBoard, onBeforeSwitchBoard } = options;

  const [store, setStore] = React.useState<WorkspaceStore>(() => {
    const starter = createStarterBoard();
    return { version: 1, activeBoardId: starter.id, boards: [starter] };
  });
  const [hydrated, setHydrated] = React.useState(false);

  const activeBoard = React.useMemo(
    () => store.boards.find((b) => b.id === store.activeBoardId) ?? store.boards[0],
    [store],
  );

  const storeRef = React.useRef(store);
  storeRef.current = store;
  const activeBoardRef = React.useRef(activeBoard);
  activeBoardRef.current = activeBoard;
  const dirtyStorageRef = React.useRef(false);
  const dirtyBoardIdsRef = React.useRef<Set<string>>(new Set());
  const quotaWarnedRef = React.useRef(false);
  const historyRef = React.useRef(new BoardHistoryManager());

  const getLiveRef = React.useRef(getLiveActiveBoard);
  getLiveRef.current = getLiveActiveBoard;
  const onHydratedRef = React.useRef(onHydratedBoard);
  onHydratedRef.current = onHydratedBoard;
  const onBeforeSwitchRef = React.useRef(onBeforeSwitchBoard);
  onBeforeSwitchRef.current = onBeforeSwitchBoard;

  const saveWithQuotaWarning = React.useCallback(
    (nextStore: WorkspaceStore, dirtyIds?: ReadonlySet<string>) => {
      void saveWorkspaceAsync(nextStore, dirtyIds).then((res) => {
        if (!res.ok && res.quotaExceeded && !quotaWarnedRef.current) {
          quotaWarnedRef.current = true;
          toast("Browser storage is full — export JSON to back up your boards");
        }
      });
    },
    [],
  );

  const markDirty = React.useCallback((boardId?: string) => {
    dirtyStorageRef.current = true;
    if (boardId) dirtyBoardIdsRef.current.add(boardId);
  }, []);

  const updateActiveBoard = React.useCallback(
    (updater: (board: Board) => Board) => {
      setStore((prev) => {
        const idx = prev.boards.findIndex((b) => b.id === prev.activeBoardId);
        if (idx === -1) return prev;
        const current = prev.boards[idx];
        const nextBoard = updater(current);
        if (nextBoard === current) return prev;
        markDirty(current.id);
        const nextBoards = [...prev.boards];
        nextBoards[idx] = { ...nextBoard, updatedAt: Date.now() };
        return { ...prev, boards: nextBoards };
      });
    },
    [markDirty],
  );

  const pushUndoSnapshot = React.useCallback((overrideBoard?: Board) => {
    const board = overrideBoard ?? activeBoardRef.current;
    historyRef.current.push(board.id, {
      notes: board.notes,
      clusters: board.clusters,
      connectors: board.connectors,
      strokes: board.strokes,
    });
  }, []);

  const stepHistory = React.useCallback(
    (direction: "undo" | "redo"): BoardSnapshot | null => {
      const live = getLiveRef.current();
      const current = {
        notes: live.notes,
        clusters: live.clusters,
        connectors: live.connectors,
        strokes: live.strokes,
      };
      const snapshot =
        direction === "undo"
          ? historyRef.current.undo(live.id, current)
          : historyRef.current.redo(live.id, current);
      if (!snapshot) return null;
      updateActiveBoard((b) => ({
        ...b,
        notes: snapshot.notes,
        clusters: snapshot.clusters,
        connectors: snapshot.connectors,
        strokes: snapshot.strokes,
      }));
      return snapshot;
    },
    [updateActiveBoard],
  );

  // Client mount: load workspace from IndexedDB (migrating localStorage if needed),
  // decode share hash, request durable storage, and subscribe to cross-tab sync.
  React.useEffect(() => {
    let cancelled = false;
    const unsubStorage = subscribeWorkspaceStorage((externalStore) => {
      dirtyStorageRef.current = false;
      dirtyBoardIdsRef.current.clear();
      setStore(externalStore);
    });

    void requestPersistentStorage();

    void (async () => {
      const loaded = await loadWorkspaceAsync();
      if (cancelled) return;
      const initial = loaded.store;

      const hash = window.location.hash;
      if (hash.startsWith("#b=")) {
        const sharedBoard = await decodeBoardFromHash(hash);
        if (cancelled) return;
        if (sharedBoard) {
          const nextStore: WorkspaceStore = {
            version: 1,
            activeBoardId: sharedBoard.id,
            boards: [sharedBoard, ...initial.boards],
          };
          setStore(nextStore);
          onHydratedRef.current(sharedBoard);
          void saveWorkspaceAsync(nextStore, new Set([sharedBoard.id]));
          window.history.replaceState(null, "", window.location.pathname);
          toast(`Opened shared board “${sharedBoard.name}”`);
        } else {
          window.history.replaceState(null, "", window.location.pathname);
          toast("Share link was invalid or corrupted");
          setStore(initial);
          const active =
            initial.boards.find((b) => b.id === initial.activeBoardId) ?? initial.boards[0];
          onHydratedRef.current(active);
        }
        setHydrated(true);
      } else {
        setStore(initial);
        const active =
          initial.boards.find((b) => b.id === initial.activeBoardId) ?? initial.boards[0];
        onHydratedRef.current(active);
        setHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
      unsubStorage();
    };
  }, []);

  // Debounced incremental persistence to IndexedDB
  React.useEffect(() => {
    if (!hydrated) return;
    const handle = window.setTimeout(() => {
      if (!dirtyStorageRef.current) return;
      const dirty = new Set(dirtyBoardIdsRef.current);
      dirtyBoardIdsRef.current.clear();
      dirtyStorageRef.current = false;
      saveWithQuotaWarning(store, dirty);
    }, 280);
    return () => window.clearTimeout(handle);
  }, [store, hydrated, saveWithQuotaWarning]);

  // Flush dirty edits promptly on tab switch (async IDB) and unload (sync fallback)
  React.useEffect(() => {
    const buildLiveSnapshot = (): { merged: WorkspaceStore; dirty: Set<string> } => {
      const current = storeRef.current;
      const liveBoard = getLiveRef.current();
      const dirty = new Set(dirtyBoardIdsRef.current);
      dirty.add(liveBoard.id);
      dirtyBoardIdsRef.current.clear();
      dirtyStorageRef.current = false;
      return {
        merged: {
          ...current,
          boards: current.boards.map((b) => (b.id === liveBoard.id ? liveBoard : b)),
        },
        dirty,
      };
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== "hidden" || !hydrated || !dirtyStorageRef.current) return;
      const { merged, dirty } = buildLiveSnapshot();
      saveWithQuotaWarning(merged, dirty);
    };

    const onUnload = () => {
      if (!hydrated || !dirtyStorageRef.current) return;
      const { merged, dirty } = buildLiveSnapshot();
      flushWorkspaceBeforeUnload(merged, dirty);
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
    };
  }, [hydrated, saveWithQuotaWarning]);

  const commitLiveBoardToStore = React.useCallback(() => {
    onBeforeSwitchRef.current();
    const live = getLiveRef.current();
    dirtyBoardIdsRef.current.add(live.id);
    setStore((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => (b.id === live.id ? live : b)),
    }));
  }, []);

  const handleSelectBoard = React.useCallback(
    (boardId: string) => {
      if (boardId === activeBoardRef.current.id) return;
      commitLiveBoardToStore();
      markDirty();
      setStore((prev) => ({ ...prev, activeBoardId: boardId }));
    },
    [commitLiveBoardToStore, markDirty],
  );

  const handleCreateBoard = React.useCallback(() => {
    commitLiveBoardToStore();
    const fresh = createBlankBoard(getNextBoardName(storeRef.current.boards));
    markDirty(fresh.id);
    setStore((prev) => ({
      ...prev,
      activeBoardId: fresh.id,
      boards: [fresh, ...prev.boards],
    }));
    toast(`Created “${fresh.name}”`);
  }, [commitLiveBoardToStore, markDirty]);

  const handleDuplicateBoard = React.useCallback(() => {
    const live = getLiveRef.current();
    const copy: Board = {
      ...live,
      id: createId("board"),
      name: `${live.name} Copy`.slice(0, BOARD_NAME_MAX_LENGTH),
      updatedAt: Date.now(),
      notes: live.notes.map((n) => ({ ...n })),
      clusters: Object.fromEntries(Object.entries(live.clusters).map(([k, v]) => [k, { ...v }])),
      connectors: (live.connectors ?? []).map((c) => ({ ...c })),
      strokes: (live.strokes ?? []).map((s) => ({
        ...s,
        points: s.points.map(([px, py]): [number, number] => [px, py]),
      })),
    };
    markDirty(copy.id);
    setStore((prev) => ({
      ...prev,
      activeBoardId: copy.id,
      boards: [copy, ...prev.boards],
    }));
    toast(`Duplicated as “${copy.name}”`);
  }, [markDirty]);

  const handleRenameBoard = React.useCallback(
    (boardId: string, name: string) => {
      const clean = name.trim().slice(0, BOARD_NAME_MAX_LENGTH);
      if (!clean) return;
      markDirty(boardId);
      setStore((prev) => ({
        ...prev,
        boards: prev.boards.map((b) =>
          b.id === boardId ? { ...b, name: clean, updatedAt: Date.now() } : b,
        ),
      }));
    },
    [markDirty],
  );

  const handleDeleteBoard = React.useCallback(
    (boardId: string) => {
      const current = storeRef.current;
      if (current.boards.length <= 1) return;
      const deletedIndex = current.boards.findIndex((b) => b.id === boardId);
      if (deletedIndex === -1) return;
      const deletedBoard = current.boards[deletedIndex];

      markDirty();
      historyRef.current.clearBoard(boardId);
      setStore((prev) => {
        if (prev.boards.length <= 1) return prev;
        const nextBoards = prev.boards.filter((b) => b.id !== boardId);
        const nextActive = prev.activeBoardId === boardId ? nextBoards[0].id : prev.activeBoardId;
        return { ...prev, activeBoardId: nextActive, boards: nextBoards };
      });

      toast(`Deleted “${deletedBoard.name}”`, {
        action: {
          label: "Undo",
          onAction: () => {
            markDirty(deletedBoard.id);
            setStore((prev) => {
              if (prev.boards.some((b) => b.id === deletedBoard.id)) return prev;
              const nextBoards = [...prev.boards];
              nextBoards.splice(Math.min(deletedIndex, nextBoards.length), 0, deletedBoard);
              return { ...prev, activeBoardId: deletedBoard.id, boards: nextBoards };
            });
            toast(`Restored “${deletedBoard.name}”`);
          },
        },
      });
    },
    [markDirty],
  );

  const handleResetStarter = React.useCallback(() => {
    commitLiveBoardToStore();
    const starter = createStarterBoard({ freshId: true });
    markDirty(starter.id);
    setStore((prev) => ({
      ...prev,
      activeBoardId: starter.id,
      boards: [starter, ...prev.boards],
    }));
    toast("Added a fresh playable Studio Desk");
  }, [commitLiveBoardToStore, markDirty]);

  const handleImportJsonFile = React.useCallback(
    (file: File) => {
      file
        .text()
        .then((text) => {
          const imported = parseImportedBoardJson(text);
          if (!imported) {
            toast("Invalid Wereqet board JSON file");
            return;
          }
          markDirty(imported.id);
          setStore((prev) => ({
            ...prev,
            activeBoardId: imported.id,
            boards: [imported, ...prev.boards],
          }));
          toast(`Imported “${imported.name}”`);
        })
        .catch(() => toast("Could not read JSON file"));
    },
    [markDirty],
  );

  return {
    store,
    storeRef,
    activeBoard,
    activeBoardRef,
    hydrated,
    historyRef,
    updateActiveBoard,
    pushUndoSnapshot,
    stepHistory,
    handleSelectBoard,
    handleCreateBoard,
    handleDuplicateBoard,
    handleRenameBoard,
    handleDeleteBoard,
    handleResetStarter,
    handleImportJsonFile,
  };
}
