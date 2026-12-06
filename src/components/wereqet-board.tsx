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
import { BoardHistoryManager } from "../lib/wereqet/history";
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
  exportBoardMarkdown,
  loadWorkspace,
  parseImportedBoardJson,
  saveWorkspace,
  subscribeWorkspaceStorage,
} from "../lib/wereqet/storage";
import {
  getResolvedTheme,
  subscribeThemeChanges,
  toggleThemeScheme,
  type ResolvedTheme,
} from "../lib/wereqet/theme";
import {
  BOARD_NAME_MAX_LENGTH,
  createId,
  normalizeZOrders,
  NOTE_TEXT_MAX_LENGTH,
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
import { SearchDialog } from "./search-dialog";
import { ShortcutsDialog } from "./shortcuts-dialog";

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.2;
const ZOOM_STEP_FACTOR = 1.2;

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

function hasOpenOverlay(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"], [role="menu"], [role="alertdialog"]',
    ),
  );
}

function getNextBoardName(boards: Board[]): string {
  const used = new Set(boards.map((b) => b.name.toLowerCase()));
  let idx = boards.length + 1;
  while (used.has(`board ${idx}`)) {
    idx++;
  }
  return `Board ${idx}`;
}

function checkStarterLine(board: Board, pattern: string): Board {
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

interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function WereqetBoard() {
  const [store, setStore] = React.useState<WorkspaceStore>(() => {
    const starter = createStarterBoard();
    return { version: 1, activeBoardId: starter.id, boards: [starter] };
  });
  const [hydrated, setHydrated] = React.useState(false);

  const [selectedNoteIds, setSelectedNoteIds] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  const [draggingNoteId, setDraggingNoteId] = React.useState<string | null>(null);
  const [isPanning, setIsPanning] = React.useState(false);
  const [isGustDragging, setIsGustDragging] = React.useState(false);
  const [marqueeRect, setMarqueeRect] = React.useState<MarqueeRect | null>(null);
  const [breezeEnabled, setBreezeEnabled] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [resolvedTheme, setResolvedTheme] = React.useState<ResolvedTheme>("light");
  const [zoomDisplay, setZoomDisplay] = React.useState(1);
  const [allNotesOffscreen, setAllNotesOffscreen] = React.useState(false);
  const [liveStatus, setLiveStatus] = React.useState("");

  const activeBoard = React.useMemo(
    () =>
      store.boards.find((b) => b.id === store.activeBoardId) ?? store.boards[0],
    [store],
  );

  // Latest-state refs so memoized callbacks & imperative handlers stay referentially stable
  const storeRef = React.useRef(store);
  storeRef.current = store;
  const activeBoardRef = React.useRef(activeBoard);
  activeBoardRef.current = activeBoard;
  const selectedIdsRef = React.useRef(selectedNoteIds);
  selectedIdsRef.current = selectedNoteIds;
  const editingNoteIdRef = React.useRef(editingNoteId);
  editingNoteIdRef.current = editingNoteId;
  const breezeEnabledRef = React.useRef(breezeEnabled);
  breezeEnabledRef.current = breezeEnabled;
  const lastToneRef = React.useRef<PaperTone>("parchment");
  const quotaWarnedRef = React.useRef(false);

  // Refs for imperative physics/DOM loop
  const deskRef = React.useRef<HTMLDivElement | null>(null);
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const worldRef = React.useRef<HTMLDivElement | null>(null);
  const airCanvasRef = React.useRef<HTMLCanvasElement | null>(null);

  const noteElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const clusterElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const measuredHeightsRef = React.useRef<Map<string, number>>(new Map());
  const lastNoteStylesRef = React.useRef<
    Map<string, { transform: string; shadow: string }>
  >(new Map());
  const lastClusterTransformRef = React.useRef<Map<string, string>>(new Map());
  const resizeObserverRef = React.useRef<ResizeObserver | null>(null);

  const cameraRef = React.useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const themeRef = React.useRef<ResolvedTheme>("light");
  const reducedMotionRef = React.useRef(false);
  const gustPreviewRef = React.useRef<GustGesturePreview | null>(null);
  const historyRef = React.useRef(new BoardHistoryManager());
  const editSessionSnapshotPushedRef = React.useRef<string | null>(null);
  const persistCameraDebounced = React.useRef<number | null>(null);

  // Event-driven rAF sleep/wake refs
  const rafIdRef = React.useRef<number | null>(null);
  const lastTickTimeRef = React.useRef<number>(0);
  const airLayerDirtyRef = React.useRef<boolean>(false);

  const announce = React.useCallback((message: string) => {
    setLiveStatus("");
    window.requestAnimationFrame(() => setLiveStatus(message));
  }, []);

  // Helper to update the active board in store with no-op bail-out
  const updateActiveBoard = React.useCallback(
    (updater: (board: Board) => Board) => {
      setStore((prev) => {
        const idx = prev.boards.findIndex((b) => b.id === prev.activeBoardId);
        if (idx === -1) return prev;
        const current = prev.boards[idx];
        const nextBoard = updater(current);
        if (nextBoard === current) return prev;
        const nextBoards = [...prev.boards];
        nextBoards[idx] = { ...nextBoard, updatedAt: Date.now() };
        return { ...prev, boards: nextBoards };
      });
    },
    [],
  );

  // Push current board state into per-board undo stack before mutating
  const pushUndoSnapshot = React.useCallback(() => {
    const board = activeBoardRef.current;
    historyRef.current.push(board.id, {
      notes: board.notes,
      clusters: board.clusters,
    });
  }, []);

  // Returns the active board merged with exact live physics positions
  const getLiveActiveBoard = React.useCallback((): Board => {
    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!engine || engine.bodies.size === 0) {
      return { ...board, camera: { ...cameraRef.current } };
    }
    const snap = new Map(engine.getPositionsSnapshot().map((u) => [u.id, u]));
    return {
      ...board,
      camera: { ...cameraRef.current },
      notes: board.notes.map((n) => {
        const u = snap.get(n.id);
        if (!u) return n;
        return {
          ...n,
          x: u.x,
          y: u.y,
          clusterId: u.clusterId !== undefined ? u.clusterId : n.clusterId,
        };
      }),
    };
  }, []);

  // Check if all notes on the board are currently scrolled out of the viewport
  const updateOffscreenIndicator = React.useCallback(() => {
    const desk = deskRef.current;
    const engine = engineRef.current;
    const board = activeBoardRef.current;
    if (!desk || board.notes.length === 0) {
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
      const nh = body ? body.h : measuredHeightsRef.current.get(note.id) ?? 136;
      const sx1 = w * 0.5 + cam.x + nx * cam.zoom;
      const sy1 = h * 0.5 + cam.y + ny * cam.zoom;
      const sx2 = sx1 + nw * cam.zoom;
      const sy2 = sy1 + nh * cam.zoom;
      if (sx2 > 16 && sx1 < w - 16 && sy2 > 16 && sy1 < h - 16) {
        anyVisible = true;
        break;
      }
    }
    setAllNotesOffscreen(!anyVisible);
  }, []);

  // Apply live GPU transforms, physical shadows, cluster labels, and Canvas 2D air layer
  const renderFrameToDom = React.useCallback((forceAll = false) => {
    const engine = engineRef.current;
    const desk = deskRef.current;
    const canvas = airCanvasRef.current;
    const cam = cameraRef.current;
    const isNight = themeRef.current === "dark";
    const reduced = reducedMotionRef.current;

    if (!engine || !desk) return;

    const clusterBounds = new Map<
      string,
      { minX: number; minY: number; count: number }
    >();

    for (const body of engine.bodies.values()) {
      const el = noteElementsRef.current.get(body.id);
      if (el) {
        const transform = formatPaperTransform(body, reduced);
        const shadow = computePaperShadow(body.z, isNight);
        const prev = lastNoteStylesRef.current.get(body.id);
        if (forceAll || !prev || prev.transform !== transform) {
          el.style.transform = transform;
        }
        if (forceAll || !prev || prev.shadow !== shadow) {
          el.style.boxShadow = shadow;
        }
        if (!prev || prev.transform !== transform || prev.shadow !== shadow) {
          lastNoteStylesRef.current.set(body.id, { transform, shadow });
        }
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

    for (const [clusterId, bounds] of clusterBounds) {
      const labelEl = clusterElementsRef.current.get(clusterId);
      if (labelEl && bounds.count >= 2) {
        const nextTransform = `translate3d(${Math.round(bounds.minX)}px, ${Math.round(bounds.minY - 38)}px, 0)`;
        if (forceAll || lastClusterTransformRef.current.get(clusterId) !== nextTransform) {
          labelEl.style.transform = nextTransform;
          lastClusterTransformRef.current.set(clusterId, nextTransform);
        }
      }
    }

    // Only draw/clear the Canvas 2D air layer when there is something to draw or clear
    const hasAirVisuals =
      Boolean(engine.activeCue) ||
      engine.effects.length > 0 ||
      Boolean(gustPreviewRef.current);

    if (canvas && (hasAirVisuals || airLayerDirtyRef.current || forceAll)) {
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
      airLayerDirtyRef.current = hasAirVisuals;
    }
  }, []);

  // Wake the rAF physics loop on demand; sleeps automatically when idle
  const wakeLoop = React.useCallback(() => {
    if (rafIdRef.current !== null || typeof window === "undefined") return;
    lastTickTimeRef.current = performance.now();

    const tick = (now: number) => {
      rafIdRef.current = null;
      const dt = (now - lastTickTimeRef.current) / 1000;
      lastTickTimeRef.current = now;

      const engine = engineRef.current;
      const cam = cameraRef.current;
      let keepRunning = false;

      if (engine) {
        const viewportCenterWorld = {
          x: -cam.x / cam.zoom,
          y: -cam.y / cam.zoom,
        };
        const anyMotion = engine.step(dt, viewportCenterWorld);
        renderFrameToDom(false);
        keepRunning = anyMotion || Boolean(gustPreviewRef.current);
      }

      if (keepRunning) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        updateOffscreenIndicator();
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [renderFrameToDom, updateOffscreenIndicator]);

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
          // Preserve user label if merging a labeled cluster into an unlabeled target cluster
          if (newClusterId && removedClusterIds && removedClusterIds.length > 0) {
            if (!nextClusters[newClusterId]?.label?.trim()) {
              for (const rem of removedClusterIds) {
                const candidate = board.clusters[rem]?.label?.trim();
                if (candidate) {
                  nextClusters[newClusterId] = { id: newClusterId, label: candidate };
                  break;
                }
              }
            }
          }
          if (removedClusterIds) {
            for (const rem of removedClusterIds) {
              if (rem !== newClusterId) {
                delete nextClusters[rem];
              }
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
        updateActiveBoard((board) => {
          let next = checkStarterLine(board, "Flick a note across the desk");
          const target = next.notes.find((n) => n.id === noteId);
          if (target?.flickCue) {
            next = {
              ...next,
              notes: next.notes.map((n) =>
                n.id === noteId ? { ...n, flickCue: false } : n,
              ),
            };
          }
          return next;
        });
      },
      onSnap: (intensity) => {
        wereqetAudio.playSnap(intensity);
        updateActiveBoard((board) =>
          checkStarterLine(board, "Snap it onto this cluster"),
        );
        announce("Note snapped into cluster");
      },
      onPeel: () => {
        wereqetAudio.playPeel();
        announce("Note peeled free from cluster");
      },
      onGust: (strength) => {
        wereqetAudio.playGust(strength);
      },
    });
  }

  // Apply camera transform imperatively to world, zoom-compensated chrome, and dot grid
  const applyCameraDom = React.useCallback(
    (cam: Camera) => {
      const desk = deskRef.current;
      const world = worldRef.current;
      const grid = gridRef.current;
      if (!desk || !world) return;

      const w = desk.clientWidth;
      const h = desk.clientHeight;
      const tx = w * 0.5 + cam.x;
      const ty = h * 0.5 + cam.y;

      world.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${cam.zoom.toFixed(4)})`;

      // Clamp inverse zoom so floating toolbars & cluster pills stay readable at extreme zoom
      const invZoom = Math.max(0.82, Math.min(1.85, 1 / cam.zoom));
      world.style.setProperty("--inv-zoom", invZoom.toFixed(3));

      if (grid) {
        const pitch = 24 * cam.zoom;
        grid.style.backgroundSize = `${pitch.toFixed(2)}px ${pitch.toFixed(2)}px`;
        grid.style.backgroundPosition = `${tx.toFixed(2)}px ${ty.toFixed(2)}px`;
      }

      if (airLayerDirtyRef.current) {
        renderFrameToDom(false);
      }
      updateOffscreenIndicator();
    },
    [renderFrameToDom, updateOffscreenIndicator],
  );

  // Client mount: load workspace, decode shared URL, subscribe to theme, storage, and reduced motion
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
          Math.min(
            1,
            Math.min(desk.clientWidth / contentW, desk.clientHeight / contentH),
          ),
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
      wereqetAudio.setBreezeAmbient(breezeEnabledRef.current && !reduced);
      renderFrameToDom(true);
    };
    syncRm();
    rmMedia?.addEventListener("change", syncRm);

    const unsubTheme = subscribeThemeChanges((next) => {
      themeRef.current = next;
      setResolvedTheme(next);
      renderFrameToDom(true);
    });

    const unsubStorage = subscribeWorkspaceStorage((externalStore) => {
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
          const fitted = computeInitialCamera(sharedBoard);
          cameraRef.current = fitted;
          setZoomDisplay(fitted.zoom);
          applyCameraDom(fitted);
          saveWorkspace(nextStore);
          window.history.replaceState(null, "", window.location.pathname);
          toast(`Opened shared board “${sharedBoard.name}”`);
        } else {
          window.history.replaceState(null, "", window.location.pathname);
          toast("Share link was invalid or corrupted");
          setStore(initial);
          const active =
            initial.boards.find((b) => b.id === initial.activeBoardId) ??
            initial.boards[0];
          const fitted = computeInitialCamera(active);
          cameraRef.current = fitted;
          setZoomDisplay(fitted.zoom);
          applyCameraDom(fitted);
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
      unsubStorage();
      if (persistCameraDebounced.current) {
        window.clearTimeout(persistCameraDebounced.current);
      }
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      wereqetAudio.setBreezeAmbient(false);
    };
  }, [applyCameraDom, renderFrameToDom]);

  // Persist workspace safely with quota warning & unload flush
  const flushSaveNow = React.useCallback(() => {
    if (!hydrated) return;
    const current = storeRef.current;
    const liveBoard = getLiveActiveBoard();
    const nextStore: WorkspaceStore = {
      ...current,
      boards: current.boards.map((b) =>
        b.id === liveBoard.id ? liveBoard : b,
      ),
    };
    const res = saveWorkspace(nextStore);
    if (!res.ok && res.quotaExceeded && !quotaWarnedRef.current) {
      quotaWarnedRef.current = true;
      toast("Browser storage is full — export JSON to back up your boards");
    }
  }, [getLiveActiveBoard, hydrated]);

  React.useEffect(() => {
    if (!hydrated) return;
    const handle = window.setTimeout(() => {
      const res = saveWorkspace(store);
      if (!res.ok && res.quotaExceeded && !quotaWarnedRef.current) {
        quotaWarnedRef.current = true;
        toast("Browser storage is full — export JSON to back up your boards");
      }
    }, 280);
    return () => window.clearTimeout(handle);
  }, [store, hydrated]);

  React.useEffect(() => {
    const onUnload = () => flushSaveNow();
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
    };
  }, [flushSaveNow]);

  // Sync physics engine whenever active board notes change
  React.useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.syncFromNotes(activeBoard.notes);
    renderFrameToDom(true);
    wakeLoop();
  }, [activeBoard.id, activeBoard.notes, renderFrameToDom, wakeLoop]);

  // When switching boards, reset camera, physics, cached heights, and pending timers cleanly
  const prevBoardIdRef = React.useRef(activeBoard.id);
  React.useEffect(() => {
    if (prevBoardIdRef.current !== activeBoard.id) {
      prevBoardIdRef.current = activeBoard.id;
      if (persistCameraDebounced.current) {
        window.clearTimeout(persistCameraDebounced.current);
        persistCameraDebounced.current = null;
      }
      measuredHeightsRef.current.clear();
      lastNoteStylesRef.current.clear();
      lastClusterTransformRef.current.clear();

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
      setSelectedNoteIds(new Set());
      setEditingNoteId(null);
      renderFrameToDom(true);
      wakeLoop();
    }
  }, [activeBoard, applyCameraDom, renderFrameToDom, wakeLoop]);

  // Sync breeze mode to physics + audio
  React.useEffect(() => {
    const engine = engineRef.current;
    if (engine) {
      engine.breezeEnabled = breezeEnabled;
      if (!breezeEnabled) {
        engine.flushCommit();
      }
    }
    wereqetAudio.setBreezeAmbient(breezeEnabled && !reducedMotionRef.current);
    wakeLoop();
  }, [breezeEnabled, wakeLoop]);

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

  const registerNoteElement = React.useCallback(
    (id: string, el: HTMLElement | null) => {
      const prev = noteElementsRef.current.get(id);
      if (prev && prev !== el) {
        resizeObserverRef.current?.unobserve(prev);
      }
      if (el) {
        noteElementsRef.current.set(id, el);
        resizeObserverRef.current?.observe(el);
        measuredHeightsRef.current.set(id, el.offsetHeight);
        engineRef.current?.updateBodyDimensions(id, el.offsetWidth, el.offsetHeight);
        // Apply immediate transform & shadow so newly mounted notes never flash at (0, 0)
        const body = engineRef.current?.bodies.get(id);
        if (body) {
          const transform = formatPaperTransform(body, reducedMotionRef.current);
          const shadow = computePaperShadow(body.z, themeRef.current === "dark");
          el.style.transform = transform;
          el.style.boxShadow = shadow;
          lastNoteStylesRef.current.set(id, { transform, shadow });
        }
      } else {
        noteElementsRef.current.delete(id);
        lastNoteStylesRef.current.delete(id);
      }
    },
    [],
  );

  const registerClusterElement = React.useCallback(
    (clusterId: string, el: HTMLElement | null) => {
      if (el) {
        clusterElementsRef.current.set(clusterId, el);
      } else {
        clusterElementsRef.current.delete(clusterId);
        lastClusterTransformRef.current.delete(clusterId);
      }
    },
    [],
  );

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
      renderFrameToDom(true);
    };
    syncSize();
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, [applyCameraDom, renderFrameToDom]);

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

      const targetBoardId = activeBoardRef.current.id;
      if (persistCameraDebounced.current) {
        window.clearTimeout(persistCameraDebounced.current);
      }
      persistCameraDebounced.current = window.setTimeout(() => {
        persistCameraDebounced.current = null;
        if (activeBoardRef.current.id !== targetBoardId) return;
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

  // Native non-passive wheel listener so ctrlKey pinch-zoom and wheel zoom never warn or leak to browser
  React.useEffect(() => {
    const desk = deskRef.current;
    if (!desk) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const intensity = e.ctrlKey ? 0.0085 : 0.0018;
      const factor = Math.exp(-e.deltaY * intensity);
      zoomAtPoint(factor, e.clientX, e.clientY);
    };
    desk.addEventListener("wheel", onWheel, { passive: false });
    return () => desk.removeEventListener("wheel", onWheel);
  }, [zoomAtPoint]);

  const handleResetView = React.useCallback(() => {
    const desk = deskRef.current;
    const notes = activeBoardRef.current.notes;
    if (!desk || notes.length === 0) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      announce("View reset to center");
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
      Math.min(
        1.05,
        Math.min(desk.clientWidth / contentW, desk.clientHeight / contentH),
      ),
    );
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    setCamera({
      x: -cx * fitZoom,
      y: -cy * fitZoom,
      zoom: fitZoom,
    });
    announce("View fitted to all notes");
  }, [announce, setCamera]);

  const focusNoteDom = React.useCallback((noteId: string) => {
    window.requestAnimationFrame(() => {
      noteElementsRef.current.get(noteId)?.focus({ preventScroll: true });
    });
  }, []);

  const handleJumpToNote = React.useCallback(
    (noteId: string) => {
      const note = activeBoardRef.current.notes.find((n) => n.id === noteId);
      if (!note) return;
      const body = engineRef.current?.bodies.get(noteId);
      const nx = body ? body.x : note.x;
      const ny = body ? body.y : note.y;
      const nh = body ? body.h : measuredHeightsRef.current.get(noteId) ?? 136;
      const nextZoom = Math.max(0.9, Math.min(1.25, cameraRef.current.zoom));
      const cx = nx + note.width * 0.5;
      const cy = ny + nh * 0.5;
      setCamera({
        x: -cx * nextZoom,
        y: -cy * nextZoom,
        zoom: nextZoom,
      });
      setSelectedNoteIds(new Set([noteId]));
      setEditingNoteId(null);
      focusNoteDom(noteId);
    },
    [focusNoteDom, setCamera],
  );

  // Note CRUD actions (all referentially stable for NoteCard React.memo!)
  const createNoteAt = React.useCallback(
    (
      worldX: number,
      worldY: number,
      options?: { tone?: PaperTone; text?: string; autoEdit?: boolean },
    ) => {
      wereqetAudio.unlock();
      pushUndoSnapshot();
      const id = createId("n");
      const tone = options?.tone ?? lastToneRef.current;
      const text = (options?.text ?? "").slice(0, NOTE_TEXT_MAX_LENGTH);
      const autoEdit = options?.autoEdit ?? true;

      updateActiveBoard((board) => {
        const normalized = normalizeZOrders(board.notes);
        const nextZ = normalized.length + 1;
        const newNote: Note = {
          id,
          text,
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
          notes: [...normalized, newNote],
        };
      });

      setSelectedNoteIds(new Set([id]));
      setEditingNoteId(autoEdit ? id : null);
      if (!autoEdit) {
        focusNoteDom(id);
      }
      window.requestAnimationFrame(() => {
        engineRef.current?.tossInNote(id);
        wakeLoop();
      });
    },
    [focusNoteDom, pushUndoSnapshot, updateActiveBoard, wakeLoop],
  );

  const handleAddNoteAtCenter = React.useCallback(() => {
    const cam = cameraRef.current;
    const jitterX = (Math.random() - 0.5) * 64;
    const jitterY = (Math.random() - 0.5) * 48;
    createNoteAt(-cam.x / cam.zoom + jitterX, -cam.y / cam.zoom + jitterY);
  }, [createNoteAt]);

  const bringNoteToFront = React.useCallback(
    (noteId: string) => {
      updateActiveBoard((board) => {
        const maxZ = board.notes.reduce((m, n) => Math.max(m, n.zOrder), 0);
        const target = board.notes.find((n) => n.id === noteId);
        if (!target || target.zOrder === maxZ) return board;
        const updated = board.notes.map((n) =>
          n.id === noteId ? { ...n, zOrder: maxZ + 1 } : n,
        );
        return {
          ...board,
          notes:
            maxZ > board.notes.length + 24 ? normalizeZOrders(updated) : updated,
        };
      });
    },
    [updateActiveBoard],
  );

  const handleSelectSingleNote = React.useCallback((noteId: string) => {
    setSelectedNoteIds((prev) => {
      if (prev.size === 1 && prev.has(noteId)) return prev;
      return new Set([noteId]);
    });
  }, []);

  const handleStartEdit = React.useCallback((noteId: string) => {
    editSessionSnapshotPushedRef.current = null;
    setSelectedNoteIds(new Set([noteId]));
    setEditingNoteId(noteId);
  }, []);

  const handleStopEdit = React.useCallback((noteId: string) => {
    editSessionSnapshotPushedRef.current = null;
    setEditingNoteId((prev) => (prev === noteId ? null : prev));
  }, []);

  const handleChangeText = React.useCallback(
    (noteId: string, nextText: string) => {
      // Push one undo snapshot per editing session (or checkbox toggle)
      if (editSessionSnapshotPushedRef.current !== noteId) {
        pushUndoSnapshot();
        editSessionSnapshotPushedRef.current =
          editingNoteIdRef.current === noteId ? noteId : null;
      }
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                text: nextText.slice(0, NOTE_TEXT_MAX_LENGTH),
                flickCue: false,
              }
            : n,
        ),
      }));
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  const handleChangeTone = React.useCallback(
    (noteId: string, tone: PaperTone) => {
      lastToneRef.current = tone;
      pushUndoSnapshot();
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) => (n.id === noteId ? { ...n, tone } : n)),
      }));
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  const handleBatchTone = React.useCallback(
    (tone: PaperTone) => {
      const ids = selectedIdsRef.current;
      if (ids.size === 0) return;
      lastToneRef.current = tone;
      pushUndoSnapshot();
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) => (ids.has(n.id) ? { ...n, tone } : n)),
      }));
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  const handleTogglePin = React.useCallback(
    (noteId: string) => {
      wereqetAudio.unlock();
      const target = activeBoardRef.current.notes.find((n) => n.id === noteId);
      if (!target) return;
      const nextPinned = !target.pinned;
      pushUndoSnapshot();
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) =>
          n.id === noteId ? { ...n, pinned: nextPinned } : n,
        ),
      }));
      wereqetAudio.playPin(nextPinned);
      announce(nextPinned ? "Note pinned" : "Note unpinned");
    },
    [announce, pushUndoSnapshot, updateActiveBoard],
  );

  const handleBatchTogglePin = React.useCallback(() => {
    const ids = selectedIdsRef.current;
    if (ids.size === 0) return;
    wereqetAudio.unlock();
    const selectedNotes = activeBoardRef.current.notes.filter((n) =>
      ids.has(n.id),
    );
    const nextPinned = selectedNotes.some((n) => !n.pinned);
    pushUndoSnapshot();
    updateActiveBoard((board) => ({
      ...board,
      notes: board.notes.map((n) =>
        ids.has(n.id) ? { ...n, pinned: nextPinned } : n,
      ),
    }));
    wereqetAudio.playPin(nextPinned);
    toast(
      nextPinned
        ? `Pinned ${ids.size} notes`
        : `Unpinned ${ids.size} notes`,
    );
  }, [pushUndoSnapshot, updateActiveBoard]);

  const handlePeel = React.useCallback(
    (noteId: string) => {
      wereqetAudio.unlock();
      pushUndoSnapshot();
      engineRef.current?.peelNote(noteId);
      wakeLoop();
    },
    [pushUndoSnapshot, wakeLoop],
  );

  const handleDuplicate = React.useCallback(
    (noteId: string) => {
      const source = activeBoardRef.current.notes.find((n) => n.id === noteId);
      if (!source) return;
      pushUndoSnapshot();
      const body = engineRef.current?.bodies.get(noteId);
      const id = createId("n");
      updateActiveBoard((board) => {
        const normalized = normalizeZOrders(board.notes);
        const copy: Note = {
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
        };
        return { ...board, notes: [...normalized, copy] };
      });
      setSelectedNoteIds(new Set([id]));
      focusNoteDom(id);
      window.requestAnimationFrame(() => {
        engineRef.current?.tossInNote(id);
        wakeLoop();
      });
    },
    [focusNoteDom, pushUndoSnapshot, updateActiveBoard, wakeLoop],
  );

  const handleUndo = React.useCallback(() => {
    const board = getLiveActiveBoard();
    const prev = historyRef.current.undo(board.id, {
      notes: board.notes,
      clusters: board.clusters,
    });
    if (!prev) return false;
    updateActiveBoard((b) => ({
      ...b,
      notes: prev.notes,
      clusters: prev.clusters,
    }));
    setEditingNoteId(null);
    toast("Undid change");
    return true;
  }, [getLiveActiveBoard, updateActiveBoard]);

  const handleRedo = React.useCallback(() => {
    const board = getLiveActiveBoard();
    const next = historyRef.current.redo(board.id, {
      notes: board.notes,
      clusters: board.clusters,
    });
    if (!next) return false;
    updateActiveBoard((b) => ({
      ...b,
      notes: next.notes,
      clusters: next.clusters,
    }));
    setEditingNoteId(null);
    toast("Redid change");
    return true;
  }, [getLiveActiveBoard, updateActiveBoard]);

  const deleteNotesById = React.useCallback(
    (idsToDelete: Set<string>) => {
      if (idsToDelete.size === 0) return;
      const board = activeBoardRef.current;
      const existingCount = board.notes.filter((n) =>
        idsToDelete.has(n.id),
      ).length;
      if (existingCount === 0) return;

      pushUndoSnapshot();
      const targetBoardId = board.id;

      updateActiveBoard((current) => {
        const remaining = current.notes.filter((n) => !idsToDelete.has(n.id));
        const nextClusters = { ...current.clusters };
        const clusterCounts = new Map<string, number>();
        for (const n of remaining) {
          if (n.clusterId) {
            clusterCounts.set(
              n.clusterId,
              (clusterCounts.get(n.clusterId) ?? 0) + 1,
            );
          }
        }
        const dissolved = new Set<string>();
        for (const cid of Object.keys(nextClusters)) {
          if ((clusterCounts.get(cid) ?? 0) < 2) {
            delete nextClusters[cid];
            dissolved.add(cid);
          }
        }
        const nextNotes = remaining.map((n) =>
          n.clusterId && dissolved.has(n.clusterId)
            ? { ...n, clusterId: null }
            : n,
        );
        return { ...current, notes: nextNotes, clusters: nextClusters };
      });

      setSelectedNoteIds((prev) => {
        const next = new Set(prev);
        for (const id of idsToDelete) next.delete(id);
        return next;
      });
      if (editingNoteIdRef.current && idsToDelete.has(editingNoteIdRef.current)) {
        setEditingNoteId(null);
      }

      toast(existingCount === 1 ? "Note removed" : `${existingCount} notes removed`, {
        action: {
          label: "Undo",
          onAction: () => {
            if (activeBoardRef.current.id === targetBoardId) {
              handleUndo();
            }
          },
        },
      });
    },
    [handleUndo, pushUndoSnapshot, updateActiveBoard],
  );

  const handleDeleteNote = React.useCallback(
    (noteId: string) => {
      const sel = selectedIdsRef.current;
      if (sel.size > 1 && sel.has(noteId)) {
        deleteNotesById(new Set(sel));
      } else {
        deleteNotesById(new Set([noteId]));
      }
    },
    [deleteNotesById],
  );

  const handleNudge = React.useCallback(
    (noteId: string, dx: number, dy: number) => {
      wereqetAudio.unlock();
      pushUndoSnapshot();
      const sel = selectedIdsRef.current;
      const targets = sel.size > 1 && sel.has(noteId) ? Array.from(sel) : [noteId];
      engineRef.current?.nudgeNotes(targets, dx, dy);
      wakeLoop();
    },
    [pushUndoSnapshot, wakeLoop],
  );

  const handleChangeClusterLabel = React.useCallback(
    (clusterId: string, nextLabel: string) => {
      pushUndoSnapshot();
      updateActiveBoard((board) => ({
        ...board,
        clusters: {
          ...board.clusters,
          [clusterId]: { id: clusterId, label: nextLabel },
        },
      }));
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  // Pointer & multi-touch state (note drag, desk pan, Shift+drag gust, Cmd/Ctrl+drag marquee, 2-finger pinch)
  const activeTouchesRef = React.useRef<Map<number, { x: number; y: number }>>(
    new Map(),
  );
  const pinchStateRef = React.useRef<{
    dist: number;
    midX: number;
    midY: number;
    startCam: Camera;
  } | null>(null);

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
    | {
        kind: "marquee";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        additive: boolean;
      }
  >({ kind: "none" });

  const handleNotePointerDown = React.useCallback(
    (noteId: string, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      wereqetAudio.unlock();

      if (e.shiftKey) {
        setSelectedNoteIds((prev) => {
          const next = new Set(prev);
          if (next.has(noteId)) next.delete(noteId);
          else next.add(noteId);
          return next;
        });
        return;
      }

      if (!selectedIdsRef.current.has(noteId)) {
        setSelectedNoteIds(new Set([noteId]));
      }
      if (editingNoteIdRef.current && editingNoteIdRef.current !== noteId) {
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
    },
    [bringNoteToFront],
  );

  const handleDeskPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch") {
        activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouchesRef.current.size === 2) {
          // Enter two-finger pinch-to-zoom + pan
          const pts = Array.from(activeTouchesRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          pinchStateRef.current = {
            dist: Math.max(10, dist),
            midX: (pts[0].x + pts[1].x) * 0.5,
            midY: (pts[0].y + pts[1].y) * 0.5,
            startCam: { ...cameraRef.current },
          };
          pointerStateRef.current = { kind: "none" };
          setIsPanning(false);
          return;
        }
      }

      if (e.button !== 0 && e.button !== 1) return;
      wereqetAudio.unlock();

      if (!e.shiftKey && !e.metaKey && !e.ctrlKey) {
        setSelectedNoteIds(new Set());
      }
      setEditingNoteId(null);

      // Cmd/Ctrl+drag on empty desk starts marquee rubber-band selection
      if ((e.metaKey || e.ctrlKey) && e.button === 0) {
        pointerStateRef.current = {
          kind: "marquee",
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          additive: e.shiftKey,
        };
        deskRef.current?.setPointerCapture(e.pointerId);
        return;
      }

      // Shift+drag sweeps a directional wind gust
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
        wakeLoop();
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
      // Only capture on drag movement (so double-tap on touchscreens isn't swallowed)
    },
    [screenToWorld, wakeLoop],
  );

  const handleDeskPointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch" && activeTouchesRef.current.has(e.pointerId)) {
        activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pinch = pinchStateRef.current;
        if (pinch && activeTouchesRef.current.size === 2) {
          const desk = deskRef.current;
          if (!desk) return;
          const pts = Array.from(activeTouchesRef.current.values());
          const newDist = Math.max(
            10,
            Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          );
          const newMidX = (pts[0].x + pts[1].x) * 0.5;
          const newMidY = (pts[0].y + pts[1].y) * 0.5;
          const factor = newDist / pinch.dist;
          const nextZoom = Math.max(
            MIN_ZOOM,
            Math.min(MAX_ZOOM, pinch.startCam.zoom * factor),
          );
          const rect = desk.getBoundingClientRect();
          const startPx = pinch.midX - rect.left - rect.width * 0.5;
          const startPy = pinch.midY - rect.top - rect.height * 0.5;
          const curPx = newMidX - rect.left - rect.width * 0.5;
          const curPy = newMidY - rect.top - rect.height * 0.5;
          const worldX = (startPx - pinch.startCam.x) / pinch.startCam.zoom;
          const worldY = (startPy - pinch.startCam.y) / pinch.startCam.zoom;
          setCamera({
            x: curPx - worldX * nextZoom,
            y: curPy - worldY * nextZoom,
            zoom: nextZoom,
          });
          return;
        }
      }

      const state = pointerStateRef.current;
      if (state.kind === "none" || state.pointerId !== e.pointerId) return;

      if (state.kind === "note-pending") {
        const dist = Math.hypot(
          e.clientX - state.startClientX,
          e.clientY - state.startClientY,
        );
        if (dist > 4) {
          pushUndoSnapshot();
          const w = screenToWorld(e.clientX, e.clientY);
          engineRef.current?.startDrag(
            state.noteId,
            w.x,
            w.y,
            state.altKey || e.altKey,
            selectedIdsRef.current,
          );
          pointerStateRef.current = {
            kind: "note-dragging",
            pointerId: e.pointerId,
            noteId: state.noteId,
          };
          deskRef.current?.setPointerCapture(e.pointerId);
          setDraggingNoteId(state.noteId);
          wakeLoop();
        }
        return;
      }

      if (state.kind === "note-dragging") {
        const w = screenToWorld(e.clientX, e.clientY);
        engineRef.current?.moveDrag(w.x, w.y);
        wakeLoop();
        return;
      }

      if (state.kind === "pan") {
        const dx = e.clientX - state.startClientX;
        const dy = e.clientY - state.startClientY;
        if (Math.hypot(dx, dy) > 3) {
          if (!deskRef.current?.hasPointerCapture(e.pointerId)) {
            deskRef.current?.setPointerCapture(e.pointerId);
            setIsPanning(true);
          }
          setCamera({
            x: state.startCamX + dx,
            y: state.startCamY + dy,
            zoom: cameraRef.current.zoom,
          });
        }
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
        wakeLoop();
        return;
      }

      if (state.kind === "marquee") {
        const desk = deskRef.current;
        if (!desk) return;
        const rect = desk.getBoundingClientRect();
        const x1 = Math.min(state.startClientX, e.clientX) - rect.left;
        const y1 = Math.min(state.startClientY, e.clientY) - rect.top;
        const w = Math.abs(e.clientX - state.startClientX);
        const h = Math.abs(e.clientY - state.startClientY);
        setMarqueeRect({ left: x1, top: y1, width: w, height: h });
      }
    },
    [pushUndoSnapshot, screenToWorld, setCamera, wakeLoop],
  );

  const finishPointerInteraction = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch") {
        activeTouchesRef.current.delete(e.pointerId);
        if (activeTouchesRef.current.size < 2) {
          pinchStateRef.current = null;
        }
      }

      const state = pointerStateRef.current;
      if (state.kind === "none" || state.pointerId !== e.pointerId) return;

      if (deskRef.current?.hasPointerCapture(e.pointerId)) {
        deskRef.current.releasePointerCapture(e.pointerId);
      }

      if (state.kind === "note-dragging") {
        engineRef.current?.endDrag();
        setDraggingNoteId(null);
        wakeLoop();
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
            pushUndoSnapshot();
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
        wakeLoop();
      } else if (state.kind === "marquee") {
        const w1 = screenToWorld(state.startClientX, state.startClientY);
        const w2 = screenToWorld(e.clientX, e.clientY);
        const minX = Math.min(w1.x, w2.x);
        const maxX = Math.max(w1.x, w2.x);
        const minY = Math.min(w1.y, w2.y);
        const maxY = Math.max(w1.y, w2.y);

        if (maxX - minX > 6 || maxY - minY > 6) {
          const hit = new Set<string>(state.additive ? selectedIdsRef.current : []);
          const engine = engineRef.current;
          for (const note of activeBoardRef.current.notes) {
            const body = engine?.bodies.get(note.id);
            const nx = body ? body.x : note.x;
            const ny = body ? body.y : note.y;
            const nw = body ? body.w : note.width;
            const nh =
              body ? body.h : measuredHeightsRef.current.get(note.id) ?? 136;
            if (nx < maxX && nx + nw > minX && ny < maxY && ny + nh > minY) {
              hit.add(note.id);
            }
          }
          setSelectedNoteIds(hit);
        }
        setMarqueeRect(null);
      }

      pointerStateRef.current = { kind: "none" };
    },
    [pushUndoSnapshot, screenToWorld, wakeLoop],
  );

  const handleDeskDoubleClick = React.useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(".wereqet-note, .wereqet-cluster-label")
      ) {
        return;
      }
      if (e.target !== deskRef.current && e.target !== gridRef.current) return;
      const w = screenToWorld(e.clientX, e.clientY);
      createNoteAt(w.x, w.y);
    },
    [createNoteAt, screenToWorld],
  );

  // Unified Breeze toggle with consistent toast & reduced-motion explanation
  const handleToggleBreeze = React.useCallback(
    (next: boolean) => {
      wereqetAudio.unlock();
      if (next && reducedMotionRef.current) {
        setBreezeEnabled(false);
        toast("Breeze motion is paused while Reduced Motion is enabled");
        announce("Breeze mode unavailable with Reduced Motion enabled");
        return;
      }
      setBreezeEnabled(next);
      if (next) {
        updateActiveBoard((board) =>
          checkStarterLine(board, "Press B for Breeze mode"),
        );
      }
      toast(next ? "Breeze mode on" : "Breeze mode off");
      announce(next ? "Breeze mode enabled" : "Breeze mode disabled");
    },
    [announce, updateActiveBoard],
  );

  // Trigger manual wind gust across visible viewport
  const handleTriggerGust = React.useCallback(() => {
    wereqetAudio.unlock();
    pushUndoSnapshot();
    const cam = cameraRef.current;
    const cx = -cam.x / cam.zoom;
    const cy = -cam.y / cam.zoom;
    engineRef.current?.applyWindGust(cx, cy, 1, -0.22, 1.05, 1100);
    wakeLoop();
  }, [pushUndoSnapshot, wakeLoop]);

  const handleToggleTheme = React.useCallback(() => {
    const next = toggleThemeScheme();
    themeRef.current = next;
    setResolvedTheme(next);
    renderFrameToDom(true);
  }, [renderFrameToDom]);

  const handleToggleMute = React.useCallback(() => {
    wereqetAudio.unlock();
    const nextMuted = wereqetAudio.toggleMute();
    setMuted(nextMuted);
    toast(nextMuted ? "Sound muted" : "Paper & magnet sound on");
  }, []);

  // Commit live board snapshot into store before switching away
  const commitLiveBoardToStore = React.useCallback(() => {
    if (persistCameraDebounced.current) {
      window.clearTimeout(persistCameraDebounced.current);
      persistCameraDebounced.current = null;
    }
    const live = getLiveActiveBoard();
    setStore((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => (b.id === live.id ? live : b)),
    }));
  }, [getLiveActiveBoard]);

  // Multi-board actions
  const handleSelectBoard = React.useCallback(
    (boardId: string) => {
      if (boardId === activeBoardRef.current.id) return;
      commitLiveBoardToStore();
      setStore((prev) => ({ ...prev, activeBoardId: boardId }));
    },
    [commitLiveBoardToStore],
  );

  const handleCreateBoard = React.useCallback(() => {
    commitLiveBoardToStore();
    const fresh = createBlankBoard(getNextBoardName(storeRef.current.boards));
    setStore((prev) => ({
      ...prev,
      activeBoardId: fresh.id,
      boards: [fresh, ...prev.boards],
    }));
    toast(`Created “${fresh.name}”`);
  }, [commitLiveBoardToStore]);

  const handleDuplicateBoard = React.useCallback(() => {
    const live = getLiveActiveBoard();
    const copy: Board = {
      ...live,
      id: createId("board"),
      name: `${live.name} Copy`.slice(0, BOARD_NAME_MAX_LENGTH),
      updatedAt: Date.now(),
      notes: live.notes.map((n) => ({ ...n })),
      clusters: Object.fromEntries(
        Object.entries(live.clusters).map(([k, v]) => [k, { ...v }]),
      ),
      camera: { ...cameraRef.current },
    };
    setStore((prev) => ({
      ...prev,
      activeBoardId: copy.id,
      boards: [copy, ...prev.boards],
    }));
    toast(`Duplicated as “${copy.name}”`);
  }, [getLiveActiveBoard]);

  const handleRenameBoard = React.useCallback((boardId: string, name: string) => {
    const clean = name.trim().slice(0, BOARD_NAME_MAX_LENGTH);
    if (!clean) return;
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

    historyRef.current.clearBoard(boardId);
    setStore((prev) => {
      if (prev.boards.length <= 1) return prev;
      const nextBoards = prev.boards.filter((b) => b.id !== boardId);
      const nextActive =
        prev.activeBoardId === boardId ? nextBoards[0].id : prev.activeBoardId;
      return { ...prev, activeBoardId: nextActive, boards: nextBoards };
    });

    toast(`Deleted “${deletedBoard.name}”`, {
      action: {
        label: "Undo",
        onAction: () => {
          setStore((prev) => {
            if (prev.boards.some((b) => b.id === deletedBoard.id)) return prev;
            const nextBoards = [...prev.boards];
            nextBoards.splice(
              Math.min(deletedIndex, nextBoards.length),
              0,
              deletedBoard,
            );
            return {
              ...prev,
              activeBoardId: deletedBoard.id,
              boards: nextBoards,
            };
          });
          toast(`Restored “${deletedBoard.name}”`);
        },
      },
    });
  }, []);

  const handleResetStarter = React.useCallback(() => {
    commitLiveBoardToStore();
    const starter = createStarterBoard();
    setStore((prev) => ({
      ...prev,
      activeBoardId: starter.id,
      boards: [starter, ...prev.boards],
    }));
    toast("Added a fresh playable Studio Desk");
  }, [commitLiveBoardToStore]);

  // Share & Export actions (all snapshot live physics coordinates first!)
  const handleShareLink = React.useCallback(async () => {
    try {
      const live = getLiveActiveBoard();
      const { url, tooLong } = await encodeBoardToShareUrl(live);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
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
  }, [getLiveActiveBoard]);

  const handleExportPng = React.useCallback(async () => {
    const live = getLiveActiveBoard();
    const result = await exportBoardPng(
      live,
      measuredHeightsRef.current,
      resolvedTheme === "dark",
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
  }, [getLiveActiveBoard, resolvedTheme]);

  const handleExportMarkdown = React.useCallback(() => {
    exportBoardMarkdown(getLiveActiveBoard());
    toast("Exported board Markdown");
  }, [getLiveActiveBoard]);

  const handleExportJson = React.useCallback(() => {
    exportBoardJson(getLiveActiveBoard());
    toast("Exported board JSON");
  }, [getLiveActiveBoard]);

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

  // Paste plain text anywhere on the desk to drop a fresh note
  React.useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target) || hasOpenOverlay()) return;
      const text = e.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      e.preventDefault();
      const cam = cameraRef.current;
      createNoteAt(-cam.x / cam.zoom, -cam.y / cam.zoom, {
        text,
        autoEdit: false,
      });
      toast("Pasted text as a new paper note");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [createNoteAt]);

  // Global keyboard shortcuts (guarded against open dialogs/menus & typing targets)
  React.useEffect(() => {
    let pendingNewNoteKey = false;

    const onBlur = () => {
      pendingNewNoteKey = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Quick jump palette: Cmd/Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShortcutsOpen(false);
        setSearchOpen((prev) => !prev);
        return;
      }

      // Undo / Redo when not typing
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !isTypingTarget(e.target) &&
        !hasOpenOverlay()
      ) {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      // Batch Delete / Backspace when multiple notes are selected
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !isTypingTarget(e.target) &&
        !hasOpenOverlay() &&
        selectedIdsRef.current.size > 1
      ) {
        e.preventDefault();
        deleteNotesById(new Set(selectedIdsRef.current));
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      const overlayOpen = shortcutsOpen || searchOpen || hasOpenOverlay();
      const key = e.key;

      if (key === "?") {
        e.preventDefault();
        setSearchOpen(false);
        setShortcutsOpen((prev) => !prev);
        return;
      }

      // Do not fire desk shortcuts behind open dialogs or menus
      if (overlayOpen) return;

      if ((key === "n" || key === "N") && !e.repeat) {
        e.preventDefault();
        pendingNewNoteKey = true;
      } else if (key === "/") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (key === "b" || key === "B") {
        e.preventDefault();
        handleToggleBreeze(!breezeEnabledRef.current);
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
        zoomAtPoint(ZOOM_STEP_FACTOR);
      } else if (key === "-" || key === "_") {
        e.preventDefault();
        zoomAtPoint(1 / ZOOM_STEP_FACTOR);
      } else if (key === "Escape") {
        if (editingNoteIdRef.current) {
          setEditingNoteId(null);
        } else if (selectedIdsRef.current.size > 0) {
          setSelectedNoteIds(new Set());
        }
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
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    deleteNotesById,
    handleAddNoteAtCenter,
    handleRedo,
    handleResetView,
    handleToggleBreeze,
    handleToggleMute,
    handleToggleTheme,
    handleTriggerGust,
    handleUndo,
    searchOpen,
    shortcutsOpen,
    zoomAtPoint,
  ]);

  // Compute multi-note clusters for ClusterLabel rendering + detect notes right under a cluster label
  const { multiNoteClusters, clusteredIds, notesUnderClusterLabel } =
    React.useMemo(() => {
      const groups = new Map<string, Note[]>();
      for (const note of activeBoard.notes) {
        if (!note.clusterId) continue;
        const list = groups.get(note.clusterId) ?? [];
        list.push(note);
        groups.set(note.clusterId, list);
      }
      const clusters: Array<{
        id: string;
        label: string;
        count: number;
        x: number;
        y: number;
      }> = [];
      const cIds = new Set<string>();
      const underLabel = new Set<string>();

      for (const [id, list] of groups) {
        if (list.length < 2) continue;
        cIds.add(id);
        const minX = Math.min(...list.map((n) => n.x));
        const minY = Math.min(...list.map((n) => n.y));
        clusters.push({
          id,
          label: activeBoard.clusters[id]?.label ?? "",
          count: list.length,
          x: minX,
          y: minY,
        });
        for (const n of list) {
          if (n.y - minY <= 28 && n.x - minX <= 220) {
            underLabel.add(n.id);
          }
        }
      }
      return {
        multiNoteClusters: clusters,
        clusteredIds: cIds,
        notesUnderClusterLabel: underLabel,
      };
    }, [activeBoard.clusters, activeBoard.notes]);

  const multiSelectCount = selectedNoteIds.size;

  return (
    <div className="wereqet-app">
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>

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
        onToggleBreeze={handleToggleBreeze}
        onTriggerGust={handleTriggerGust}
        onToggleTheme={handleToggleTheme}
        onToggleMute={handleToggleMute}
        onZoomIn={() => zoomAtPoint(ZOOM_STEP_FACTOR)}
        onZoomOut={() => zoomAtPoint(1 / ZOOM_STEP_FACTOR)}
        onResetView={handleResetView}
        onShareLink={handleShareLink}
        onExportPng={handleExportPng}
        onExportMarkdown={handleExportMarkdown}
        onExportJson={handleExportJson}
        onImportJsonFile={handleImportJsonFile}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Multi-select batch action bar */}
      {multiSelectCount > 1 ? (
        <div
          className="wereqet-floating-banner"
          role="toolbar"
          aria-label="Multi-selected notes actions"
        >
          <span className="wereqet-mono-tag" style={{ color: "var(--ink-primary)" }}>
            {multiSelectCount} selected
          </span>
          <span className="wereqet-hud-sep" aria-hidden="true" />
          {PAPER_TONES.map((tone) => (
            <button
              key={tone.id}
              type="button"
              className="wereqet-swatch"
              aria-label={`Set selected notes to ${tone.label} paper`}
              onClick={() => handleBatchTone(tone.id)}
            >
              <span
                className="wereqet-swatch-dot"
                style={{ backgroundColor: `var(--tone-${tone.id})` }}
                aria-hidden="true"
              />
            </button>
          ))}
          <span className="wereqet-hud-sep" aria-hidden="true" />
          <button
            type="button"
            className="wereqet-note-tool-btn"
            onClick={handleBatchTogglePin}
          >
            Pin
          </button>
          <button
            type="button"
            className="wereqet-note-tool-btn"
            data-danger="true"
            onClick={() => deleteNotesById(new Set(selectedIdsRef.current))}
          >
            Delete
          </button>
          <button
            type="button"
            className="wereqet-note-tool-btn"
            aria-label="Clear selection"
            onClick={() => setSelectedNoteIds(new Set())}
          >
            ×
          </button>
        </div>
      ) : allNotesOffscreen ? (
        <div className="wereqet-floating-banner">
          <span>Notes are off-screen</span>
          <button
            type="button"
            className="wereqet-hud-btn wereqet-hud-btn-primary"
            style={{ minHeight: "26px", padding: "0 10px", fontSize: "0.75rem" }}
            onClick={handleResetView}
          >
            Fit view
          </button>
        </div>
      ) : null}

      <main
        ref={deskRef}
        className="wereqet-desk"
        aria-label={`Wereqet spatial desk: ${activeBoard.name}`}
        data-panning={isPanning ? "true" : "false"}
        data-gust-mode={isGustDragging ? "true" : "false"}
        data-marquee={marqueeRect ? "true" : "false"}
        onPointerDown={handleDeskPointerDown}
        onPointerMove={handleDeskPointerMove}
        onPointerUp={finishPointerInteraction}
        onPointerCancel={finishPointerInteraction}
        onDoubleClick={handleDeskDoubleClick}
      >
        <div ref={gridRef} className="wereqet-desk-grid" aria-hidden="true" />
        <div className="wereqet-desk-vignette" aria-hidden="true" />
        <canvas ref={airCanvasRef} className="wereqet-air-canvas" aria-hidden="true" />

        {marqueeRect ? (
          <div
            className="wereqet-marquee"
            style={{
              left: `${marqueeRect.left}px`,
              top: `${marqueeRect.top}px`,
              width: `${marqueeRect.width}px`,
              height: `${marqueeRect.height}px`,
            }}
            aria-hidden="true"
          />
        ) : null}

        <div ref={worldRef} className="wereqet-world">
          {multiNoteClusters.map((cluster) => (
            <ClusterLabel
              key={cluster.id}
              clusterId={cluster.id}
              label={cluster.label}
              noteCount={cluster.count}
              x={cluster.x}
              y={cluster.y}
              registerElement={registerClusterElement}
              onChangeLabel={handleChangeClusterLabel}
            />
          ))}

          {activeBoard.notes.map((note) => {
            const isSelected = selectedNoteIds.has(note.id);
            return (
              <NoteCard
                key={note.id}
                note={note}
                selected={isSelected}
                showToolbar={isSelected && multiSelectCount === 1}
                toolbarSide={
                  notesUnderClusterLabel.has(note.id) ? "bottom" : "top"
                }
                editing={editingNoteId === note.id}
                dragging={draggingNoteId === note.id}
                isClustered={Boolean(
                  note.clusterId && clusteredIds.has(note.clusterId),
                )}
                registerElement={registerNoteElement}
                onPointerDown={handleNotePointerDown}
                onSelect={handleSelectSingleNote}
                onStartEdit={handleStartEdit}
                onStopEdit={handleStopEdit}
                onChangeText={handleChangeText}
                onChangeTone={handleChangeTone}
                onTogglePin={handleTogglePin}
                onPeel={handlePeel}
                onDuplicate={handleDuplicate}
                onDelete={handleDeleteNote}
                onNudge={handleNudge}
              />
            );
          })}
        </div>
      </main>

      <SearchDialog
        open={searchOpen}
        board={activeBoard}
        onOpenChange={setSearchOpen}
        onJumpToNote={handleJumpToNote}
      />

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
