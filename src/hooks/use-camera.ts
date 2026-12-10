"use client";

import * as React from "react";
import { computeContentBounds, getNoteHeight } from "../lib/seleda/board-geometry";
import type { PaperPhysicsEngine } from "../lib/seleda/physics";
import type { Board, Camera, Note } from "../lib/seleda/types";

export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.2;
export const ZOOM_STEP_FACTOR = 1.2;

export function useCamera(options: {
  cameraRef: React.RefObject<Camera>;
  deskRef: React.RefObject<HTMLDivElement | null>;
  gridRef: React.RefObject<HTMLDivElement | null>;
  worldRef: React.RefObject<HTMLDivElement | null>;
  activeBoardRef: React.RefObject<Board>;
  isPreviewModeRef?: React.RefObject<boolean>;
  engineRef: React.RefObject<PaperPhysicsEngine | null>;
  measuredHeightsRef: React.RefObject<Map<string, number>>;
  updateActiveBoard: (updater: (board: Board) => Board) => void;
  announce: (message: string) => void;
  onCameraDomApplied: () => void;
}) {
  const {
    cameraRef,
    deskRef,
    gridRef,
    worldRef,
    activeBoardRef,
    isPreviewModeRef,
    engineRef,
    measuredHeightsRef,
    updateActiveBoard,
    announce,
    onCameraDomApplied,
  } = options;

  const [cameraState, setCameraState] = React.useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [viewportSize, setViewportSize] = React.useState({ width: 1280, height: 800 });
  const [zoomDisplay, setZoomDisplay] = React.useState(1);
  const [allNotesOffscreen, setAllNotesOffscreen] = React.useState(false);

  const persistCameraTimerRef = React.useRef<number | null>(null);
  const cameraStateTimerRef = React.useRef<number | null>(null);
  const lastZoomPctRef = React.useRef(100);
  const onAppliedRef = React.useRef(onCameraDomApplied);
  onAppliedRef.current = onCameraDomApplied;

  const clearCameraTimers = React.useCallback(() => {
    if (persistCameraTimerRef.current) {
      window.clearTimeout(persistCameraTimerRef.current);
      persistCameraTimerRef.current = null;
    }
    if (cameraStateTimerRef.current) {
      window.clearTimeout(cameraStateTimerRef.current);
      cameraStateTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => clearCameraTimers, [clearCameraTimers]);

  const updateOffscreenIndicator = React.useCallback(() => {
    const desk = deskRef.current;
    const engine = engineRef.current;
    const board = activeBoardRef.current;
    const strokes = board.strokes ?? [];
    if (!desk || (board.notes.length === 0 && strokes.length === 0)) {
      setAllNotesOffscreen(false);
      return;
    }
    const cam = cameraRef.current;
    const w = desk.clientWidth;
    const h = desk.clientHeight;
    let anyVisible = false;
    for (const note of board.notes) {
      const body = engine?.bodies.get(note.id);
      const nx = body ? body.x : note.x;
      const ny = body ? body.y : note.y;
      const nw = body ? body.w : note.width;
      const nh = body ? body.h : getNoteHeight(note.id, measuredHeightsRef.current);
      const sx1 = w * 0.5 + cam.x + nx * cam.zoom;
      const sy1 = h * 0.5 + cam.y + ny * cam.zoom;
      if (
        sx1 + nw * cam.zoom > 16 &&
        sx1 < w - 16 &&
        sy1 + nh * cam.zoom > 16 &&
        sy1 < h - 16
      ) {
        anyVisible = true;
        break;
      }
    }
    if (!anyVisible && strokes.length > 0) {
      outer: for (const stroke of strokes) {
        for (const [px, py] of stroke.points) {
          const sx = w * 0.5 + cam.x + px * cam.zoom;
          const sy = h * 0.5 + cam.y + py * cam.zoom;
          if (sx > 16 && sx < w - 16 && sy > 16 && sy < h - 16) {
            anyVisible = true;
            break outer;
          }
        }
      }
    }
    setAllNotesOffscreen(!anyVisible);
  }, [activeBoardRef, deskRef, engineRef, measuredHeightsRef]);

  const applyCameraDom = React.useCallback(
    (cam: Camera) => {
      const desk = deskRef.current;
      const world = worldRef.current;
      const grid = gridRef.current;
      if (!desk || !world) return;

      const tx = desk.clientWidth * 0.5 + cam.x;
      const ty = desk.clientHeight * 0.5 + cam.y;
      world.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${cam.zoom.toFixed(4)})`;

      const invZoom = Math.max(0.82, Math.min(1.85, 1 / cam.zoom));
      world.style.setProperty("--inv-zoom", invZoom.toFixed(3));

      if (grid) {
        const pitch = 24 * cam.zoom;
        grid.style.backgroundSize = `${pitch.toFixed(2)}px ${pitch.toFixed(2)}px`;
        grid.style.backgroundPosition = `${tx.toFixed(2)}px ${ty.toFixed(2)}px`;
      }

      onAppliedRef.current();
      updateOffscreenIndicator();
    },
    [deskRef, gridRef, updateOffscreenIndicator, worldRef],
  );

  const setCameraImmediate = React.useCallback(
    (cam: Camera) => {
      cameraRef.current = cam;
      lastZoomPctRef.current = Math.round(cam.zoom * 100);
      setZoomDisplay(cam.zoom);
      setCameraState(cam);
      applyCameraDom(cam);
    },
    [applyCameraDom],
  );

  const setCamera = React.useCallback(
    (next: Camera) => {
      const clamped: Camera = {
        x: next.x,
        y: next.y,
        zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.zoom)),
      };
      cameraRef.current = clamped;
      applyCameraDom(clamped);

      const nextPct = Math.round(clamped.zoom * 100);
      if (nextPct !== lastZoomPctRef.current) {
        lastZoomPctRef.current = nextPct;
        setZoomDisplay(clamped.zoom);
      }

      if (!cameraStateTimerRef.current) {
        cameraStateTimerRef.current = window.setTimeout(() => {
          cameraStateTimerRef.current = null;
          setCameraState({ ...cameraRef.current });
        }, 80);
      }

      const targetBoardId = activeBoardRef.current.id;
      if (persistCameraTimerRef.current) window.clearTimeout(persistCameraTimerRef.current);
      persistCameraTimerRef.current = window.setTimeout(() => {
        persistCameraTimerRef.current = null;
        if (activeBoardRef.current.id !== targetBoardId) return;
        setCameraState({ ...cameraRef.current });
        updateActiveBoard((b) => ({ ...b, camera: { ...cameraRef.current } }));
      }, 350);
    },
    [activeBoardRef, applyCameraDom, updateActiveBoard],
  );

  const computeInitialCamera = React.useCallback(
    (board: Board): Camera => {
      const desk = deskRef.current;
      const strokes = board.strokes ?? [];
      if (
        desk &&
        (board.notes.length > 0 || strokes.length > 0) &&
        board.camera.x === 0 &&
        board.camera.y === 0 &&
        board.camera.zoom === 1
      ) {
        const bounds = computeContentBounds(board.notes, strokes, {
          measuredHeights: measuredHeightsRef.current,
          noteTopPad: 40,
          defaultHeight: 190,
        });
        if (bounds) {
          const vw = desk.clientWidth;
          const vh = desk.clientHeight;
          const inPreview =
            Boolean(isPreviewModeRef?.current) ||
            (typeof window !== "undefined" && window.location.hash.startsWith("#b="));
          const topSafe = inPreview ? (vw < 680 ? 156 : 122) : 74;
          const bottomSafe = vw < 680 ? 92 : 114;
          const sideSafe = vw < 680 ? 18 : 28;
          const availW = Math.max(200, vw - sideSafe * 2);
          const availH = Math.max(200, vh - topSafe - bottomSafe);

          const fitsDefault =
            vw * 0.5 + bounds.minX >= sideSafe &&
            vw * 0.5 + bounds.maxX <= vw - sideSafe &&
            vh * 0.5 + bounds.minY >= topSafe &&
            vh * 0.5 + bounds.maxY <= vh - bottomSafe;

          if (!fitsDefault) {
            const contentW = Math.max(200, bounds.maxX - bounds.minX);
            const contentH = Math.max(180, bounds.maxY - bounds.minY);
            const fitZoom = Math.max(
              MIN_ZOOM,
              Math.min(1, Math.min(availW / contentW, availH / contentH)),
            );
            const cx = (bounds.minX + bounds.maxX) * 0.5;
            const cy = (bounds.minY + bounds.maxY) * 0.5;
            return {
              x: -cx * fitZoom,
              y: topSafe + availH * 0.5 - vh * 0.5 - cy * fitZoom,
              zoom: fitZoom,
            };
          }
        }
      }
      return { ...board.camera };
    },
    [deskRef, isPreviewModeRef, measuredHeightsRef],
  );

  const screenToWorld = React.useCallback(
    (clientX: number, clientY: number) => {
      const desk = deskRef.current;
      const cam = cameraRef.current;
      if (!desk) return { x: 0, y: 0 };
      const rect = desk.getBoundingClientRect();
      return {
        x: (clientX - rect.left - rect.width * 0.5 - cam.x) / cam.zoom,
        y: (clientY - rect.top - rect.height * 0.5 - cam.y) / cam.zoom,
      };
    },
    [deskRef],
  );

  const zoomAtPoint = React.useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const desk = deskRef.current;
      const cam = cameraRef.current;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
      if (!desk || clientX === undefined || clientY === undefined) {
        setCamera({ ...cam, zoom: nextZoom });
        return;
      }
      const rect = desk.getBoundingClientRect();
      const px = clientX - rect.left - rect.width * 0.5;
      const py = clientY - rect.top - rect.height * 0.5;
      const worldX = (px - cam.x) / cam.zoom;
      const worldY = (py - cam.y) / cam.zoom;
      setCamera({ x: px - worldX * nextZoom, y: py - worldY * nextZoom, zoom: nextZoom });
    },
    [deskRef, setCamera],
  );

  // Non-passive wheel listener for smooth zoom & trackpad pinch
  React.useEffect(() => {
    const desk = deskRef.current;
    if (!desk) return;
    const onWheel = (e: WheelEvent) => {
      // Allow native vertical scrolling inside a selected or editing fixed-height note that overflows
      if (!e.ctrlKey && !e.metaKey && e.target instanceof Element) {
        const scroller = e.target.closest(
          '.seleda-note[data-fixed-height="true"][data-selected="true"] .seleda-note-scroll, .seleda-note[data-fixed-height="true"][data-editing="true"] .seleda-note-scroll',
        );
        if (scroller && scroller.scrollHeight > scroller.clientHeight + 1) {
          return;
        }
      }
      e.preventDefault();
      const intensity = e.ctrlKey ? 0.0085 : 0.0018;
      zoomAtPoint(Math.exp(-e.deltaY * intensity), e.clientX, e.clientY);
    };
    desk.addEventListener("wheel", onWheel, { passive: false });
    return () => desk.removeEventListener("wheel", onWheel);
  }, [deskRef, zoomAtPoint]);

  const handleResetView = React.useCallback(() => {
    const desk = deskRef.current;
    const notes = activeBoardRef.current.notes;
    const strokes = activeBoardRef.current.strokes ?? [];
    if (!desk || (notes.length === 0 && strokes.length === 0)) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      announce("View reset to center");
      return;
    }

    const bounds = computeContentBounds(notes, strokes, {
      measuredHeights: measuredHeightsRef.current,
      getNotePos: (n: Note) => {
        const b = engineRef.current?.bodies.get(n.id);
        return b ? { x: b.x, y: b.y, w: b.w } : { x: n.x, y: n.y, w: n.width };
      },
    });
    if (!bounds) return;

    const vw = desk.clientWidth;
    const vh = desk.clientHeight;
    const inPreview = Boolean(isPreviewModeRef?.current);
    const topSafe = inPreview ? (vw < 680 ? 156 : 122) : 74;
    const bottomSafe = vw < 680 ? 92 : 114;
    const sideSafe = vw < 680 ? 18 : 48;
    const availW = Math.max(200, vw - sideSafe * 2);
    const availH = Math.max(200, vh - topSafe - bottomSafe);
    const contentW = Math.max(200, bounds.maxX - bounds.minX);
    const contentH = Math.max(180, bounds.maxY - bounds.minY);
    const fitZoom = Math.max(
      MIN_ZOOM,
      Math.min(1.05, Math.min(availW / contentW, availH / contentH)),
    );
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cy = (bounds.minY + bounds.maxY) * 0.5;
    setCamera({
      x: -cx * fitZoom,
      y: topSafe + availH * 0.5 - vh * 0.5 - cy * fitZoom,
      zoom: fitZoom,
    });
    announce("View fitted to board content");
  }, [activeBoardRef, announce, deskRef, engineRef, isPreviewModeRef, measuredHeightsRef, setCamera]);

  const handlePanToWorld = React.useCallback(
    (worldX: number, worldY: number) => {
      const zoom = cameraRef.current.zoom;
      setCamera({ x: -worldX * zoom, y: -worldY * zoom, zoom });
    },
    [setCamera],
  );

  const ensureNotesVisible = React.useCallback(
    (notes: Note[]) => {
      const desk = deskRef.current;
      if (!desk || notes.length === 0) return;
      const cam = cameraRef.current;
      const minX = Math.min(...notes.map((n) => n.x));
      const minY = Math.min(...notes.map((n) => n.y));
      const maxX = Math.max(...notes.map((n) => n.x + n.width));
      const maxY = Math.max(...notes.map((n) => n.y + 260));
      const vw = desk.clientWidth;
      const vh = desk.clientHeight;
      const sLeft = vw * 0.5 + cam.x + minX * cam.zoom;
      const sRight = vw * 0.5 + cam.x + maxX * cam.zoom;
      const sTop = vh * 0.5 + cam.y + minY * cam.zoom;
      const sBottom = vh * 0.5 + cam.y + maxY * cam.zoom;
      if (sLeft < 24 || sRight > vw - 24 || sTop < 76 || sBottom > vh - 110) {
        setCamera({
          x: -((minX + maxX) * 0.5) * cam.zoom,
          y: -((minY + maxY) * 0.5) * cam.zoom,
          zoom: cam.zoom,
        });
      }
    },
    [deskRef, setCamera],
  );

  return {
    cameraRef,
    cameraState,
    viewportSize,
    setViewportSize,
    zoomDisplay,
    allNotesOffscreen,
    applyCameraDom,
    setCamera,
    setCameraImmediate,
    computeInitialCamera,
    screenToWorld,
    zoomAtPoint,
    handleResetView,
    handlePanToWorld,
    ensureNotesVisible,
    updateOffscreenIndicator,
    clearCameraTimers,
  };
}
