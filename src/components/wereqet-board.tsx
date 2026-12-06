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
import {
  computeConnectorGeometry,
  pointHitsStroke,
  renderAirLayer,
  renderInkLayer,
  type ConnectPreview,
} from "../lib/wereqet/air-renderer";
import { wereqetAudio } from "../lib/wereqet/audio";
import { exportBoardPng } from "../lib/wereqet/export";
import { BoardHistoryManager } from "../lib/wereqet/history";
import { noteHasPeleDiagram } from "../lib/wereqet/pele";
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
  findCollisionFreeOrigin,
  instantiateTemplate,
  type TemplateId,
} from "../lib/wereqet/templates";
import {
  getResolvedTheme,
  subscribeThemeChanges,
  toggleThemeScheme,
  type ResolvedTheme,
} from "../lib/wereqet/theme";
import {
  BOARD_NAME_MAX_LENGTH,
  createId,
  DIAGRAM_DEFAULT_WIDTH,
  normalizeZOrders,
  NOTE_MAX_WIDTH,
  NOTE_MIN_WIDTH,
  NOTE_TEXT_MAX_LENGTH,
  PAPER_TONES,
  randomOrganicAngle,
  type Board,
  type Camera,
  type Connector,
  type InkColor,
  type InkStroke,
  type Note,
  type PaperTone,
  type WorkspaceStore,
} from "../lib/wereqet/types";
import { ClusterLabel } from "./cluster-label";
import { ConnectorPill } from "./connector-pill";
import { HudBar, type InkToolMode } from "./hud-bar";
import { Minimap } from "./minimap";
import { NoteCard, SelectedNoteToolbar } from "./note-card";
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
  const [selectedConnectorId, setSelectedConnectorId] = React.useState<string | null>(
    null,
  );
  const [connectTargetId, setConnectTargetId] = React.useState<string | null>(null);
  const [pendingConnectFromId, setPendingConnectFromId] = React.useState<string | null>(
    null,
  );
  const [inkMode, setInkMode] = React.useState<InkToolMode>("off");
  const [inkColor, setInkColor] = React.useState<InkColor>("ink");
  const [minimapOpen, setMinimapOpen] = React.useState(false);
  const [cameraState, setCameraState] = React.useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [viewportSize, setViewportSize] = React.useState({ width: 1280, height: 800 });
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  const [draggingNoteId, setDraggingNoteId] = React.useState<string | null>(null);
  const [isPanning, setIsPanning] = React.useState(false);
  const [marqueeRect, setMarqueeRect] = React.useState<MarqueeRect | null>(null);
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
  const selectedConnectorIdRef = React.useRef(selectedConnectorId);
  selectedConnectorIdRef.current = selectedConnectorId;
  const inkModeRef = React.useRef(inkMode);
  inkModeRef.current = inkMode;
  const inkColorRef = React.useRef(inkColor);
  inkColorRef.current = inkColor;
  const pendingConnectFromIdRef = React.useRef(pendingConnectFromId);
  pendingConnectFromIdRef.current = pendingConnectFromId;
  const lastToneRef = React.useRef<PaperTone>("parchment");
  const quotaWarnedRef = React.useRef(false);
  const dirtyStorageRef = React.useRef(false);

  // Refs for imperative physics/DOM loop
  const deskRef = React.useRef<HTMLDivElement | null>(null);
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const worldRef = React.useRef<HTMLDivElement | null>(null);
  const airCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = React.useRef<HTMLCanvasElement | null>(null);

  const noteElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const clusterElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const connectorElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const measuredHeightsRef = React.useRef<Map<string, number>>(new Map());
  const lastNoteStylesRef = React.useRef<
    Map<string, { transform: string; shadow: string }>
  >(new Map());
  const lastClusterTransformRef = React.useRef<Map<string, string>>(new Map());
  const resizeObserverRef = React.useRef<ResizeObserver | null>(null);

  const cameraRef = React.useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const themeRef = React.useRef<ResolvedTheme>("light");
  const reducedMotionRef = React.useRef(false);
  const connectPreviewRef = React.useRef<ConnectPreview | null>(null);
  const activeStrokeRef = React.useRef<InkStroke | null>(null);
  const collapsedLeadRef = React.useRef<Map<string, string>>(new Map());
  const historyRef = React.useRef(new BoardHistoryManager());
  const editSessionSnapshotPushedRef = React.useRef<string | null>(null);
  const persistCameraDebounced = React.useRef<number | null>(null);
  const cameraStateTimerRef = React.useRef<number | null>(null);
  const lastZoomPctRef = React.useRef<number>(100);

  // Event-driven rAF sleep/wake refs
  const rafIdRef = React.useRef<number | null>(null);
  const lastTickTimeRef = React.useRef<number>(0);
  const airLayerDirtyRef = React.useRef<boolean>(false);
  const inkLayerDirtyRef = React.useRef<boolean>(false);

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
        dirtyStorageRef.current = true;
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
      connectors: board.connectors,
      strokes: board.strokes,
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

    const collapsedLead = collapsedLeadRef.current;
    const board = activeBoardRef.current;
    const collapsedLeadByCluster = new Map<string, string>();
    for (const [noteId, leadId] of collapsedLead) {
      const b = engine.bodies.get(noteId);
      if (b?.clusterId) collapsedLeadByCluster.set(b.clusterId, leadId);
    }

    for (const [clusterId, bounds] of clusterBounds) {
      const labelEl = clusterElementsRef.current.get(clusterId);
      if (labelEl && bounds.count >= 2) {
        const leadId = collapsedLeadByCluster.get(clusterId);
        const leadBody = leadId ? engine.bodies.get(leadId) : null;
        const lx = leadBody ? leadBody.x : bounds.minX;
        const ly = leadBody ? leadBody.y : bounds.minY;
        const nextTransform = `translate3d(${Math.round(lx)}px, ${Math.round(ly - 38)}px, 0)`;
        if (forceAll || lastClusterTransformRef.current.get(clusterId) !== nextTransform) {
          labelEl.style.transform = nextTransform;
          lastClusterTransformRef.current.set(clusterId, nextTransform);
        }
      }
    }

    // Keep elastic connector midpoint pills gliding smoothly with connected notes
    const connectors = board.connectors ?? [];
    for (const conn of connectors) {
      const pillEl = connectorElementsRef.current.get(conn.id);
      if (!pillEl) continue;
      const fromId = collapsedLead.get(conn.fromId) ?? conn.fromId;
      const toId = collapsedLead.get(conn.toId) ?? conn.toId;
      const fromBody = engine.bodies.get(fromId);
      const toBody = engine.bodies.get(toId);
      if (!fromBody || !toBody || fromId === toId) continue;
      const geom = computeConnectorGeometry(fromBody, toBody);
      pillEl.style.transform = `translate3d(${Math.round(geom.midX)}px, ${Math.round(geom.midY)}px, 0) translate(-50%, -50%)`;
    }

    const strokes = board.strokes ?? [];
    const hasAirVisuals =
      Boolean(engine.activeCue) ||
      engine.effects.length > 0 ||
      connectors.length > 0 ||
      Boolean(connectPreviewRef.current);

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
          isNight,
          reduced,
          {
            bodies: engine.bodies,
            connectors,
            selectedConnectorId: selectedConnectorIdRef.current,
            connectPreview: connectPreviewRef.current,
            collapsedLeadByNoteId: collapsedLead,
          },
        );
        ctx.restore();
      }
      airLayerDirtyRef.current = hasAirVisuals;
    }

    // Dedicated over-note ink canvas so freehand desk strokes render cleanly over paper cards
    const inkCanvas = inkCanvasRef.current;
    const hasInkVisuals = strokes.length > 0 || Boolean(activeStrokeRef.current);
    if (inkCanvas && (hasInkVisuals || inkLayerDirtyRef.current || forceAll)) {
      const ictx = inkCanvas.getContext("2d");
      if (ictx) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        ictx.save();
        ictx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderInkLayer(
          ictx,
          desk.clientWidth,
          desk.clientHeight,
          cam,
          strokes,
          activeStrokeRef.current,
          isNight,
        );
        ictx.restore();
      }
      inkLayerDirtyRef.current = hasInkVisuals;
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
      let keepRunning = false;

      if (engine) {
        const anyMotion = engine.step(dt);
        renderFrameToDom(false);
        keepRunning = anyMotion;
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
      onGroupLayout: (updates, nextClusters) => {
        const map = new Map(updates.map((u) => [u.id, u]));
        updateActiveBoard((board) => ({
          ...board,
          clusters: nextClusters,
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
          checkStarterLine(board, "Snap or stack it onto this cluster"),
        );
        announce("Note bonded into cluster");
      },
      onPeel: () => {
        wereqetAudio.playPeel();
        announce("Note peeled free from cluster");
      },
      onGather: (movedCount) => {
        wereqetAudio.playGather(movedCount);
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

      const board = activeBoardRef.current;
      if (
        airLayerDirtyRef.current ||
        inkLayerDirtyRef.current ||
        (board.connectors?.length ?? 0) > 0 ||
        (board.strokes?.length ?? 0) > 0
      ) {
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
    if (typeof window !== "undefined" && window.innerWidth >= 960) {
      setMinimapOpen(true);
    }

    const computeInitialCamera = (board: Board): Camera => {
      const desk = deskRef.current;
      if (
        desk &&
        board.notes.length > 0 &&
        board.camera.x === 0 &&
        board.camera.y === 0 &&
        board.camera.zoom === 1
      ) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const n of board.notes) {
          const estH = measuredHeightsRef.current.get(n.id) ?? 190;
          minX = Math.min(minX, n.x);
          minY = Math.min(minY, n.y - 40);
          maxX = Math.max(maxX, n.x + n.width);
          maxY = Math.max(maxY, n.y + estH);
        }
        const vw = desk.clientWidth;
        const vh = desk.clientHeight;
        const topSafe = 74;
        const bottomSafe = vw < 680 ? 84 : 114;
        const sideSafe = vw < 680 ? 18 : 28;
        const availW = Math.max(200, vw - sideSafe * 2);
        const availH = Math.max(200, vh - topSafe - bottomSafe);

        // Check if any note would clip or intrude into top/bottom HUD at default camera (0, 0, 1)
        const sLeft = vw * 0.5 + minX;
        const sRight = vw * 0.5 + maxX;
        const sTop = vh * 0.5 + minY;
        const sBottom = vh * 0.5 + maxY;
        const fitsDefault =
          sLeft >= sideSafe &&
          sRight <= vw - sideSafe &&
          sTop >= topSafe &&
          sBottom <= vh - bottomSafe;

        if (!fitsDefault) {
          const contentW = Math.max(240, maxX - minX);
          const contentH = Math.max(200, maxY - minY);
          const fitZoom = Math.max(
            MIN_ZOOM,
            Math.min(1, Math.min(availW / contentW, availH / contentH)),
          );
          const cx = (minX + maxX) * 0.5;
          const cy = (minY + maxY) * 0.5;
          const targetScreenY = topSafe + availH * 0.5;
          return {
            x: -cx * fitZoom,
            y: targetScreenY - vh * 0.5 - cy * fitZoom,
            zoom: fitZoom,
          };
        }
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
      dirtyStorageRef.current = false;
      setStore(externalStore);
    });

    const applyHydratedCamera = (board: Board) => {
      prevBoardIdRef.current = board.id;
      const fitted = computeInitialCamera(board);
      cameraRef.current = fitted;
      lastZoomPctRef.current = Math.round(fitted.zoom * 100);
      setZoomDisplay(fitted.zoom);
      setCameraState(fitted);
      applyCameraDom(fitted);
    };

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
          applyHydratedCamera(sharedBoard);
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
          applyHydratedCamera(active);
        }
        setHydrated(true);
      });
    } else {
      setStore(initial);
      const active =
        initial.boards.find((b) => b.id === initial.activeBoardId) ??
        initial.boards[0];
      applyHydratedCamera(active);
      setHydrated(true);
    }

    return () => {
      rmMedia?.removeEventListener("change", syncRm);
      unsubTheme();
      unsubStorage();
      if (persistCameraDebounced.current) {
        window.clearTimeout(persistCameraDebounced.current);
      }
      if (cameraStateTimerRef.current) {
        window.clearTimeout(cameraStateTimerRef.current);
      }
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [applyCameraDom, renderFrameToDom]);

  // Persist workspace safely with quota warning & unload flush (only when dirty!)
  const flushSaveNow = React.useCallback(() => {
    if (!hydrated || !dirtyStorageRef.current) return;
    dirtyStorageRef.current = false;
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
      if (!dirtyStorageRef.current) return;
      dirtyStorageRef.current = false;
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

  // Sync physics engine & canvas overlays whenever active board content changes
  React.useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.syncFromNotes(activeBoard.notes);
    renderFrameToDom(false);
    wakeLoop();
  }, [
    activeBoard.id,
    activeBoard.notes,
    activeBoard.clusters,
    activeBoard.connectors,
    activeBoard.strokes,
    selectedConnectorId,
    renderFrameToDom,
    wakeLoop,
  ]);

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
      setSelectedConnectorId(null);
      setInkMode("off");
      setEditingNoteId(null);
      setCameraState({ ...activeBoard.camera });
      renderFrameToDom(true);
      wakeLoop();
    }
  }, [activeBoard, applyCameraDom, renderFrameToDom, wakeLoop]);

  // ResizeObserver for accurate live note card heights
  React.useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const engine = engineRef.current;
      let anyChanged = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const id = el.dataset.noteId;
        if (!id) continue;
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        if (measuredHeightsRef.current.get(id) !== h) {
          anyChanged = true;
        }
        measuredHeightsRef.current.set(id, h);
        engine?.updateBodyDimensions(id, w, h);
      }
      if (anyChanged && (activeBoardRef.current.connectors?.length ?? 0) > 0) {
        renderFrameToDom(false);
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
        } else {
          const note = activeBoardRef.current.notes.find((n) => n.id === id);
          if (note) {
            const transform = `translate(${Math.round(note.x)}px, ${Math.round(note.y)}px) rotate(${note.angle.toFixed(2)}deg)`;
            const shadow = computePaperShadow(0, themeRef.current === "dark");
            el.style.transform = transform;
            el.style.boxShadow = shadow;
            lastNoteStylesRef.current.set(id, { transform, shadow });
          }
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

  const registerConnectorElement = React.useCallback(
    (connectorId: string, el: HTMLElement | null) => {
      if (el) {
        connectorElementsRef.current.set(connectorId, el);
      } else {
        connectorElementsRef.current.delete(connectorId);
      }
    },
    [],
  );

  // Keep air-layer & ink-overlay canvases sized to crisp DPR and camera centered on window resize
  React.useEffect(() => {
    const syncSize = () => {
      const desk = deskRef.current;
      const canvas = airCanvasRef.current;
      const inkCanvas = inkCanvasRef.current;
      if (desk) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = desk.clientWidth;
        const h = desk.clientHeight;
        if (canvas) {
          canvas.width = Math.max(1, Math.floor(w * dpr));
          canvas.height = Math.max(1, Math.floor(h * dpr));
        }
        if (inkCanvas) {
          inkCanvas.width = Math.max(1, Math.floor(w * dpr));
          inkCanvas.height = Math.max(1, Math.floor(h * dpr));
        }
        setViewportSize({ width: w, height: h });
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

      const nextPct = Math.round(clamped.zoom * 100);
      if (nextPct !== lastZoomPctRef.current) {
        lastZoomPctRef.current = nextPct;
        setZoomDisplay(clamped.zoom);
      }

      // Throttle React cameraState updates (~80ms) so 100-note pan/zoom stays 60fps
      if (!cameraStateTimerRef.current) {
        cameraStateTimerRef.current = window.setTimeout(() => {
          cameraStateTimerRef.current = null;
          setCameraState({ ...cameraRef.current });
        }, 80);
      }

      const targetBoardId = activeBoardRef.current.id;
      if (persistCameraDebounced.current) {
        window.clearTimeout(persistCameraDebounced.current);
      }
      persistCameraDebounced.current = window.setTimeout(() => {
        persistCameraDebounced.current = null;
        if (activeBoardRef.current.id !== targetBoardId) return;
        setCameraState({ ...cameraRef.current });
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

    const padX = desk.clientWidth < 680 ? 24 : 96;
    const padY = desk.clientWidth < 680 ? 96 : 132;
    const contentW = Math.max(240, maxX - minX + padX * 2);
    const contentH = Math.max(200, maxY - minY + padY * 2);
    const fitZoom = Math.max(
      MIN_ZOOM,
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

  const getExistingNoteRects = React.useCallback(() => {
    const engine = engineRef.current;
    const collapsedLead = collapsedLeadRef.current;
    const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const n of activeBoardRef.current.notes) {
      const lead = collapsedLead.get(n.id);
      if (lead && lead !== n.id) continue;
      const body = engine?.bodies.get(n.id);
      rects.push({
        x: body ? body.x : n.x,
        y: body ? body.y : n.y,
        w: body ? body.w : n.width,
        h: body ? body.h : measuredHeightsRef.current.get(n.id) ?? 150,
      });
    }
    return rects;
  }, []);

  const handleAddNoteAtCenter = React.useCallback(() => {
    const cam = cameraRef.current;
    const cx = -cam.x / cam.zoom;
    const cy = -cam.y / cam.zoom;
    const origin = findCollisionFreeOrigin(236, 130, cx, cy, getExistingNoteRects());
    createNoteAt(origin.x + 118, origin.y + 56);
  }, [createNoteAt, getExistingNoteRects]);

  const bringNoteToFront = React.useCallback(
    (noteId: string) => {
      updateActiveBoard((board) => {
        let maxZ = 0;
        let target: Note | undefined;
        for (const n of board.notes) {
          if (n.zOrder > maxZ) maxZ = n.zOrder;
          if (n.id === noteId) target = n;
        }
        if (!target || target.zOrder === maxZ) return board;
        const updated = board.notes.map((n) =>
          n.id === noteId ? { ...n, zOrder: maxZ + 1 } : n,
        );
        return {
          ...board,
          notes: maxZ > 10000 ? normalizeZOrders(updated) : updated,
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
      const trimmedText = nextText.slice(0, NOTE_TEXT_MAX_LENGTH);
      const wantsDiagramWidth = noteHasPeleDiagram(trimmedText);
      updateActiveBoard((board) => ({
        ...board,
        notes: board.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                text: trimmedText,
                width:
                  wantsDiagramWidth && n.width <= 260
                    ? DIAGRAM_DEFAULT_WIDTH
                    : n.width,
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
      connectors: board.connectors,
      strokes: board.strokes,
    });
    if (!prev) return false;
    engineRef.current?.resetToNotes(prev.notes);
    updateActiveBoard((b) => ({
      ...b,
      notes: prev.notes,
      clusters: prev.clusters,
      connectors: prev.connectors,
      strokes: prev.strokes,
    }));
    setEditingNoteId(null);
    setDraggingNoteId(null);
    setSelectedConnectorId(null);
    renderFrameToDom(true);
    toast("Undid change");
    return true;
  }, [getLiveActiveBoard, renderFrameToDom, updateActiveBoard]);

  const handleRedo = React.useCallback(() => {
    const board = getLiveActiveBoard();
    const next = historyRef.current.redo(board.id, {
      notes: board.notes,
      clusters: board.clusters,
      connectors: board.connectors,
      strokes: board.strokes,
    });
    if (!next) return false;
    engineRef.current?.resetToNotes(next.notes);
    updateActiveBoard((b) => ({
      ...b,
      notes: next.notes,
      clusters: next.clusters,
      connectors: next.connectors,
      strokes: next.strokes,
    }));
    setEditingNoteId(null);
    setDraggingNoteId(null);
    setSelectedConnectorId(null);
    renderFrameToDom(true);
    toast("Redid change");
    return true;
  }, [getLiveActiveBoard, renderFrameToDom, updateActiveBoard]);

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
        const nextConnectors = (current.connectors ?? []).filter(
          (c) => !idsToDelete.has(c.fromId) && !idsToDelete.has(c.toId),
        );
        return {
          ...current,
          notes: nextNotes,
          clusters: nextClusters,
          connectors: nextConnectors,
        };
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
          [clusterId]: {
            ...(board.clusters[clusterId] ?? { id: clusterId, label: "" }),
            label: nextLabel,
          },
        },
      }));
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  const handleToggleCollapseCluster = React.useCallback(
    (clusterId: string) => {
      wereqetAudio.unlock();
      pushUndoSnapshot();
      let nowCollapsed = false;
      updateActiveBoard((board) => {
        const cur = board.clusters[clusterId] ?? { id: clusterId, label: "" };
        nowCollapsed = !cur.collapsed;
        return {
          ...board,
          clusters: {
            ...board.clusters,
            [clusterId]: { ...cur, collapsed: nowCollapsed },
          },
        };
      });
      wereqetAudio.playSnap(0.65);
      setEditingNoteId(null);
      announce(nowCollapsed ? "Collapsed cluster into paper stack" : "Fanned out cluster stack");
    },
    [announce, pushUndoSnapshot, updateActiveBoard],
  );

  const handleInsertChecklistForNote = React.useCallback(
    (noteId: string) => {
      const note = activeBoardRef.current.notes.find((n) => n.id === noteId);
      if (!note) return;
      const trimmed = note.text;
      const prefix =
        trimmed.length === 0
          ? "- [ ] "
          : trimmed.endsWith("\n")
            ? "- [ ] "
            : "\n- [ ] ";
      handleChangeText(noteId, `${trimmed}${prefix}`);
      if (editingNoteIdRef.current !== noteId) {
        handleStartEdit(noteId);
      }
    },
    [handleChangeText, handleStartEdit],
  );

  const handleInsertDiagramForNote = React.useCallback(
    (noteId: string) => {
      const note = activeBoardRef.current.notes.find((n) => n.id === noteId);
      if (!note) return;
      const trimmed = note.text;
      const snippet = "```mermaid\nflowchart LR\n  A[Start] --> B[Next]\n```";
      const nextText = trimmed.trim().length === 0 ? snippet : `${trimmed}\n\n${snippet}`;
      handleChangeText(noteId, nextText);
      if (editingNoteIdRef.current !== noteId) {
        handleStartEdit(noteId);
      }
    },
    [handleChangeText, handleStartEdit],
  );

  const handleKeyboardResize = React.useCallback(
    (noteId: string, deltaPx: number) => {
      const note = activeBoardRef.current.notes.find((n) => n.id === noteId);
      if (!note) return;
      const nextWidth = Math.round(
        Math.max(NOTE_MIN_WIDTH, Math.min(NOTE_MAX_WIDTH, note.width + deltaPx)),
      );
      if (nextWidth === note.width) return;
      pushUndoSnapshot();
      const body = engineRef.current?.bodies.get(noteId);
      if (body) body.w = nextWidth;
      updateActiveBoard((b) => ({
        ...b,
        notes: b.notes.map((n) => (n.id === noteId ? { ...n, width: nextWidth } : n)),
      }));
      announce(`Resized note width to ${nextWidth} pixels`);
    },
    [announce, pushUndoSnapshot, updateActiveBoard],
  );

  const createConnectorBetween = React.useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      const existing = (activeBoardRef.current.connectors ?? []).find(
        (c) => c.fromId === fromId && c.toId === toId,
      );
      if (existing) {
        setSelectedConnectorId(existing.id);
        return;
      }
      pushUndoSnapshot();
      const conn: Connector = {
        id: createId("conn"),
        fromId,
        toId,
        color: "ink",
      };
      updateActiveBoard((b) => ({
        ...b,
        connectors: [...(b.connectors ?? []), conn],
      }));
      setSelectedConnectorId(conn.id);
      wereqetAudio.playSnap(0.75);
      announce("Connected notes with elastic ink arrow");
    },
    [announce, pushUndoSnapshot, updateActiveBoard],
  );

  const handleKeyboardConnect = React.useCallback(
    (noteId: string) => {
      const fromId = pendingConnectFromIdRef.current;
      if (!fromId) {
        setPendingConnectFromId(noteId);
        announce("Link mode started. Select or press Enter on another note to connect, or press Escape to cancel.");
      } else if (fromId === noteId) {
        setPendingConnectFromId(null);
        announce("Cancelled note linking");
      } else {
        createConnectorBetween(fromId, noteId);
        setPendingConnectFromId(null);
      }
    },
    [announce, createConnectorBetween],
  );

  const handleInsertTemplate = React.useCallback(
    (templateId: TemplateId) => {
      wereqetAudio.unlock();
      pushUndoSnapshot();
      const cam = cameraRef.current;
      const cx = -cam.x / cam.zoom;
      const cy = -cam.y / cam.zoom;
      const obstacles = getExistingNoteRects();

      let createdIds: string[] = [];
      let editId: string | null = null;
      let spawnedNotes: Note[] = [];

      updateActiveBoard((board) => {
        const maxZ = board.notes.reduce((m, n) => Math.max(m, n.zOrder), 0);
        const tpl = instantiateTemplate(templateId, cx, cy, maxZ + 1, obstacles);
        createdIds = tpl.notes.map((n) => n.id);
        editId = tpl.autoEditId;
        spawnedNotes = tpl.notes;
        return {
          ...board,
          notes: [...board.notes, ...tpl.notes],
          clusters: { ...board.clusters, ...tpl.clusters },
        };
      });

      setInkMode("off");
      setPendingConnectFromId(null);
      if (createdIds.length > 0) {
        // Ensure newly spawned collision-free template is comfortably inside the viewport
        const desk = deskRef.current;
        if (desk && spawnedNotes.length > 0) {
          const minX = Math.min(...spawnedNotes.map((n) => n.x));
          const minY = Math.min(...spawnedNotes.map((n) => n.y));
          const maxX = Math.max(...spawnedNotes.map((n) => n.x + n.width));
          const maxY = Math.max(...spawnedNotes.map((n) => n.y + 260));
          const vw = desk.clientWidth;
          const vh = desk.clientHeight;
          const sLeft = vw * 0.5 + cam.x + minX * cam.zoom;
          const sRight = vw * 0.5 + cam.x + maxX * cam.zoom;
          const sTop = vh * 0.5 + cam.y + minY * cam.zoom;
          const sBottom = vh * 0.5 + cam.y + maxY * cam.zoom;
          if (sLeft < 24 || sRight > vw - 24 || sTop < 76 || sBottom > vh - 110) {
            const tx = (minX + maxX) * 0.5;
            const ty = (minY + maxY) * 0.5;
            setCamera({
              x: -tx * cam.zoom,
              y: -ty * cam.zoom,
              zoom: cam.zoom,
            });
          }
        }
        setSelectedNoteIds(new Set([createdIds[0]]));
        setEditingNoteId(editId);
        window.requestAnimationFrame(() => {
          for (const id of createdIds) {
            engineRef.current?.tossInNote(id);
          }
          wakeLoop();
        });
      }
      wereqetAudio.playSnap(0.7);
    },
    [getExistingNoteRects, pushUndoSnapshot, setCamera, updateActiveBoard, wakeLoop],
  );

  const handleUpdateConnectorLabel = React.useCallback(
    (connectorId: string, label: string) => {
      pushUndoSnapshot();
      updateActiveBoard((board) => ({
        ...board,
        connectors: (board.connectors ?? []).map((c) =>
          c.id === connectorId ? { ...c, label: label || undefined } : c,
        ),
      }));
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  const handleToggleConnectorColor = React.useCallback(
    (connectorId: string) => {
      pushUndoSnapshot();
      updateActiveBoard((board) => ({
        ...board,
        connectors: (board.connectors ?? []).map((c) =>
          c.id === connectorId
            ? { ...c, color: c.color === "accent" ? "ink" : "accent" }
            : c,
        ),
      }));
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  const handleDeleteConnector = React.useCallback(
    (connectorId: string) => {
      pushUndoSnapshot();
      updateActiveBoard((board) => ({
        ...board,
        connectors: (board.connectors ?? []).filter((c) => c.id !== connectorId),
      }));
      setSelectedConnectorId((prev) => (prev === connectorId ? null : prev));
      toast("Link removed");
    },
    [pushUndoSnapshot, updateActiveBoard],
  );

  const handleClearInk = React.useCallback(() => {
    const board = activeBoardRef.current;
    if ((board.strokes?.length ?? 0) === 0) return;
    pushUndoSnapshot();
    const targetBoardId = board.id;
    updateActiveBoard((b) => ({ ...b, strokes: [] }));
    toast("Cleared desk ink", {
      action: {
        label: "Undo",
        onAction: () => {
          if (activeBoardRef.current.id === targetBoardId) {
            handleUndo();
          }
        },
      },
    });
  }, [handleUndo, pushUndoSnapshot, updateActiveBoard]);

  const handlePanToWorld = React.useCallback(
    (worldX: number, worldY: number) => {
      const zoom = cameraRef.current.zoom;
      setCamera({
        x: -worldX * zoom,
        y: -worldY * zoom,
        zoom,
      });
    },
    [setCamera],
  );

  // Pointer & multi-touch state (note drag, desk pan, Cmd/Ctrl+drag marquee, 2-finger pinch)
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
        kind: "marquee";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        additive: boolean;
      }
    | {
        kind: "resize";
        pointerId: number;
        noteId: string;
        startClientX: number;
        startWidth: number;
      }
    | {
        kind: "connect";
        pointerId: number;
        fromId: string;
      }
    | {
        kind: "ink-draw";
        pointerId: number;
      }
    | {
        kind: "ink-erase";
        pointerId: number;
        pushedUndo: boolean;
      }
  >({ kind: "none" });

  const handleStartResize = React.useCallback(
    (noteId: string, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const note = activeBoardRef.current.notes.find((n) => n.id === noteId);
      if (!note) return;
      pushUndoSnapshot();
      setSelectedNoteIds(new Set([noteId]));
      pointerStateRef.current = {
        kind: "resize",
        pointerId: e.pointerId,
        noteId,
        startClientX: e.clientX,
        startWidth: note.width,
      };
      deskRef.current?.setPointerCapture(e.pointerId);
    },
    [pushUndoSnapshot],
  );

  const handleStartConnect = React.useCallback(
    (fromId: string, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      wereqetAudio.unlock();
      const w = screenToWorld(e.clientX, e.clientY);
      connectPreviewRef.current = {
        fromId,
        toX: w.x,
        toY: w.y,
        snapToId: null,
      };
      pointerStateRef.current = {
        kind: "connect",
        pointerId: e.pointerId,
        fromId,
      };
      setSelectedConnectorId(null);
      deskRef.current?.setPointerCapture(e.pointerId);
      renderFrameToDom(false);
    },
    [renderFrameToDom, screenToWorld],
  );

  const handleNotePointerDown = React.useCallback(
    (noteId: string, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      wereqetAudio.unlock();

      // Complete click/keyboard link mode if awaiting a target note
      if (pendingConnectFromIdRef.current) {
        const fromId = pendingConnectFromIdRef.current;
        setPendingConnectFromId(null);
        if (fromId !== noteId) {
          createConnectorBetween(fromId, noteId);
          return;
        }
      }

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
    [bringNoteToFront, createConnectorBetween],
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

      setSelectedConnectorId(null);
      if (!e.shiftKey && !e.metaKey && !e.ctrlKey) {
        setSelectedNoteIds(new Set());
      }
      setEditingNoteId(null);

      // Freehand desk ink drawing or erasing (left-click while ink tool is active)
      if (e.button === 0 && !e.metaKey && !e.ctrlKey) {
        if (inkModeRef.current === "pen") {
          const w = screenToWorld(e.clientX, e.clientY);
          activeStrokeRef.current = {
            id: createId("stroke"),
            color: inkColorRef.current,
            width: 2.6,
            points: [[w.x, w.y]],
          };
          pointerStateRef.current = {
            kind: "ink-draw",
            pointerId: e.pointerId,
          };
          deskRef.current?.setPointerCapture(e.pointerId);
          renderFrameToDom(false);
          return;
        }
        if (inkModeRef.current === "eraser") {
          const w = screenToWorld(e.clientX, e.clientY);
          const radius = 18 / cameraRef.current.zoom;
          const strokes = activeBoardRef.current.strokes ?? [];
          const hit = strokes.some((s) => pointHitsStroke(w.x, w.y, s, radius));
          if (hit) {
            pushUndoSnapshot();
            updateActiveBoard((b) => ({
              ...b,
              strokes: (b.strokes ?? []).filter(
                (s) => !pointHitsStroke(w.x, w.y, s, radius),
              ),
            }));
          }
          pointerStateRef.current = {
            kind: "ink-erase",
            pointerId: e.pointerId,
            pushedUndo: hit,
          };
          deskRef.current?.setPointerCapture(e.pointerId);
          return;
        }
      }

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
    [pushUndoSnapshot, renderFrameToDom, screenToWorld, updateActiveBoard],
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

      if (state.kind === "resize") {
        const deltaWorld = (e.clientX - state.startClientX) / cameraRef.current.zoom;
        const nextWidth = Math.round(
          Math.max(
            NOTE_MIN_WIDTH,
            Math.min(NOTE_MAX_WIDTH, state.startWidth + deltaWorld),
          ),
        );
        const body = engineRef.current?.bodies.get(state.noteId);
        if (body) {
          body.w = nextWidth;
        }
        updateActiveBoard((b) => {
          let changed = false;
          const nextNotes = b.notes.map((n) => {
            if (n.id !== state.noteId || n.width === nextWidth) return n;
            changed = true;
            return { ...n, width: nextWidth };
          });
          return changed ? { ...b, notes: nextNotes } : b;
        });
        renderFrameToDom(false);
        return;
      }

      if (state.kind === "connect") {
        const w = screenToWorld(e.clientX, e.clientY);
        const engine = engineRef.current;
        let snapId: string | null = null;
        if (engine) {
          let bestZ = -Infinity;
          for (const note of activeBoardRef.current.notes) {
            if (note.id === state.fromId) continue;
            const lead = collapsedLeadRef.current.get(note.id);
            if (lead && lead !== note.id) continue;
            const body = engine.bodies.get(note.id);
            if (!body) continue;
            if (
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
        connectPreviewRef.current = {
          fromId: state.fromId,
          toX: w.x,
          toY: w.y,
          snapToId: snapId,
        };
        setConnectTargetId((prev) => (prev === snapId ? prev : snapId));
        renderFrameToDom(false);
        return;
      }

      if (state.kind === "ink-draw") {
        const stroke = activeStrokeRef.current;
        if (stroke) {
          const w = screenToWorld(e.clientX, e.clientY);
          const last = stroke.points[stroke.points.length - 1];
          const minStep = 2.4 / cameraRef.current.zoom;
          if (!last || Math.hypot(w.x - last[0], w.y - last[1]) >= minStep) {
            stroke.points.push([w.x, w.y]);
            renderFrameToDom(false);
          }
        }
        return;
      }

      if (state.kind === "ink-erase") {
        const w = screenToWorld(e.clientX, e.clientY);
        const radius = 18 / cameraRef.current.zoom;
        const strokes = activeBoardRef.current.strokes ?? [];
        const hit = strokes.some((s) => pointHitsStroke(w.x, w.y, s, radius));
        if (hit) {
          if (!state.pushedUndo) {
            pushUndoSnapshot();
            state.pushedUndo = true;
          }
          updateActiveBoard((b) => ({
            ...b,
            strokes: (b.strokes ?? []).filter(
              (s) => !pointHitsStroke(w.x, w.y, s, radius),
            ),
          }));
        }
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
    [
      pushUndoSnapshot,
      renderFrameToDom,
      screenToWorld,
      setCamera,
      updateActiveBoard,
      wakeLoop,
    ],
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
      } else if (state.kind === "resize") {
        renderFrameToDom(false);
        wakeLoop();
      } else if (state.kind === "connect") {
        const preview = connectPreviewRef.current;
        connectPreviewRef.current = null;
        setConnectTargetId(null);
        const targetId = preview?.snapToId ?? null;
        if (targetId && targetId !== state.fromId) {
          const existing = (activeBoardRef.current.connectors ?? []).find(
            (c) => c.fromId === state.fromId && c.toId === targetId,
          );
          if (existing) {
            setSelectedConnectorId(existing.id);
          } else {
            pushUndoSnapshot();
            const conn: Connector = {
              id: createId("conn"),
              fromId: state.fromId,
              toId: targetId,
              color: "ink",
            };
            updateActiveBoard((b) => ({
              ...b,
              connectors: [...(b.connectors ?? []), conn],
            }));
            setSelectedConnectorId(conn.id);
            wereqetAudio.playSnap(0.75);
            announce("Connected notes with elastic ink arrow");
          }
        }
        renderFrameToDom(false);
      } else if (state.kind === "ink-draw") {
        const stroke = activeStrokeRef.current;
        activeStrokeRef.current = null;
        if (stroke && stroke.points.length >= 1) {
          if (stroke.points.length === 1) {
            const [px, py] = stroke.points[0];
            stroke.points.push([px + 0.6, py + 0.6]);
          }
          pushUndoSnapshot();
          updateActiveBoard((b) => ({
            ...b,
            strokes: [...(b.strokes ?? []).slice(-249), stroke],
          }));
        }
        renderFrameToDom(false);
      } else if (state.kind === "ink-erase") {
        renderFrameToDom(false);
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
    [
      announce,
      pushUndoSnapshot,
      renderFrameToDom,
      screenToWorld,
      updateActiveBoard,
      wakeLoop,
    ],
  );

  const handleDeskDoubleClick = React.useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (inkModeRef.current !== "off") return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(
          ".wereqet-note, .wereqet-cluster-label, .wereqet-connector-anchor",
        )
      ) {
        return;
      }
      if (e.target !== deskRef.current && e.target !== gridRef.current) return;
      const w = screenToWorld(e.clientX, e.clientY);
      createNoteAt(w.x, w.y);
    },
    [createNoteAt, screenToWorld],
  );

  // Snappy Group-by-color action (only groups lonely notes; existing clusters stay untouched)
  const handleGroupByColor = React.useCallback(() => {
    wereqetAudio.unlock();
    const board = activeBoardRef.current;
    if (board.notes.length === 0) return;

    const targetBoardId = board.id;
    const cam = cameraRef.current;
    const center = {
      x: -cam.x / cam.zoom,
      y: -cam.y / cam.zoom,
    };

    const prevSnapshot = {
      notes: board.notes,
      clusters: board.clusters,
      connectors: board.connectors,
      strokes: board.strokes,
    };
    const movedCount =
      engineRef.current?.groupByTone(center, board.clusters) ?? 0;

    if (movedCount === 0) {
      toast("No loose same-color notes to group");
      announce("No loose same-color notes to group");
      return;
    }

    historyRef.current.push(targetBoardId, prevSnapshot);
    updateActiveBoard((b) => checkStarterLine(b, "Press G to group by color"));
    setEditingNoteId(null);
    wakeLoop();
    announce(`Grouped ${movedCount} loose notes by paper color`);
    toast("Grouped loose notes by color", {
      action: {
        label: "Undo",
        onAction: () => {
          if (activeBoardRef.current.id === targetBoardId) {
            handleUndo();
          }
        },
      },
    });
  }, [announce, handleUndo, updateActiveBoard, wakeLoop]);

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
    const live = getLiveActiveBoard();
    dirtyStorageRef.current = true;
    const copy: Board = {
      ...live,
      id: createId("board"),
      name: `${live.name} Copy`.slice(0, BOARD_NAME_MAX_LENGTH),
      updatedAt: Date.now(),
      notes: live.notes.map((n) => ({ ...n })),
      clusters: Object.fromEntries(
        Object.entries(live.clusters).map(([k, v]) => [k, { ...v }]),
      ),
      connectors: (live.connectors ?? []).map((c) => ({ ...c })),
      strokes: (live.strokes ?? []).map((s) => ({
        ...s,
        points: s.points.map(([px, py]): [number, number] => [px, py]),
      })),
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
    dirtyStorageRef.current = true;
    const starter = createStarterBoard({ freshId: true });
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
        dirtyStorageRef.current = true;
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
        !isTypingTarget(e.target) &&
        !hasOpenOverlay()
      ) {
        const lower = e.key.toLowerCase();
        if (lower === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }
        if (lower === "y" && !e.shiftKey) {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      // Delete selected connector or batch-selected notes
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !isTypingTarget(e.target) &&
        !hasOpenOverlay()
      ) {
        if (selectedConnectorIdRef.current) {
          e.preventDefault();
          handleDeleteConnector(selectedConnectorIdRef.current);
          return;
        }
        if (selectedIdsRef.current.size > 1) {
          e.preventDefault();
          deleteNotesById(new Set(selectedIdsRef.current));
          return;
        }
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
      } else if (key === "i" || key === "I") {
        e.preventDefault();
        setInkMode((prev) => (prev === "off" ? "pen" : "off"));
      } else if (key === "g" || key === "G") {
        e.preventDefault();
        handleGroupByColor();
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
        if (pendingConnectFromIdRef.current) {
          setPendingConnectFromId(null);
          announce("Cancelled note linking");
        } else if (inkModeRef.current !== "off") {
          setInkMode("off");
        } else if (editingNoteIdRef.current) {
          setEditingNoteId(null);
        } else if (selectedConnectorIdRef.current) {
          setSelectedConnectorId(null);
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
    handleDeleteConnector,
    handleGroupByColor,
    handleRedo,
    handleResetView,
    handleToggleMute,
    handleToggleTheme,
    handleUndo,
    searchOpen,
    shortcutsOpen,
    zoomAtPoint,
  ]);

  // Compute multi-note clusters, collapsible paper stacks, and initial elastic connector midpoints
  const {
    multiNoteClusters,
    clusteredIds,
    notesUnderClusterLabel,
    collapsedLeadByNoteId,
    stackLeadCounts,
    hiddenInStackIds,
    visibleConnectors,
  } = React.useMemo(() => {
    const groups = new Map<string, Note[]>();
    const notesById = new Map<string, Note>();
    for (const note of activeBoard.notes) {
      notesById.set(note.id, note);
      if (!note.clusterId) continue;
      const list = groups.get(note.clusterId) ?? [];
      list.push(note);
      groups.set(note.clusterId, list);
    }

    const clusters: Array<{
      id: string;
      label: string;
      count: number;
      collapsed: boolean;
      x: number;
      y: number;
    }> = [];
    const cIds = new Set<string>();
    const underLabel = new Set<string>();
    const leadMap = new Map<string, string>();
    const leadCounts = new Map<string, number>();
    const hiddenIds = new Set<string>();

    for (const [id, list] of groups) {
      if (list.length < 2) continue;
      cIds.add(id);
      const collapsed = Boolean(activeBoard.clusters[id]?.collapsed);

      // Lead card for a folded stack is the highest-zOrder note in the cluster
      let lead = list[0];
      for (const n of list) {
        if (n.zOrder > lead.zOrder) lead = n;
      }

      const minX = collapsed ? lead.x : Math.min(...list.map((n) => n.x));
      const minY = collapsed ? lead.y : Math.min(...list.map((n) => n.y));

      clusters.push({
        id,
        label: activeBoard.clusters[id]?.label ?? "",
        count: list.length,
        collapsed,
        x: minX,
        y: minY,
      });

      if (collapsed) {
        leadCounts.set(lead.id, list.length);
        for (const n of list) {
          leadMap.set(n.id, lead.id);
          if (n.id !== lead.id) hiddenIds.add(n.id);
        }
        underLabel.add(lead.id);
      } else {
        for (const n of list) {
          if (n.y - minY <= 28 && n.x - minX <= 220) {
            underLabel.add(n.id);
          }
        }
      }
    }

    const visConns: Array<{
      connector: Connector;
      midX: number;
      midY: number;
    }> = [];
    for (const conn of activeBoard.connectors ?? []) {
      const fromId = leadMap.get(conn.fromId) ?? conn.fromId;
      const toId = leadMap.get(conn.toId) ?? conn.toId;
      if (fromId === toId) continue;
      const fromNote = notesById.get(fromId);
      const toNote = notesById.get(toId);
      if (!fromNote || !toNote) continue;
      const geom = computeConnectorGeometry(
        {
          x: fromNote.x,
          y: fromNote.y,
          w: fromNote.width,
          h: measuredHeightsRef.current.get(fromNote.id) ?? 136,
        },
        {
          x: toNote.x,
          y: toNote.y,
          w: toNote.width,
          h: measuredHeightsRef.current.get(toNote.id) ?? 136,
        },
      );
      visConns.push({
        connector: conn,
        midX: geom.midX,
        midY: geom.midY,
      });
    }

    return {
      multiNoteClusters: clusters,
      clusteredIds: cIds,
      notesUnderClusterLabel: underLabel,
      collapsedLeadByNoteId: leadMap,
      stackLeadCounts: leadCounts,
      hiddenInStackIds: hiddenIds,
      visibleConnectors: visConns,
    };
  }, [activeBoard.clusters, activeBoard.connectors, activeBoard.notes]);

  collapsedLeadRef.current = collapsedLeadByNoteId;

  const multiSelectCount = selectedNoteIds.size;

  // Compute screen-space anchor rect for the viewport-clamped floating SelectedNoteToolbar
  const selectedToolbarInfo = React.useMemo(() => {
    if (multiSelectCount !== 1 || draggingNoteId) return null;
    const [onlyId] = selectedNoteIds;
    if (!onlyId || hiddenInStackIds.has(onlyId)) return null;
    const note = activeBoard.notes.find((n) => n.id === onlyId);
    if (!note) return null;
    const body = engineRef.current?.bodies.get(onlyId);
    const nx = body ? body.x : note.x;
    const ny = body ? body.y : note.y;
    const nw = body ? body.w : note.width;
    const nh = body ? body.h : measuredHeightsRef.current.get(onlyId) ?? 144;
    const cam = cameraState;
    const left = viewportSize.width * 0.5 + cam.x + nx * cam.zoom;
    const top = viewportSize.height * 0.5 + cam.y + ny * cam.zoom;
    const width = nw * cam.zoom;
    const height = nh * cam.zoom;
    return {
      note,
      anchorRect: {
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
      },
      preferBottom: notesUnderClusterLabel.has(note.id),
      isClustered: Boolean(note.clusterId && clusteredIds.has(note.clusterId)),
    };
  }, [
    activeBoard.notes,
    cameraState,
    clusteredIds,
    draggingNoteId,
    hiddenInStackIds,
    multiSelectCount,
    notesUnderClusterLabel,
    selectedNoteIds,
    viewportSize,
  ]);

  return (
    <div className="wereqet-app">
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>

      <HudBar
        boards={store.boards}
        activeBoard={activeBoard}
        muted={muted}
        zoom={zoomDisplay}
        inkMode={inkMode}
        inkColor={inkColor}
        strokeCount={activeBoard.strokes?.length ?? 0}
        onSelectBoard={handleSelectBoard}
        onCreateBoard={handleCreateBoard}
        onDuplicateBoard={handleDuplicateBoard}
        onRenameBoard={handleRenameBoard}
        onDeleteBoard={handleDeleteBoard}
        onResetStarter={handleResetStarter}
        onAddNote={handleAddNoteAtCenter}
        onInsertTemplate={handleInsertTemplate}
        onSetInkMode={setInkMode}
        onSetInkColor={setInkColor}
        onClearInk={handleClearInk}
        onGroupByColor={handleGroupByColor}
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

      {/* Keyboard/click link mode banner, multi-select batch bar, or off-screen recovery pill */}
      {pendingConnectFromId ? (
        <div
          className="wereqet-floating-banner"
          role="status"
          aria-live="polite"
        >
          <span>Select another note to connect</span>
          <button
            type="button"
            className="wereqet-note-tool-btn"
            onClick={() => setPendingConnectFromId(null)}
          >
            Cancel
          </button>
        </div>
      ) : multiSelectCount > 1 ? (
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
        data-marquee={marqueeRect ? "true" : "false"}
        data-ink-mode={inkMode}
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
              collapsed={cluster.collapsed}
              x={cluster.x}
              y={cluster.y}
              registerElement={registerClusterElement}
              onChangeLabel={handleChangeClusterLabel}
              onToggleCollapse={handleToggleCollapseCluster}
            />
          ))}

          {visibleConnectors.map(({ connector, midX, midY }) => (
            <ConnectorPill
              key={connector.id}
              connector={connector}
              selected={selectedConnectorId === connector.id}
              midX={midX}
              midY={midY}
              registerElement={registerConnectorElement}
              onSelect={setSelectedConnectorId}
              onUpdateLabel={handleUpdateConnectorLabel}
              onToggleColor={handleToggleConnectorColor}
              onDelete={handleDeleteConnector}
            />
          ))}

          {activeBoard.notes.map((note) => {
            const isSelected = selectedNoteIds.has(note.id);
            return (
              <NoteCard
                key={note.id}
                note={note}
                selected={isSelected}
                editing={editingNoteId === note.id}
                dragging={draggingNoteId === note.id}
                isClustered={Boolean(
                  note.clusterId && clusteredIds.has(note.clusterId),
                )}
                collapsedStackCount={stackLeadCounts.get(note.id) ?? 0}
                hiddenInStack={hiddenInStackIds.has(note.id)}
                connectTarget={connectTargetId === note.id}
                pendingConnectFromId={pendingConnectFromId}
                registerElement={registerNoteElement}
                onPointerDown={handleNotePointerDown}
                onStartResize={handleStartResize}
                onKeyboardResize={handleKeyboardResize}
                onStartConnect={handleStartConnect}
                onKeyboardConnect={handleKeyboardConnect}
                onExpandStack={handleToggleCollapseCluster}
                onSelect={handleSelectSingleNote}
                onStartEdit={handleStartEdit}
                onStopEdit={handleStopEdit}
                onChangeText={handleChangeText}
                onTogglePin={handleTogglePin}
                onPeel={handlePeel}
                onDuplicate={handleDuplicate}
                onDelete={handleDeleteNote}
                onNudge={handleNudge}
              />
            );
          })}
        </div>

        {/* Dedicated over-note ink canvas so freehand desk annotations render above paper cards */}
        <canvas ref={inkCanvasRef} className="wereqet-ink-canvas" aria-hidden="true" />
      </main>

      {/* Viewport-clamped floating contextual toolbar for the selected note */}
      {selectedToolbarInfo ? (
        <SelectedNoteToolbar
          note={selectedToolbarInfo.note}
          editing={editingNoteId === selectedToolbarInfo.note.id}
          isClustered={selectedToolbarInfo.isClustered}
          anchorRect={selectedToolbarInfo.anchorRect}
          viewport={viewportSize}
          preferBottom={selectedToolbarInfo.preferBottom}
          onChangeTone={handleChangeTone}
          onStartEdit={handleStartEdit}
          onStopEdit={handleStopEdit}
          onTogglePin={handleTogglePin}
          onInsertChecklist={handleInsertChecklistForNote}
          onInsertDiagram={handleInsertDiagramForNote}
          onPeel={handlePeel}
          onDuplicate={handleDuplicate}
          onDelete={handleDeleteNote}
        />
      ) : null}

      <Minimap
        board={activeBoard}
        camera={cameraState}
        viewportSize={viewportSize}
        measuredHeights={measuredHeightsRef.current}
        isNight={resolvedTheme === "dark"}
        open={minimapOpen}
        onToggleOpen={() => setMinimapOpen((prev) => !prev)}
        onPanToWorld={handlePanToWorld}
      />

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
