"use client";

import * as React from "react";
import {
  INK_COLOR_MAP,
  PAPER_TONE_MAP,
  type Board,
  type Camera,
} from "../lib/wereqet/types";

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

  // Compute world bounds covering all notes, strokes, AND current viewport
  const bounds = React.useMemo(() => {
    const vw = Math.max(320, viewportSize.width);
    const vh = Math.max(240, viewportSize.height);
    const vpLeft = (-vw * 0.5 - camera.x) / camera.zoom;
    const vpTop = (-vh * 0.5 - camera.y) / camera.zoom;
    const vpW = vw / camera.zoom;
    const vpH = vh / camera.zoom;

    let minX = vpLeft;
    let minY = vpTop;
    let maxX = vpLeft + vpW;
    let maxY = vpTop + vpH;

    for (const n of board.notes) {
      const h = measuredHeights.get(n.id) ?? 136;
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + h);
    }

    for (const s of board.strokes ?? []) {
      for (const [px, py] of s.points) {
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px);
        maxY = Math.max(maxY, py);
      }
    }

    const pad = 160;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;

    const worldW = Math.max(400, maxX - minX);
    const worldH = Math.max(300, maxY - minY);
    const scale = Math.min((MAP_W - 12) / worldW, (MAP_H - 12) / worldH);
    const offsetX = (MAP_W - worldW * scale) * 0.5 - minX * scale;
    const offsetY = (MAP_H - worldH * scale) * 0.5 - minY * scale;

    return { vpLeft, vpTop, vpW, vpH, scale, offsetX, offsetY };
  }, [board.notes, board.strokes, camera, measuredHeights, viewportSize]);

  React.useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = MAP_W * dpr;
    canvas.height = MAP_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MAP_W, MAP_H);

    const { scale, offsetX, offsetY, vpLeft, vpTop, vpW, vpH } = bounds;
    const toMapX = (wx: number) => wx * scale + offsetX;
    const toMapY = (wy: number) => wy * scale + offsetY;

    // Draw ink strokes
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

    // Draw connectors
    const noteById = new Map(board.notes.map((n) => [n.id, n]));
    ctx.strokeStyle = isNight ? "rgba(224, 139, 99, 0.5)" : "rgba(184, 90, 58, 0.5)";
    ctx.lineWidth = 1;
    for (const c of board.connectors ?? []) {
      const a = noteById.get(c.fromId);
      const b = noteById.get(c.toId);
      if (!a || !b) continue;
      const ah = measuredHeights.get(a.id) ?? 136;
      const bh = measuredHeights.get(b.id) ?? 136;
      ctx.beginPath();
      ctx.moveTo(toMapX(a.x + a.width * 0.5), toMapY(a.y + ah * 0.5));
      ctx.lineTo(toMapX(b.x + b.width * 0.5), toMapY(b.y + bh * 0.5));
      ctx.stroke();
    }

    // Draw notes in matte paper tones
    for (const n of board.notes) {
      const tone = PAPER_TONE_MAP[n.tone] ?? PAPER_TONE_MAP.parchment;
      const h = measuredHeights.get(n.id) ?? 136;
      ctx.fillStyle = isNight ? tone.nightFill : tone.dayFill;
      ctx.strokeStyle = isNight ? "rgba(24, 20, 16, 0.5)" : "rgba(64, 52, 38, 0.25)";
      ctx.lineWidth = 0.75;
      const mx = toMapX(n.x);
      const my = toMapY(n.y);
      const mw = Math.max(4, n.width * scale);
      const mh = Math.max(3, h * scale);
      ctx.beginPath();
      ctx.roundRect(mx, my, mw, mh, 1.5);
      ctx.fill();
      ctx.stroke();
    }

    // Draw current viewport frame
    const rx = toMapX(vpLeft);
    const ry = toMapY(vpTop);
    const rw = vpW * scale;
    const rh = vpH * scale;
    ctx.fillStyle = isNight ? "rgba(224, 139, 99, 0.1)" : "rgba(184, 90, 58, 0.08)";
    ctx.strokeStyle = isNight ? "#e08b63" : "#b85a3a";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 3);
    ctx.fill();
    ctx.stroke();
  }, [board.connectors, board.notes, board.strokes, bounds, isNight, measuredHeights, open]);

  const jumpFromPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const worldX = (mx - bounds.offsetX) / bounds.scale;
    const worldY = (my - bounds.offsetY) / bounds.scale;
    onPanToWorld(worldX, worldY);
  };

  return (
    <aside className="wereqet-minimap-wrap" aria-label="Board mini-map">
      {open ? (
        <div className="wereqet-minimap-card">
          <div className="wereqet-minimap-header">
            <span className="wereqet-mono-tag">Map</span>
            <button
              type="button"
              className="wereqet-note-tool-btn"
              style={{ minWidth: "22px", minHeight: "22px", padding: 0 }}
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
            style={{ width: `${MAP_W}px`, height: `${MAP_H}px` }}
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
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
            <line x1="9" x2="9" y1="3" y2="18" />
            <line x1="15" x2="15" y1="6" y2="21" />
          </svg>
        </button>
      )}
    </aside>
  );
});
