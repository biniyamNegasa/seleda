import type { AirEffect, BodyState, MagneticCandidate } from "./physics.ts";
import {
  INK_COLOR_MAP,
  type Camera,
  type Connector,
  type InkStroke,
} from "./types.ts";

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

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

export function computeConnectorGeometry(
  from: RectBox,
  to: RectBox,
): ConnectorGeometry {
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
    if (dx >= 0) {
      sx = from.x + from.w;
      sy = fcy;
      ex = to.x;
      ey = tcy;
      nx1 = 1;
      nx2 = -1;
    } else {
      sx = from.x;
      sy = fcy;
      ex = to.x + to.w;
      ey = tcy;
      nx1 = -1;
      nx2 = 1;
    }
  } else {
    if (dy >= 0) {
      sx = fcx;
      sy = from.y + from.h;
      ex = tcx;
      ey = to.y;
      ny1 = 1;
      ny2 = -1;
    } else {
      sx = fcx;
      sy = from.y;
      ex = tcx;
      ey = to.y + to.h;
      ny1 = -1;
      ny2 = 1;
    }
  }

  const dist = Math.hypot(ex - sx, ey - sy);
  const bow = Math.max(36, Math.min(180, dist * 0.36));

  const c1x = sx + nx1 * bow;
  const c1y = sy + ny1 * bow;
  const c2x = ex + nx2 * bow;
  const c2y = ey + ny2 * bow;

  // Cubic Bezier midpoint at t = 0.5
  const midX = 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * ex;
  const midY = 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ey;

  // Tangent at t = 1 points from c2 -> end
  const endAngle = Math.atan2(ey - c2y, ex - c2x);

  return { sx, sy, c1x, c1y, c2x, c2y, ex, ey, midX, midY, endAngle };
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
      const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
      const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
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
  if (dashed) {
    ctx.setLineDash([6, 5]);
  }

  ctx.beginPath();
  ctx.moveTo(geom.sx, geom.sy);
  ctx.bezierCurveTo(geom.c1x, geom.c1y, geom.c2x, geom.c2y, geom.ex, geom.ey);
  ctx.stroke();

  // Origin small anchor dot
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(geom.sx, geom.sy, lineWidth * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Crisp arrowhead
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

/** Distance from point (px, py) to segment (ax, ay)-(bx, by) for ink eraser hit-testing. */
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

export function pointHitsStroke(
  wx: number,
  wy: number,
  stroke: InkStroke,
  radius = 14,
): boolean {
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
 * notes so circling, underlining, and sketching annotations stay clearly visible over cards.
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

  ctx.save();
  ctx.translate(width * 0.5 + camera.x, height * 0.5 + camera.y);
  ctx.scale(camera.zoom, camera.zoom);
  for (const stroke of strokes) {
    drawSmoothStroke(ctx, stroke, isNight);
  }
  if (activeStroke) {
    drawSmoothStroke(ctx, activeStroke, isNight);
  }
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
    strokes?: InkStroke[];
    activeStroke?: InkStroke | null;
    collapsedLeadByNoteId?: Map<string, string>;
  },
): void {
  ctx.clearRect(0, 0, width, height);

  const connectors = options?.connectors ?? [];
  const strokes = options?.strokes ?? [];
  const activeStroke = options?.activeStroke ?? null;
  const connectPreview = options?.connectPreview ?? null;
  const bodies = options?.bodies;
  const collapsedLead = options?.collapsedLeadByNoteId;

  if (
    !cue &&
    effects.length === 0 &&
    connectors.length === 0 &&
    !connectPreview &&
    strokes.length === 0 &&
    !activeStroke
  ) {
    return;
  }

  const accentRgb = isNight ? "224, 139, 99" : "184, 90, 58";
  const inkRgb = isNight ? "228, 218, 202" : "58, 48, 38";
  const windRgb = isNight ? "235, 222, 200" : "104, 88, 68";

  ctx.save();
  ctx.translate(width * 0.5 + camera.x, height * 0.5 + camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // 0b. Elastic ink connectors (live-tracked from physics bodies!)
  if (bodies && connectors.length > 0) {
    for (const conn of connectors) {
      const resolvedFrom = collapsedLead?.get(conn.fromId) ?? conn.fromId;
      const resolvedTo = collapsedLead?.get(conn.toId) ?? conn.toId;
      if (resolvedFrom === resolvedTo) continue;

      const fromBody = bodies.get(resolvedFrom);
      const toBody = bodies.get(resolvedTo);
      if (!fromBody || !toBody) continue;

      const geom = computeConnectorGeometry(fromBody, toBody);
      const isSelected = options?.selectedConnectorId === conn.id;
      const isAccent = conn.color === "accent" || isSelected;
      const strokeColor = isAccent
        ? `rgba(${accentRgb}, ${isSelected ? "0.95" : "0.78"})`
        : `rgba(${inkRgb}, 0.56)`;

      drawConnectorArrow(
        ctx,
        geom,
        strokeColor,
        (isSelected ? 2.6 : 1.9) / Math.max(0.75, Math.min(1.4, camera.zoom)),
      );
    }
  }

  // 0c. Live connector drag preview
  if (bodies && connectPreview) {
    const fromBody = bodies.get(connectPreview.fromId);
    if (fromBody) {
      const targetBody = connectPreview.snapToId
        ? bodies.get(connectPreview.snapToId)
        : null;
      const toRect: RectBox = targetBody
        ? targetBody
        : { x: connectPreview.toX - 2, y: connectPreview.toY - 2, w: 4, h: 4 };
      const geom = computeConnectorGeometry(fromBody, toRect);
      drawConnectorArrow(
        ctx,
        geom,
        `rgba(${accentRgb}, 0.85)`,
        2.1 / Math.max(0.75, Math.min(1.4, camera.zoom)),
        true,
      );
    }
  }

  // 1. Pre-snap magnetic field cues (edge arcs OR overlap stack bond outline)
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

      const arcCount = 3;
      ctx.setLineDash([4 / camera.zoom, 5 / camera.zoom]);
      ctx.lineWidth = 1.4 / camera.zoom;
      for (let i = 0; i < arcCount; i++) {
        const t = (i + 0.5) / arcCount;
        const sx = cue.ax1 + (cue.ax2 - cue.ax1) * t;
        const sy = cue.ay1 + (cue.ay2 - cue.ay1) * t;
        const tx = cue.bx1 + (cue.bx2 - cue.bx1) * t;
        const ty = cue.by1 + (cue.by2 - cue.by1) * t;
        const mx = (sx + tx) * 0.5;
        const my = (sy + ty) * 0.5;
        const bend = (i - 1) * (reducedMotion ? 0 : 7 * (1 - s * 0.5));
        const nx = cue.edge === "left" || cue.edge === "right" ? 0 : bend;
        const ny = cue.edge === "left" || cue.edge === "right" ? bend : 0;

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx + nx, my + ny, tx, ty);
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

  // 2. Active effects (edge snap shimmer, overlap bond pulse, peel ripple, Group swoop ribbons)
  for (const eff of effects) {
    const progress = Math.min(1, eff.age / eff.maxAge);

    if (eff.type === "snap") {
      const fade = 1 - progress;
      const midX = (eff.x1 + eff.x2) * 0.5;
      const midY = (eff.y1 + eff.y2) * 0.5;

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
      ctx.arc(midX, midY, 8 + progress * 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (eff.type === "bond") {
      const fade = 1 - progress;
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
      const fade = 1 - progress;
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
      const px = -uy;
      const py = ux;

      const tailX = eff.x - ux * eff.length;
      const tailY = eff.y - uy * eff.length;
      const wave = Math.sin(progress * 6 + eff.phase) * 8;
      const cpx = (eff.x + tailX) * 0.5 + px * wave;
      const cpy = (eff.y + tailY) * 0.5 + py * wave;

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
      ctx.quadraticCurveTo(cpx, cpy, eff.x, eff.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}
