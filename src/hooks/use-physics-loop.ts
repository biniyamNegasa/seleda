"use client";

import * as React from "react";
import {
  computeConnectorGeometry,
  renderAirLayer,
  renderInkLayer,
  type ConnectPreview,
} from "../lib/wereqet/air-renderer";
import { wereqetAudio } from "../lib/wereqet/audio";
import { getNoteHeight } from "../lib/wereqet/board-geometry";
import {
  computePaperShadow,
  formatPaperTransform,
  PaperPhysicsEngine,
  type PositionCommit,
} from "../lib/wereqet/physics";
import type { ResolvedTheme } from "../lib/wereqet/theme";
import type { Board, Camera, InkStroke } from "../lib/wereqet/types";
import { checkStarterLine } from "./use-workspace";

function applyPositionUpdates(board: Board, updates: PositionCommit[]) {
  const map = new Map(updates.map((u) => [u.id, u]));
  return board.notes.map((n) => {
    const u = map.get(n.id);
    return u
      ? { ...n, x: u.x, y: u.y, clusterId: u.clusterId !== undefined ? u.clusterId : n.clusterId }
      : n;
  });
}

export function usePhysicsLoop(opts: {
  deskRef: React.RefObject<HTMLDivElement | null>;
  airCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  inkCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  activeBoardRef: React.RefObject<Board>;
  cameraRef: React.RefObject<Camera>;
  themeRef: React.RefObject<ResolvedTheme>;
  reducedMotionRef: React.RefObject<boolean>;
  selectedConnectorIdRef: React.RefObject<string | null>;
  collapsedLeadRef: React.RefObject<Map<string, string>>;
  updateActiveBoard: (updater: (board: Board) => Board) => void;
  announce: (msg: string) => void;
  onLoopSettled: () => void;
  onViewportResized: (size: { width: number; height: number }) => void;
}) {
  const {
    deskRef,
    airCanvasRef,
    inkCanvasRef,
    activeBoardRef,
    cameraRef,
    themeRef,
    reducedMotionRef,
    selectedConnectorIdRef,
    collapsedLeadRef,
    updateActiveBoard,
    announce,
  } = opts;

  const noteElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const clusterElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const connectorElementsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const measuredHeightsRef = React.useRef<Map<string, number>>(new Map());
  const lastNoteStylesRef = React.useRef<Map<string, { transform: string; shadow: string }>>(new Map());
  const lastClusterTransformRef = React.useRef<Map<string, string>>(new Map());
  const resizeObserverRef = React.useRef<ResizeObserver | null>(null);

  const connectPreviewRef = React.useRef<ConnectPreview | null>(null);
  const activeStrokeRef = React.useRef<InkStroke | null>(null);
  const rafIdRef = React.useRef<number | null>(null);
  const lastTickTimeRef = React.useRef(0);
  const airLayerDirtyRef = React.useRef(false);
  const inkLayerDirtyRef = React.useRef(false);

  const onSettledRef = React.useRef(opts.onLoopSettled);
  onSettledRef.current = opts.onLoopSettled;
  const onResizedRef = React.useRef(opts.onViewportResized);
  onResizedRef.current = opts.onViewportResized;
  const updateBoardRef = React.useRef(updateActiveBoard);
  updateBoardRef.current = updateActiveBoard;
  const announceRef = React.useRef(announce);
  announceRef.current = announce;

  const engineRef = React.useRef<PaperPhysicsEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PaperPhysicsEngine({
      onCommitPositions: (updates) => {
        updateBoardRef.current((board) => ({ ...board, notes: applyPositionUpdates(board, updates) }));
      },
      onClusterChanged: (noteIds, newClusterId, removedClusterIds) => {
        const idSet = new Set(noteIds);
        updateBoardRef.current((board) => {
          const nextClusters = { ...board.clusters };
          if (newClusterId && !nextClusters[newClusterId]) {
            nextClusters[newClusterId] = { id: newClusterId, label: "" };
          }
          if (newClusterId && removedClusterIds?.length && !nextClusters[newClusterId]?.label?.trim()) {
            for (const rem of removedClusterIds) {
              const candidate = board.clusters[rem]?.label?.trim();
              if (candidate) {
                nextClusters[newClusterId] = { id: newClusterId, label: candidate };
                break;
              }
            }
          }
          if (removedClusterIds) {
            for (const rem of removedClusterIds) if (rem !== newClusterId) delete nextClusters[rem];
          }
          return {
            ...board,
            clusters: nextClusters,
            notes: board.notes.map((n) => (idSet.has(n.id) ? { ...n, clusterId: newClusterId } : n)),
          };
        });
      },
      onGroupLayout: (updates, nextClusters) => {
        updateBoardRef.current((board) => ({
          ...board,
          clusters: nextClusters,
          notes: applyPositionUpdates(board, updates),
        }));
      },
      onFlickLaunch: (noteId, speed) => {
        wereqetAudio.playFlick(speed);
        updateBoardRef.current((board) => {
          const next = checkStarterLine(board, "Flick a note across the desk");
          const target = next.notes.find((n) => n.id === noteId);
          return target?.flickCue
            ? { ...next, notes: next.notes.map((n) => (n.id === noteId ? { ...n, flickCue: false } : n)) }
            : next;
        });
      },
      onSnap: (intensity) => {
        wereqetAudio.playSnap(intensity);
        updateBoardRef.current((board) => checkStarterLine(board, "Snap or stack it onto this cluster"));
        announceRef.current("Note bonded into cluster");
      },
      onPeel: () => {
        wereqetAudio.playPeel();
        announceRef.current("Note peeled free from cluster");
      },
      onGather: (movedCount) => wereqetAudio.playGather(movedCount),
    });
  }

  const renderFrameToDom = React.useCallback(
    (forceAll = false) => {
      const engine = engineRef.current;
      const desk = deskRef.current;
      if (!engine || !desk) return;

      const cam = cameraRef.current;
      const isNight = themeRef.current === "dark";
      const reduced = reducedMotionRef.current;
      const clusterBounds = new Map<string, { minX: number; minY: number; count: number }>();

      for (const body of engine.bodies.values()) {
        const el = noteElementsRef.current.get(body.id);
        if (el) {
          const transform = formatPaperTransform(body, reduced);
          const shadow = computePaperShadow(body.z, isNight);
          const prev = lastNoteStylesRef.current.get(body.id);
          if (forceAll || !prev || prev.transform !== transform) el.style.transform = transform;
          if (forceAll || !prev || prev.shadow !== shadow) el.style.boxShadow = shadow;
          if (!prev || prev.transform !== transform || prev.shadow !== shadow) {
            lastNoteStylesRef.current.set(body.id, { transform, shadow });
          }
        }
        if (body.clusterId) {
          const cur = clusterBounds.get(body.clusterId);
          if (!cur) clusterBounds.set(body.clusterId, { minX: body.x, minY: body.y, count: 1 });
          else {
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
          const nextTransform = `translate3d(${Math.round(leadBody ? leadBody.x : bounds.minX)}px, ${Math.round((leadBody ? leadBody.y : bounds.minY) - 38)}px, 0)`;
          if (forceAll || lastClusterTransformRef.current.get(clusterId) !== nextTransform) {
            labelEl.style.transform = nextTransform;
            lastClusterTransformRef.current.set(clusterId, nextTransform);
          }
        }
      }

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

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const hasAirVisuals =
        Boolean(engine.activeCue) ||
        engine.effects.length > 0 ||
        connectors.length > 0 ||
        Boolean(connectPreviewRef.current);

      if (airCanvasRef.current && (hasAirVisuals || airLayerDirtyRef.current || forceAll)) {
        const ctx = airCanvasRef.current.getContext("2d");
        if (ctx) {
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

      const strokes = board.strokes ?? [];
      const hasInkVisuals = strokes.length > 0 || Boolean(activeStrokeRef.current);
      if (inkCanvasRef.current && (hasInkVisuals || inkLayerDirtyRef.current || forceAll)) {
        const ictx = inkCanvasRef.current.getContext("2d");
        if (ictx) {
          ictx.save();
          ictx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderInkLayer(ictx, desk.clientWidth, desk.clientHeight, cam, strokes, activeStrokeRef.current, isNight);
          ictx.restore();
        }
        inkLayerDirtyRef.current = hasInkVisuals;
      }
    },
    [
      activeBoardRef,
      airCanvasRef,
      cameraRef,
      collapsedLeadRef,
      deskRef,
      inkCanvasRef,
      reducedMotionRef,
      selectedConnectorIdRef,
      themeRef,
    ],
  );

  const renderCanvasesIfNeeded = React.useCallback(() => {
    const board = activeBoardRef.current;
    if (
      airLayerDirtyRef.current ||
      inkLayerDirtyRef.current ||
      (board.connectors?.length ?? 0) > 0 ||
      (board.strokes?.length ?? 0) > 0
    ) {
      renderFrameToDom(false);
    }
  }, [activeBoardRef, renderFrameToDom]);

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
        keepRunning = engine.step(dt);
        renderFrameToDom(false);
      }
      if (keepRunning) rafIdRef.current = window.requestAnimationFrame(tick);
      else onSettledRef.current();
    };
    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [renderFrameToDom]);

  React.useEffect(() => () => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      let anyChanged = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const id = el.dataset.noteId;
        if (!id) continue;
        if (measuredHeightsRef.current.get(id) !== el.offsetHeight) anyChanged = true;
        measuredHeightsRef.current.set(id, el.offsetHeight);
        engineRef.current?.updateBodyDimensions(id, el.offsetWidth, el.offsetHeight);
      }
      if (anyChanged && (activeBoardRef.current.connectors?.length ?? 0) > 0) renderFrameToDom(false);
    });
    resizeObserverRef.current = ro;
    for (const el of noteElementsRef.current.values()) ro.observe(el);
    return () => {
      ro.disconnect();
      resizeObserverRef.current = null;
    };
  }, [activeBoardRef, renderFrameToDom]);

  React.useEffect(() => {
    const syncSize = () => {
      const desk = deskRef.current;
      if (desk) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = desk.clientWidth;
        const h = desk.clientHeight;
        for (const c of [airCanvasRef.current, inkCanvasRef.current]) {
          if (c) {
            c.width = Math.max(1, Math.floor(w * dpr));
            c.height = Math.max(1, Math.floor(h * dpr));
          }
        }
        onResizedRef.current({ width: w, height: h });
      }
      renderFrameToDom(true);
    };
    syncSize();
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, [airCanvasRef, deskRef, inkCanvasRef, renderFrameToDom]);

  const registerNoteElement = React.useCallback(
    (id: string, el: HTMLElement | null) => {
      const prev = noteElementsRef.current.get(id);
      if (prev && prev !== el) resizeObserverRef.current?.unobserve(prev);
      if (el) {
        noteElementsRef.current.set(id, el);
        resizeObserverRef.current?.observe(el);
        measuredHeightsRef.current.set(id, el.offsetHeight);
        engineRef.current?.updateBodyDimensions(id, el.offsetWidth, el.offsetHeight);
        const body = engineRef.current?.bodies.get(id);
        const note = body ? null : activeBoardRef.current.notes.find((n) => n.id === id);
        if (body || note) {
          const transform = body
            ? formatPaperTransform(body, reducedMotionRef.current)
            : `translate(${Math.round(note!.x)}px, ${Math.round(note!.y)}px) rotate(${note!.angle.toFixed(2)}deg)`;
          const shadow = computePaperShadow(body ? body.z : 0, themeRef.current === "dark");
          el.style.transform = transform;
          el.style.boxShadow = shadow;
          lastNoteStylesRef.current.set(id, { transform, shadow });
        }
      } else {
        noteElementsRef.current.delete(id);
        lastNoteStylesRef.current.delete(id);
      }
    },
    [activeBoardRef, reducedMotionRef, themeRef],
  );

  const registerClusterElement = React.useCallback((clusterId: string, el: HTMLElement | null) => {
    if (el) clusterElementsRef.current.set(clusterId, el);
    else {
      clusterElementsRef.current.delete(clusterId);
      lastClusterTransformRef.current.delete(clusterId);
    }
  }, []);

  const registerConnectorElement = React.useCallback((connectorId: string, el: HTMLElement | null) => {
    if (el) connectorElementsRef.current.set(connectorId, el);
    else connectorElementsRef.current.delete(connectorId);
  }, []);

  const getLiveActiveBoard = React.useCallback((): Board => {
    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!engine || engine.bodies.size === 0) return { ...board, camera: { ...cameraRef.current } };
    return {
      ...board,
      camera: { ...cameraRef.current },
      notes: applyPositionUpdates(board, engine.getPositionsSnapshot()),
    };
  }, [activeBoardRef, cameraRef]);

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
        h: body ? body.h : getNoteHeight(n.id, measuredHeightsRef.current, 150),
      });
    }
    return rects;
  }, [activeBoardRef, collapsedLeadRef]);

  const focusNoteDom = React.useCallback((noteId: string) => {
    window.requestAnimationFrame(() => noteElementsRef.current.get(noteId)?.focus({ preventScroll: true }));
  }, []);

  const clearBoardCaches = React.useCallback(() => {
    measuredHeightsRef.current.clear();
    lastNoteStylesRef.current.clear();
    lastClusterTransformRef.current.clear();
  }, []);

  return {
    engineRef,
    measuredHeightsRef,
    connectPreviewRef,
    activeStrokeRef,
    renderFrameToDom,
    renderCanvasesIfNeeded,
    wakeLoop,
    registerNoteElement,
    registerClusterElement,
    registerConnectorElement,
    getLiveActiveBoard,
    getExistingNoteRects,
    focusNoteDom,
    clearBoardCaches,
  };
}
