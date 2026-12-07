"use client";

import * as React from "react";
import { computeContentBounds, getNoteHeight } from "../lib/wereqet/board-geometry";
import { INK_COLOR_MAP, PAPER_TONE_MAP, type Board, type Camera } from "../lib/wereqet/types";
import { Icon } from "./icons";

interface MinimapProps {
  board: Board;
  camera: Camera;
  viewportSize: { width: number; height: number };
  measuredHeights: Map<string, number>;
  isNight: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onPanToWorld: (worldX: number, worldY: number) => void;
}

const MAP_W = 184;
const MAP_H = 120;

export const Minimap = React.memo(function Minimap({
  board,
  camera,
  viewportSize,
  measuredHeights,
  isNight,
  open,
  onToggleOpen,
  onPanToWorld,
}: MinimapProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const draggingRef = React.useRef(false);
  const sizedDprRef = React.useRef<number>(0);

  const bounds = React.useMemo(() => {
    const vw = Math.max(320, viewportSize.width);
    const vh = Math.max(240, viewportSize.height);
    const vpLeft = (-vw * 0.5 - camera.x) / camera.zoom;
    const vpTop = (-vh * 0.5 - camera.y) / camera.zoom;
    const vpW = vw / camera.zoom;
    const vpH = vh / camera.zoom;

    const content = computeContentBounds(board.notes, board.strokes ?? [], { measuredHeights });
    const pad = 160;
    const minX = Math.min(vpLeft, content?.minX ?? vpLeft) - pad;
    const minY = Math.min(vpTop, content?.minY ?? vpTop) - pad;
    const maxX = Math.max(vpLeft + vpW, content?.maxX ?? vpLeft + vpW) + pad;
    const maxY = Math.max(vpTop + vpH, content?.maxY ?? vpTop + vpH) + pad;

    const worldW = Math.max(400, maxX - minX);
    const worldH = Math.max(300, maxY - minY);
    const scale = Math.min((MAP_W - 12) / worldW, (MAP_H - 12) / worldH);
    return {
      vpLeft,
      vpTop,
      vpW,
      vpH,
      scale,
      offsetX: (MAP_W - worldW * scale) * 0.5 - minX * scale,
      offsetY: (MAP_H - worldH * scale) * 0.5 - minY * scale,
    };
  }, [board.notes, board.strokes, camera, measuredHeights, viewportSize]);

  // Size backing canvas once on open / DPR change instead of reallocating GPU buffer every pan frame
  React.useEffect(() => {
    if (!open) {
      sizedDprRef.current = 0;
      return;
    }
    const syncBackingSize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (sizedDprRef.current !== dpr) {
        sizedDprRef.current = dpr;
        canvas.width = MAP_W * dpr;
        canvas.height = MAP_H * dpr;
      }
    };
    syncBackingSize();
    window.addEventListener("resize", syncBackingSize);
    return () => window.removeEventListener("resize", syncBackingSize);
  }, [open]);

  // Coalesce redraws into a single animation frame during rapid pan/zoom
  React.useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (sizedDprRef.current !== dpr) {
        sizedDprRef.current = dpr;
        canvas.width = MAP_W * dpr;
        canvas.height = MAP_H * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, MAP_W, MAP_H);

      const { scale, offsetX, offsetY, vpLeft, vpTop, vpW, vpH } = bounds;
      const toMapX = (wx: number) => wx * scale + offsetX;
      const toMapY = (wy: number) => wy * scale + offsetY;

      for (const s of board.strokes ?? []) {
        if (s.points.length < 2) continue;
        const info = INK_COLOR_MAP[s.color] ?? INK_COLOR_MAP.ink;
        ctx.strokeStyle = isNight ? info.nightStroke : info.dayStroke;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = Math.max(0.9, s.width * scale);
        ctx.beginPath();
        ctx.moveTo(toMapX(s.points[0][0]), toMapY(s.points[0][1]));
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(toMapX(s.points[i][0]), toMapY(s.points[i][1]));
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      const noteById = new Map(board.notes.map((n) => [n.id, n]));
      ctx.strokeStyle = isNight ? "rgba(224, 139, 99, 0.5)" : "rgba(184, 90, 58, 0.5)";
      ctx.lineWidth = 1;
      for (const c of board.connectors ?? []) {
        const a = noteById.get(c.fromId);
        const b = noteById.get(c.toId);
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo(
          toMapX(a.x + a.width * 0.5),
          toMapY(a.y + getNoteHeight(a.id, measuredHeights) * 0.5),
        );
        ctx.lineTo(
          toMapX(b.x + b.width * 0.5),
          toMapY(b.y + getNoteHeight(b.id, measuredHeights) * 0.5),
        );
        ctx.stroke();
      }

      for (const n of board.notes) {
        const tone = PAPER_TONE_MAP[n.tone] ?? PAPER_TONE_MAP.parchment;
        const h = getNoteHeight(n.id, measuredHeights);
        ctx.fillStyle = isNight ? tone.nightFill : tone.dayFill;
        ctx.strokeStyle = isNight ? "rgba(24, 20, 16, 0.5)" : "rgba(64, 52, 38, 0.25)";
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.roundRect(
          toMapX(n.x),
          toMapY(n.y),
          Math.max(4, n.width * scale),
          Math.max(3, h * scale),
          1.5,
        );
        ctx.fill();
        ctx.stroke();
      }

      ctx.fillStyle = isNight ? "rgba(224, 139, 99, 0.1)" : "rgba(184, 90, 58, 0.08)";
      ctx.strokeStyle = isNight ? "#e08b63" : "#b85a3a";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(toMapX(vpLeft), toMapY(vpTop), vpW * scale, vpH * scale, 3);
      ctx.fill();
      ctx.stroke();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [board.connectors, board.notes, board.strokes, bounds, isNight, measuredHeights, open]);

  const jumpFromPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    onPanToWorld(
      (clientX - rect.left - bounds.offsetX) / bounds.scale,
      (clientY - rect.top - bounds.offsetY) / bounds.scale,
    );
  };

  return (
    <aside className="wereqet-minimap-wrap" aria-label="Board mini-map">
      {open ? (
        <div className="wereqet-minimap-card">
          <div className="wereqet-minimap-header">
            <span className="wereqet-mono-tag">Map</span>
            <button
              type="button"
              className="wereqet-note-tool-btn wereqet-note-tool-btn-xs"
              aria-label="Hide mini-map"
              onClick={onToggleOpen}
            >
              ×
            </button>
          </div>
          <canvas
            ref={canvasRef}
            width={MAP_W}
            height={MAP_H}
            role="img"
            aria-label="Spatial board overview map"
            className="wereqet-minimap-canvas"
            onPointerDown={(e) => {
              e.stopPropagation();
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              jumpFromPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              jumpFromPointer(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          className="wereqet-hud-pill wereqet-minimap-toggle"
          aria-label="Show spatial mini-map"
          title="Show mini-map"
          onClick={onToggleOpen}
        >
          <Icon name="map" size={15} />
        </button>
      )}
    </aside>
  );
});
