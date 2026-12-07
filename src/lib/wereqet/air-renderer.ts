import type { AirEffect, BodyState, MagneticCandidate, RectBox } from "./physics/index.ts";
import { INK_COLOR_MAP, type Camera, type Connector, type InkStroke } from "./types.ts";

export type { RectBox };

export interface ConnectorGeometry {
  sx: number;
  sy: number;
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  ex: number;
  ey: number;
  midX: number;
  midY: number;
  endAngle: number;
}

export interface ConnectPreview {
  fromId: string;
  toX: number;
  toY: number;
  snapToId: string | null;
}

interface WorldViewport {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function getWorldViewport(width: number, height: number, camera: Camera, padPx = 48): WorldViewport {
  const padW = padPx / Math.max(0.2, camera.zoom);
  const left = (-width * 0.5 - camera.x) / camera.zoom - padW;
  const top = (-height * 0.5 - camera.y) / camera.zoom - padW;
  return {
    left,
    top,
    right: left + width / camera.zoom + padW * 2,
    bottom: top + height / camera.zoom + padW * 2,
  };
}

function strokeIntersectsViewport(stroke: InkStroke, vp: WorldViewport): boolean {
  const pts = stroke.points;
  if (pts.length < 2) return false;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of pts) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  const r = stroke.width;
  return maxX + r >= vp.left && minX - r <= vp.right && maxY + r >= vp.top && minY - r <= vp.bottom;
}

function connectorIntersectsViewport(from: RectBox, to: RectBox, vp: WorldViewport): boolean {
  const bowPad = 180;
  const minX = Math.min(from.x, to.x) - bowPad;
  const minY = Math.min(from.y, to.y) - bowPad;
  const maxX = Math.max(from.x + from.w, to.x + to.w) + bowPad;
  const maxY = Math.max(from.y + from.h, to.y + to.h) + bowPad;
  return maxX >= vp.left && minX <= vp.right && maxY >= vp.top && minY <= vp.bottom;
}

export function computeConnectorGeometry(from: RectBox, to: RectBox): ConnectorGeometry {
  const fcx = from.x + from.w * 0.5;
  const fcy = from.y + from.h * 0.5;
  const tcx = to.x + to.w * 0.5;
  const tcy = to.y + to.h * 0.5;
  const dx = tcx - fcx;
  const dy = tcy - fcy;

  let sx = fcx;
  let sy = fcy;
  let ex = tcx;
  let ey = tcy;
  let nx1 = 0;
  let ny1 = 0;
  let nx2 = 0;
  let ny2 = 0;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const dir = dx >= 0 ? 1 : -1;
    sx = dx >= 0 ? from.x + from.w : from.x;
    ex = dx >= 0 ? to.x : to.x + to.w;
    nx1 = dir;
    nx2 = -dir;
  } else {
    const dir = dy >= 0 ? 1 : -1;
    sy = dy >= 0 ? from.y + from.h : from.y;
    ey = dy >= 0 ? to.y : to.y + to.h;
    ny1 = dir;
    ny2 = -dir;
  }

  const bow = Math.max(36, Math.min(180, Math.hypot(ex - sx, ey - sy) * 0.36));
  const c1x = sx + nx1 * bow;
  const c1y = sy + ny1 * bow;
  const c2x = ex + nx2 * bow;
  const c2y = ey + ny2 * bow;

  return {
    sx,
    sy,
    c1x,
    c1y,
    c2x,
    c2y,
    ex,
    ey,
    midX: 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * ex,
    midY: 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ey,
    endAngle: Math.atan2(ey - c2y, ex - c2x),
  };
}

export function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  isNight: boolean,
): void {
  const pts = stroke.points;
  if (pts.length < 2) return;

  const info = INK_COLOR_MAP[stroke.color] ?? INK_COLOR_MAP.ink;
  ctx.save();
  ctx.strokeStyle = isNight ? info.nightStroke : info.dayStroke;
  ctx.lineWidth = stroke.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalAlpha = isNight ? 0.86 : 0.82;

  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.quadraticCurveTo(
        pts[i][0],
        pts[i][1],
        (pts[i][0] + pts[i + 1][0]) * 0.5,
        (pts[i][1] + pts[i + 1][1]) * 0.5,
      );
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawConnectorArrow(
  ctx: CanvasRenderingContext2D,
  geom: ConnectorGeometry,
  color: string,
  lineWidth: number,
  dashed = false,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (dashed) ctx.setLineDash([6, 5]);

  ctx.beginPath();
  ctx.moveTo(geom.sx, geom.sy);
  ctx.bezierCurveTo(geom.c1x, geom.c1y, geom.c2x, geom.c2y, geom.ex, geom.ey);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(geom.sx, geom.sy, lineWidth * 1.45, 0, Math.PI * 2);
  ctx.fill();

  const headLen = Math.max(8, lineWidth * 4.5);
  const spread = 0.44;
  ctx.beginPath();
  ctx.moveTo(geom.ex, geom.ey);
  ctx.lineTo(
    geom.ex - headLen * Math.cos(geom.endAngle - spread),
    geom.ey - headLen * Math.sin(geom.endAngle - spread),
  );
  ctx.moveTo(geom.ex, geom.ey);
  ctx.lineTo(
    geom.ex - headLen * Math.cos(geom.endAngle + spread),
    geom.ey - headLen * Math.sin(geom.endAngle + spread),
  );
  ctx.stroke();
  ctx.restore();
}

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pointHitsStroke(wx: number, wy: number, stroke: InkStroke, radius = 14): boolean {
  const pts = stroke.points;
  const thresh = radius + stroke.width * 0.5;
  for (let i = 0; i < pts.length - 1; i++) {
    if (distToSegment(wx, wy, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= thresh) {
      return true;
    }
  }
  return false;
}

/**
 * Renders freehand desk ink strokes on a dedicated transparent overlay canvas ABOVE paper
 * notes, culling strokes completely outside the visible world-space viewport.
 */
export function renderInkLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  strokes: InkStroke[],
  activeStroke: InkStroke | null,
  isNight: boolean,
): void {
  ctx.clearRect(0, 0, width, height);
  if (strokes.length === 0 && !activeStroke) return;

  const vp = getWorldViewport(width, height, camera);
  ctx.save();
  ctx.translate(width * 0.5 + camera.x, height * 0.5 + camera.y);
  ctx.scale(camera.zoom, camera.zoom);
  for (const stroke of strokes) {
    if (strokeIntersectsViewport(stroke, vp)) {
      drawSmoothStroke(ctx, stroke, isNight);
    }
  }
  if (activeStroke) drawSmoothStroke(ctx, activeStroke, isNight);
  ctx.restore();
}

export function renderAirLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  cue: MagneticCandidate | null,
  effects: AirEffect[],
  isNight: boolean,
  reducedMotion: boolean,
  options?: {
    bodies?: Map<string, BodyState>;
    connectors?: Connector[];
    selectedConnectorId?: string | null;
    connectPreview?: ConnectPreview | null;
    collapsedLeadByNoteId?: Map<string, string>;
  },
): void {
  ctx.clearRect(0, 0, width, height);

  const connectors = options?.connectors ?? [];
  const connectPreview = options?.connectPreview ?? null;
  const bodies = options?.bodies;
  const collapsedLead = options?.collapsedLeadByNoteId;

  if (!cue && effects.length === 0 && connectors.length === 0 && !connectPreview) return;

  const accentRgb = isNight ? "224, 139, 99" : "184, 90, 58";
  const inkRgb = isNight ? "228, 218, 202" : "58, 48, 38";
  const windRgb = isNight ? "235, 222, 200" : "104, 88, 68";
  const vp = getWorldViewport(width, height, camera);
  const zoomScale = Math.max(0.75, Math.min(1.4, camera.zoom));

  ctx.save();
  ctx.translate(width * 0.5 + camera.x, height * 0.5 + camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // 1. Elastic ink connectors (viewport-culled, live-tracked from physics bodies)
  if (bodies && connectors.length > 0) {
    for (const conn of connectors) {
      const resolvedFrom = collapsedLead?.get(conn.fromId) ?? conn.fromId;
      const resolvedTo = collapsedLead?.get(conn.toId) ?? conn.toId;
      if (resolvedFrom === resolvedTo) continue;

      const fromBody = bodies.get(resolvedFrom);
      const toBody = bodies.get(resolvedTo);
      if (!fromBody || !toBody || !connectorIntersectsViewport(fromBody, toBody, vp)) continue;

      const isSelected = options?.selectedConnectorId === conn.id;
      const isAccent = conn.color === "accent" || isSelected;
      const strokeColor = isAccent
        ? `rgba(${accentRgb}, ${isSelected ? "0.95" : "0.78"})`
        : `rgba(${inkRgb}, 0.56)`;

      drawConnectorArrow(
        ctx,
        computeConnectorGeometry(fromBody, toBody),
        strokeColor,
        (isSelected ? 2.6 : 1.9) / zoomScale,
      );
    }
  }

  // 2. Live connector drag preview
  if (bodies && connectPreview) {
    const fromBody = bodies.get(connectPreview.fromId);
    if (fromBody) {
      const targetBody = connectPreview.snapToId ? bodies.get(connectPreview.snapToId) : null;
      const toRect: RectBox = targetBody ?? {
        x: connectPreview.toX - 2,
        y: connectPreview.toY - 2,
        w: 4,
        h: 4,
      };
      drawConnectorArrow(
        ctx,
        computeConnectorGeometry(fromBody, toRect),
        `rgba(${accentRgb}, 0.85)`,
        2.1 / zoomScale,
        true,
      );
    }
  }

  // 3. Pre-snap magnetic field cues (edge arcs or overlap stack bond outline)
  if (cue) {
    if (cue.edge === "overlap" && cue.overlapRect) {
      const { x, y, w, h } = cue.overlapRect;
      const pad = 4 / camera.zoom;
      ctx.save();
      ctx.fillStyle = `rgba(${accentRgb}, 0.08)`;
      ctx.strokeStyle = `rgba(${accentRgb}, 0.72)`;
      ctx.lineWidth = 2 / camera.zoom;
      ctx.setLineDash([6 / camera.zoom, 5 / camera.zoom]);
      ctx.beginPath();
      ctx.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, 6 / camera.zoom);
      ctx.fill();
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(${accentRgb}, 0.85)`;
      const r = 3 / camera.zoom;
      for (const [cx, cy] of [
        [x, y],
        [x + w, y],
        [x, y + h],
        [x + w, y + h],
      ]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      const s = cue.strength;
      const isSnapReady = cue.gap <= 28;
      const alpha = 0.22 + s * (isSnapReady ? 0.62 : 0.36);

      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = (isSnapReady ? 2.2 : 1.5) / camera.zoom;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cue.bx1, cue.by1);
      ctx.lineTo(cue.bx2, cue.by2);
      ctx.stroke();

      ctx.setLineDash([4 / camera.zoom, 5 / camera.zoom]);
      ctx.lineWidth = 1.4 / camera.zoom;
      for (let i = 0; i < 3; i++) {
        const t = (i + 0.5) / 3;
        const sx = cue.ax1 + (cue.ax2 - cue.ax1) * t;
        const sy = cue.ay1 + (cue.ay2 - cue.ay1) * t;
        const tx = cue.bx1 + (cue.bx2 - cue.bx1) * t;
        const ty = cue.by1 + (cue.by2 - cue.by1) * t;
        const bend = (i - 1) * (reducedMotion ? 0 : 7 * (1 - s * 0.5));
        const isVert = cue.edge === "left" || cue.edge === "right";

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          (sx + tx) * 0.5 + (isVert ? 0 : bend),
          (sy + ty) * 0.5 + (isVert ? bend : 0),
          tx,
          ty,
        );
        ctx.stroke();

        ctx.save();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${accentRgb}, ${Math.min(0.9, alpha + 0.15).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(tx, ty, (isSnapReady ? 2.8 : 2.1) / camera.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // 4. Active effects (edge snap shimmer, overlap bond pulse, peel ripple, Group swoop ribbons)
  for (const eff of effects) {
    const progress = Math.min(1, eff.age / eff.maxAge);
    const fade = 1 - progress;

    if (eff.type === "snap") {
      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.72).toFixed(3)})`;
      ctx.lineWidth = (3.5 * fade + 1) / camera.zoom;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(eff.x1, eff.y1);
      ctx.lineTo(eff.x2, eff.y2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.4).toFixed(3)})`;
      ctx.lineWidth = 1.5 / camera.zoom;
      ctx.beginPath();
      ctx.arc((eff.x1 + eff.x2) * 0.5, (eff.y1 + eff.y2) * 0.5, 8 + progress * 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (eff.type === "bond") {
      const expand = progress * 14;
      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.65).toFixed(3)})`;
      ctx.lineWidth = (2.6 * fade + 0.8) / camera.zoom;
      ctx.beginPath();
      ctx.roundRect(
        eff.x - expand,
        eff.y - expand,
        eff.w + expand * 2,
        eff.h + expand * 2,
        8 / camera.zoom,
      );
      ctx.stroke();
      ctx.restore();
    } else if (eff.type === "peel") {
      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.45).toFixed(3)})`;
      ctx.lineWidth = 1.5 / camera.zoom;
      ctx.setLineDash([5 / camera.zoom, 6 / camera.zoom]);
      ctx.beginPath();
      ctx.arc(eff.x, eff.y, 20 + progress * 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (eff.type === "swoop" && !reducedMotion) {
      const env = Math.sin(progress * Math.PI);
      const speed = Math.hypot(eff.vx, eff.vy) || 1;
      const ux = eff.vx / speed;
      const uy = eff.vy / speed;
      const tailX = eff.x - ux * eff.length;
      const tailY = eff.y - uy * eff.length;
      const wave = Math.sin(progress * 6 + eff.phase) * 8;

      ctx.save();
      const grad = ctx.createLinearGradient(tailX, tailY, eff.x, eff.y);
      grad.addColorStop(0, `rgba(${windRgb}, 0)`);
      grad.addColorStop(0.55, `rgba(${windRgb}, ${(env * 0.28).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${windRgb}, 0)`);

      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.8 / camera.zoom;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.quadraticCurveTo(
        (eff.x + tailX) * 0.5 - uy * wave,
        (eff.y + tailY) * 0.5 + ux * wave,
        eff.x,
        eff.y,
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}
