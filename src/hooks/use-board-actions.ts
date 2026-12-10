"use client";

import * as React from "react";
import { toast } from "@ui-sdk/react/toast";
import type { InkToolMode } from "../components/hud-bar";
import { seledaAudio } from "../lib/seleda/audio";
import { getNoteHeight } from "../lib/seleda/board-geometry";
import type { BoardSnapshot } from "../lib/seleda/history";
import { applyMarkdownFormat, type MarkdownFormatAction } from "../lib/seleda/markdown";
import { noteHasPeleDiagram, preloadPele } from "../lib/seleda/pele";
import { findCollisionFreeOrigin, type PaperPhysicsEngine, type RectBox } from "../lib/seleda/physics";
import {
  encodeBoardToShareUrl,
  exportBoardJson,
  exportBoardMarkdown,
  exportWorkspaceBackupJson,
  ingestImageFile,
} from "../lib/seleda/storage";
import { instantiateTemplate, type TemplateId } from "../lib/seleda/templates";
import { toggleThemeScheme, type ResolvedTheme } from "../lib/seleda/theme";
import { computeTidyLayout, type TidyMode } from "../lib/seleda/tidy";
import {
  createId,
  DIAGRAM_DEFAULT_WIDTH,
  IMAGE_NOTE_DEFAULT_WIDTH,
  normalizeZOrders,
  NOTE_MAX_HEIGHT,
  NOTE_MAX_WIDTH,
  NOTE_MIN_HEIGHT,
  NOTE_MIN_WIDTH,
  NOTE_TEXT_MAX_LENGTH,
  randomOrganicAngle,
  type Board,
  type Camera,
  type Connector,
  type Note,
  type PaperTone,
  type WorkspaceStore,
} from "../lib/seleda/types";
import { checkStarterLine } from "./use-workspace";

export interface BoardActionsDeps {
  storeRef: React.RefObject<WorkspaceStore>;
  activeBoardRef: React.RefObject<Board>;
  isPreviewModeRef: React.RefObject<boolean>;
  engineRef: React.RefObject<PaperPhysicsEngine | null>;
  cameraRef: React.RefObject<Camera>;
  measuredHeightsRef: React.RefObject<Map<string, number>>;
  selectedIdsRef: React.RefObject<Set<string>>;
  editingNoteIdRef: React.RefObject<string | null>;
  pendingConnectFromIdRef: React.RefObject<string | null>;
  themeRef: React.RefObject<ResolvedTheme>;
  updateActiveBoard: (updater: (board: Board) => Board) => void;
  onSelectBoard: (boardId: string) => void;
  pushUndoSnapshot: (overrideBoard?: Board) => void;
  stepHistory: (direction: "undo" | "redo") => BoardSnapshot | null;
  getLiveActiveBoard: () => Board;
  getExistingNoteRects: () => RectBox[];
  renderFrameToDom: (forceAll?: boolean) => void;
  wakeLoop: () => void;
  focusNoteDom: (noteId: string) => void;
  setCamera: (cam: Camera) => void;
  ensureNotesVisible: (notes: Note[]) => void;
  setSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setSelectedConnectorId: React.Dispatch<React.SetStateAction<string | null>>;
  setEditingNoteId: React.Dispatch<React.SetStateAction<string | null>>;
  setPendingConnectFromId: React.Dispatch<React.SetStateAction<string | null>>;
  setInkMode: React.Dispatch<React.SetStateAction<InkToolMode>>;
  setResolvedTheme: React.Dispatch<React.SetStateAction<ResolvedTheme>>;
  setMuted: React.Dispatch<React.SetStateAction<boolean>>;
  clearDraggingNote: () => void;
  announce: (msg: string) => void;
}

export function useBoardActions(deps: BoardActionsDeps) {
  const depsRef = React.useRef(deps);
  depsRef.current = deps;
  const lastToneRef = React.useRef<PaperTone>("parchment");
  const editSessionSnapshotPushedRef = React.useRef<string | null>(null);

  // All returned handlers are created once and read latest deps via `depsRef`, guaranteeing
  // 100% referential stability for NoteCard React.memo with zero prop-array boilerplate!
  return React.useMemo(() => {
    const d = () => depsRef.current;

    const mapNotes = (fn: (n: Note) => Note) =>
      d().updateActiveBoard((b) => ({ ...b, notes: b.notes.map(fn) }));

    const handleHistoryStep = (dir: "undo" | "redo") => {
      const snap = d().stepHistory(dir);
      if (!snap) return false;
      d().engineRef.current?.resetToNotes(snap.notes);
      d().setEditingNoteId(null);
      d().clearDraggingNote();
      d().setSelectedConnectorId(null);
      d().renderFrameToDom(true);
      toast(dir === "undo" ? "Undid change" : "Redid change");
      return true;
    };

    const handleUndo = () => handleHistoryStep("undo");
    const handleRedo = () => handleHistoryStep("redo");

    const toastWithUndo = (message: string, targetBoardId: string) => {
      toast(message, {
        action: {
          label: "Undo",
          onAction: () => {
            if (d().activeBoardRef.current.id === targetBoardId) handleUndo();
          },
        },
      });
    };

    const createNoteAt = (
      worldX: number,
      worldY: number,
      opts?: { tone?: PaperTone; text?: string; autoEdit?: boolean },
    ): string => {
      seledaAudio.unlock();
      d().pushUndoSnapshot();
      const id = createId("n");
      const autoEdit = opts?.autoEdit ?? true;
      const text = (opts?.text ?? "").slice(0, NOTE_TEXT_MAX_LENGTH);
      const hasDiagram = noteHasPeleDiagram(text);
      if (hasDiagram) preloadPele();
      const width = hasDiagram ? DIAGRAM_DEFAULT_WIDTH : 236;
      d().updateActiveBoard((board) => {
        const normalized = normalizeZOrders(board.notes);
        return {
          ...board,
          notes: [
            ...normalized,
            {
              id,
              text,
              x: Math.round(worldX - width * 0.5),
              y: Math.round(worldY - 56),
              width,
              angle: randomOrganicAngle(),
              tone: opts?.tone ?? lastToneRef.current,
              pinned: false,
              clusterId: null,
              zOrder: normalized.length + 1,
              createdAt: Date.now(),
            },
          ],
        };
      });
      d().setSelectedNoteIds(new Set([id]));
      d().setEditingNoteId(autoEdit ? id : null);
      if (!autoEdit) d().focusNoteDom(id);
      window.requestAnimationFrame(() => {
        d().engineRef.current?.tossInNote(id);
        d().wakeLoop();
      });
      return id;
    };

    const handleSplitNoteIntoSheets = (sourceNoteId: string, items: string[]) => {
      if (items.length < 2) return;
      const board = d().activeBoardRef.current;
      const source = board.notes.find((n) => n.id === sourceNoteId);
      if (!source) return;

      seledaAudio.unlock();
      d().pushUndoSnapshot();

      const body = d().engineRef.current?.bodies.get(sourceNoteId);
      const anchorX = body ? body.x : source.x;
      const anchorY = body ? body.y : source.y;
      const cols = Math.min(4, Math.ceil(Math.sqrt(items.length)));
      const rows = Math.ceil(items.length / cols);
      const colStep = 264;
      const rowStep = 158;
      const startX = anchorX - ((cols - 1) * colStep) / 2;
      const startY = anchorY - ((rows - 1) * rowStep) / 2;

      const obstacles: RectBox[] = d()
        .getExistingNoteRects()
        .filter((r) => !(Math.abs(r.x - anchorX) < 4 && Math.abs(r.y - anchorY) < 4));

      const createdNotes: Note[] = [];
      const baseTime = Date.now();
      let anyDiagram = false;

      d().updateActiveBoard((current) => {
        const remaining = normalizeZOrders(current.notes.filter((n) => n.id !== sourceNoteId));
        const baseZ = remaining.length;

        for (let i = 0; i < items.length; i++) {
          const text = items[i].slice(0, NOTE_TEXT_MAX_LENGTH);
          const hasDiag = noteHasPeleDiagram(text);
          if (hasDiag) anyDiagram = true;
          const width = hasDiag ? DIAGRAM_DEFAULT_WIDTH : 236;
          const estHeight = hasDiag ? 220 : Math.min(220, 96 + Math.ceil(text.length / 28) * 20);
          const col = i % cols;
          const row = Math.floor(i / cols);
          const desiredCenterX = startX + col * colStep + width * 0.5;
          const desiredCenterY = startY + row * rowStep + estHeight * 0.5;
          const origin = findCollisionFreeOrigin(width, estHeight, desiredCenterX, desiredCenterY, obstacles);
          obstacles.push({ x: origin.x, y: origin.y, w: width, h: estHeight });

          createdNotes.push({
            id: createId("n"),
            text,
            x: Math.round(origin.x),
            y: Math.round(origin.y),
            width,
            angle: randomOrganicAngle(),
            tone: source.tone,
            pinned: false,
            clusterId: null,
            zOrder: baseZ + i + 1,
            createdAt: baseTime + i,
          });
        }

        return {
          ...current,
          notes: [...remaining, ...createdNotes],
          connectors: (current.connectors ?? []).filter(
            (c) => c.fromId !== sourceNoteId && c.toId !== sourceNoteId,
          ),
        };
      });

      if (anyDiagram) preloadPele();
      if (createdNotes.length > 0) {
        d().ensureNotesVisible(createdNotes);
        d().setSelectedNoteIds(new Set(createdNotes.map((n) => n.id)));
        d().setEditingNoteId(null);
        window.requestAnimationFrame(() => {
          for (const n of createdNotes) d().engineRef.current?.tossInNote(n.id);
          d().wakeLoop();
        });
        seledaAudio.playSnap(0.7);
        d().announce(`Split pasted text into ${createdNotes.length} paper notes`);
        toastWithUndo(`Split into ${createdNotes.length} paper notes`, board.id);
      }
    };

    const handleCreateImageNote = async (file: File | Blob, worldX?: number, worldY?: number) => {
      if (d().isPreviewModeRef.current) return;
      const image = await ingestImageFile(file);
      if (!image) {
        toast("Unsupported image — paste or drop a PNG, JPEG, WebP, or GIF (max 12 MB)");
        return;
      }

      seledaAudio.unlock();
      d().pushUndoSnapshot();

      const cam = d().cameraRef.current;
      const width = IMAGE_NOTE_DEFAULT_WIDTH;
      const estHeight = Math.min(380, Math.round((width - 42) * (image.height / Math.max(1, image.width))) + 54);
      const targetCenterX = worldX ?? -cam.x / cam.zoom;
      const targetCenterY = worldY ?? -cam.y / cam.zoom;
      const origin = findCollisionFreeOrigin(
        width,
        estHeight,
        targetCenterX,
        targetCenterY,
        d().getExistingNoteRects(),
      );
      const id = createId("n");
      const newNote: Note = {
        id,
        text: "",
        x: Math.round(origin.x),
        y: Math.round(origin.y),
        width,
        angle: randomOrganicAngle(),
        tone: lastToneRef.current,
        pinned: false,
        clusterId: null,
        zOrder: 1,
        createdAt: Date.now(),
        image,
      };

      d().updateActiveBoard((board) => {
        const normalized = normalizeZOrders(board.notes);
        return {
          ...board,
          notes: [...normalized, { ...newNote, zOrder: normalized.length + 1 }],
        };
      });

      d().ensureNotesVisible([newNote]);
      d().setSelectedNoteIds(new Set([id]));
      d().setEditingNoteId(null);
      d().focusNoteDom(id);
      window.requestAnimationFrame(() => {
        d().engineRef.current?.tossInNote(id);
        d().wakeLoop();
      });
      seledaAudio.playSnap(0.7);
      d().announce("Added image paper note");
      toast("Added image note");
    };

    const tidyNoteIds = (targetIds: ReadonlySet<string>, mode: TidyMode, label: string) => {
      if (d().isPreviewModeRef.current) return;
      const board = d().activeBoardRef.current;
      const liveEngine = d().engineRef.current;
      const targets = board.notes
        .filter((n) => targetIds.has(n.id))
        .map((n) => {
          const b = liveEngine?.bodies.get(n.id);
          return b ? { ...n, x: b.x, y: b.y, width: b.w } : n;
        });
      if (targets.length < 2) return;

      const placements = computeTidyLayout(targets, d().measuredHeightsRef.current, mode);
      if (placements.length === 0) return;

      seledaAudio.unlock();
      d().pushUndoSnapshot();
      const byId = new Map(placements.map((p) => [p.id, p]));
      d().updateActiveBoard((b) => ({
        ...b,
        notes: b.notes.map((n) => {
          const p = byId.get(n.id);
          return p ? { ...n, x: p.x, y: p.y, angle: p.angle } : n;
        }),
      }));
      d().engineRef.current?.glideNotesTo(placements);
      d().wakeLoop();
      seledaAudio.playSnap(0.75);
      d().announce(`Tidied ${targets.length} notes`);
      toastWithUndo(label, board.id);
    };

    const handleStartEdit = (noteId: string) => {
      editSessionSnapshotPushedRef.current = null;
      d().setSelectedNoteIds(new Set([noteId]));
      d().setEditingNoteId(noteId);
    };

    const handleChangeText = (noteId: string, nextText: string) => {
      if (editSessionSnapshotPushedRef.current !== noteId) {
        d().pushUndoSnapshot();
        editSessionSnapshotPushedRef.current =
          d().editingNoteIdRef.current === noteId ? noteId : null;
      }
      const trimmedText = nextText.slice(0, NOTE_TEXT_MAX_LENGTH);
      const wantsDiagramWidth = noteHasPeleDiagram(trimmedText);
      if (wantsDiagramWidth) preloadPele();
      mapNotes((n) =>
        n.id === noteId
          ? {
              ...n,
              text: trimmedText,
              width: wantsDiagramWidth && n.width <= 260 ? DIAGRAM_DEFAULT_WIDTH : n.width,
              flickCue: false,
            }
          : n,
      );
    };

    const deleteNotesById = (idsToDelete: Set<string>) => {
      if (idsToDelete.size === 0) return;
      const board = d().activeBoardRef.current;
      const existingCount = board.notes.filter((n) => idsToDelete.has(n.id)).length;
      if (existingCount === 0) return;

      d().pushUndoSnapshot();
      d().updateActiveBoard((current) => {
        const remaining = current.notes.filter((n) => !idsToDelete.has(n.id));
        const nextClusters = { ...current.clusters };
        const counts = new Map<string, number>();
        for (const n of remaining) {
          if (n.clusterId) counts.set(n.clusterId, (counts.get(n.clusterId) ?? 0) + 1);
        }
        const dissolved = new Set<string>();
        for (const cid of Object.keys(nextClusters)) {
          if ((counts.get(cid) ?? 0) < 2) {
            delete nextClusters[cid];
            dissolved.add(cid);
          }
        }
        return {
          ...current,
          notes: remaining.map((n) =>
            n.clusterId && dissolved.has(n.clusterId) ? { ...n, clusterId: null } : n,
          ),
          clusters: nextClusters,
          connectors: (current.connectors ?? []).filter(
            (c) => !idsToDelete.has(c.fromId) && !idsToDelete.has(c.toId),
          ),
        };
      });

      d().setSelectedNoteIds((prev) => {
        const next = new Set(prev);
        for (const id of idsToDelete) next.delete(id);
        return next;
      });
      if (d().editingNoteIdRef.current && idsToDelete.has(d().editingNoteIdRef.current!)) {
        d().setEditingNoteId(null);
      }
      toastWithUndo(existingCount === 1 ? "Note removed" : `${existingCount} notes removed`, board.id);
    };

    const createConnectorBetween = (fromId: string, toId: string) => {
      if (fromId === toId) return;
      const existing = (d().activeBoardRef.current.connectors ?? []).find(
        (c) => c.fromId === fromId && c.toId === toId,
      );
      if (existing) {
        d().setSelectedConnectorId(existing.id);
        return;
      }
      d().pushUndoSnapshot();
      const conn: Connector = { id: createId("conn"), fromId, toId, color: "ink" };
      d().updateActiveBoard((b) => ({ ...b, connectors: [...(b.connectors ?? []), conn] }));
      d().setSelectedConnectorId(conn.id);
      seledaAudio.playSnap(0.75);
      d().announce("Connected notes with elastic ink arrow");
    };

    return {
      createNoteAt,
      handleSplitNoteIntoSheets,
      handleCreateImageNote,
      handleBatchTidy: (mode: TidyMode) => {
        const ids = d().selectedIdsRef.current;
        if (ids.size < 2) return;
        const label =
          mode === "row"
            ? `Aligned ${ids.size} notes in a row`
            : mode === "column"
              ? `Aligned ${ids.size} notes in a column`
              : `Tidied ${ids.size} notes into a grid`;
        tidyNoteIds(ids, mode, label);
      },
      handleTidyCluster: (clusterId: string) => {
        const ids = new Set(
          d().activeBoardRef.current.notes
            .filter((n) => n.clusterId === clusterId)
            .map((n) => n.id),
        );
        tidyNoteIds(ids, "grid", `Tidied ${ids.size} cluster notes`);
      },
      handleAddNoteAtCenter: () => {
        const cam = d().cameraRef.current;
        const origin = findCollisionFreeOrigin(
          236,
          130,
          -cam.x / cam.zoom,
          -cam.y / cam.zoom,
          d().getExistingNoteRects(),
        );
        createNoteAt(origin.x + 118, origin.y + 56);
      },
      bringNoteToFront: (noteId: string) => {
        d().updateActiveBoard((board) => {
          let maxZ = 0;
          let target: Note | undefined;
          for (const n of board.notes) {
            if (n.zOrder > maxZ) maxZ = n.zOrder;
            if (n.id === noteId) target = n;
          }
          if (!target || target.zOrder === maxZ) return board;
          const updated = board.notes.map((n) => (n.id === noteId ? { ...n, zOrder: maxZ + 1 } : n));
          return { ...board, notes: maxZ > 10000 ? normalizeZOrders(updated) : updated };
        });
      },
      handleSelectSingleNote: (noteId: string) =>
        d().setSelectedNoteIds((prev) => (prev.size === 1 && prev.has(noteId) ? prev : new Set([noteId]))),
      handleStartEdit,
      handleStopEdit: (noteId: string) => {
        editSessionSnapshotPushedRef.current = null;
        d().setEditingNoteId((prev) => (prev === noteId ? null : prev));
      },
      handleChangeText,
      handleChangeTone: (noteId: string, tone: PaperTone) => {
        lastToneRef.current = tone;
        d().pushUndoSnapshot();
        mapNotes((n) => (n.id === noteId ? { ...n, tone } : n));
      },
      handleBatchTone: (tone: PaperTone) => {
        const ids = d().selectedIdsRef.current;
        if (ids.size === 0) return;
        lastToneRef.current = tone;
        d().pushUndoSnapshot();
        mapNotes((n) => (ids.has(n.id) ? { ...n, tone } : n));
      },
      handleTogglePin: (noteId: string) => {
        seledaAudio.unlock();
        const target = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!target) return;
        const nextPinned = !target.pinned;
        d().pushUndoSnapshot();
        mapNotes((n) => (n.id === noteId ? { ...n, pinned: nextPinned } : n));
        seledaAudio.playPin(nextPinned);
        d().announce(nextPinned ? "Note pinned" : "Note unpinned");
      },
      handleBatchTogglePin: () => {
        const ids = d().selectedIdsRef.current;
        if (ids.size === 0) return;
        seledaAudio.unlock();
        const nextPinned = d().activeBoardRef.current.notes.some((n) => ids.has(n.id) && !n.pinned);
        d().pushUndoSnapshot();
        mapNotes((n) => (ids.has(n.id) ? { ...n, pinned: nextPinned } : n));
        seledaAudio.playPin(nextPinned);
        toast(nextPinned ? `Pinned ${ids.size} notes` : `Unpinned ${ids.size} notes`);
      },
      handlePeel: (noteId: string) => {
        seledaAudio.unlock();
        d().pushUndoSnapshot();
        d().engineRef.current?.peelNote(noteId);
        d().wakeLoop();
      },
      handleDuplicate: (noteId: string) => {
        const source = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!source) return;
        d().pushUndoSnapshot();
        const body = d().engineRef.current?.bodies.get(noteId);
        const id = createId("n");
        d().updateActiveBoard((board) => {
          const normalized = normalizeZOrders(board.notes);
          return {
            ...board,
            notes: [
              ...normalized,
              {
                ...source,
                id,
                x: Math.round((body?.x ?? source.x) + 28),
                y: Math.round((body?.y ?? source.y) + 28),
                angle: randomOrganicAngle(),
                pinned: false,
                clusterId: null,
                zOrder: normalized.length + 1,
                createdAt: Date.now(),
                flickCue: false,
              },
            ],
          };
        });
        d().setSelectedNoteIds(new Set([id]));
        d().focusNoteDom(id);
        window.requestAnimationFrame(() => {
          d().engineRef.current?.tossInNote(id);
          d().wakeLoop();
        });
      },
      handleUndo,
      handleRedo,
      deleteNotesById,
      handleDeleteNote: (noteId: string) => {
        const sel = d().selectedIdsRef.current;
        deleteNotesById(sel.size > 1 && sel.has(noteId) ? new Set(sel) : new Set([noteId]));
      },
      handleNudge: (noteId: string, dx: number, dy: number) => {
        seledaAudio.unlock();
        d().pushUndoSnapshot();
        const sel = d().selectedIdsRef.current;
        d().engineRef.current?.nudgeNotes(
          sel.size > 1 && sel.has(noteId) ? Array.from(sel) : [noteId],
          dx,
          dy,
        );
        d().wakeLoop();
      },
      handleChangeClusterLabel: (clusterId: string, nextLabel: string) => {
        d().pushUndoSnapshot();
        d().updateActiveBoard((b) => ({
          ...b,
          clusters: {
            ...b.clusters,
            [clusterId]: { ...(b.clusters[clusterId] ?? { id: clusterId, label: "" }), label: nextLabel },
          },
        }));
      },
      handleToggleCollapseCluster: (clusterId: string) => {
        seledaAudio.unlock();
        d().pushUndoSnapshot();
        let nowCollapsed = false;
        d().updateActiveBoard((b) => {
          const cur = b.clusters[clusterId] ?? { id: clusterId, label: "" };
          nowCollapsed = !cur.collapsed;
          return { ...b, clusters: { ...b.clusters, [clusterId]: { ...cur, collapsed: nowCollapsed } } };
        });
        seledaAudio.playSnap(0.65);
        d().setEditingNoteId(null);
        d().announce(nowCollapsed ? "Collapsed cluster into paper stack" : "Fanned out cluster stack");
      },
      handleInsertChecklistForNote: (noteId: string) => {
        const note = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!note) return;
        const prefix = !note.text.length || note.text.endsWith("\n") ? "- [ ] " : "\n- [ ] ";
        handleChangeText(noteId, `${note.text}${prefix}`);
        if (d().editingNoteIdRef.current !== noteId) handleStartEdit(noteId);
      },
      handleInsertDiagramForNote: (noteId: string) => {
        preloadPele();
        const note = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!note) return;
        const snippet = "```mermaid\nflowchart LR\n  A[Start] --> B[Next]\n```";
        handleChangeText(noteId, note.text.trim() ? `${note.text}\n\n${snippet}` : snippet);
        if (d().editingNoteIdRef.current !== noteId) handleStartEdit(noteId);
      },
      handleKeyboardResize: (noteId: string, deltaPx: number) => {
        const note = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!note) return;
        const nextWidth = Math.round(
          Math.max(NOTE_MIN_WIDTH, Math.min(NOTE_MAX_WIDTH, note.width + deltaPx)),
        );
        if (nextWidth === note.width) return;
        d().pushUndoSnapshot();
        const body = d().engineRef.current?.bodies.get(noteId);
        if (body) body.w = nextWidth;
        mapNotes((n) => (n.id === noteId ? { ...n, width: nextWidth } : n));
        d().announce(`Resized note width to ${nextWidth} pixels`);
      },
      handleKeyboardResizeHeight: (noteId: string, deltaPx: number) => {
        const note = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!note) return;
        const body = d().engineRef.current?.bodies.get(noteId);
        const curH = Math.round(
          note.height ?? body?.h ?? getNoteHeight(noteId, d().measuredHeightsRef.current),
        );
        const nextHeight = Math.round(
          Math.max(NOTE_MIN_HEIGHT, Math.min(NOTE_MAX_HEIGHT, curH + deltaPx)),
        );
        if (nextHeight === note.height) return;
        d().pushUndoSnapshot();
        if (body) body.h = nextHeight;
        d().measuredHeightsRef.current.set(noteId, nextHeight);
        mapNotes((n) => (n.id === noteId ? { ...n, height: nextHeight } : n));
        d().renderFrameToDom(false);
        d().announce(`Resized note height to ${nextHeight} pixels`);
      },
      handleResetNoteHeight: (noteId: string) => {
        const note = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!note || note.height === undefined) return;
        d().pushUndoSnapshot();
        mapNotes((n) => {
          if (n.id !== noteId) return n;
          const { height: _removed, ...rest } = n;
          return rest;
        });
        d().renderFrameToDom(false);
        d().announce("Reset note height to auto-fit");
        toast("Reset note height to auto-fit");
      },
      handleFormatNote: (noteId: string, action: MarkdownFormatAction) => {
        const note = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!note) return;
        const activeEl =
          typeof document !== "undefined" ? document.activeElement : null;
        const ta =
          activeEl instanceof HTMLTextAreaElement &&
          activeEl.closest(`[data-note-id="${noteId}"]`)
            ? activeEl
            : null;
        const start = ta ? ta.selectionStart : note.text.length;
        const end = ta ? ta.selectionEnd : note.text.length;
        const formatted = applyMarkdownFormat(note.text, start, end, action);
        handleChangeText(noteId, formatted.value);
        if (d().editingNoteIdRef.current !== noteId) {
          handleStartEdit(noteId);
        }
        window.requestAnimationFrame(() => {
          const targetTa =
            ta ??
            (document.querySelector(
              `[data-note-id="${noteId}"] textarea.seleda-note-textarea`,
            ) as HTMLTextAreaElement | null);
          if (targetTa) {
            targetTa.focus();
            targetTa.selectionStart = formatted.selectionStart;
            targetTa.selectionEnd = formatted.selectionEnd;
          }
        });
      },
      createConnectorBetween,
      handleKeyboardConnect: (noteId: string) => {
        const fromId = d().pendingConnectFromIdRef.current;
        if (!fromId) {
          d().setPendingConnectFromId(noteId);
          d().announce(
            "Link mode started. Select or press Enter on another note to connect, or press Escape to cancel.",
          );
        } else if (fromId === noteId) {
          d().setPendingConnectFromId(null);
          d().announce("Cancelled note linking");
        } else {
          createConnectorBetween(fromId, noteId);
          d().setPendingConnectFromId(null);
        }
      },
      handleInsertTemplate: (templateId: TemplateId) => {
        if (templateId === "flowchart" || templateId === "sequence" || templateId === "mindmap") {
          preloadPele();
        }
        seledaAudio.unlock();
        d().pushUndoSnapshot();
        const cam = d().cameraRef.current;
        const obstacles = d().getExistingNoteRects();
        let createdIds: string[] = [];
        let editId: string | null = null;
        let spawnedNotes: Note[] = [];

        d().updateActiveBoard((board) => {
          const maxZ = board.notes.reduce((m, n) => Math.max(m, n.zOrder), 0);
          const tpl = instantiateTemplate(
            templateId,
            -cam.x / cam.zoom,
            -cam.y / cam.zoom,
            maxZ + 1,
            obstacles,
          );
          createdIds = tpl.notes.map((n) => n.id);
          editId = tpl.autoEditId;
          spawnedNotes = tpl.notes;
          return {
            ...board,
            notes: [...board.notes, ...tpl.notes],
            clusters: { ...board.clusters, ...tpl.clusters },
          };
        });

        d().setInkMode("off");
        d().setPendingConnectFromId(null);
        if (createdIds.length > 0) {
          d().ensureNotesVisible(spawnedNotes);
          d().setSelectedNoteIds(new Set([createdIds[0]]));
          d().setEditingNoteId(editId);
          window.requestAnimationFrame(() => {
            for (const id of createdIds) d().engineRef.current?.tossInNote(id);
            d().wakeLoop();
          });
        }
        seledaAudio.playSnap(0.7);
      },
      handleUpdateConnectorLabel: (connectorId: string, label: string) => {
        d().pushUndoSnapshot();
        d().updateActiveBoard((b) => ({
          ...b,
          connectors: (b.connectors ?? []).map((c) =>
            c.id === connectorId ? { ...c, label: label || undefined } : c,
          ),
        }));
      },
      handleToggleConnectorColor: (connectorId: string) => {
        d().pushUndoSnapshot();
        d().updateActiveBoard((b) => ({
          ...b,
          connectors: (b.connectors ?? []).map((c) =>
            c.id === connectorId ? { ...c, color: c.color === "accent" ? "ink" : "accent" } : c,
          ),
        }));
      },
      handleDeleteConnector: (connectorId: string) => {
        d().pushUndoSnapshot();
        d().updateActiveBoard((b) => ({
          ...b,
          connectors: (b.connectors ?? []).filter((c) => c.id !== connectorId),
        }));
        d().setSelectedConnectorId((prev) => (prev === connectorId ? null : prev));
        toast("Link removed");
      },
      handleClearInk: () => {
        const board = d().activeBoardRef.current;
        if ((board.strokes?.length ?? 0) === 0) return;
        d().pushUndoSnapshot();
        d().updateActiveBoard((b) => ({ ...b, strokes: [] }));
        toastWithUndo("Cleared desk ink", board.id);
      },
      handleGroupByColor: () => {
        seledaAudio.unlock();
        const board = d().activeBoardRef.current;
        if (board.notes.length === 0) return;
        const cam = d().cameraRef.current;
        const prevSnapshot = { ...board };
        const movedCount =
          d().engineRef.current?.groupByTone(
            { x: -cam.x / cam.zoom, y: -cam.y / cam.zoom },
            board.clusters,
          ) ?? 0;
        if (movedCount === 0) {
          toast("No loose same-color notes to group");
          d().announce("No loose same-color notes to group");
          return;
        }
        d().pushUndoSnapshot(prevSnapshot);
        d().updateActiveBoard((b) => checkStarterLine(b, "Press G to group by color"));
        d().setEditingNoteId(null);
        d().wakeLoop();
        d().announce(`Grouped ${movedCount} loose notes by paper color`);
        toastWithUndo("Grouped loose notes by color", board.id);
      },
      handleToggleTheme: () => {
        const next = toggleThemeScheme();
        d().themeRef.current = next;
        d().setResolvedTheme(next);
        d().renderFrameToDom(true);
      },
      handleToggleMute: () => {
        seledaAudio.unlock();
        const nextMuted = seledaAudio.toggleMute();
        d().setMuted(nextMuted);
        toast(nextMuted ? "Sound muted" : "Paper & magnet sound on");
      },
      handleJumpToNote: (noteId: string, boardId?: string) => {
        const focusTargetOnActiveBoard = (targetBoard: Board) => {
          const note = targetBoard.notes.find((n) => n.id === noteId);
          if (!note) return;
          const body = d().engineRef.current?.bodies.get(noteId);
          const nx = body ? body.x : note.x;
          const ny = body ? body.y : note.y;
          const nh = body ? body.h : getNoteHeight(noteId, d().measuredHeightsRef.current);
          const nextZoom = Math.max(0.9, Math.min(1.25, d().cameraRef.current.zoom));
          d().setCamera({
            x: -(nx + note.width * 0.5) * nextZoom,
            y: -(ny + nh * 0.5) * nextZoom,
            zoom: nextZoom,
          });
          d().setSelectedNoteIds(new Set([noteId]));
          d().setEditingNoteId(null);
          d().focusNoteDom(noteId);
        };

        if (boardId && boardId !== d().activeBoardRef.current.id) {
          const targetBoard = d().storeRef.current.boards.find((b) => b.id === boardId);
          if (!targetBoard) return;
          d().onSelectBoard(boardId);
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => focusTargetOnActiveBoard(targetBoard));
          });
          return;
        }
        focusTargetOnActiveBoard(d().activeBoardRef.current);
      },
      handleShareLink: async () => {
        try {
          const { url, tooLong } = await encodeBoardToShareUrl(d().getLiveActiveBoard());
          let copied = false;

          if (navigator.clipboard?.writeText) {
            try {
              await navigator.clipboard.writeText(url);
              copied = true;
            } catch {
              // Fallback below when async clipboard permission/activation is rejected (e.g. Safari)
            }
          }

          if (!copied && typeof document !== "undefined") {
            try {
              const ta = document.createElement("textarea");
              ta.value = url;
              ta.setAttribute("readonly", "");
              ta.style.position = "fixed";
              ta.style.opacity = "0";
              ta.style.pointerEvents = "none";
              document.body.appendChild(ta);
              ta.select();
              copied = document.execCommand("copy");
              ta.remove();
            } catch {
              copied = false;
            }
          }

          if (copied) {
            toast(
              tooLong
                ? "Share link copied (large board — JSON export recommended)"
                : "Compressed share link copied to clipboard",
            );
          } else {
            window.location.hash = url.slice(url.indexOf("#"));
            toast("Share URL updated in address bar");
          }
        } catch {
          toast("Could not generate share link");
        }
      },
      handleExportPng: async () => {
        const { exportBoardPng } = await import("../lib/seleda/export");
        const result = await exportBoardPng(
          d().getLiveActiveBoard(),
          d().measuredHeightsRef.current,
          d().themeRef.current === "dark",
        );
        if (result.ok) {
          const scaleLabel =
            Math.abs(result.scale - Math.round(result.scale)) < 0.05
              ? `${Math.round(result.scale)}×`
              : `${result.scale.toFixed(1)}×`;
          toast(`Exported ${scaleLabel} PNG snapshot`);
        } else {
          toast("Could not export PNG snapshot");
        }
      },
      handleExportMarkdown: () => {
        exportBoardMarkdown(d().getLiveActiveBoard());
        toast("Exported board Markdown");
      },
      handleExportJson: async () => {
        await exportBoardJson(d().getLiveActiveBoard());
        toast("Exported board JSON");
      },
      handleExportWorkspaceBackup: async () => {
        const current = d().storeRef.current;
        const live = d().getLiveActiveBoard();
        const merged: WorkspaceStore = d().isPreviewModeRef.current
          ? current
          : { ...current, boards: current.boards.map((b) => (b.id === live.id ? live : b)) };
        await exportWorkspaceBackupJson(merged);
        toast(`Exported backup of all ${merged.boards.length} boards`);
      },
    };
  }, []);
}
