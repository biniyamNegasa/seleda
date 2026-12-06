import { SNAP_CAPTURE_RADIUS, type AirEffect, type MagneticCandidate } from "./physics.ts";
import type { Camera } from "./types.ts";

export interface GustGesturePreview {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export function renderAirLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  cue: MagneticCandidate | null,
  effects: AirEffect[],
  gustPreview: GustGesturePreview | null,
  isNight: boolean,
  reducedMotion: boolean,
): void {
  ctx.clearRect(0, 0, width, height);

  if (!cue && effects.length === 0 && !gustPreview) {
    return;
  }

  const accentRgb = isNight ? "224, 139, 99" : "184, 90, 58";
  const windRgb = isNight ? "235, 222, 200" : "104, 88, 68";

  ctx.save();
  // Match world layer transform: center of viewport + camera offset, scaled by zoom
  ctx.translate(width * 0.5 + camera.x, height * 0.5 + camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // 1. Pre-snap magnetic field arcs & edge ticks
  if (cue) {
    const s = cue.strength;
    const isSnapReady = cue.gap <= SNAP_CAPTURE_RADIUS;
    const alpha = 0.22 + s * (isSnapReady ? 0.62 : 0.36);

    ctx.save();
    ctx.strokeStyle = `rgba(${accentRgb}, ${alpha.toFixed(3)})`;
    ctx.lineWidth = (isSnapReady ? 2.2 : 1.5) / camera.zoom;
    ctx.lineCap = "round";

    // Target edge highlight line
    ctx.beginPath();
    ctx.moveTo(cue.bx1, cue.by1);
    ctx.lineTo(cue.bx2, cue.by2);
    ctx.stroke();

    // Subtle curved magnetic field arcs connecting source edge to target edge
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

      // Tiny magnetic endpoint dots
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

  // 2. Active effects (snap shimmer, peel ripple, breeze/gust ribbons)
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

      // Soft expanding pulse ring at seam midpoint
      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.4).toFixed(3)})`;
      ctx.lineWidth = 1.5 / camera.zoom;
      ctx.beginPath();
      ctx.arc(midX, midY, 8 + progress * 34, 0, Math.PI * 2);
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
    } else if (eff.type === "gust" && !reducedMotion) {
      const env = Math.sin(progress * Math.PI);
      const speed = Math.hypot(eff.vx, eff.vy) || 1;
      const ux = eff.vx / speed;
      const uy = eff.vy / speed;
      const px = -uy;
      const py = ux;

      const tailX = eff.x - ux * eff.length;
      const tailY = eff.y - uy * eff.length;
      const wave = Math.sin(progress * 6 + eff.phase) * 10;
      const cpx = (eff.x + tailX) * 0.5 + px * wave;
      const cpy = (eff.y + tailY) * 0.5 + py * wave;

      ctx.save();
      const grad = ctx.createLinearGradient(tailX, tailY, eff.x, eff.y);
      grad.addColorStop(0, `rgba(${windRgb}, 0)`);
      grad.addColorStop(0.55, `rgba(${windRgb}, ${(env * 0.24).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${windRgb}, 0)`);

      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.6 / camera.zoom;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.quadraticCurveTo(cpx, cpy, eff.x, eff.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3. Shift+drag manual wind gust vector preview
  if (gustPreview) {
    const dx = gustPreview.endX - gustPreview.startX;
    const dy = gustPreview.endY - gustPreview.startY;
    const dist = Math.hypot(dx, dy);
    if (dist > 12) {
      const ux = dx / dist;
      const uy = dy / dist;
      const headLen = 12 / camera.zoom;

      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, 0.65)`;
      ctx.lineWidth = 2 / camera.zoom;
      ctx.setLineDash([6 / camera.zoom, 5 / camera.zoom]);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(gustPreview.startX, gustPreview.startY);
      ctx.lineTo(gustPreview.endX, gustPreview.endY);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(gustPreview.endX, gustPreview.endY);
      ctx.lineTo(
        gustPreview.endX - ux * headLen + uy * headLen * 0.55,
        gustPreview.endY - uy * headLen - ux * headLen * 0.55,
      );
      ctx.moveTo(gustPreview.endX, gustPreview.endY);
      ctx.lineTo(
        gustPreview.endX - ux * headLen - uy * headLen * 0.55,
        gustPreview.endY - uy * headLen + ux * headLen * 0.55,
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}
