"use client";

import * as React from "react";
import {
  toast,
  Toast,
  ToastAction,
  ToastClose,
  ToastRegion,
  ToastTitle,
} from "@ui-sdk/react/toast";
import { renderAirLayer, type GustGesturePreview } from "../lib/wereqet/air-renderer";
import { wereqetAudio } from "../lib/wereqet/audio";
import { exportBoardPng } from "../lib/wereqet/export";
import {
  computePaperShadow,
  formatPaperTransform,
  PaperPhysicsEngine,
} from "../lib/wereqet/physics";
import { createBlankBoard, createStarterBoard } from "../lib/wereqet/starter";
import {
  decodeBoardFromHash,
  encodeBoardToShareUrl,
  exportBoardJson,
  loadWorkspace,
  parseImportedBoardJson,
  saveWorkspace,
} from "../lib/wereqet/storage";
import {
  getResolvedTheme,
  subscribeThemeChanges,
  toggleThemeScheme,
  type ResolvedTheme,
} from "../lib/wereqet/theme";
import {
  createId,
  PAPER_TONES,
  randomOrganicAngle,
  type Board,
  type Camera,
  type Note,
  type PaperTone,
  type WorkspaceStore,
} from "../lib/wereqet/types";
import { ClusterLabel } from "./cluster-label";
import { HudBar } from "./hud-bar";
import { NoteCard } from "./note-card";
import { ShortcutsDialog } from "./shortcuts-dialog";

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.2;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function WereqetBoard() {
  const [store, setStore] = React.useState<WorkspaceStore>(() => {
    const starter = createStarterBoard();
    return { version: 1, activeBoardId: starter.id, boards: [starter] };
  });
  const [hydrated, setHydrated] = React.useState(false);

  const [selectedNoteId, setSelectedNoteId] = React.useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  const [draggingNoteId, setDraggingNoteId] = React.useState<string | null>(null);
  const [isPanning, setIsPanning] = React.useState(false);
  const [isGustDragging, setIsGustDragging] = React.useState(false);
  const [breezeEnabled, setBreezeEnabled] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [resolvedTheme, setResolvedTheme] = React.useState<ResolvedTheme>("light");
  const [zoomDisplay, setZoomDisplay] = React.useState(1);

  const activeBoard = React.useMemo(
    () =>
      store.boards.find((b) => b.id === store.activeBoardId) ?? store.boards[0],
    [store],
  );

  // Refs for 60fps imperative loop
  const deskRef = React.useRef<HTMLDivElement | null>(null);
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const worldRef = React.useRef<HTMLDivElement | null>(null);
  const airCanvasRef = React.useRef<HTMLCanvasElement | null>(null);

  const noteElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const clusterElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const measuredHeightsRef = React.useRef<Map<string, number>>(new Map());
  const resizeObserverRef = React.useRef<ResizeObserver | null>(null);

  const cameraRef = React.useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const themeRef = React.useRef<ResolvedTheme>("light");
  const reducedMotionRef = React.useRef(false);
  const gustPreviewRef = React.useRef<GustGesturePreview | null>(null);
  const undoStackRef = React.useRef<Note[]>([]);
  const activeBoardIdRef = React.useRef(activeBoard.id);
  activeBoardIdRef.current = activeBoard.id;

  // Helper to update the active board in store
  const updateActiveBoard = React.useCallback((updater: (board: Board) => Board) => {
    setStore((prev) => {
      const idx = prev.boards.findIndex((b) => b.id === prev.activeBoardId);
      if (idx === -1) return prev;
      const nextBoard = updater(prev.boards[idx]);
      const nextBoards = [...prev.boards];
      nextBoards[idx] = { ...nextBoard, updatedAt: Date.now() };
      return { ...prev, boards: nextBoards };
    });
  }, []);

  // Physics engine singleton
  const engineRef = React.useRef<PaperPhysicsEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PaperPhysicsEngine({
      onCommitPositions: (updates) => {
        const map = new Map(updates.map((u) => [u.id, u]));
        updateActiveBoard((board) => ({
          ...board,
          notes: board.notes.map((n) => {
            const u = map.get(n.id);
            if (!u) return n;
            return {
              ...n,
              x: u.x,
              y: u.y,
              clusterId: u.clusterId !== undefined ? u.clusterId : n.clusterId,
            };
          }),
        }));
      },
      onClusterChanged: (noteIds, newClusterId, removedClusterIds) => {
        const idSet = new Set(noteIds);
        updateActiveBoard((board) => {
          const nextClusters = { ...board.clusters };
          if (newClusterId && !nextClusters[newClusterId]) {
            nextClusters[newClusterId] = { id: newClusterId, label: "" };
          }
          if (removedClusterIds) {
            for (const rem of removedClusterIds) {
              delete nextClusters[rem];
            }
          }
          return {
            ...board,
            clusters: nextClusters,
            notes: board.notes.map((n) =>
              idSet.has(n.id) ? { ...n, clusterId: newClusterId } : n,
            ),
          };
        });
      },
      onFlickLaunch: (noteId, speed) => {
        wereqetAudio.playFlick(speed);
        // Clear the starter flickCue once the user has flicked it
        updateActiveBoard((board) => {
          const target = board.notes.find((n) => n.id === noteId);
          if (!target?.flickCue) return board;
          return {
            ...board,
            notes: board.notes.map((n) =>
              n.id === noteId ? { ...n, flickCue: false } : n,
            ),
          };
        });
      },
      onSnap: (intensity) => {
        wereqetAudio.playSnap(intensity);
      },
      onPeel: () => {
        wereqetAudio.playPeel();
      },
      onGust: (strength) => {
        wereqetAudio.playGust(strength);
      },
    });
  }

  // Apply camera transform imperatively to world + architectural dot grid
  const applyCameraDom = React.useCallback((cam: Camera) => {
    const desk = deskRef.current;
    const world = worldRef.current;
    const grid = gridRef.current;
    if (!desk || !world) return;

    const w = desk.clientWidth;
    const h = desk.clientHeight;
    const tx = w * 0.5 + cam.x;
    const ty = h * 0.5 + cam.y;

    world.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${cam.zoom.toFixed(4)})`;

    if (grid) {
      const pitch = 24 * cam.zoom;
      grid.style.backgroundSize = `${pitch.toFixed(2)}px ${pitch.toFixed(2)}px`;
      grid.style.backgroundPosition = `${tx.toFixed(2)}px ${ty.toFixed(2)}px`;
    }
  }, []);

  // Client mount: load workspace + check shared URL hash + theme + reduced motion
  React.useEffect(() => {
    const initial = loadWorkspace();
    const initTheme = getResolvedTheme();
    themeRef.current = initTheme;
    setResolvedTheme(initTheme);
    document.documentElement.dataset.theme = initTheme;
    setMuted(wereqetAudio.isMuted());

    const computeInitialCamera = (board: Board): Camera => {
      const desk = deskRef.current;
      if (
        desk &&
        board.notes.length > 0 &&
        board.camera.x === 0 &&
        board.camera.y === 0 &&
        board.camera.zoom === 1 &&
        desk.clientWidth < 1040
      ) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const n of board.notes) {
          minX = Math.min(minX, n.x);
          minY = Math.min(minY, n.y);
          maxX = Math.max(maxX, n.x + n.width);
          maxY = Math.max(maxY, n.y + 150);
        }
        const contentW = Math.max(240, maxX - minX + 120);
        const contentH = Math.max(200, maxY - minY + 180);
        const fitZoom = Math.max(
          0.55,
          Math.min(1, Math.min(desk.clientWidth / contentW, desk.clientHeight / contentH)),
        );
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        return { x: -cx * fitZoom, y: -cy * fitZoom, zoom: fitZoom };
      }
      return { ...board.camera };
    };

    const rmMedia =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const syncRm = () => {
      const reduced = Boolean(rmMedia?.matches);
      reducedMotionRef.current = reduced;
      if (engineRef.current) {
        engineRef.current.reducedMotion = reduced;
      }
    };
    syncRm();
    rmMedia?.addEventListener("change", syncRm);

    const unsubTheme = subscribeThemeChanges((next) => {
      themeRef.current = next;
      setResolvedTheme(next);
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
          cameraRef.current = { ...sharedBoard.camera };
          setZoomDisplay(sharedBoard.camera.zoom);
          applyCameraDom(sharedBoard.camera);
          saveWorkspace(nextStore);
          // Clear hash cleanly so refresh keeps saved copy
          window.history.replaceState(null, "", window.location.pathname);
          toast(`Opened shared board “${sharedBoard.name}”`);
        } else {
          setStore(initial);
          const active =
            initial.boards.find((b) => b.id === initial.activeBoardId) ??
            initial.boards[0];
          cameraRef.current = { ...active.camera };
          setZoomDisplay(active.camera.zoom);
          applyCameraDom(active.camera);
        }
        setHydrated(true);
      });
    } else {
      setStore(initial);
      const active =
        initial.boards.find((b) => b.id === initial.activeBoardId) ??
        initial.boards[0];
      const fitted = computeInitialCamera(active);
      cameraRef.current = fitted;
      setZoomDisplay(fitted.zoom);
      applyCameraDom(fitted);
      setHydrated(true);
    }

    return () => {
      rmMedia?.removeEventListener("change", syncRm);
      unsubTheme();
      wereqetAudio.setBreezeAmbient(false);
    };
  }, [applyCameraDom]);

  // Auto-save workspace debounced after hydration
  React.useEffect(() => {
    if (!hydrated) return;
    const handle = window.setTimeout(() => {
      saveWorkspace(store);
    }, 280);
    return () => window.clearTimeout(handle);
  }, [store, hydrated]);

  // Sync physics engine whenever active board notes change
  React.useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.syncFromNotes(activeBoard.notes);
  }, [activeBoard.id, activeBoard.notes]);

  // When switching boards, reset camera & physics cleanly
  const prevBoardIdRef = React.useRef(activeBoard.id);
  React.useEffect(() => {
    if (prevBoardIdRef.current !== activeBoard.id) {
      prevBoardIdRef.current = activeBoard.id;
      const engine = engineRef.current;
      if (engine) {
        engine.bodies.clear();
        engine.activeDrag = null;
        engine.activeCue = null;
        engine.effects = [];
        engine.syncFromNotes(activeBoard.notes);
      }
      cameraRef.current = { ...activeBoard.camera };
      setZoomDisplay(activeBoard.camera.zoom);
      applyCameraDom(activeBoard.camera);
      setSelectedNoteId(null);
      setEditingNoteId(null);
    }
  }, [activeBoard, applyCameraDom]);

  // Sync breeze mode to physics + audio
  React.useEffect(() => {
    if (engineRef.current) {
      engineRef.current.breezeEnabled = breezeEnabled;
    }
    wereqetAudio.setBreezeAmbient(breezeEnabled && !reducedMotionRef.current);
  }, [breezeEnabled]);

  // ResizeObserver for accurate live note card heights
  React.useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const engine = engineRef.current;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const id = el.dataset.noteId;
        if (!id) continue;
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        measuredHeightsRef.current.set(id, h);
        engine?.updateBodyDimensions(id, w, h);
      }
    });
    resizeObserverRef.current = ro;
    for (const el of noteElementsRef.current.values()) {
      ro.observe(el);
    }
    return () => {
      ro.disconnect();
      resizeObserverRef.current = null;
    };
  }, []);

  const registerNoteElement = React.useCallback((id: string, el: HTMLElement | null) => {
    const prev = noteElementsRef.current.get(id);
    if (prev && prev !== el) {
      resizeObserverRef.current?.unobserve(prev);
    }
    if (el) {
      noteElementsRef.current.set(id, el);
      resizeObserverRef.current?.observe(el);
      measuredHeightsRef.current.set(id, el.offsetHeight);
      engineRef.current?.updateBodyDimensions(id, el.offsetWidth, el.offsetHeight);
    } else {
      noteElementsRef.current.delete(id);
    }
  }, []);

  // Keep air-layer canvas sized to crisp DPR and camera centered on window resize
  React.useEffect(() => {
    const syncSize = () => {
      const desk = deskRef.current;
      const canvas = airCanvasRef.current;
      if (desk && canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = desk.clientWidth;
        const h = desk.clientHeight;
        canvas.width = Math.max(1, Math.floor(w * dpr));
        canvas.height = Math.max(1, Math.floor(h * dpr));
      }
      applyCameraDom(cameraRef.current);
    };
    syncSize();
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, [applyCameraDom]);

  // 60fps requestAnimationFrame loop driving GPU transforms, shadows, cluster labels & Canvas 2D air layer
  React.useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const engine = engineRef.current;
      const desk = deskRef.current;
      const canvas = airCanvasRef.current;
      const cam = cameraRef.current;
      const isNight = themeRef.current === "dark";
      const reduced = reducedMotionRef.current;

      if (engine && desk) {
        const viewportCenterWorld = {
          x: -cam.x / cam.zoom,
          y: -cam.y / cam.zoom,
        };
        engine.step(dt, viewportCenterWorld);

        // Apply live GPU transform & physical elevation cast shadow to every note DOM node
        const clusterBounds = new Map<string, { minX: number; minY: number; count: number }>();

        for (const body of engine.bodies.values()) {
          const el = noteElementsRef.current.get(body.id);
          if (el) {
            el.style.transform = formatPaperTransform(body, reduced);
            el.style.boxShadow = computePaperShadow(body.z, isNight);
          }
          if (body.clusterId) {
            const cur = clusterBounds.get(body.clusterId);
            if (!cur) {
              clusterBounds.set(body.clusterId, {
                minX: body.x,
                minY: body.y,
                count: 1,
              });
            } else {
              cur.minX = Math.min(cur.minX, body.x);
              cur.minY = Math.min(cur.minY, body.y);
              cur.count += 1;
            }
          }
        }

        // Keep cluster labels tracking smoothly above their clusters
        for (const [clusterId, bounds] of clusterBounds) {
          const labelEl = clusterElementsRef.current.get(clusterId);
          if (labelEl && bounds.count >= 2) {
            labelEl.style.transform = `translate3d(${Math.round(bounds.minX)}px, ${Math.round(bounds.minY - 38)}px, 0)`;
          }
        }

        // Render Canvas 2D air layer (magnetic cues, snap shimmers, peel ripples, breeze/gust streamlines)
        if (canvas) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            renderAirLayer(
              ctx,
              desk.clientWidth,
              desk.clientHeight,
              cam,
              engine.activeCue,
              engine.effects,
              gustPreviewRef.current,
              isNight,
              reduced,
            );
            ctx.restore();
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Screen to world coordinates helper
  const screenToWorld = React.useCallback((clientX: number, clientY: number) => {
    const desk = deskRef.current;
    const cam = cameraRef.current;
    if (!desk) return { x: 0, y: 0 };
    const rect = desk.getBoundingClientRect();
    return {
      x: (clientX - rect.left - rect.width * 0.5 - cam.x) / cam.zoom,
      y: (clientY - rect.top - rect.height * 0.5 - cam.y) / cam.zoom,
    };
  }, []);

  const persistCameraDebounced = React.useRef<number | null>(null);
  const setCamera = React.useCallback(
    (next: Camera) => {
      const clamped: Camera = {
        x: next.x,
        y: next.y,
        zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.zoom)),
      };
      cameraRef.current = clamped;
      applyCameraDom(clamped);
      setZoomDisplay(clamped.zoom);

      if (persistCameraDebounced.current) {
        window.clearTimeout(persistCameraDebounced.current);
      }
      persistCameraDebounced.current = window.setTimeout(() => {
        updateActiveBoard((b) => ({ ...b, camera: { ...cameraRef.current } }));
      }, 350);
    },
    [applyCameraDom, updateActiveBoard],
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
      setCamera({
        x: px - worldX * nextZoom,
        y: py - worldY * nextZoom,
        zoom: nextZoom,
      });
    },
    [setCamera],
  );

  const handleResetView = React.useCallback(() => {
    const desk = deskRef.current;
    const notes = activeBoard.notes;
    if (!desk || notes.length === 0) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of notes) {
      const body = engineRef.current?.bodies.get(n.id);
      const x = body ? body.x : n.x;
      const y = body ? body.y : n.y;
      const h = measuredHeightsRef.current.get(n.id) ?? 136;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + n.width);
      maxY = Math.max(maxY, y + h);
    }

    const padX = 120;
    const padY = 140;
    const contentW = Math.max(240, maxX - minX + padX * 2);
    const contentH = Math.max(200, maxY - minY + padY * 2);
    const fitZoom = Math.max(
      0.55,
      Math.min(1.05, Math.min(desk.clientWidth / contentW, desk.clientHeight / contentH)),
    );
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    setCamera({
      x: -cx * fitZoom,
      y: -cy * fitZoom,
      zoom: fitZoom,
    });
  }, [activeBoard.notes, setCamera]);

  // Note CRUD actions
  const createNoteAt = React.useCallback(
    (worldX: number, worldY: number, initialTone?: PaperTone) => {
      wereqetAudio.unlock();
      const id = createId("n");
      const tone =
        initialTone ??
        PAPER_TONES[Math.floor(Math.random() * PAPER_TONES.length)].id;

      let nextZ = 1;
      updateActiveBoard((board) => {
        nextZ = board.notes.reduce((m, n) => Math.max(m, n.zOrder), 0) + 1;
        const newNote: Note = {
          id,
          text: "",
          x: Math.round(worldX - 118),
          y: Math.round(worldY - 56),
          width: 236,
          angle: randomOrganicAngle(),
          tone,
          pinned: false,
          clusterId: null,
          zOrder: nextZ,
          createdAt: Date.now(),
        };
        return {
          ...board,
          notes: [...board.notes, newNote],
        };
      });

      setSelectedNoteId(id);
      setEditingNoteId(id);
      window.requestAnimationFrame(() => {
        engineRef.current?.tossInNote(id);
      });
    },
    [updateActiveBoard],
  );

  const handleAddNoteAtCenter = React.useCallback(() => {
    const cam = cameraRef.current;
    const jitterX = (Math.random() - 0.5) * 64;
    const jitterY = (Math.random() - 0.5) * 48;
    createNoteAt(-cam.x / cam.zoom + jitterX, -cam.y / cam.zoom + jitterY, "parchment");
  }, [createNoteAt]);

  const bringNoteToFront = React.useCallback(
    (noteId: string) => {
      updateActiveBoard((board) => {
        const maxZ = board.notes.reduce((m, n) => Math.max(m, n.zOrder), 0);
        const target = board.notes.find((n) => n.id === noteId);
        if (!target || target.zOrder === maxZ) return board;
        return {
          ...board,
          notes: board.notes.map((n) =>
            n.id === noteId ? { ...n, zOrder: maxZ + 1 } : n,
          ),
        };
      });
    },
    [updateActiveBoard],
  );

  const handleChangeText = React.useCallback(
    (noteId: string, nextText: string) => {
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) =>
          n.id === noteId ? { ...n, text: nextText, flickCue: false } : n,
        ),
      }));
    },
    [updateActiveBoard],
  );

  const handleChangeTone = React.useCallback(
    (noteId: string, tone: PaperTone) => {
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) => (n.id === noteId ? { ...n, tone } : n)),
      }));
    },
    [updateActiveBoard],
  );

  const handleTogglePin = React.useCallback(
    (noteId: string) => {
      wereqetAudio.unlock();
      let nextPinned = false;
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) => {
          if (n.id !== noteId) return n;
          nextPinned = !n.pinned;
          return { ...n, pinned: nextPinned };
        }),
      }));
      wereqetAudio.playPin(nextPinned);
    },
    [updateActiveBoard],
  );

  const handlePeel = React.useCallback((noteId: string) => {
    wereqetAudio.unlock();
    engineRef.current?.peelNote(noteId);
  }, []);

  const handleDuplicate = React.useCallback(
    (noteId: string) => {
      const source = activeBoard.notes.find((n) => n.id === noteId);
      if (!source) return;
      const body = engineRef.current?.bodies.get(noteId);
      const id = createId("n");
      updateActiveBoard((board) => {
        const maxZ = board.notes.reduce((m, n) => Math.max(m, n.zOrder), 0);
        const copy: Note = {
          ...source,
          id,
          x: Math.round((body?.x ?? source.x) + 28),
          y: Math.round((body?.y ?? source.y) + 28),
          angle: randomOrganicAngle(),
          pinned: false,
          clusterId: null,
          zOrder: maxZ + 1,
          createdAt: Date.now(),
          flickCue: false,
        };
        return { ...board, notes: [...board.notes, copy] };
      });
      setSelectedNoteId(id);
      window.requestAnimationFrame(() => engineRef.current?.tossInNote(id));
    },
    [activeBoard.notes, updateActiveBoard],
  );

  const restoreDeletedNote = React.useCallback(
    (note: Note) => {
      updateActiveBoard((board) => {
        if (board.notes.some((n) => n.id === note.id)) return board;
        return { ...board, notes: [...board.notes, note] };
      });
      setSelectedNoteId(note.id);
    },
    [updateActiveBoard],
  );

  const handleDeleteNote = React.useCallback(
    (noteId: string) => {
      const target = activeBoard.notes.find((n) => n.id === noteId);
      if (!target) return;

      const body = engineRef.current?.bodies.get(noteId);
      const snapshot: Note = {
        ...target,
        x: body ? body.x : target.x,
        y: body ? body.y : target.y,
        clusterId: null,
      };
      undoStackRef.current.push(snapshot);
      if (undoStackRef.current.length > 20) undoStackRef.current.shift();

      updateActiveBoard((board) => {
        const remaining = board.notes.filter((n) => n.id !== noteId);
        // Dissolve cluster if only 1 member remains
        const cid = target.clusterId;
        const nextClusters = { ...board.clusters };
        let nextNotes = remaining;
        if (cid) {
          const leftInCluster = remaining.filter((n) => n.clusterId === cid);
          if (leftInCluster.length <= 1) {
            delete nextClusters[cid];
            nextNotes = remaining.map((n) =>
              n.clusterId === cid ? { ...n, clusterId: null } : n,
            );
          }
        }
        return { ...board, notes: nextNotes, clusters: nextClusters };
      });

      if (selectedNoteId === noteId) setSelectedNoteId(null);
      if (editingNoteId === noteId) setEditingNoteId(null);

      toast("Note removed", {
        action: {
          label: "Undo",
          onAction: () => restoreDeletedNote(snapshot),
        },
      });
    },
    [activeBoard.notes, editingNoteId, restoreDeletedNote, selectedNoteId, updateActiveBoard],
  );

  const handleNudge = React.useCallback((noteId: string, dx: number, dy: number) => {
    wereqetAudio.unlock();
    engineRef.current?.nudgeNote(noteId, dx, dy);
  }, []);

  const handleChangeClusterLabel = React.useCallback(
    (clusterId: string, nextLabel: string) => {
      updateActiveBoard((board) => ({
        ...board,
        clusters: {
          ...board.clusters,
          [clusterId]: { id: clusterId, label: nextLabel },
        },
      }));
    },
    [updateActiveBoard],
  );

  // Pointer interaction state for note drag, desk pan, and Shift+drag wind gust
  const pointerStateRef = React.useRef<
    | { kind: "none" }
    | {
        kind: "note-pending";
        pointerId: number;
        noteId: string;
        startClientX: number;
        startClientY: number;
        altKey: boolean;
      }
    | {
        kind: "note-dragging";
        pointerId: number;
        noteId: string;
      }
    | {
        kind: "pan";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startCamX: number;
        startCamY: number;
      }
    | {
        kind: "gust";
        pointerId: number;
        startWorldX: number;
        startWorldY: number;
      }
  >({ kind: "none" });

  const handleNotePointerDown = React.useCallback(
    (noteId: string, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      wereqetAudio.unlock();

      setSelectedNoteId(noteId);
      if (editingNoteId && editingNoteId !== noteId) {
        setEditingNoteId(null);
      }
      bringNoteToFront(noteId);

      pointerStateRef.current = {
        kind: "note-pending",
        pointerId: e.pointerId,
        noteId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        altKey: e.altKey,
      };
      deskRef.current?.setPointerCapture(e.pointerId);
    },
    [bringNoteToFront, editingNoteId],
  );

  const handleDeskPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.button !== 1) return;
      wereqetAudio.unlock();

      setSelectedNoteId(null);
      setEditingNoteId(null);

      if (e.shiftKey && e.button === 0) {
        const w = screenToWorld(e.clientX, e.clientY);
        gustPreviewRef.current = {
          startX: w.x,
          startY: w.y,
          endX: w.x,
          endY: w.y,
        };
        pointerStateRef.current = {
          kind: "gust",
          pointerId: e.pointerId,
          startWorldX: w.x,
          startWorldY: w.y,
        };
        setIsGustDragging(true);
        deskRef.current?.setPointerCapture(e.pointerId);
        return;
      }

      pointerStateRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCamX: cameraRef.current.x,
        startCamY: cameraRef.current.y,
      };
      setIsPanning(true);
      deskRef.current?.setPointerCapture(e.pointerId);
    },
    [screenToWorld],
  );

  const handleDeskPointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const state = pointerStateRef.current;
      if (state.kind === "none" || state.pointerId !== e.pointerId) return;

      if (state.kind === "note-pending") {
        const dist = Math.hypot(
          e.clientX - state.startClientX,
          e.clientY - state.startClientY,
        );
        if (dist > 4) {
          const w = screenToWorld(e.clientX, e.clientY);
          engineRef.current?.startDrag(state.noteId, w.x, w.y, state.altKey || e.altKey);
          pointerStateRef.current = {
            kind: "note-dragging",
            pointerId: e.pointerId,
            noteId: state.noteId,
          };
          setDraggingNoteId(state.noteId);
        }
        return;
      }

      if (state.kind === "note-dragging") {
        const w = screenToWorld(e.clientX, e.clientY);
        engineRef.current?.moveDrag(w.x, w.y);
        return;
      }

      if (state.kind === "pan") {
        const dx = e.clientX - state.startClientX;
        const dy = e.clientY - state.startClientY;
        setCamera({
          x: state.startCamX + dx,
          y: state.startCamY + dy,
          zoom: cameraRef.current.zoom,
        });
        return;
      }

      if (state.kind === "gust") {
        const w = screenToWorld(e.clientX, e.clientY);
        gustPreviewRef.current = {
          startX: state.startWorldX,
          startY: state.startWorldY,
          endX: w.x,
          endY: w.y,
        };
      }
    },
    [screenToWorld, setCamera],
  );

  const finishPointerInteraction = React.useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerStateRef.current;
    if (state.kind === "none" || state.pointerId !== e.pointerId) return;

    if (deskRef.current?.hasPointerCapture(e.pointerId)) {
      deskRef.current.releasePointerCapture(e.pointerId);
    }

    if (state.kind === "note-dragging") {
      engineRef.current?.endDrag();
      setDraggingNoteId(null);
    } else if (state.kind === "pan") {
      setIsPanning(false);
    } else if (state.kind === "gust") {
      const preview = gustPreviewRef.current;
      gustPreviewRef.current = null;
      setIsGustDragging(false);
      if (preview) {
        const dx = preview.endX - preview.startX;
        const dy = preview.endY - preview.startY;
        const dist = Math.hypot(dx, dy);
        if (dist > 18) {
          const strength = Math.max(0.55, Math.min(1.4, dist / 260));
          engineRef.current?.applyWindGust(
            (preview.startX + preview.endX) * 0.5,
            (preview.startY + preview.endY) * 0.5,
            dx,
            dy,
            strength,
            720,
          );
        }
      }
    }

    pointerStateRef.current = { kind: "none" };
  }, []);

  const handleDeskWheel = React.useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      // Zoom smoothly around pointer
      const intensity = e.ctrlKey ? 0.0085 : 0.0018;
      const factor = Math.exp(-e.deltaY * intensity);
      zoomAtPoint(factor, e.clientX, e.clientY);
    },
    [zoomAtPoint],
  );

  const handleDeskDoubleClick = React.useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target !== deskRef.current && e.target !== gridRef.current) return;
      const w = screenToWorld(e.clientX, e.clientY);
      createNoteAt(w.x, w.y);
    },
    [createNoteAt, screenToWorld],
  );

  // Trigger manual wind gust across visible viewport
  const handleTriggerGust = React.useCallback(() => {
    wereqetAudio.unlock();
    const cam = cameraRef.current;
    const cx = -cam.x / cam.zoom;
    const cy = -cam.y / cam.zoom;
    engineRef.current?.applyWindGust(cx, cy, 1, -0.22, 1.05, 1100);
  }, []);

  const handleToggleTheme = React.useCallback(() => {
    const next = toggleThemeScheme();
    themeRef.current = next;
    setResolvedTheme(next);
  }, []);

  const handleToggleMute = React.useCallback(() => {
    wereqetAudio.unlock();
    const nextMuted = wereqetAudio.toggleMute();
    setMuted(nextMuted);
    toast(nextMuted ? "Sound muted" : "Paper & magnet sound on");
  }, []);

  // Multi-board actions
  const handleSelectBoard = React.useCallback((boardId: string) => {
    setStore((prev) => ({ ...prev, activeBoardId: boardId }));
  }, []);

  const handleCreateBoard = React.useCallback(() => {
    const count = store.boards.length + 1;
    const fresh = createBlankBoard(`Board ${count}`);
    setStore((prev) => ({
      ...prev,
      activeBoardId: fresh.id,
      boards: [fresh, ...prev.boards],
    }));
    toast(`Created “${fresh.name}”`);
  }, [store.boards.length]);

  const handleDuplicateBoard = React.useCallback(() => {
    const copy: Board = {
      ...activeBoard,
      id: createId("board"),
      name: `${activeBoard.name} Copy`.slice(0, 48),
      updatedAt: Date.now(),
      notes: activeBoard.notes.map((n) => ({ ...n })),
      clusters: { ...activeBoard.clusters },
      camera: { ...cameraRef.current },
    };
    setStore((prev) => ({
      ...prev,
      activeBoardId: copy.id,
      boards: [copy, ...prev.boards],
    }));
    toast(`Duplicated as “${copy.name}”`);
  }, [activeBoard]);

  const handleRenameBoard = React.useCallback((boardId: string, name: string) => {
    setStore((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id === boardId ? { ...b, name, updatedAt: Date.now() } : b,
      ),
    }));
  }, []);

  const handleDeleteBoard = React.useCallback((boardId: string) => {
    setStore((prev) => {
      if (prev.boards.length <= 1) return prev;
      const nextBoards = prev.boards.filter((b) => b.id !== boardId);
      const nextActive =
        prev.activeBoardId === boardId ? nextBoards[0].id : prev.activeBoardId;
      return { ...prev, activeBoardId: nextActive, boards: nextBoards };
    });
    toast("Board deleted");
  }, []);

  const handleResetStarter = React.useCallback(() => {
    const starter = createStarterBoard();
    setStore((prev) => ({
      ...prev,
      activeBoardId: starter.id,
      boards: [starter, ...prev.boards],
    }));
    toast("Added a fresh playable Studio Desk");
  }, []);

  // Share & Export actions
  const handleShareLink = React.useCallback(async () => {
    try {
      const url = await encodeBoardToShareUrl(activeBoard);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast("Compressed share link copied to clipboard");
      } else {
        window.location.hash = url.slice(url.indexOf("#"));
        toast("Share URL updated in address bar");
      }
    } catch {
      toast("Could not generate share link");
    }
  }, [activeBoard]);

  const handleExportPng = React.useCallback(() => {
    exportBoardPng(activeBoard, measuredHeightsRef.current, resolvedTheme === "dark");
    toast("Exported 2× PNG snapshot");
  }, [activeBoard, resolvedTheme]);

  const handleExportJson = React.useCallback(() => {
    exportBoardJson(activeBoard);
    toast("Exported board JSON");
  }, [activeBoard]);

  const handleImportJsonFile = React.useCallback((file: File) => {
    file
      .text()
      .then((text) => {
        const imported = parseImportedBoardJson(text);
        if (!imported) {
          toast("Invalid Wereqet board JSON file");
          return;
        }
        setStore((prev) => ({
          ...prev,
          activeBoardId: imported.id,
          boards: [imported, ...prev.boards],
        }));
        toast(`Imported “${imported.name}”`);
      })
      .catch(() => {
        toast("Could not read JSON file");
      });
  }, []);

  // Global keyboard shortcuts
  React.useEffect(() => {
    let pendingNewNoteKey = false;

    const onKeyDown = (e: KeyboardEvent) => {
      // Undo deleted note with Cmd/Ctrl+Z when not editing text
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !isTypingTarget(e.target)) {
        const last = undoStackRef.current.pop();
        if (last) {
          e.preventDefault();
          restoreDeletedNote(last);
          toast("Restored note");
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      const key = e.key;
      if ((key === "n" || key === "N") && !e.repeat) {
        e.preventDefault();
        pendingNewNoteKey = true;
      } else if (key === "b" || key === "B") {
        e.preventDefault();
        wereqetAudio.unlock();
        setBreezeEnabled((prev) => {
          const next = !prev;
          toast(next ? "Breeze mode on" : "Breeze mode off");
          return next;
        });
      } else if (key === "g" || key === "G") {
        e.preventDefault();
        handleTriggerGust();
      } else if (key === "d" || key === "D") {
        e.preventDefault();
        handleToggleTheme();
      } else if (key === "m" || key === "M") {
        e.preventDefault();
        handleToggleMute();
      } else if (key === "0") {
        e.preventDefault();
        handleResetView();
      } else if (key === "=" || key === "+") {
        e.preventDefault();
        zoomAtPoint(1.18);
      } else if (key === "-" || key === "_") {
        e.preventDefault();
        zoomAtPoint(1 / 1.18);
      } else if (key === "?") {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (key === "Escape") {
        setEditingNoteId(null);
        setSelectedNoteId(null);
        setShortcutsOpen(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pendingNewNoteKey && (e.key === "n" || e.key === "N")) {
        pendingNewNoteKey = false;
        e.preventDefault();
        handleAddNoteAtCenter();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    handleAddNoteAtCenter,
    handleResetView,
    handleToggleMute,
    handleToggleTheme,
    handleTriggerGust,
    restoreDeletedNote,
    zoomAtPoint,
  ]);

  // Compute multi-note clusters for ClusterLabel rendering
  const multiNoteClusters = React.useMemo(() => {
    const groups = new Map<string, Note[]>();
    for (const note of activeBoard.notes) {
      if (!note.clusterId) continue;
      const list = groups.get(note.clusterId) ?? [];
      list.push(note);
      groups.set(note.clusterId, list);
    }
    const result: Array<{
      id: string;
      label: string;
      count: number;
      x: number;
      y: number;
    }> = [];
    for (const [id, list] of groups) {
      if (list.length < 2) continue;
      result.push({
        id,
        label: activeBoard.clusters[id]?.label ?? "",
        count: list.length,
        x: Math.min(...list.map((n) => n.x)),
        y: Math.min(...list.map((n) => n.y)),
      });
    }
    return result;
  }, [activeBoard.clusters, activeBoard.notes]);

  const clusteredIds = React.useMemo(() => {
    const set = new Set<string>();
    for (const c of multiNoteClusters) set.add(c.id);
    return set;
  }, [multiNoteClusters]);

  return (
    <div className="wereqet-app">
      <HudBar
        boards={store.boards}
        activeBoard={activeBoard}
        breezeEnabled={breezeEnabled}
        muted={muted}
        zoom={zoomDisplay}
        onSelectBoard={handleSelectBoard}
        onCreateBoard={handleCreateBoard}
        onDuplicateBoard={handleDuplicateBoard}
        onRenameBoard={handleRenameBoard}
        onDeleteBoard={handleDeleteBoard}
        onResetStarter={handleResetStarter}
        onAddNote={handleAddNoteAtCenter}
        onToggleBreeze={(next) => {
          wereqetAudio.unlock();
          setBreezeEnabled(next);
        }}
        onTriggerGust={handleTriggerGust}
        onToggleTheme={handleToggleTheme}
        onToggleMute={handleToggleMute}
        onZoomIn={() => zoomAtPoint(1.2)}
        onZoomOut={() => zoomAtPoint(1 / 1.2)}
        onResetView={handleResetView}
        onShareLink={handleShareLink}
        onExportPng={handleExportPng}
        onExportJson={handleExportJson}
        onImportJsonFile={handleImportJsonFile}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <main
        ref={deskRef}
        className="wereqet-desk"
        aria-label={`Wereqet spatial desk: ${activeBoard.name}`}
        data-panning={isPanning ? "true" : "false"}
        data-gust-mode={isGustDragging ? "true" : "false"}
        onPointerDown={handleDeskPointerDown}
        onPointerMove={handleDeskPointerMove}
        onPointerUp={finishPointerInteraction}
        onPointerCancel={finishPointerInteraction}
        onWheel={handleDeskWheel}
        onDoubleClick={handleDeskDoubleClick}
      >
        <div ref={gridRef} className="wereqet-desk-grid" aria-hidden="true" />
        <div className="wereqet-desk-vignette" aria-hidden="true" />
        <canvas ref={airCanvasRef} className="wereqet-air-canvas" aria-hidden="true" />

        <div ref={worldRef} className="wereqet-world">
          {multiNoteClusters.map((cluster) => (
            <div
              key={cluster.id}
              ref={(el) => {
                if (el) clusterElementsRef.current.set(cluster.id, el);
                else clusterElementsRef.current.delete(cluster.id);
              }}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "max-content",
                zIndex: 12,
                transform: `translate3d(${Math.round(cluster.x)}px, ${Math.round(cluster.y - 38)}px, 0)`,
              }}
            >
              <ClusterLabel
                clusterId={cluster.id}
                label={cluster.label}
                noteCount={cluster.count}
                x={0}
                y={34}
                onChangeLabel={handleChangeClusterLabel}
              />
            </div>
          ))}

          {activeBoard.notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              selected={selectedNoteId === note.id}
              editing={editingNoteId === note.id}
              dragging={draggingNoteId === note.id}
              isClustered={Boolean(note.clusterId && clusteredIds.has(note.clusterId))}
              registerElement={registerNoteElement}
              onPointerDown={handleNotePointerDown}
              onSelect={setSelectedNoteId}
              onStartEdit={(id) => {
                setSelectedNoteId(id);
                setEditingNoteId(id);
              }}
              onStopEdit={(id) => {
                if (editingNoteId === id) setEditingNoteId(null);
              }}
              onChangeText={handleChangeText}
              onChangeTone={handleChangeTone}
              onTogglePin={handleTogglePin}
              onPeel={handlePeel}
              onDuplicate={handleDuplicate}
              onDelete={handleDeleteNote}
              onNudge={handleNudge}
            />
          ))}
        </div>
      </main>

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      <ToastRegion
        className="wereqet-toast-region"
        side="top"
        align="end"
        aria-label="Desk notifications"
      >
        {(t) => (
          <Toast key={t.id} className="wereqet-toast">
            <ToastTitle style={{ flex: 1 }}>{t.title}</ToastTitle>
            {t.action ? (
              <ToastAction
                className="wereqet-hud-btn"
                style={{
                  minHeight: "26px",
                  padding: "0 10px",
                  color: "var(--accent)",
                  fontWeight: 600,
                }}
              />
            ) : null}
            <ToastClose
              className="wereqet-note-tool-btn"
              aria-label="Dismiss notification"
            >
              ×
            </ToastClose>
          </Toast>
        )}
      </ToastRegion>
    </div>
  );
}
