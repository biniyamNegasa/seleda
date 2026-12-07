"use client";

import * as React from "react";
import { toast } from "@ui-sdk/react/toast";
import { BoardHistoryManager, type BoardSnapshot } from "../lib/wereqet/history";
import { createBlankBoard, createStarterBoard } from "../lib/wereqet/starter";
import {
  decodeBoardFromHash,
  loadWorkspace,
  parseImportedBoardJson,
  saveWorkspace,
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
  const quotaWarnedRef = React.useRef(false);
  const historyRef = React.useRef(new BoardHistoryManager());

  const getLiveRef = React.useRef(getLiveActiveBoard);
  getLiveRef.current = getLiveActiveBoard;
  const onHydratedRef = React.useRef(onHydratedBoard);
  onHydratedRef.current = onHydratedBoard;
  const onBeforeSwitchRef = React.useRef(onBeforeSwitchBoard);
  onBeforeSwitchRef.current = onBeforeSwitchBoard;

  const saveWithQuotaWarning = React.useCallback((nextStore: WorkspaceStore) => {
    const res = saveWorkspace(nextStore);
    if (!res.ok && res.quotaExceeded && !quotaWarnedRef.current) {
      quotaWarnedRef.current = true;
      toast("Browser storage is full — export JSON to back up your boards");
    }
  }, []);

  const updateActiveBoard = React.useCallback((updater: (board: Board) => Board) => {
    setStore((prev) => {
      const idx = prev.boards.findIndex((b) => b.id === prev.activeBoardId);
      if (idx === -1) return prev;
      const current = prev.boards[idx];
      const nextBoard = updater(current);
      if (nextBoard === current) return prev;
      dirtyStorageRef.current = true;
      const nextBoards = [...prev.boards];
      nextBoards[idx] = { ...nextBoard, updatedAt: Date.now() };
      return { ...prev, boards: nextBoards };
    });
  }, []);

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

  // Client mount: load workspace, decode share hash, subscribe to cross-tab storage sync
  React.useEffect(() => {
    const initial = loadWorkspace();
    const unsubStorage = subscribeWorkspaceStorage((externalStore) => {
      dirtyStorageRef.current = false;
      setStore(externalStore);
    });

    const hash = window.location.hash;
    if (hash.startsWith("#b=")) {
      decodeBoardFromHash(hash).then((sharedBoard) => {
        if (sharedBoard) {
          const nextStore: WorkspaceStore = {
            version: 1,
            activeBoardId: sharedBoard.id,
            boards: [sharedBoard, ...initial.boards],
          };
          setStore(nextStore);
          onHydratedRef.current(sharedBoard);
          saveWorkspace(nextStore);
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
      });
    } else {
      setStore(initial);
      const active =
        initial.boards.find((b) => b.id === initial.activeBoardId) ?? initial.boards[0];
      onHydratedRef.current(active);
      setHydrated(true);
    }

    return unsubStorage;
  }, []);

  // Debounced persistence
  React.useEffect(() => {
    if (!hydrated) return;
    const handle = window.setTimeout(() => {
      if (!dirtyStorageRef.current) return;
      dirtyStorageRef.current = false;
      saveWithQuotaWarning(store);
    }, 280);
    return () => window.clearTimeout(handle);
  }, [store, hydrated, saveWithQuotaWarning]);

  // Dirty-only unload flush
  React.useEffect(() => {
    const onUnload = () => {
      if (!hydrated || !dirtyStorageRef.current) return;
      dirtyStorageRef.current = false;
      const current = storeRef.current;
      const liveBoard = getLiveRef.current();
      saveWithQuotaWarning({
        ...current,
        boards: current.boards.map((b) => (b.id === liveBoard.id ? liveBoard : b)),
      });
    };
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
    };
  }, [hydrated, saveWithQuotaWarning]);

  const commitLiveBoardToStore = React.useCallback(() => {
    onBeforeSwitchRef.current();
    const live = getLiveRef.current();
    setStore((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => (b.id === live.id ? live : b)),
    }));
  }, []);

  const handleSelectBoard = React.useCallback(
    (boardId: string) => {
      if (boardId === activeBoardRef.current.id) return;
      commitLiveBoardToStore();
      dirtyStorageRef.current = true;
      setStore((prev) => ({ ...prev, activeBoardId: boardId }));
    },
    [commitLiveBoardToStore],
  );

  const handleCreateBoard = React.useCallback(() => {
    commitLiveBoardToStore();
    dirtyStorageRef.current = true;
    const fresh = createBlankBoard(getNextBoardName(storeRef.current.boards));
    setStore((prev) => ({
      ...prev,
      activeBoardId: fresh.id,
      boards: [fresh, ...prev.boards],
    }));
    toast(`Created “${fresh.name}”`);
  }, [commitLiveBoardToStore]);

  const handleDuplicateBoard = React.useCallback(() => {
    const live = getLiveRef.current();
    dirtyStorageRef.current = true;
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
    setStore((prev) => ({
      ...prev,
      activeBoardId: copy.id,
      boards: [copy, ...prev.boards],
    }));
    toast(`Duplicated as “${copy.name}”`);
  }, []);

  const handleRenameBoard = React.useCallback((boardId: string, name: string) => {
    const clean = name.trim().slice(0, BOARD_NAME_MAX_LENGTH);
    if (!clean) return;
    dirtyStorageRef.current = true;
    setStore((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id === boardId ? { ...b, name: clean, updatedAt: Date.now() } : b,
      ),
    }));
  }, []);

  const handleDeleteBoard = React.useCallback((boardId: string) => {
    const current = storeRef.current;
    if (current.boards.length <= 1) return;
    const deletedIndex = current.boards.findIndex((b) => b.id === boardId);
    if (deletedIndex === -1) return;
    const deletedBoard = current.boards[deletedIndex];

    dirtyStorageRef.current = true;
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
  }, []);

  const handleResetStarter = React.useCallback(() => {
    commitLiveBoardToStore();
    dirtyStorageRef.current = true;
    const starter = createStarterBoard({ freshId: true });
    setStore((prev) => ({
      ...prev,
      activeBoardId: starter.id,
      boards: [starter, ...prev.boards],
    }));
    toast("Added a fresh playable Studio Desk");
  }, [commitLiveBoardToStore]);

  const handleImportJsonFile = React.useCallback((file: File) => {
    file
      .text()
      .then((text) => {
        const imported = parseImportedBoardJson(text);
        if (!imported) {
          toast("Invalid Wereqet board JSON file");
          return;
        }
        dirtyStorageRef.current = true;
        setStore((prev) => ({
          ...prev,
          activeBoardId: imported.id,
          boards: [imported, ...prev.boards],
        }));
        toast(`Imported “${imported.name}”`);
      })
      .catch(() => toast("Could not read JSON file"));
  }, []);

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
