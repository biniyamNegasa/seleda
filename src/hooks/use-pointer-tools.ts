"use client";

import * as React from "react";
import type { InkToolMode } from "../components/hud-bar";
import { pointHitsStroke, type ConnectPreview } from "../lib/wereqet/air-renderer";
import { wereqetAudio } from "../lib/wereqet/audio";
import { getNoteHeight, simplifyStrokePoints } from "../lib/wereqet/board-geometry";
import type { PaperPhysicsEngine } from "../lib/wereqet/physics";
import {
  createId,
  NOTE_MAX_HEIGHT,
  NOTE_MAX_WIDTH,
  NOTE_MIN_HEIGHT,
  NOTE_MIN_WIDTH,
  type Board,
  type Camera,
  type InkColor,
  type InkStroke,
} from "../lib/wereqet/types";
import { MAX_ZOOM, MIN_ZOOM } from "./use-camera";

export type ResizeAxis = "width" | "height" | "corner";

export interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

type PointerState =
  | { kind: "none" }
  | { kind: "note-pending"; pointerId: number; noteId: string; startClientX: number; startClientY: number; altKey: boolean }
  | { kind: "note-dragging"; pointerId: number; noteId: string }
  | { kind: "pan"; pointerId: number; startClientX: number; startClientY: number; startCamX: number; startCamY: number }
  | { kind: "marquee"; pointerId: number; startClientX: number; startClientY: number; additive: boolean }
  | {
      kind: "resize";
      pointerId: number;
      noteId: string;
      axis: ResizeAxis;
      startClientX: number;
      startClientY: number;
      startWidth: number;
      startHeight: number;
    }
  | { kind: "connect"; pointerId: number; fromId: string }
  | { kind: "ink-draw"; pointerId: number }
  | { kind: "ink-erase"; pointerId: number; pushedUndo: boolean };

export interface PointerToolsDeps {
  deskRef: React.RefObject<HTMLDivElement | null>;
  gridRef: React.RefObject<HTMLDivElement | null>;
  activeBoardRef: React.RefObject<Board>;
  engineRef: React.RefObject<PaperPhysicsEngine | null>;
  cameraRef: React.RefObject<Camera>;
  measuredHeightsRef: React.RefObject<Map<string, number>>;
  selectedIdsRef: React.RefObject<Set<string>>;
  editingNoteIdRef: React.RefObject<string | null>;
  pendingConnectFromIdRef: React.RefObject<string | null>;
  inkModeRef: React.RefObject<InkToolMode>;
  inkColorRef: React.RefObject<InkColor>;
  collapsedLeadRef: React.RefObject<Map<string, string>>;
  connectPreviewRef: React.RefObject<ConnectPreview | null>;
  activeStrokeRef: React.RefObject<InkStroke | null>;
  screenToWorld: (clientX: number, clientY: number) => { x: number; y: number };
  setCamera: (next: Camera) => void;
  pushUndoSnapshot: () => void;
  updateActiveBoard: (updater: (board: Board) => Board) => void;
  renderFrameToDom: (forceAll?: boolean) => void;
  wakeLoop: () => void;
  bringNoteToFront: (noteId: string) => void;
  createConnectorBetween: (fromId: string, toId: string) => void;
  createNoteAt: (worldX: number, worldY: number) => void;
  setSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setSelectedConnectorId: React.Dispatch<React.SetStateAction<string | null>>;
  setEditingNoteId: React.Dispatch<React.SetStateAction<string | null>>;
  setPendingConnectFromId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function usePointerTools(deps: PointerToolsDeps) {
  const depsRef = React.useRef(deps);
  depsRef.current = deps;

  const [draggingNoteId, setDraggingNoteId] = React.useState<string | null>(null);
  const [connectTargetId, setConnectTargetId] = React.useState<string | null>(null);
  const [isPanning, setIsPanning] = React.useState(false);
  const [marqueeRect, setMarqueeRect] = React.useState<MarqueeRect | null>(null);

  const activeTouchesRef = React.useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = React.useRef<{ dist: number; midX: number; midY: number; startCam: Camera } | null>(null);
  const pointerStateRef = React.useRef<PointerState>({ kind: "none" });

  const handlers = React.useMemo(() => {
    const d = () => depsRef.current;

    const eraseAtPoint = (clientX: number, clientY: number, pushedUndo: boolean): boolean => {
      const w = d().screenToWorld(clientX, clientY);
      const radius = 18 / d().cameraRef.current.zoom;
      const strokes = d().activeBoardRef.current.strokes ?? [];
      if (!strokes.some((s) => pointHitsStroke(w.x, w.y, s, radius))) return pushedUndo;
      if (!pushedUndo) d().pushUndoSnapshot();
      d().updateActiveBoard((b) => ({
        ...b,
        strokes: (b.strokes ?? []).filter((s) => !pointHitsStroke(w.x, w.y, s, radius)),
      }));
      return true;
    };

    return {
      handleStartResize: (
        noteId: string,
        e: React.PointerEvent<HTMLElement>,
        axis: ResizeAxis = "width",
      ) => {
        if (e.button !== 0) return;
        const note = d().activeBoardRef.current.notes.find((n) => n.id === noteId);
        if (!note) return;
        const body = d().engineRef.current?.bodies.get(noteId);
        const startHeight = Math.round(
          note.height ?? body?.h ?? getNoteHeight(noteId, d().measuredHeightsRef.current),
        );
        d().pushUndoSnapshot();
        d().setSelectedNoteIds(new Set([noteId]));
        pointerStateRef.current = {
          kind: "resize",
          pointerId: e.pointerId,
          noteId,
          axis,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startWidth: note.width,
          startHeight,
        };
        d().deskRef.current?.setPointerCapture(e.pointerId);
      },

      handleStartConnect: (fromId: string, e: React.PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        wereqetAudio.unlock();
        const w = d().screenToWorld(e.clientX, e.clientY);
        d().connectPreviewRef.current = { fromId, toX: w.x, toY: w.y, snapToId: null };
        pointerStateRef.current = { kind: "connect", pointerId: e.pointerId, fromId };
        d().setSelectedConnectorId(null);
        d().deskRef.current?.setPointerCapture(e.pointerId);
        d().renderFrameToDom(false);
      },

      handleNotePointerDown: (noteId: string, e: React.PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        wereqetAudio.unlock();

        if (d().pendingConnectFromIdRef.current) {
          const fromId = d().pendingConnectFromIdRef.current!;
          d().setPendingConnectFromId(null);
          if (fromId !== noteId) {
            d().createConnectorBetween(fromId, noteId);
            return;
          }
        }

        if (e.shiftKey) {
          d().setSelectedNoteIds((prev) => {
            const next = new Set(prev);
            if (next.has(noteId)) next.delete(noteId);
            else next.add(noteId);
            return next;
          });
          return;
        }

        if (!d().selectedIdsRef.current.has(noteId)) d().setSelectedNoteIds(new Set([noteId]));
        if (d().editingNoteIdRef.current && d().editingNoteIdRef.current !== noteId) {
          d().setEditingNoteId(null);
        }
        d().bringNoteToFront(noteId);

        pointerStateRef.current = {
          kind: "note-pending",
          pointerId: e.pointerId,
          noteId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          altKey: e.altKey,
        };
      },

      handleDeskPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === "touch") {
          activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (activeTouchesRef.current.size === 2) {
            const pts = Array.from(activeTouchesRef.current.values());
            pinchStateRef.current = {
              dist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
              midX: (pts[0].x + pts[1].x) * 0.5,
              midY: (pts[0].y + pts[1].y) * 0.5,
              startCam: { ...d().cameraRef.current },
            };
            pointerStateRef.current = { kind: "none" };
            setIsPanning(false);
            return;
          }
        }

        if (e.button !== 0 && e.button !== 1) return;
        wereqetAudio.unlock();
        d().setSelectedConnectorId(null);
        if (!e.shiftKey && !e.metaKey && !e.ctrlKey) d().setSelectedNoteIds(new Set());
        d().setEditingNoteId(null);

        if (e.button === 0 && !e.metaKey && !e.ctrlKey) {
          if (d().inkModeRef.current === "pen") {
            const w = d().screenToWorld(e.clientX, e.clientY);
            d().activeStrokeRef.current = {
              id: createId("stroke"),
              color: d().inkColorRef.current,
              width: 2.6,
              points: [[w.x, w.y]],
            };
            pointerStateRef.current = { kind: "ink-draw", pointerId: e.pointerId };
            d().deskRef.current?.setPointerCapture(e.pointerId);
            d().renderFrameToDom(false);
            return;
          }
          if (d().inkModeRef.current === "eraser") {
            const pushedUndo = eraseAtPoint(e.clientX, e.clientY, false);
            pointerStateRef.current = { kind: "ink-erase", pointerId: e.pointerId, pushedUndo };
            d().deskRef.current?.setPointerCapture(e.pointerId);
            return;
          }
        }

        if ((e.metaKey || e.ctrlKey) && e.button === 0) {
          pointerStateRef.current = {
            kind: "marquee",
            pointerId: e.pointerId,
            startClientX: e.clientX,
            startClientY: e.clientY,
            additive: e.shiftKey,
          };
          d().deskRef.current?.setPointerCapture(e.pointerId);
          return;
        }

        pointerStateRef.current = {
          kind: "pan",
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startCamX: d().cameraRef.current.x,
          startCamY: d().cameraRef.current.y,
        };
      },

      handleDeskPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === "touch" && activeTouchesRef.current.has(e.pointerId)) {
          activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const pinch = pinchStateRef.current;
          if (pinch && activeTouchesRef.current.size === 2) {
            const desk = d().deskRef.current;
            if (!desk) return;
            const pts = Array.from(activeTouchesRef.current.values());
            const newDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
            const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinch.startCam.zoom * (newDist / pinch.dist)));
            const rect = desk.getBoundingClientRect();
            const startPx = pinch.midX - rect.left - rect.width * 0.5;
            const startPy = pinch.midY - rect.top - rect.height * 0.5;
            const curPx = (pts[0].x + pts[1].x) * 0.5 - rect.left - rect.width * 0.5;
            const curPy = (pts[0].y + pts[1].y) * 0.5 - rect.top - rect.height * 0.5;
            d().setCamera({
              x: curPx - ((startPx - pinch.startCam.x) / pinch.startCam.zoom) * nextZoom,
              y: curPy - ((startPy - pinch.startCam.y) / pinch.startCam.zoom) * nextZoom,
              zoom: nextZoom,
            });
            return;
          }
        }

        const state = pointerStateRef.current;
        if (state.kind === "none" || state.pointerId !== e.pointerId) return;

        if (state.kind === "note-pending") {
          if (Math.hypot(e.clientX - state.startClientX, e.clientY - state.startClientY) > 4) {
            d().pushUndoSnapshot();
            const w = d().screenToWorld(e.clientX, e.clientY);
            d().engineRef.current?.startDrag(
              state.noteId,
              w.x,
              w.y,
              state.altKey || e.altKey,
              d().selectedIdsRef.current,
            );
            pointerStateRef.current = { kind: "note-dragging", pointerId: e.pointerId, noteId: state.noteId };
            d().deskRef.current?.setPointerCapture(e.pointerId);
            setDraggingNoteId(state.noteId);
            d().wakeLoop();
          }
        } else if (state.kind === "note-dragging") {
          const w = d().screenToWorld(e.clientX, e.clientY);
          d().engineRef.current?.moveDrag(w.x, w.y);
          d().wakeLoop();
        } else if (state.kind === "pan") {
          const dx = e.clientX - state.startClientX;
          const dy = e.clientY - state.startClientY;
          if (Math.hypot(dx, dy) > 3) {
            if (!d().deskRef.current?.hasPointerCapture(e.pointerId)) {
              d().deskRef.current?.setPointerCapture(e.pointerId);
              setIsPanning(true);
            }
            d().setCamera({ x: state.startCamX + dx, y: state.startCamY + dy, zoom: d().cameraRef.current.zoom });
          }
        } else if (state.kind === "resize") {
          const zoom = d().cameraRef.current.zoom;
          const wantsW = state.axis === "width" || state.axis === "corner";
          const wantsH = state.axis === "height" || state.axis === "corner";
          const nextWidth = wantsW
            ? Math.round(
                Math.max(
                  NOTE_MIN_WIDTH,
                  Math.min(NOTE_MAX_WIDTH, state.startWidth + (e.clientX - state.startClientX) / zoom),
                ),
              )
            : undefined;
          const nextHeight = wantsH
            ? Math.round(
                Math.max(
                  NOTE_MIN_HEIGHT,
                  Math.min(NOTE_MAX_HEIGHT, state.startHeight + (e.clientY - state.startClientY) / zoom),
                ),
              )
            : undefined;

          const body = d().engineRef.current?.bodies.get(state.noteId);
          if (body) {
            if (nextWidth !== undefined) body.w = nextWidth;
            if (nextHeight !== undefined) body.h = nextHeight;
          }
          if (nextHeight !== undefined) {
            d().measuredHeightsRef.current.set(state.noteId, nextHeight);
          }

          d().updateActiveBoard((b) => {
            let changed = false;
            const nextNotes = b.notes.map((n) => {
              if (n.id !== state.noteId) return n;
              const wChanged = nextWidth !== undefined && n.width !== nextWidth;
              const hChanged = nextHeight !== undefined && n.height !== nextHeight;
              if (!wChanged && !hChanged) return n;
              changed = true;
              return {
                ...n,
                ...(wChanged ? { width: nextWidth } : {}),
                ...(hChanged ? { height: nextHeight } : {}),
              };
            });
            return changed ? { ...b, notes: nextNotes } : b;
          });
          d().renderFrameToDom(false);
        } else if (state.kind === "connect") {
          const w = d().screenToWorld(e.clientX, e.clientY);
          const engine = d().engineRef.current;
          let snapId: string | null = null;
          if (engine) {
            let bestZ = -Infinity;
            for (const note of d().activeBoardRef.current.notes) {
              if (note.id === state.fromId) continue;
              const lead = d().collapsedLeadRef.current.get(note.id);
              if (lead && lead !== note.id) continue;
              const body = engine.bodies.get(note.id);
              if (
                body &&
                w.x >= body.x - 10 &&
                w.x <= body.x + body.w + 10 &&
                w.y >= body.y - 10 &&
                w.y <= body.y + body.h + 10 &&
                note.zOrder > bestZ
              ) {
                bestZ = note.zOrder;
                snapId = note.id;
              }
            }
          }
          d().connectPreviewRef.current = { fromId: state.fromId, toX: w.x, toY: w.y, snapToId: snapId };
          setConnectTargetId((prev) => (prev === snapId ? prev : snapId));
          d().renderFrameToDom(false);
        } else if (state.kind === "ink-draw") {
          const stroke = d().activeStrokeRef.current;
          if (stroke) {
            const w = d().screenToWorld(e.clientX, e.clientY);
            const last = stroke.points[stroke.points.length - 1];
            if (!last || Math.hypot(w.x - last[0], w.y - last[1]) >= 2.4 / d().cameraRef.current.zoom) {
              stroke.points.push([w.x, w.y]);
              d().renderFrameToDom(false);
            }
          }
        } else if (state.kind === "ink-erase") {
          state.pushedUndo = eraseAtPoint(e.clientX, e.clientY, state.pushedUndo);
        } else if (state.kind === "marquee") {
          const desk = d().deskRef.current;
          if (!desk) return;
          const rect = desk.getBoundingClientRect();
          setMarqueeRect({
            left: Math.min(state.startClientX, e.clientX) - rect.left,
            top: Math.min(state.startClientY, e.clientY) - rect.top,
            width: Math.abs(e.clientX - state.startClientX),
            height: Math.abs(e.clientY - state.startClientY),
          });
        }
      },

      finishPointerInteraction: (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === "touch") {
          activeTouchesRef.current.delete(e.pointerId);
          if (activeTouchesRef.current.size < 2) pinchStateRef.current = null;
        }
        const state = pointerStateRef.current;
        if (state.kind === "none" || state.pointerId !== e.pointerId) return;
        if (d().deskRef.current?.hasPointerCapture(e.pointerId)) {
          d().deskRef.current?.releasePointerCapture(e.pointerId);
        }

        if (state.kind === "note-dragging") {
          d().engineRef.current?.endDrag();
          setDraggingNoteId(null);
          d().wakeLoop();
        } else if (state.kind === "pan") {
          setIsPanning(false);
        } else if (state.kind === "resize") {
          d().renderFrameToDom(false);
          d().wakeLoop();
        } else if (state.kind === "connect") {
          const targetId = d().connectPreviewRef.current?.snapToId ?? null;
          d().connectPreviewRef.current = null;
          setConnectTargetId(null);
          if (targetId && targetId !== state.fromId) d().createConnectorBetween(state.fromId, targetId);
          d().renderFrameToDom(false);
        } else if (state.kind === "ink-draw") {
          const stroke = d().activeStrokeRef.current;
          d().activeStrokeRef.current = null;
          if (stroke && stroke.points.length >= 1) {
            const pts =
              stroke.points.length === 1
                ? [stroke.points[0], [stroke.points[0][0] + 0.6, stroke.points[0][1] + 0.6] as [number, number]]
                : simplifyStrokePoints(stroke.points, 1.15);
            d().pushUndoSnapshot();
            d().updateActiveBoard((b) => ({
              ...b,
              strokes: [...(b.strokes ?? []).slice(-249), { ...stroke, points: pts }],
            }));
          }
          d().renderFrameToDom(false);
        } else if (state.kind === "ink-erase") {
          d().renderFrameToDom(false);
        } else if (state.kind === "marquee") {
          const w1 = d().screenToWorld(state.startClientX, state.startClientY);
          const w2 = d().screenToWorld(e.clientX, e.clientY);
          const minX = Math.min(w1.x, w2.x);
          const maxX = Math.max(w1.x, w2.x);
          const minY = Math.min(w1.y, w2.y);
          const maxY = Math.max(w1.y, w2.y);
          if (maxX - minX > 6 || maxY - minY > 6) {
            const hit = new Set<string>(state.additive ? d().selectedIdsRef.current : []);
            const engine = d().engineRef.current;
            for (const note of d().activeBoardRef.current.notes) {
              const body = engine?.bodies.get(note.id);
              const nx = body ? body.x : note.x;
              const ny = body ? body.y : note.y;
              const nw = body ? body.w : note.width;
              const nh = body ? body.h : getNoteHeight(note.id, d().measuredHeightsRef.current);
              if (nx < maxX && nx + nw > minX && ny < maxY && ny + nh > minY) hit.add(note.id);
            }
            d().setSelectedNoteIds(hit);
          }
          setMarqueeRect(null);
        }

        pointerStateRef.current = { kind: "none" };
      },

      handleDeskDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => {
        if (d().inkModeRef.current !== "off") return;
        if (
          e.target instanceof HTMLElement &&
          e.target.closest(".wereqet-note, .wereqet-cluster-label, .wereqet-connector-anchor")
        ) {
          return;
        }
        if (e.target !== d().deskRef.current && e.target !== d().gridRef.current) return;
        const w = d().screenToWorld(e.clientX, e.clientY);
        d().createNoteAt(w.x, w.y);
      },
    };
  }, []);

  return {
    draggingNoteId,
    setDraggingNoteId,
    connectTargetId,
    isPanning,
    marqueeRect,
    ...handlers,
  };
}
